import { createHmac, timingSafeEqual } from "crypto";
import type { Firestore } from "firebase-admin/firestore";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "./firebase-admin";
import { bulkRoom, cloudflareEmail, sendEmailFor } from "./email";
import type { Delivered } from "./email-route";
import { APP_URL, CONTACT_EMAIL, SITE_URL } from "./host";
import { COMPANY_INFO } from "./site";
import { DEFAULT_AVATAR } from "./admin";
import { resolveAuthorUsername } from "./journals-directory";
import { topicsOf } from "./topics";
import { challengeFor, digestSubject, fillSlots, pickItems, pickStories, renderDigestHtml, renderDigestText, type DigestEmail, type DigestSponsored, type PoolItem, type PoolStory, type SlotCandidate } from "./digest";
import { loadActiveAds, lagosDay } from "./ads-server";
import { adConfig } from "./ad-config-server";
import { spotOn } from "./ad-config";
import { AD_FOOTER } from "./ads";
import { getMarket, type MarketItem } from "./shop-directory";
import { viewsByKind } from "./page-view-buckets";
import { ACADEMY_LIVE, courseHref, priceLabel } from "./courses";
import { setting } from "@/lib/config";
import { clockitFeed } from "./clockit-server";
import { CLOCKIT_NAME, clockitHref } from "./clockit";
import { MEDIA_LIVE, streamPoster } from "./media-rules";
import { mediaDeps } from "./media-api";
import { CUBE_FEED_WINDOW, cubeWatchHref, listable } from "./cube/rules";
import { lagosDay as cubeDay, orIndexless, ownersOf, snapVideo, type CubeVideoStored } from "./cube/core-server";
import { chartPlays } from "./drama-home";
import { hearsOnlyFromFollowed } from "./young";
import { challengeSettings } from "./challenge-server";

// Server-only. The #NotesApp Monthly Digest (template in lib/digest.ts). Weekly until the owner, 18 Dec 2026: "Newsletters becomes
// monthly and Cloudflare will be used for it", with "more items from ClockIt-Na, cube, drama".
//
// When: the first week of each month, from 5 PM Lagos time on the 1st, by the reminders cron (/api/cron/reminders, every ~15 min). Each
// run sends to the next DIGEST_PER_RUN members (default 40), never more than the month's email room (lib/email.ts bulkRoom), and
// remembers where it stopped in digestRuns/{YYYY-MM}, so a big list goes out over several runs; a month's run stops 7 days after it
// starts. When the month's Cloudflare limit (CLOUDFLARE_EMAIL_MONTHLY_LIMIT, default 3,000) is reached it stops where it is, and next
// month's run starts after the last member it reached, goes round to the start and ends there, so everyone gets their turn. Off until
// WEEKLY_DIGEST=on (Vercel) or Admin → Monthly digest switches it on, so it can be previewed first (POST /api/admin/digest).
// Who: members with a verified email who haven't turned it off (emailPrefs/{uid}.weeklyDigest === false, server-only: the field keeps its
// old name so those who turned the weekly one off stay off), aren't suspended, and have at least one story to read. Every email has a
// one-click unsubscribe link and List-Unsubscribe headers.
// What: up to 10 journals published in the last 30 days, the most viewed on the reader's interests (users/{uid}.interests, the hashtags
// they choose) with people they follow mixed in, then the month's most viewed. Never their own. Then four each from ClockIt-Na (the
// month's trending short videos: monthClockits), NotesCube (the month's most watched public videos and audio: monthCube) and NotesDrama
// (the month's most played dramas, and new ones: monthDramas), then Notes Market and Notes Academy (the last 30 days' most viewed: monthMarket, monthCourses), each
// chosen per reader by pickItems. A section with nothing in it is left out.
// Sponsored: up to 3 slots (Admin → Ads), filled from active boosts and adverts with the digest spot (digestSponsors, fillSlots).
// Each email sent counts as one impression for what it carried (countSends), within each boost's daily cap and what was
// bought; clicks go through /api/digest/go, which counts them.
// Email quota: bulk, so it goes through Cloudflare Email Service within the month's limit once CLOUDFLARE_EMAIL_API_TOKEN is set; without
// it, through Resend inside the same 100 a day as every other email (lib/email-route.ts), so keep it off or DIGEST_PER_RUN low until then.

const DAY_MS = 86_400_000;
const MONTH_MS = 30 * DAY_MS; // what "this month" means for the stories and the sections
const RUN_WINDOW_MS = 7 * DAY_MS; // the first week of the month
const LAGOS_OFFSET_MS = 3_600_000; // UTC+1, no daylight saving
const NO_INBOX = new Set(["na-notesapp"]);

// On when an admin switched it on (Admin → Monthly digest, stored in digestConfig/main, server-only) or WEEKLY_DIGEST=on in Vercel.
export async function digestOn(db: Firestore): Promise<boolean> {
  if (setting("WEEKLY_DIGEST") === "on") return true;
  return (await db.doc("digestConfig/main").get().catch(() => null))?.data()?.on === true;
}
export async function setDigestOn(db: Firestore, on: boolean, byUid: string): Promise<void> {
  await db.doc("digestConfig/main").set({ on, byUid, at: new Date().toISOString() }, { merge: true });
}
// What Admin → Monthly digest shows.
export async function digestStatus(db: Firestore, now = new Date()) {
  const month = digestMonth(now);
  const [cfg, last, room] = await Promise.all([db.doc("digestConfig/main").get(), db.doc(`digestRuns/${month.id}`).get(), bulkRoom(now).catch(() => 0)]);
  const open = now.getTime() < month.startsAt + RUN_WINDOW_MS && !last.data()?.done;
  const next = open ? Math.max(month.startsAt, now.getTime()) : month.nextStartsAt;
  return {
    on: setting("WEEKLY_DIGEST") === "on" || cfg.data()?.on === true,
    forcedByVercel: setting("WEEKLY_DIGEST") === "on",
    switchedBy: cfg.data()?.byUid ?? null, switchedAt: cfg.data()?.at ?? null,
    linkSecret: setting("EMAIL_LINK_SECRET") ? "EMAIL_LINK_SECRET" : setting("CRON_SECRET") ? "CRON_SECRET" : null,
    emailReady: !!setting("RESEND_API_KEY") || !!cloudflareEmail(), perRun: perRun(), viaCloudflare: !!cloudflareEmail(),
    // room: how many more bulk emails may go now (this month's Cloudflare limit, or today's Resend limit without Cloudflare).
    room,
    thisMonth: { id: month.id, sent: Number(last.data()?.sent) || 0, done: last.data()?.done === true, cappedAt: last.data()?.cappedAt ?? null },
    nextSendAt: new Date(next).toISOString(),
  };
}
const perRun = () => Math.max(1, Math.min(500, Number(setting("DIGEST_PER_RUN")) || 40));

// ---- one-click unsubscribe links (signed, so nobody can turn it off for someone else) ----
const secret = () => setting("EMAIL_LINK_SECRET") || setting("CRON_SECRET") || "";
export function digestToken(uid: string): string {
  return createHmac("sha256", secret()).update(`weekly-digest:${uid}`).digest("base64url").slice(0, 32);
}
export function validDigestToken(uid: string, token: string): boolean {
  if (!secret() || !uid || !token) return false;
  const a = Buffer.from(digestToken(uid)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const unsubscribeUrl = (uid: string) => `${SITE_URL}/api/digest/unsubscribe?u=${encodeURIComponent(uid)}&t=${digestToken(uid)}`;
export const INTERESTS_PATH = "/interests";
export const EMAIL_SETTINGS_PATH = "/profile/account#email";

// ---- the member's choice ----
export async function digestWanted(db: Firestore, uid: string): Promise<boolean> {
  return (await db.doc(`emailPrefs/${uid}`).get()).data()?.weeklyDigest !== false;
}
export async function setDigestWanted(db: Firestore, uid: string, on: boolean, via: "settings" | "link" = "settings"): Promise<void> {
  await db.doc(`emailPrefs/${uid}`).set({ weeklyDigest: on, updatedAt: new Date().toISOString(), via }, { merge: true });
}

// ---- the month's stories ----
const abs = (u: unknown, fallback: string | null) => {
  const s = typeof u === "string" ? u.trim() : "";
  if (!s) return fallback;
  if (/^https:\/\//i.test(s)) return s;
  return s.startsWith("/") ? `${SITE_URL}${s}` : fallback;
};
// The opening of a journal as plain words, for the summary (longer than a card's, like Quora's).
function summaryOf(markdown: string, max = 230): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ").replace(/<[^>]+>/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>~]+/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).replace(/[,;:.\s]+$/, "")}…`;
}

export async function monthPool(db: Firestore, now = new Date()): Promise<PoolStory[]> {
  const since = new Date(now.getTime() - MONTH_MS).toISOString();
  const snap = await db.collection("notes").where("date", ">=", since).get(); // one field, no index needed
  const notes = snap.docs.map((d) => ({ id: d.id, n: d.data() })).filter(({ n }) => n.status === "published" && String(n.date ?? "") <= now.toISOString());
  // The 100 most viewed are enough to choose 10 from for anyone; count their comments.
  notes.sort((a, b) => (Number(b.n.viewCount) || 0) - (Number(a.n.viewCount) || 0) || (Number(b.n.likeCount) || 0) - (Number(a.n.likeCount) || 0));
  const top = notes.slice(0, 100);
  const comments = await Promise.all(top.map(({ id }) => db.collection(`notes/${id}/comments`).count().get().then((c) => c.data().count).catch(() => 0)));
  const writerUids = Array.from(new Set(top.map(({ n }) => String(n.writerUid ?? "")).filter(Boolean)));
  const writers = writerUids.length ? await db.getAll(...writerUids.map((u) => db.doc(`users/${u}`))) : [];
  const writer = new Map(writers.map((w) => [w.id, w.data()]));
  return top.map(({ id, n }, i) => {
    const words = String(n.content ?? "").split(/\s+/).filter(Boolean).length;
    const w = n.writerUid ? writer.get(String(n.writerUid)) : undefined;
    return {
      id, authorUid: String(n.authorUid ?? ""), authorUsername: String(n.authorUsername ?? resolveAuthorUsername(String(n.author ?? "")) ?? ""),
      tags: topicsOf(n), publishedAt: String(n.date ?? ""), // its topics (lib/topics.ts), matched against the reader's interests
      title: String(n.title ?? "Untitled"), summary: summaryOf(String(n.content ?? "")), href: `${SITE_URL}/journals/${String(n.slug ?? id)}`,
      image: abs(n.featured_image || n.videoPoster, null),
      // An organisation's post: "Ada in Precheks" (the team member who wrote it, in the organisation).
      writerName: w ? String(w.displayName ?? n.author ?? "") : String(n.author ?? ""), writerAvatar: abs(w ? w.avatar : n.author_avatar, `${SITE_URL}${DEFAULT_AVATAR}`)!,
      ...(w ? { inName: String(n.author ?? "") } : {}),
      readMinutes: Math.max(1, Math.round(words / 200)), likes: Number(n.likeCount) || 0, comments: comments[i], views: Number(n.viewCount) || 0, premium: n.premium === true,
    };
  });
}

// The Market section's pool, the same for everyone: the 40 most viewed items in the last 30 days (all-time views when
// nothing was counted in that time), with their topics and category, for pickItems to choose 4 per reader.
const POOL_ITEMS = 40;
export async function monthMarket(_db: Firestore, _now = new Date()): Promise<PoolItem[]> {
  const [{ items }, month] = await Promise.all([getMarket(), viewsByKind("item", 30)]);
  if (!items.length) return [];
  const recent = items.some((i) => (month.get(i.id) ?? 0) > 0);
  const heat = (i: MarketItem) => (recent ? month.get(i.id) ?? 0 : i.views);
  return items.filter((i) => heat(i) > 0).sort((a, b) => heat(b) - heat(a)).slice(0, POOL_ITEMS).map((i) => ({
    id: i.id, title: i.title, href: i.href.startsWith("/") ? `${SITE_URL}${i.href}` : i.href, image: abs(i.image, null), price: i.price, by: i.sellerName,
    why: `${heat(i).toLocaleString("en-GB")} views ${recent ? "in the last 30 days" : "so far"}`, tags: [...(i.topics ?? []), i.category].filter(Boolean), heat: heat(i), ownerUid: i.sellerUid,
  }));
}

// The Academy section's pool: the 40 most viewed published courses in the last 30 days (all-time views when nothing was counted
// in that time), with their topics. Courses of suspended teachers are left out.
export async function monthCourses(db: Firestore, now = new Date()): Promise<PoolItem[]> {
  if (!ACADEMY_LIVE) return [];
  const snap = await db.collection("courses").where("status", "==", "published").get();
  if (snap.empty) return [];
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const views = await db.collection("pageViews").where("day", ">=", since).get(); // the last 30 days; one field, no index needed
  const week = new Map<string, number>();
  for (const d of views.docs) if (d.data().kind === "course") week.set(String(d.data().id), (week.get(String(d.data().id)) ?? 0) + (Number(d.data().count) || 0));
  const courses = snap.docs.map((d) => ({ id: d.id, c: d.data() }));
  const owners = await db.getAll(...Array.from(new Set(courses.map(({ c }) => String(c.ownerUid)))).map((u) => db.doc(`users/${u}`)));
  const ok = new Set(owners.filter((o) => o.exists && o.data()?.suspended !== true).map((o) => o.id));
  const name = new Map(owners.map((o) => [o.id, String(o.data()?.displayName || o.data()?.username || "")]));
  const anyWeek = courses.some(({ id }) => (week.get(id) ?? 0) > 0);
  const heat = (id: string, c: FirebaseFirestore.DocumentData) => (anyWeek ? week.get(id) ?? 0 : Number(c.viewCount) || 0);
  return courses.filter(({ id, c }) => ok.has(String(c.ownerUid)) && heat(id, c) > 0).sort((a, b) => heat(b.id, b.c) - heat(a.id, a.c)).slice(0, POOL_ITEMS).map(({ id, c }) => ({
    id, title: String(c.title ?? ""), href: `${SITE_URL}${courseHref(String(c.slug ?? id))}`, image: abs(c.cover, null), price: priceLabel(c), by: name.get(String(c.ownerUid)) || String(c.ownerName ?? ""),
    why: `${heat(id, c).toLocaleString("en-GB")} views ${anyWeek ? "in the last 30 days" : "so far"}`, tags: Array.isArray(c.topics) ? c.topics.map(String) : [], heat: heat(id, c), ownerUid: String(c.ownerUid),
  }));
}

// ---- sponsored slots ----
// What can go in this month's sponsored slots: boosted journals and store items that can still be delivered (inside their
// window, impressions left, under today's cap), and active adverts with the digest spot (paid campaigns first). `left` is how
// many more emails each boost may count today. Nothing when Admin → Ads has the digest spot off or no slots.
export type Sponsors = { posts: SlotCandidate[]; items: SlotCandidate[]; ads: SlotCandidate[]; left: Map<string, number>; slots: number };
const boostDay = (d = new Date()) => d.toISOString().slice(0, 10); // the same day key /api/boosts/impression uses
export const digestGo = (kind: "b" | "a", id: string) => `${SITE_URL}/api/digest/go?${kind}=${encodeURIComponent(id)}`;
export async function digestSponsors(db: Firestore, now = new Date(), pool: PoolStory[] = []): Promise<Sponsors> {
  const cfg = await adConfig();
  const none: Sponsors = { posts: [], items: [], ads: [], left: new Map(), slots: 0 };
  if (cfg.digestSlots === 0 || !spotOn(cfg, "digest")) return none;
  const today = boostDay(now);
  const snap = await db.collection("boosts").where("status", "==", "active").get();
  const left = new Map<string, number>();
  const live = snap.docs.map((d) => ({ id: d.id, b: d.data() })).filter(({ id, b }) => {
    const n = Math.min((Number(b.impressionsPurchased) || 0) - (Number(b.impressionsDelivered) || 0), (Number(b.maxPerDay) || 0) - (Number(b.daily?.[today]) || 0));
    if (!(new Date(String(b.endsAt)).getTime() > now.getTime()) || n <= 0) return false;
    left.set(id, n);
    return true;
  });
  const { items: market } = await getMarket().catch(() => ({ items: [] as MarketItem[] }));
  const itemTags = new Map(market.map((i) => [i.id, [...(i.topics ?? []), i.category].filter(Boolean)]));
  const storyTags = new Map(pool.map((p) => [p.href, p.tags]));
  const posts: SlotCandidate[] = [], items: SlotCandidate[] = [];
  for (const { id, b } of live) {
    const target = b.itemId ? `${SITE_URL}/shop/${b.itemId}` : `${SITE_URL}/journals/${b.slug}`;
    const x: SlotCandidate = { kind: b.itemId ? "item" : "post", id, title: String(b.title ?? ""), image: abs(b.image, null), href: digestGo("b", id), label: `Promoted · ${String(b.author ?? "")}`, ownerUid: String(b.publisherUid ?? ""), target, tags: b.itemId ? itemTags.get(String(b.itemId)) ?? [] : storyTags.get(target) ?? [] };
    (b.itemId ? items : posts).push(x);
  }
  // The least delivered (for what was bought) first, as on the site.
  const share = (id: string) => { const b = live.find((l) => l.id === id)!.b; return (Number(b.impressionsDelivered) || 0) / Math.max(1, Number(b.impressionsPurchased) || 1); };
  posts.sort((a, b) => share(a.id) - share(b.id)); items.sort((a, b) => share(a.id) - share(b.id));
  const t = now.getTime();
  const ads: SlotCandidate[] = (await loadActiveAds())
    .filter((a) => a.placements?.includes("digest") && (!a.startsAt || new Date(a.startsAt).getTime() <= t) && (!a.endsAt || new Date(a.endsAt).getTime() >= t))
    .map((a) => ({ kind: "ad" as const, id: a.id, title: a.title, text: a.text || undefined, image: abs(a.image, null), href: digestGo("a", a.id), label: AD_FOOTER[a.provider ?? "notesapp"], paid: !!(a as { campaignId?: string }).campaignId }));
  return { posts, items, ads, left, slots: cfg.digestSlots };
}

// What this batch's emails carried: each email sent is one impression. Boosts: added to impressionsDelivered and today's
// count (never past what was bought; a boost that reaches it is completed). Adverts: added to adStats for the day, under the
// digest spot, so campaign budgets and reports include them.
export async function countSends(db: Firestore, sends: Map<string, number>, now = new Date()): Promise<void> {
  const today = boostDay(now), day = lagosDay(now);
  for (const [key, n] of sends) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (n <= 0) continue;
    if (kind === "ad") {
      const inc = FieldValue.increment(n);
      await db.doc(`adStats/${id}_${day}`).set({ adId: id, day, impressions: inc, byPlacement: { digest: { impressions: inc } } }, { merge: true }).catch(() => {});
      continue;
    }
    await db.runTransaction(async (t) => {
      const ref = db.doc(`boosts/${id}`);
      const b = (await t.get(ref)).data();
      if (!b || b.status !== "active") return;
      const room = Math.max(0, (Number(b.impressionsPurchased) || 0) - (Number(b.impressionsDelivered) || 0));
      const add = Math.min(n, room);
      if (add <= 0) return;
      const done = (Number(b.impressionsDelivered) || 0) + add >= (Number(b.impressionsPurchased) || 0);
      t.update(ref, {
        impressionsDelivered: FieldValue.increment(add), [`daily.${today}`]: FieldValue.increment(add), digestSends: FieldValue.increment(add),
        ...(done ? { status: "completed", completedAt: now.toISOString() } : {}),
      });
    }).catch(() => {});
  }
}

// ---- one member's email ----
// sponsors: this month's boosts and adverts (digestSponsors); the slots chosen are in the result's `sponsored`, and the boosts'
// `left` counts go down by one for each, so a batch never carries a boost past its daily cap.
// extras: the month's ClockIt-Na, NotesCube and NotesDrama pools (digestExtras).
export type Extras = { clockit: PoolItem[]; cube: PoolItem[]; drama: PoolItem[]; highlights?: PoolItem[]; at?: string }; // at: the run's moment (the challenge banner is chosen for it)
export async function buildDigest(db: Firestore, uid: string, pool: PoolStory[], market: PoolItem[] = [], courses: PoolItem[] = [], sponsors?: Sponsors, extras?: Extras): Promise<DigestEmail | null> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  // Teen mode: no growth emails to the student (docs/YOUNG_MEMBERS.md).
  if (!u || u.suspended === true || u.teen === true || !u.username || NO_INBOX.has(String(u.username))) return null;
  const follows = await db.collection("follows").where("followerUid", "==", uid).limit(500).get();
  const interests = Array.isArray(u.interests) ? u.interests.map(String) : [];
  const stories = pickStories(pool, { uid, follows: new Set(follows.docs.map((d) => String(d.data().username))), interests });
  if (!stories.length) return null;
  let sponsored: DigestSponsored[] = [];
  if (sponsors && sponsors.slots > 0) {
    const open = (x: SlotCandidate) => x.kind === "ad" || (sponsors.left.get(x.id) ?? 0) > 0;
    sponsored = fillSlots({ posts: sponsors.posts.filter(open), items: sponsors.items.filter(open), ads: sponsors.ads }, { uid, interests, storyHrefs: new Set(stories.map((s) => s.href)) }, sponsors.slots);
    for (const x of sponsored) if (x.kind !== "ad") sponsors.left.set(x.id, (sponsors.left.get(x.id) ?? 1) - 1);
  }
  return {
    reader: { name: String(u.displayName || u.username), username: String(u.username), avatar: abs(u.avatar, `${SITE_URL}${DEFAULT_AVATAR}`)! },
    stories, market: pickItems(market, { uid, interests }), courses: pickItems(courses, { uid, interests }),
    clockit: pickItems(extras?.clockit ?? [], { uid, interests }), cube: pickItems(extras?.cube ?? [], { uid, interests }), drama: pickItems(extras?.drama ?? [], { uid, interests }),
    highlights: pickItems(extras?.highlights ?? [], { uid, interests }),
    ...(await challengeSettings(db).then((s) => challengeFor(s, SITE_URL, extras?.at ? new Date(extras.at) : new Date())).catch(() => undefined).then((c) => (c ? { challenge: c } : {}))),
    sponsored, site: SITE_URL, appUrl: `${APP_URL}/install`, unsubscribeUrl: unsubscribeUrl(uid), interestsUrl: `${SITE_URL}${INTERESTS_PATH}`, settingsUrl: `${SITE_URL}${EMAIL_SETTINGS_PATH}`,
    company: `${COMPANY_INFO.legalName} · RC ${COMPANY_INFO.rcNumber}`,
  };
}

export async function sendDigest(to: string, uid: string, d: DigestEmail): Promise<Delivered> {
  const url = unsubscribeUrl(uid);
  return sendEmailFor({
    to, subject: digestSubject(d), text: renderDigestText(d), html: renderDigestHtml(d),
    // One-click unsubscribe in Gmail, Yahoo and Apple Mail (RFC 8058): they POST to the link.
    headers: { "List-Unsubscribe": `<${url}>, <mailto:${CONTACT_EMAIL}?subject=unsubscribe%20monthly%20digest>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    bulk: true, // through Cloudflare once it's set up, within the month's limit, spaced out (lib/email-route.ts)
  });
}


// ---- ClockIt-Na, NotesCube and NotesDrama: the month's most watched, the same for everyone (pickItems chooses 4 per reader) ----
const POOL_EXTRAS = 16; // per section: enough to choose four for anyone after their own are left out
const mins = (sec: number) => {
  const s = Math.max(0, Math.round(sec || 0));
  return s < 60 ? `${s} sec` : `${Math.round(s / 60)} min`;
};
const n = (v: number) => Math.max(0, Math.floor(v || 0)).toLocaleString("en-GB");
const inMonth = (iso: unknown, now: Date) => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) && t >= now.getTime() - MONTH_MS && t <= now.getTime(); };

// 👌 ClockIt-Na: the Trending feed over 30 days, as a guest sees it (public videos only; never a teen's, a suspended creator's or a
// blocked one's: lib/clockit-server.ts does every check), two pages of it.
export async function monthClockits(db: Firestore, now = new Date()): Promise<PoolItem[]> {
  if (!MEDIA_LIVE) return [];
  const out: PoolItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 2 && out.length < POOL_EXTRAS; page++) {
    const p: Awaited<ReturnType<typeof clockitFeed>> = await clockitFeed(db, null, { feed: "trending", days: 30, cursor }, mediaDeps(), now);
    for (const it of p.items) {
      if (it.post.fullLive) continue; // live highlights have their own section
      const caption = it.post.caption.replace(/\s+/g, " ").trim();
      out.push({
        id: it.post.id, title: caption ? (caption.length > 80 ? `${caption.slice(0, 79)}…` : caption) : `A video by @${it.owner.username}`,
        href: `${SITE_URL}${clockitHref({ feed: "trending", days: 30, start: it.post.id })}`, image: abs(it.post.cover, null),
        price: `${mins(it.post.video?.durationSec ?? 0)} video`, by: it.owner.displayName || `@${it.owner.username}`,
        why: `${n(it.post.viewCount)} views, new this month on ${CLOCKIT_NAME}`, tags: [], heat: it.post.viewCount || 0, ownerUid: it.owner.uid,
      });
    }
    if (!p.next) break;
    cursor = p.next;
  }
  return out.slice(0, POOL_EXTRAS);
}

// NotesCube: public videos and audio published in the last 30 days that anyone may list (no 18+, no young owner's, no suspended owner's),
// the most watched over those days first (its daily views; all its views when none were counted by day).
export async function monthCube(db: Firestore, now = new Date()): Promise<PoolItem[]> {
  const base = () => db.collection("cubeVideos").where("visibility", "==", "public").where("status", "==", "ready");
  const win = await orIndexless("digest", async () => (await base().orderBy("publishedAt", "desc").limit(CUBE_FEED_WINDOW).get()).docs.map((d) => snapVideo(d)!),
    async () => (await base().limit(500).get()).docs.map((d) => snapVideo(d)!).sort((a, b) => String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? ""))).slice(0, CUBE_FEED_WINDOW));
  const days = new Set(Array.from({ length: 30 }, (_, i) => cubeDay(new Date(now.getTime() - i * DAY_MS))));
  const watched = (v: CubeVideoStored) => {
    const by = v.viewsByDay ? Object.entries(v.viewsByDay).filter(([k]) => days.has(k)).reduce((t, [, c]) => t + (Number(c) || 0), 0) : 0;
    return by || Number(v.views) || 0;
  };
  const fresh = win.filter((v) => listable(v, null) && inMonth(v.publishedAt, now)).sort((a, b) => watched(b) - watched(a)).slice(0, POOL_EXTRAS * 2);
  // Fewer than enough this month: the all-time most watched fill the rest (marked fill, so they come after this month's).
  const seen = new Set(fresh.map((v) => v.id));
  const old = fresh.length >= POOL_EXTRAS ? [] : (await base().limit(500).get()).docs.map((d) => snapVideo(d)!)
    .filter((v) => !seen.has(v.id) && listable(v, null)).sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0)).slice(0, POOL_EXTRAS);
  const fill = new Set(old.map((v) => v.id));
  const all = [...fresh, ...old];
  const owners = await ownersOf(db, all.map((v) => v.channelUid));
  return all.flatMap((v) => {
    const o = owners.get(v.channelUid);
    if (!o || o.hidden || o.young) return [];
    return [{
      id: v.id, title: v.title || "Untitled", href: `${SITE_URL}${cubeWatchHref(v.id)}`, image: abs(v.thumbnail, null),
      price: `${v.kind === "audio" ? "Audio" : "Video"} · ${mins(v.durationSec ?? 0)}`, by: o.channel.name || `@${o.channel.username}`,
      why: fill.has(v.id) ? `All-time favourite · ${n(Number(v.views) || 0)} views` : watched(v) ? `${n(watched(v))} views this month` : "New this month",
      tags: [...(v.tags ?? []), v.category].filter(Boolean).map(String), heat: fill.has(v.id) ? Number(v.views) || 0 : watched(v), ownerUid: v.channelUid, ...(fill.has(v.id) ? { fill: true } : {}),
    }];
  }).slice(0, POOL_EXTRAS + 4);
}

// NotesDrama: published dramas (Season 1s; later seasons sit under them), the month's most played first (dramaStats' daily plays), then
// the ones published this month with no plays yet. A suspended creator's are left out, and a teen's (they reach only people they follow).
export async function monthDramas(db: Firestore, now = new Date()): Promise<PoolItem[]> {
  // Only the fields the card needs: a series document carries every episode and can be large.
  const snap = await db.collection("dramaSeries").where("status", "==", "published").orderBy("publishedAt", "desc").limit(60)
    .select("title", "ownerUid", "ownerName", "cover", "genre", "tags", "publishedAt", "seasonOf").get();
  const series = snap.docs.map((d) => ({ id: d.id, s: d.data() })).filter(({ s }) => !s.seasonOf && s.ownerUid);
  if (!series.length) return [];
  const [stats, users] = await Promise.all([
    db.getAll(...series.map(({ id }) => db.doc(`dramaStats/${id}`))),
    db.getAll(...Array.from(new Set(series.map(({ s }) => String(s.ownerUid)))).map((u) => db.doc(`users/${u}`))),
  ]);
  const okOwner = new Set(users.filter((u) => u.exists && u.data()?.suspended !== true && !hearsOnlyFromFollowed(u.data() ?? {})).map((u) => u.id));
  const charts = new Map(series.map(({ id }, i) => [id, chartPlays(stats[i].data(), now)]));
  const plays = new Map(Array.from(charts, ([id, c]) => [id, c.monthly]));
  const ok = series.filter(({ s }) => okOwner.has(String(s.ownerUid)));
  const fresh = ok.filter(({ id, s }) => (plays.get(id) ?? 0) > 0 || inMonth(s.publishedAt, now))
    .sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || String(b.s.publishedAt ?? "").localeCompare(String(a.s.publishedAt ?? "")))
    .slice(0, POOL_EXTRAS);
  // Fewer than enough this month: the most played of all time fill the rest.
  const taken = new Set(fresh.map((x) => x.id));
  const old = fresh.length >= POOL_EXTRAS ? [] : ok.filter((x) => !taken.has(x.id)).sort((a, b) => (charts.get(b.id)?.all ?? 0) - (charts.get(a.id)?.all ?? 0)).slice(0, POOL_EXTRAS);
  return [...fresh.map((x) => ({ ...x, fill: false })), ...old.map((x) => ({ ...x, fill: true }))]
    .map(({ id, s, fill }) => {
      const p = fill ? charts.get(id)?.all ?? 0 : plays.get(id) ?? 0;
      const genre = String(s.genre ?? "");
      return {
        id, title: String(s.title ?? "Untitled"), href: `${SITE_URL}/drama/${encodeURIComponent(id)}`, image: abs(s.cover, null),
        price: genre ? `${genre.charAt(0).toUpperCase()}${genre.slice(1)} drama` : "Drama", by: String(s.ownerName ?? ""),
        why: fill ? (p ? `All-time favourite · ${n(p)} plays` : "All-time favourite") : p ? `${n(p)} plays this month` : "New this month",
        tags: [genre, ...(Array.isArray(s.tags) ? s.tags.map(String) : [])].filter(Boolean), heat: p, ownerUid: String(s.ownerUid), ...(fill ? { fill: true } : {}),
      };
    });
}

// From Notes Live: highlights. A live's highlight is a ClockIt with fullLive (lib/live-highlights-server.ts): public, ready, never a
// suspended creator's or a teen's. The month's most watched first, then all-time favourites to fill.
export async function monthHighlights(db: Firestore, now = new Date()): Promise<PoolItem[]> {
  if (!MEDIA_LIVE) return [];
  const snap = await db.collection("mediaPosts").where("fullLive.cubeVideoId", ">", "").limit(400).get();
  const rows = snap.docs.map((d) => ({ id: d.id, p: d.data() })).filter(({ p }) => p.kind === "video" && p.status === "ready" && p.audience === "everyone" && p.video?.streamUid);
  if (!rows.length) return [];
  const users = await db.getAll(...Array.from(new Set(rows.map(({ p }) => String(p.ownerUid)))).map((u) => db.doc(`users/${u}`)));
  const who = new Map(users.filter((u) => u.exists && u.data()?.suspended !== true && !hearsOnlyFromFollowed(u.data() ?? {})).map((u) => [u.id, u.data()!]));
  const okRows = rows.filter(({ p }) => who.has(String(p.ownerUid)));
  const views = (p: FirebaseFirestore.DocumentData) => Number(p.viewCount) || 0;
  const fresh = okRows.filter(({ p }) => inMonth(p.createdAt, now)).sort((a, b) => views(b.p) - views(a.p)).slice(0, POOL_EXTRAS);
  const taken = new Set(fresh.map((x) => x.id));
  const old = fresh.length >= POOL_EXTRAS ? [] : okRows.filter((x) => !taken.has(x.id)).sort((a, b) => views(b.p) - views(a.p)).slice(0, POOL_EXTRAS);
  return [...fresh.map((x) => ({ ...x, fill: false })), ...old.map((x) => ({ ...x, fill: true }))].map(({ id, p, fill }) => {
    const u = who.get(String(p.ownerUid))!;
    const caption = String(p.title || p.caption || "").replace(/\s+/g, " ").trim();
    return {
      id, title: caption ? (caption.length > 80 ? `${caption.slice(0, 79)}…` : caption) : "A live highlight", badge: "LIVE HIGHLIGHT",
      href: `${SITE_URL}${clockitHref({ username: String(p.ownerUsername), start: id })}`, image: streamPoster(String(p.video.streamUid)),
      price: `${mins(Number(p.video.durationSec) || 0)} highlight`, by: String(u.displayName || `@${p.ownerUsername}`),
      why: fill ? `All-time favourite · ${n(views(p))} watched` : `${n(views(p))} watched this month`, tags: [], heat: views(p), ownerUid: String(p.ownerUid), ...(fill ? { fill: true } : {}),
    };
  });
}

// The pools, worked out once per month's run and kept on digestRuns/{month} (extras), so each batch of the run reads them in one go.
export async function digestExtras(db: Firestore, now = new Date(), runRef?: FirebaseFirestore.DocumentReference): Promise<Extras> {
  const kept = runRef ? (await runRef.get()).data()?.extras : undefined;
  if (kept && Array.isArray(kept.clockit) && Array.isArray(kept.cube) && Array.isArray(kept.drama) && Array.isArray(kept.highlights)) return { clockit: kept.clockit, cube: kept.cube, drama: kept.drama, highlights: kept.highlights, at: now.toISOString() };
  const [clockit, cube, drama, highlights] = await Promise.all([monthClockits(db, now).catch(() => []), monthCube(db, now).catch(() => []), monthDramas(db, now).catch(() => []), monthHighlights(db, now).catch(() => [])]);
  if (runRef) await runRef.set({ extras: { clockit, cube, drama, highlights, at: now.toISOString() } }, { merge: true }).catch(() => {});
  return { clockit, cube, drama, highlights, at: now.toISOString() };
}

// ---- the monthly send (called by the reminders cron) ----
// The 1st of the month at 5 PM Lagos time that starts the current month's digest, as a timestamp, its id ("2027-01"), the month
// before's id, and when the next one starts. Before 5 PM on the 1st it's still last month's.
const ym = (y: number, m: number) => { const d = new Date(Date.UTC(y, m, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
export function digestMonth(now = new Date()): { startsAt: number; id: string; prevId: string; nextStartsAt: number } {
  const lagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  let y = lagos.getUTCFullYear(), m = lagos.getUTCMonth();
  if (Date.UTC(y, m, 1, 17) - LAGOS_OFFSET_MS > now.getTime()) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  return { startsAt: Date.UTC(y, m, 1, 17) - LAGOS_OFFSET_MS, id: ym(y, m), prevId: ym(y, m - 1), nextStartsAt: Date.UTC(y, m + 1, 1, 17) - LAGOS_OFFSET_MS };
}

// One step of the run's place in the member list (users, by id), pure so it can be tested. from: where the run started (after the last
// member last month's run reached, when it stopped at the cap; null to start at the beginning). A run goes from there to the end, then
// (when it started part way) from the beginning back to `from`. ids: the batch just read, asked for `size`.
export type RunPlace = { from: string | null; cursor: string | null; wrapped: boolean; done: boolean };
export function nextPlace(p: Omit<RunPlace, "done">, ids: string[], size: number): RunPlace {
  const last = ids.length ? ids[ids.length - 1] : p.cursor;
  const end = ids.length < size || (p.wrapped && p.from !== null && last === p.from);
  if (!end) return { ...p, cursor: last, done: false };
  if (!p.wrapped && p.from) return { from: p.from, cursor: null, wrapped: true, done: false }; // round to the start
  return { ...p, cursor: last, done: true };
}

export async function sendMonthlyDigests(db: Firestore, now = new Date()): Promise<number> {
  if (!secret() || !(await digestOn(db))) return 0;
  const month = digestMonth(now);
  if (now.getTime() - month.startsAt > RUN_WINDOW_MS) return 0;
  const runRef = db.doc(`digestRuns/${month.id}`);
  const run = (await runRef.get()).data() ?? {};
  if (run.done) return 0;
  // Never claim more members than may still be emailed: this month's Cloudflare room (or today's Resend room without Cloudflare).
  const size = Math.min(perRun(), await bulkRoom(now));
  if (size <= 0) return 0;
  // A new month's run starts after the last member last month's reached, when that one stopped at the cap.
  const prev = run.startedAt ? undefined : (await db.doc(`digestRuns/${month.prevId}`).get()).data();
  // Each run claims the next batch (by member id) before sending, so two overlapping runs never email the same people.
  const claim = await db.runTransaction(async (t) => {
    const r = (await t.get(runRef)).data() ?? {};
    if (r.done) return null;
    const fresh = !r.startedAt;
    const at: Omit<RunPlace, "done"> = fresh
      ? { from: prev && !prev.done && prev.cursor ? String(prev.cursor) : null, cursor: null, wrapped: false }
      : { from: r.from ?? null, cursor: r.cursor ?? null, wrapped: r.wrapped === true };
    if (fresh) at.cursor = at.from;
    let q = db.collection("users").orderBy(FieldPath.documentId());
    if (at.cursor) q = q.startAfter(at.cursor);
    if (at.wrapped && at.from) q = q.endAt(at.from);
    const users = await t.get(q.limit(size));
    const ids = users.docs.map((d) => d.id);
    const next = nextPlace(at, ids, size);
    t.set(runRef, { ...next, startedAt: r.startedAt ?? now.toISOString(), updatedAt: now.toISOString() }, { merge: true });
    return { ids, at };
  });
  if (!claim?.ids.length) return 0;
  const batch = claim.ids;
  // Give the batch back (from member i on) so the next run, or next month's, starts there.
  const giveBack = (i: number, why: Record<string, unknown> = {}) =>
    runRef.set({ cursor: i > 0 ? batch[i - 1] : claim.at.cursor, wrapped: claim.at.wrapped, done: false, ...why }, { merge: true }).catch(() => {});

  const pool = await monthPool(db, now);
  if (!pool.length) { await giveBack(0); return 0; }
  const [market, courses, sponsors, extras] = await Promise.all([monthMarket(db, now).catch(() => []), monthCourses(db, now).catch(() => []), digestSponsors(db, now, pool).catch(() => undefined), digestExtras(db, now, runRef)]);
  const [prefs, auth] = await Promise.all([
    db.getAll(...batch.map((uid) => db.doc(`emailPrefs/${uid}`))),
    getAuth(getAdminApp()).getUsers(batch.map((uid) => ({ uid }))),
  ]);
  const optedOut = new Set(prefs.filter((p) => p.data()?.weeklyDigest === false).map((p) => p.id));
  const email = new Map(auth.users.filter((a) => a.email && a.emailVerified && !a.disabled).map((a) => [a.uid, a.email!]));
  let sent = 0;
  const sends = new Map<string, number>(); // "post:<boostId>" / "item:<boostId>" / "ad:<adId>" → emails sent carrying it
  for (let i = 0; i < batch.length; i++) {
    const uid = batch[i];
    const to = email.get(uid);
    if (!to || optedOut.has(uid)) continue;
    const d = await buildDigest(db, uid, pool, market, courses, sponsors, extras).catch(() => null);
    if (!d) continue;
    const r = await sendDigest(to, uid, d);
    if (r.ok) {
      sent++;
      for (const x of d.sponsored ?? []) sends.set(`${x.kind === "ad" ? "ad" : "boost"}:${x.id}`, (sends.get(`${x.kind === "ad" ? "ad" : "boost"}:${x.id}`) ?? 0) + 1);
      continue;
    }
    for (const x of d.sponsored ?? []) if (x.kind !== "ad" && sponsors) sponsors.left.set(x.id, (sponsors.left.get(x.id) ?? 0) + 1); // not sent: give it back
    if (r.outcome === "capped") { // the month's email is used up: stop here, and carry on from this member later
      await giveBack(i, { cappedAt: now.toISOString() });
      break;
    }
  }
  if (sent) await runRef.set({ sent: FieldValue.increment(sent) }, { merge: true }).catch(() => {});
  await countSends(db, sends, now);
  return sent;
}
