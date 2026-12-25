import { countDramaAd } from "./ad-earnings-server";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { setting } from "@/lib/config";
import { gemModel, realDeps, runAi, type NanaDeps, type SystemBlock } from "./nana-server";
import { memberTier } from "./nana-meter";
import {
  DRAMA_AD_SHARE, DRAMA_PAID_UNLOCKS_LIVE, DRAMA_REFERRER_SHARE, lagosDay, cleanPrices, cleanUnlocks, creatorCut, episodeAccess, partsOf, partPriceKobo, readTarget, recordAd, recordPaid,
  referrerCut, unlockQuote, withinReferrerWindow, seasonLocked, seasonFullyOpen, noUnlocks, SEASON_TASTER_EPISODES, type EpisodeAccess, type DramaUnlocks,
} from "./drama-unlock";
import { GUEST_UNLOCK_DAYS } from "./guest-viewers";
import { firstViewToday } from "./view-once-server";
import { earnInTx, spendInTx, walletDoc } from "./wallet-server";
import { HOLD_DAYS, type Earning } from "./referrals";
import {
  DRAMA_DOC_MAX, DRAMA_IMAGES_PER_DAY, DRAMA_SEASONS_MAX, DRAMA_LIMITS, DRAMA_SCRIPT_MAX, DRAMA_SYSTEM, DRAMA_VIDEO_MAX_SECONDS, clean, isSource, parseScript, cleanStory, cleanMusic, dramaPrompt, emptyStory, isAssist, isGenre, isLanguage, mergeStory,
  NANA_STORY_RULE, publishProblem, readDramaReply, scenePrompt, episodeCoverPrompt, standInStory, toCard,
  type DramaAssist, type DramaAuthor, type DramaCard, type DramaMusic, type DramaListCard, type DramaHistoryCard, type DramaSeason, type DramaSeries, type DramaStory, storyChars, storyBytes, isSeasonNo, withdrawnStory, WITHDRAWN_MESSAGE,
} from "./drama";
import { episodeListenSeconds, seriesListenSeconds } from "./drama-voice";
import { chartPlays, type DramaHomeCard } from "./drama-home";

// NotesDrama on the server (docs/NOTES_DRAMA.md; the rules are lib/drama.ts). Series live in `dramaSeries/{id}`, server only: pages read
// and write them through /api/drama. A draft is seen by its creator only; a published series by everyone.
//
// Nana: the creator's own connected AI account first, else #NotesApp's Pearl, paid from their Nana allowance and credit (runAi with the
// meter), as Nana's writing help is. Out of both: a clear message, and writing it yourself always works.
// Pictures: Cloudflare Workers AI (CLOUDFLARE_AI_TOKEN, our account), kept in R2 under drama/<series>/. DRAMA_IMAGES_PER_DAY a member a day.
// Voices and translations (ElevenLabs) come later; the series keeps its language so they can be added per scene.

export class DramaError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const COL = "dramaSeries";
const standInAllowed = () => !!setting("NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST");
const PER_MEMBER_DAILY = 40; // Nana story calls a day per member on our account, so a stuck page can't run up calls

export type DramaUser = { uid: string; name: string };
export async function memberName(db: Firestore, uid: string): Promise<string> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  return clean(u.displayName || u.name || u.username, 60) || "A NotesApp creator";
}

function read(id: string, d: Record<string, unknown> | undefined): DramaSeries | null {
  if (!d) return null;
  const story = cleanStory(d);
  return {
    ...story, id, ownerUid: String(d.ownerUid ?? ""), ownerName: String(d.ownerName ?? ""), idea: String(d.idea ?? ""),
    assist: isAssist(d.assist) ? d.assist : "full", status: d.status === "published" && !withdrawnStory(story.title) ? "published" : "draft", source: isSource(d.source) ? d.source : "idea",
    cover: typeof d.cover === "string" ? d.cover : undefined, ...(d.coverMine === true && typeof d.cover === "string" ? { coverMine: true } : {}), createdAt: String(d.createdAt ?? ""), updatedAt: String(d.updatedAt ?? ""),
    publishedAt: typeof d.publishedAt === "string" ? d.publishedAt : undefined, views: Number(d.views) || 0, prices: cleanPrices(d.prices),
    ...(d.nanaAssisted === true ? { nanaAssisted: true } : {}), ...(typeof d.nanaRuleAcceptedAt === "string" ? { nanaRuleAcceptedAt: d.nanaRuleAcceptedAt } : {}),
    ...(typeof d.seasonOf === "string" && /^[\w-]{1,64}$/.test(d.seasonOf) && isSeasonNo(d.season) ? { seasonOf: d.seasonOf, season: d.season } : {}),
  };
}
// The same reading for the creator profile and its analytics (lib/drama-profile-server.ts, lib/drama-analytics-server.ts).
export const readSeries = (id: string, d: Record<string, unknown> | undefined) => read(id, d);
async function mine(db: Firestore, uid: string, id: string, toDelete = false): Promise<DramaSeries> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That series wasn't found.");
  const s = read(id, (await db.collection(COL).doc(id).get()).data());
  if (!s || s.ownerUid !== uid) throw new DramaError(404, "That series wasn't found.");
  if (!toDelete && withdrawnStory(s.title)) throw new DramaError(403, WITHDRAWN_MESSAGE); // only deleting is left (lib/drama-withdrawn.ts)
  return s;
}

// A published series for anyone; a draft only for its creator.
export async function getSeries(db: Firestore, id: string, uid?: string | null): Promise<DramaSeries> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That series wasn't found.");
  const s = read(id, (await db.collection(COL).doc(id).get()).data());
  if (!s || withdrawnStory(s.title) || (s.status !== "published" && s.ownerUid !== uid)) throw new DramaError(404, "That series wasn't found.");
  return s;
}
export async function listMine(db: Firestore, uid: string): Promise<DramaCard[]> {
  const q = await db.collection(COL).where("ownerUid", "==", uid).limit(50).get();
  return q.docs.map((d) => read(d.id, d.data())!).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((s) => ({ ...toCard(s), status: s.status }));
}
export async function listPublished(db: Firestore, limit = 30): Promise<DramaCard[]> {
  const q = await db.collection(COL).where("status", "==", "published").orderBy("publishedAt", "desc").limit(limit).get();
  // A later season shows under its Season 1 (the player's season picker), not as a drama of its own.
  const roots = q.docs.map((d) => read(d.id, d.data())!).filter((s) => !s.seasonOf && s.status === "published");
  // Each drama with more than one season carries its seasons' covers, for the home page's seasons rows (Adams, 14 Dec 2026). Same creator
  // and published only, as the player's season picker (seasonsOf).
  const later = new Map<string, DramaSeries[]>();
  for (let i = 0; i < roots.length; i += 30) {
    const ids = roots.slice(i, i + 30).map((r) => r.id);
    if (!ids.length) continue;
    const s = await db.collection(COL).where("seasonOf", "in", ids).limit(ids.length * DRAMA_SEASONS_LIMIT).get();
    for (const d of s.docs) {
      const x = read(d.id, d.data());
      if (!x || x.status !== "published" || !x.seasonOf) continue;
      later.set(x.seasonOf, [...(later.get(x.seasonOf) ?? []), x]);
    }
  }
  return roots.map((r) => {
    const more = (later.get(r.id) ?? []).filter((x) => x.ownerUid === r.ownerUid).sort((a, b) => (a.season ?? 0) - (b.season ?? 0));
    if (!more.length) return toCard(r);
    const cover = (x: DramaSeries, n: number) => ({ id: x.id, season: n, ...(x.cover ? { cover: x.cover } : {}), episodes: x.episodes.length, listenSec: seriesListenSeconds(x) });
    return { ...toCard(r), seasons: [cover(r, 1), ...more.map((x) => cover(x, x.season ?? 2))] };
  });
}

// ── The author card (owner, 14 Dec 2026: "Clicking author's name on the notes drama should open a short profile and link to NotesApp
// profile as well as show author's avatar and badges while listing other series by the author") ──
// Only what the public profile at /u/<username> already shows: name, @username, picture and a short bio, and their published dramas
// (Season 1s; later seasons sit under them). The badges come from the same public lookup every name uses (components/PersonName.tsx).
// Nothing for a creator with no published drama unless it's the creator asking, so this is no way to look up members by id.
const DRAMA_AUTHOR_SERIES = 20;
// The same card by @username, for the NotesDrama tab on a profile (Adams, 14 Dec 2026: "even cube is missing" from a profile's tabs).
export async function dramaAuthorByUsername(db: Firestore, username: string, viewerUid?: string | null): Promise<DramaAuthor> {
  const u = username.trim().toLowerCase().replace(/^@/, "");
  if (!/^[a-z0-9._-]{1,40}$/.test(u)) throw new DramaError(404, "That creator wasn't found.");
  const uid = String((await db.doc(`usernames/${u}`).get()).data()?.uid ?? "");
  if (!uid) throw new DramaError(404, "That creator wasn't found.");
  return dramaAuthor(db, uid, viewerUid);
}
export async function dramaAuthor(db: Firestore, ownerUid: string, viewerUid?: string | null): Promise<DramaAuthor> {
  if (!/^[\w-]{1,128}$/.test(ownerUid)) throw new DramaError(404, "That creator wasn't found.");
  const [u, q] = await Promise.all([db.doc(`users/${ownerUid}`).get(), db.collection(COL).where("ownerUid", "==", ownerUid).limit(60).get()]);
  const all = q.docs.map((d) => read(d.id, d.data())).filter((s): s is DramaSeries => !!s && s.ownerUid === ownerUid);
  const series = all.filter((s) => s.status === "published" && !s.seasonOf)
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "")).slice(0, DRAMA_AUTHOR_SERIES).map(toCard);
  if (!series.length && viewerUid !== ownerUid) throw new DramaError(404, "That creator wasn't found.");
  const d = (u.data() ?? {}) as Record<string, unknown>;
  const shown = d.suspended !== true;
  const username = shown && typeof d.username === "string" && /^[a-z0-9_-]{2,30}$/i.test(d.username) ? d.username : null;
  const avatar = shown && typeof d.avatar === "string" && /^(https:\/\/|\/(?!\/))/.test(d.avatar) ? d.avatar : null;
  const name = clean(d.displayName || d.name || d.username, 60) || all[0]?.ownerName || "A NotesApp creator";
  return { uid: ownerUid, name, username, avatar, bio: shown ? clean(d.bio, 160) : "", series };
}

// ── Seasons (owner, 14 Dec 2026: "Make them in seasons… runaway has 7 seasons and beggars has 5 seasons") ──
// A series holds up to 12 episodes in one document, so a long drama is a show of seasons: Season 1 is a series like any other, and each
// later season is a series of the same creator's that points at it (seasonOf) with its number. Viewers see one drama with a season
// picker; the feed shows Season 1 only.
export async function seasonsOf(db: Firestore, s: DramaSeries, uid?: string | null): Promise<DramaSeason[]> {
  const rootId = s.seasonOf ?? s.id;
  const owner = !!uid && uid === s.ownerUid;
  const root = s.seasonOf ? read(rootId, (await db.collection(COL).doc(rootId).get()).data()) : s;
  const q = await db.collection(COL).where("seasonOf", "==", rootId).limit(DRAMA_SEASONS_LIMIT).get();
  const later = q.docs.map((d) => read(d.id, d.data())).filter((x): x is DramaSeries => !!x && x.seasonOf === rootId && x.ownerUid === s.ownerUid);
  if (!later.length) return [];
  const all = [...(root && root.ownerUid === s.ownerUid ? [root] : []), ...later].filter((x) => owner || x.status === "published");
  return all.map((x) => ({ id: x.id, season: x.seasonOf ? x.season ?? 1 : 1, title: x.title, episodes: x.episodes.length, status: x.status, listenSec: seriesListenSeconds(x) }))
    .sort((a, b) => a.season - b.season);
}
const DRAMA_SEASONS_LIMIT = 25;
// Makes a series Season n of another series of the creator's (`of`), or a drama of its own again (`of` empty).
export async function setSeason(db: Firestore, uid: string, id: string, rawOf: unknown, rawN: unknown, now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  const ref = db.collection(COL).doc(id);
  if (rawOf === null || rawOf === undefined || rawOf === "") {
    await ref.set({ seasonOf: FieldValue.delete(), season: FieldValue.delete(), updatedAt: now.toISOString() }, { merge: true });
    const { seasonOf: _o, season: _n, ...rest } = s;
    return rest;
  }
  const n = Number(rawN);
  if (!isSeasonNo(n)) throw new DramaError(400, `Pick a season number from 2 to ${DRAMA_SEASONS_MAX}. Season 1 is the series it belongs to.`);
  const of = String(rawOf);
  if (of === id) throw new DramaError(400, "A series can't be a season of itself.");
  const root = await mine(db, uid, of).catch(() => { throw new DramaError(404, "Pick Season 1 from your own series."); });
  if (root.seasonOf) throw new DramaError(400, `"${root.title}" is itself Season ${root.season} of another series. Pick its Season 1.`);
  const own = await db.collection(COL).where("seasonOf", "==", id).limit(1).get();
  if (!own.empty) throw new DramaError(400, "This series already has later seasons of its own, so it stays Season 1.");
  const sibs = await db.collection(COL).where("seasonOf", "==", of).limit(DRAMA_SEASONS_LIMIT).get();
  const taken = sibs.docs.find((d) => d.id !== id && Number(d.data().season) === n);
  if (taken) throw new DramaError(400, `"${String(taken.data().title ?? "Another series")}" is already Season ${n}. Pick another number.`);
  if (sibs.docs.filter((d) => d.id !== id).length >= DRAMA_SEASONS_MAX - 1) throw new DramaError(400, `A drama can have up to ${DRAMA_SEASONS_MAX} seasons.`);
  await ref.set({ seasonOf: of, season: n, updatedAt: now.toISOString() }, { merge: true });
  return { ...s, seasonOf: of, season: n };
}
// visitor (lib/guest-viewers-server.ts viewVisitor): counted once a day for them (Adams, 18 Dec 2026: signed-out visitors' views count,
// so a reload or a second tab mustn't count again). Without it every call counts.
export async function countView(db: Firestore, id: string, now = new Date(), visitor?: string): Promise<void> {
  if (!/^[\w-]{1,64}$/.test(id)) return;
  if (visitor && !(await firstViewToday(db, "drama", id, visitor, now))) return;
  await db.collection(COL).doc(id).update({ views: FieldValue.increment(1) }).catch(() => undefined);
  await bumpStats(db, id, now, { opens: 1 }).catch(() => undefined);
}

// ── What creators see (owner, 3 Dec 2026: "both needs a comprehensive analytics") ──
// dramaStats/{seriesId} (server only) keeps running counts, by day (Lagos) and by episode, updated as things happen:
//   opens       the series opened (its page)                    plays      an episode started (guests too, not unique)
//   viewers     signed-in viewers who started an episode, once each (dramaProgress keeps who saw what)
//   completes   signed-in viewers who reached an episode's end, once each
//   adViews     unlock ads finished                             adUnlocks  episodes opened by ads
//   paidEpisodes / paidParts  paid unlocks                      earnedKobo the creator's share of paid unlocks (credit + Bonus Credits)
//   people      unique signed-in viewers of the series          buyers     unique viewers who paid to unlock
// By episode ("eps.<n>"): plays, viewers, completes, adViews, adUnlocks, paid (episodes opened by paying, a part counting each of its).
// saves: viewers who have the series on My list now (up when one adds it, down when one takes it off).
export type DramaStatKey = "opens" | "plays" | "viewers" | "completes" | "adViews" | "adUnlocks" | "paidEpisodes" | "paidParts" | "earnedKobo" | "buyers" | "people" | "saves";
type Bump = Partial<Record<DramaStatKey, number>>;
const statsRef = (db: Firestore, id: string) => db.doc(`dramaStats/${id}`);
function statsPatch(now: Date, totals: Bump, eps: Record<number, Partial<Record<"plays" | "viewers" | "completes" | "adViews" | "adUnlocks" | "paid", number>>> = {}) {
  const day = lagosDay(now);
  const inc = (o: Record<string, number | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v).map(([k, v]) => [k, FieldValue.increment(v!)]));
  return {
    ...inc(totals), days: { [day]: inc(totals) },
    ...(Object.keys(eps).length ? { eps: Object.fromEntries(Object.entries(eps).map(([e, o]) => [e, inc(o)])) } : {}),
    updatedAt: now.toISOString(),
  };
}
function bumpStats(db: Firestore, id: string, now: Date, totals: Bump, eps?: Parameters<typeof statsPatch>[2]) {
  return statsRef(db, id).set(statsPatch(now, totals, eps), { merge: true });
}

// What a signed-in viewer has watched of a series: dramaProgress/{uid}_{seriesId} (server only).
export type DramaProgress = { seen: number[]; done: number[]; last: number | null };
const progressRef = (db: Firestore, uid: string, id: string) => db.collection("dramaProgress").doc(`${uid}_${id}`);
const intList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x >= 0) : []);
const readProgress = (d: Record<string, unknown> | undefined): DramaProgress => ({ seen: intList(d?.seen), done: intList(d?.done), last: Number.isInteger(d?.last) ? Number(d!.last) : null });

// An episode started (done false) or reached its end (done true). Only an open episode counts. A guest (uid null) adds to plays only;
// `guest` is their unlock key (lib/guest-viewers-server.ts guestUnlockKeyOf), so episodes they opened with ads count too.
// The creator watching their own series doesn't count.
export async function recordProgress(db: Firestore, uid: string | null, id: string, ep: unknown, done: unknown, now = new Date(), guest: string | null = null): Promise<DramaProgress | null> {
  const s = await getSeries(db, id, uid);
  const e = Number(ep);
  if (!Number.isInteger(e) || !s.episodes[e]) throw new DramaError(404, "That episode wasn't found.");
  if (s.status !== "published" || s.ownerUid === uid) return uid ? readProgress((await progressRef(db, uid, id).get()).data()) : null;
  const finished = done === true;
  if (!uid) {
    if (episodeAccess(s.episodes.length, e, await unlocksOf(db, guest, id), now).state !== "open") throw new DramaError(403, "That episode is locked.");
    if (!finished) await bumpStats(db, id, now, { plays: 1 }, { [e]: { plays: 1 } });
    return null;
  }
  const u = cleanUnlocks((await unlockRef(db, uid, id).get()).data());
  if (episodeAccess(s.episodes.length, e, u, now).state !== "open") throw new DramaError(403, "That episode is locked.");
  const ref = progressRef(db, uid, id);
  return db.runTransaction(async (t) => {
    const p = readProgress((await t.get(ref)).data());
    const firstSeen = !p.seen.includes(e);
    const firstDone = finished && !p.done.includes(e);
    const next: DramaProgress = { seen: firstSeen ? [...p.seen, e].sort((a, b) => a - b) : p.seen, done: firstDone ? [...p.done, e].sort((a, b) => a - b) : p.done, last: e };
    t.set(ref, { ...next, uid, seriesId: id, updatedAt: now.toISOString() });
    const totals: Bump = { ...(finished ? {} : { plays: 1 }), ...(firstSeen ? { viewers: 1 } : {}), ...(firstDone ? { completes: 1 } : {}) };
    const epStats = { ...(finished ? {} : { plays: 1 }), ...(firstSeen ? { viewers: 1 } : {}), ...(firstDone ? { completes: 1 } : {}) };
    // people: the series' unique viewers (someone's first episode of it).
    if (firstSeen && !p.seen.length) totals.people = 1;
    if (Object.keys(epStats).length) t.set(statsRef(db, id), statsPatch(now, totals, { [e]: epStats }), { merge: true });
    return next;
  });
}

export type CreateInput = { idea?: unknown; genre?: unknown; language?: unknown; assist?: unknown; episodes?: unknown; source?: unknown; script?: unknown; title?: unknown; agree?: unknown };
// Three ways in (owner, 2 Dec 2026: "while Nana can help, users can drop finished stories or even finished short video series"):
//   idea:  Nana develops it at the chosen level (or not at all, with assist "none");
//   story: the creator's finished story, laid out as written (parseScript); then Nana fills the gaps or polishes it only if asked;
//   video: finished episodes, uploaded one by one in the editor (videoStart / videoDone); Nana isn't needed.
export async function createSeries(db: Firestore, user: DramaUser, input: CreateInput, deps: NanaDeps = realDeps()): Promise<{ series: DramaSeries; notice?: string }> {
  const source = isSource(input.source) ? input.source : "idea";
  // A whole story pasted as an idea used to be cut to the idea's length and lost (owner, 14 Dec 2026). Never cut it: say where it goes.
  if (source === "idea" && typeof input.idea === "string" && input.idea.trim().length > DRAMA_LIMITS.idea)
    throw new DramaError(413, `An idea can be up to ${DRAMA_LIMITS.idea.toLocaleString("en")} characters. For a whole episode or story, use "My finished story" so every word is kept.`);
  const idea = clean(input.idea, DRAMA_LIMITS.idea);
  const script = typeof input.script === "string" ? input.script.slice(0, DRAMA_SCRIPT_MAX + 1) : "";
  let assist: DramaAssist = isAssist(input.assist) ? input.assist : source === "idea" ? "full" : "none";
  if (source === "idea" && !idea && assist !== "none") throw new DramaError(400, "Tell Nana your idea first, even one line: who, where, and what goes wrong.");
  if (source === "story" && script.trim().length < 40) throw new DramaError(400, "Paste your story or script first.");
  if (script.length > DRAMA_SCRIPT_MAX) throw new DramaError(400, `That story is too long to paste in one go (up to ${DRAMA_SCRIPT_MAX.toLocaleString("en-GB")} characters). Paste the first episodes, then add the rest in the editor.`);
  if (source === "story" && (assist === "full" || assist === "outline")) assist = "fill"; // a finished story is never rewritten from scratch
  if (source === "video") assist = "none";
  if (assist !== "none" && input.agree !== true) throw new DramaError(400, `Agree to the NotesDrama story rule first: ${NANA_STORY_RULE}`);
  const recent = await db.collection(COL).where("ownerUid", "==", user.uid).limit(60).get();
  if (recent.size >= 50) throw new DramaError(429, "You have 50 series. Delete a draft you don't need to start another.");
  const now = deps.now().toISOString();
  const ref = db.collection(COL).doc();
  const want = Math.min(DRAMA_LIMITS.episodes, Math.max(1, Math.round(Number(input.episodes) || 5)));
  let story = emptyStory(isGenre(input.genre) ? input.genre : "family", isLanguage(input.language) ? input.language : "en");
  const title = clean(input.title, DRAMA_LIMITS.title);
  if (title) story.title = title;
  if (source === "story") {
    story = parseScript(script, story);
    // Owner, 14 Dec 2026: a pasted episode "only took 4 scenes and trashed the rest". Nothing the creator wrote is ever cut quietly:
    // if the laid-out story holds noticeably less than they pasted, say so instead of saving part of it.
    const kept = storyChars(story), given = script.replace(/\s+/g, "").length;
    if (given > 0 && kept < given * 0.9) throw new DramaError(413, "That story is longer than one series can hold laid out. Start each episode with a line like \"Episode 2: Title\" (up to 12 episodes, about 150 panels each), or paste the first episodes and add the rest later.");
  }
  if (storyBytes(story) > DRAMA_DOC_MAX) throw new DramaError(413, "That's more than one series can hold. Paste the first episodes now and start a second series (Part 2) for the rest.");
  if (source === "video") story.episodes = Array.from({ length: want }, (_, i) => ({ title: `Episode ${i + 1}`, hook: "", scenes: [] }));
  const series: DramaSeries = {
    ...story, id: ref.id, ownerUid: user.uid, ownerName: user.name, idea: source === "story" ? clean(script, DRAMA_LIMITS.idea) : idea, assist, source, status: "draft", createdAt: now, updatedAt: now, views: 0,
    ...(assist !== "none" ? { nanaRuleAcceptedAt: now } : {}),
  };
  const { id: _id, ...doc } = series;
  if (withdrawnStory(title)) throw new DramaError(400, "This story can't be on NotesDrama.");
  await ref.set(doc);
  if (assist === "none") return { series };
  // A pasted story is saved as written first, so a busy Nana never loses it.
  if (source === "story") return develop(db, user.uid, ref.id, assist, deps, undefined, true).catch((e) => ({ series, notice: `Your story is saved as you wrote it. Nana couldn't help just now: ${e instanceof Error ? e.message : "try again from the editor"}` }));
  return develop(db, user.uid, ref.id, assist, deps, want, true);
}

export async function saveSeries(db: Firestore, uid: string, id: string, raw: unknown, now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const story = cleanStory(r, s);
  // Pictures and videos come only from the server: a scene or episode may keep (or move with) one the series already had, never an
  // address or video id the page made up. Moving panels about keeps their pictures; a picture or video dropped here is gone from the
  // series (removeMedia also deletes the file).
  const had = mediaOf(s);
  story.episodes.forEach((e) => {
    if (e.video && !had.videos.has(e.video)) delete e.video;
    if (e.cover && !had.images.has(e.cover)) { delete e.cover; delete e.coverPrompt; }
    if (!e.cover || !had.mine.has(e.cover)) delete e.coverMine; else e.coverMine = true;
    e.scenes.forEach((sc) => {
      if (sc.image && !had.images.has(sc.image)) delete sc.image;
      if (!sc.image || !had.mine.has(sc.image)) delete sc.imageMine; else sc.imageMine = true;
      if (sc.video && !had.videos.has(sc.video)) delete sc.video;
    });
  });
  story.music = await resolveMusic(db, story.music, s.music);
  if (!story.music) delete story.music;
  if (storyBytes(story) > DRAMA_DOC_MAX) throw new DramaError(413, "That's more than one series can hold. Move the later episodes into a second series (Part 2).");
  const assist = isAssist(r.assist) ? r.assist : s.assist;
  const prices = r.prices !== undefined ? cleanPrices(r.prices) : s.prices ?? cleanPrices(null);
  const updatedAt = now.toISOString();
  const cover = coverFor(story, s);
  const coverMine = !!(s.coverMine && cover === s.cover);
  await db.collection(COL).doc(id).set({ ...story, music: story.music ?? FieldValue.delete(), tags: story.tags ?? FieldValue.delete(), assist, prices, updatedAt, cover: cover ?? FieldValue.delete(), coverMine: coverMine || FieldValue.delete() }, { merge: true });
  return { ...s, ...story, music: story.music, tags: story.tags, assist, prices, updatedAt, cover, coverMine: coverMine || undefined };
}
// The creator's background music, checked against NotesApp Sounds: a song offered for NotesDrama (house instrumentals, or an artist
// song its artist opted in), with its title, artist and file filled in from the song and the part kept inside it. A song that is no
// longer offered stays only if the series already had it (an artist turning it off doesn't silence series that use it).
export async function resolveMusic(db: Firestore, m: DramaMusic | null | undefined, had?: DramaMusic | null): Promise<DramaMusic | null> {
  if (!m) return null;
  const { findSong } = await import("./sounds-server");
  const { r2PublicUrl } = await import("./r2");
  const song = await findSong(db, m.song, { publicUrl: r2PublicUrl });
  if (!song || (!song.drama && had?.song !== m.song)) return null;
  return cleanMusic({ song: song.id, from: m.from, to: m.to, title: song.title, artist: song.artist, by: song.ownerUsername, src: song.src, length: song.durationSec });
}
const firstPicture = (s: DramaStory) => s.episodes.flatMap((e) => e.scenes).find((sc) => sc.image)?.image;
// Every picture and video a series holds, and which pictures the creator uploaded.
function mediaOf(s: DramaStory & { cover?: string }): { images: Set<string>; mine: Set<string>; videos: Set<string> } {
  const images = new Set<string>(), mine = new Set<string>(), videos = new Set<string>();
  for (const e of s.episodes) {
    if (e.video) videos.add(e.video);
    if (e.cover) { images.add(e.cover); if (e.coverMine) mine.add(e.cover); }
    for (const sc of e.scenes) {
      if (sc.image) { images.add(sc.image); if (sc.imageMine) mine.add(sc.image); }
      if (sc.video) videos.add(sc.video);
    }
  }
  return { images, mine, videos };
}
// The cover: the creator's own upload while they keep it; else the old cover if it's still one of the series' pictures or episode
// videos; else the first picture, else the first episode video's frame.
function coverFor(story: DramaStory, old: DramaSeries): string | undefined {
  if (old.coverMine && old.cover) return old.cover;
  const now = mediaOf(story);
  const posters = new Map([...now.videos].map((v) => [streamPosterUrl(v), v]));
  if (old.cover && (now.images.has(old.cover) || posters.has(old.cover))) return old.cover;
  const firstVideo = story.episodes.find((e) => e.video)?.video;
  return firstPicture(story) ?? (firstVideo ? streamPosterUrl(firstVideo) : undefined);
}
const streamPosterUrl = (uid: string) => `https://videodelivery.net/${encodeURIComponent(uid)}/thumbnails/thumbnail.jpg?time=1s&height=640`; // lib/media-rules.ts streamPoster

// Nana develops the series at the chosen level and the result is saved. `episodes`: how many to aim for (the draft's count, else 5).
// `agreed`: the creator ticked the NotesDrama story rule (NANA_STORY_RULE) with this request; needed once per series.
export async function develop(db: Firestore, uid: string, id: string, level: unknown, deps: NanaDeps = realDeps(), episodes?: number, agreed = false): Promise<{ series: DramaSeries; notice?: string }> {
  if (!isAssist(level) || level === "none") throw new DramaError(400, "Pick how Nana should help.");
  const s = await mine(db, uid, id);
  if (!s.nanaRuleAcceptedAt && !agreed) throw new DramaError(428, `Agree to the NotesDrama story rule first: ${NANA_STORY_RULE}`);
  const want = episodes ?? (s.episodes.length || 5);
  if (level === "polish" && !s.episodes.some((e) => e.scenes.some((sc) => sc.lines.length))) throw new DramaError(400, "There are no lines to polish yet. Ask Nana to fill the gaps, or write a scene first.");
  const now = deps.now();
  let story: DramaStory | null = null, notice: string | undefined;
  const system: SystemBlock[] = [{ type: "text", text: DRAMA_SYSTEM, cache_control: { type: "ephemeral" } }];
  const ran = await runAi(db, deps, now, uid, {
    system, messages: [{ role: "user", content: dramaPrompt(level, s.idea, s, want) }], maxTokens: 8000, model: gemModel("pearl"), effort: "low",
  }, PER_MEMBER_DAILY, { uid, tier: await memberTier(db, uid), gem: "pearl", effort: "low" });
  notice = ran.notice;
  if (ran.completion) {
    story = ran.completion.refused ? null : readDramaReply(ran.completion.text, s);
    if (!story) throw new DramaError(422, ran.completion.refused ? "Nana won't write that one. Try the idea another way." : "Nana's draft didn't come through properly. Please try again.");
  } else if (standInAllowed()) {
    story = standInStory(s.idea, s, want);
  } else {
    throw new DramaError(notice ? 402 : 503, notice ? `${notice} You can keep writing the series yourself.` : "Nana isn't available right now. You can keep writing the series yourself.");
  }
  const merged = mergeStory(level, s, story);
  const saved = await saveSeries(db, uid, id, { ...merged, assist: level }, now);
  const mark = { nanaAssisted: true, nanaRuleAcceptedAt: s.nanaRuleAcceptedAt ?? now.toISOString() };
  await db.collection(COL).doc(id).set(mark, { merge: true });
  return { series: { ...saved, ...mark }, ...(notice ? { notice } : {}) };
}

// ── Scene pictures (Cloudflare Workers AI) ──
export type DrawDeps = { fetch: typeof fetch; store: (key: string, bytes: Buffer, type: string) => Promise<string>; now: () => Date };
const DEFAULT_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export function dramaImageConfig(): { token: string; account: string; model: string } | null {
  const token = (setting("CLOUDFLARE_AI_TOKEN") || "").trim();
  const account = (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
  const model = (setting("DRAMA_IMAGE_MODEL") || "").trim() || DEFAULT_IMAGE_MODEL;
  if (!token || !account || !/^@?[\w.-]+(\/[\w.-]+)*$/.test(model) || model.split("/").some((seg) => /^\.+$/.test(seg))) return null;
  return { token, account, model };
}
const r2Ready = () => !!(setting("R2_ACCOUNT_ID") && setting("R2_ACCESS_KEY_ID") && setting("R2_SECRET_ACCESS_KEY") && setting("NEXT_PUBLIC_R2_PUBLIC_URL"));
export const realDrawDeps = (): DrawDeps => ({
  fetch: (url, init) => fetch(url, init),
  now: () => new Date(),
  store: async (key, bytes, type) => {
    if (!r2Ready()) throw new DramaError(503, "Pictures can't be kept here: the media storage isn't set up.");
    const { getR2Client, R2_BUCKET, r2PublicUrl } = await import("./r2");
    await getR2Client().send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: bytes, ContentType: type, CacheControl: "public, max-age=31536000, immutable" }));
    return r2PublicUrl(key);
  },
});
const dayOf = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10); // Lagos day

// Nana draws one picture (Cloudflare Workers AI) and keeps it in R2 under drama/<series>/: shared by a scene's picture and an episode's
// cover. Counts against the writer's pictures for the day, whichever it is.
async function drawPicture(db: Firestore, uid: string, id: string, prompt: string, name: string, deps: DrawDeps): Promise<{ url: string; now: Date; done: () => Promise<number> }> {
  const config = dramaImageConfig();
  if (!config) throw new DramaError(503, "Scene pictures aren't switched on yet. Your story is saved; pictures can be added later.");
  const now = deps.now();
  const countRef = db.collection("dramaImageCounts").doc(`${uid}_${dayOf(now)}`);
  const used = Number((await countRef.get()).data()?.count) || 0;
  if (used >= DRAMA_IMAGES_PER_DAY) throw new DramaError(429, `You've drawn ${DRAMA_IMAGES_PER_DAY} pictures today. You can draw more tomorrow.`);
  const res = await deps.fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.account)}/ai/run/${config.model}`, {
    method: "POST", headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt, steps: 6 }), signal: AbortSignal.timeout(90_000),
  }).catch(() => null);
  if (!res) throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
  let bytes: Buffer | null = null, type = "image/jpeg";
  if (res.ok && /^image\//.test(res.headers.get("content-type") ?? "")) {
    type = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0];
    bytes = Buffer.from(await res.arrayBuffer());
  } else {
    const j = (await res.json().catch(() => ({}))) as { result?: { image?: unknown }; success?: boolean; errors?: { message?: unknown }[] };
    const msg = String(j.errors?.[0]?.message ?? "");
    if (!res.ok || j.success === false) {
      console.error(`[drama] Cloudflare answered ${res.status}`, msg.slice(0, 200));
      if (res.status === 429 || /neuron|daily free alloc|quota|rate limit|capacity/i.test(msg)) throw new DramaError(429, "Nana has drawn all the pictures she can for today. Please try again tomorrow.");
      if (/nsfw|safety|policy|not allowed|blocked/i.test(msg)) throw new DramaError(422, "Nana couldn't draw that. Try describing it another way.");
      throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
    }
    if (typeof j.result?.image === "string" && j.result.image.length > 100) bytes = Buffer.from(j.result.image, "base64");
  }
  if (!bytes) throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
  if (bytes[0] === 0x89) type = "image/png"; else if (bytes[0] === 0xff) type = "image/jpeg"; else if (bytes.slice(8, 12).toString() === "WEBP") type = "image/webp";
  const url = await deps.store(`drama/${id}/${name}-${now.getTime()}.${type.split("/")[1].replace("jpeg", "jpg")}`, bytes, type);
  const done = async () => {
    await countRef.set({ uid, count: FieldValue.increment(1), lastAt: now.toISOString() }, { merge: true });
    return Math.max(0, DRAMA_IMAGES_PER_DAY - used - 1);
  };
  return { url, now, done };
}

export async function drawScene(db: Firestore, uid: string, id: string, ep: unknown, sc: unknown, deps: DrawDeps = realDrawDeps()): Promise<{ series: DramaSeries; left: number }> {
  const s = await mine(db, uid, id);
  const e = Number(ep), n = Number(sc);
  const scene = Number.isInteger(e) && Number.isInteger(n) ? s.episodes[e]?.scenes[n] : undefined;
  if (!scene) throw new DramaError(404, "That scene wasn't found. Save your changes and try again.");
  if (!scene.setting && !scene.action) throw new DramaError(400, "Say where the scene happens and what we see, so Nana knows what to draw.");
  const prompt = scenePrompt(s, scene);
  const { url, now, done } = await drawPicture(db, uid, id, prompt, `${e}-${n}`, deps);
  const episodes = s.episodes.map((x, i) => (i !== e ? x : { ...x, scenes: x.scenes.map((y, j) => {
    if (j !== n) return y;
    const { imageMine: _m, ...rest } = y;
    return { ...rest, image: url, imagePrompt: prompt };
  }) }));
  const updatedAt = now.toISOString();
  const cover = s.cover && !(s.cover === scene.image && !s.coverMine) ? s.cover : url;
  await db.collection(COL).doc(id).set({ episodes, cover, updatedAt }, { merge: true });
  const left = await done();
  return { series: { ...s, episodes, cover, updatedAt }, left };
}

// An episode's cover, drawn by Nana from the episode (Adams, 15 Dec 2026: "Episodes do not have anywhere to generate or upload image
// for episode cover"). Replaces the episode's cover; the picture it replaced is deleted unless something else still shows it.
export async function drawEpisodeCover(db: Firestore, uid: string, id: string, ep: unknown, deps: DrawDeps = realDrawDeps(), media: MediaDeps = realMediaDeps()): Promise<{ series: DramaSeries; left: number }> {
  const s = await mine(db, uid, id);
  const e = Number(ep);
  const episode = Number.isInteger(e) ? s.episodes[e] : undefined;
  if (!episode) throw new DramaError(404, "That episode wasn't found. Save your changes and try again.");
  if (!episode.title && !episode.hook && !episode.scenes.some((sc) => sc.setting || sc.action)) throw new DramaError(400, "Give the episode a title or a scene first, so Nana knows what to draw.");
  const prompt = episodeCoverPrompt(s, episode);
  const { url, now, done } = await drawPicture(db, uid, id, prompt, `ep${e}-cover`, deps);
  const old = episode.cover;
  const episodes = s.episodes.map((x, i) => (i !== e ? x : (({ coverMine: _m, ...rest }) => ({ ...rest, cover: url, coverPrompt: prompt }))(x)));
  const updatedAt = now.toISOString();
  await db.collection(COL).doc(id).set({ episodes, updatedAt }, { merge: true });
  const left = await done();
  const next = { ...s, episodes, updatedAt };
  if (old && old !== url && !stillUsed(next, old)) { const k = ownKey(id, old, media); if (k) await media.remove(k).catch(() => undefined); }
  return { series: next, left };
}

export async function setPublished(db: Firestore, uid: string, id: string, publish: boolean, now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  if (publish) {
    const problem = publishProblem(s);
    if (problem) throw new DramaError(400, problem);
  }
  const patch = publish ? { status: "published", publishedAt: s.publishedAt ?? now.toISOString() } : { status: "draft" };
  await db.collection(COL).doc(id).set({ ...patch, updatedAt: now.toISOString() }, { merge: true });
  return { ...s, ...(patch as Partial<DramaSeries>) };
}
export async function deleteSeries(db: Firestore, uid: string, id: string, deps: MediaDeps = realMediaDeps()): Promise<void> {
  const s = await mine(db, uid, id, true);
  await db.collection(COL).doc(id).delete();
  // Its later seasons become dramas of their own again (they're never deleted with it).
  const later = await db.collection(COL).where("seasonOf", "==", id).limit(DRAMA_SEASONS_LIMIT).get();
  await Promise.all(later.docs.map((d) => d.ref.set({ seasonOf: FieldValue.delete(), season: FieldValue.delete() }, { merge: true })));
  // Its pictures and videos go too (best effort: a file that can't be deleted now is only storage, never shown again).
  const m = mediaOf(s);
  const keys = [...m.images, ...(s.coverMine && s.cover ? [s.cover] : [])].map((u) => ownKey(id, u, deps)).filter((k): k is string => !!k);
  await Promise.all([...new Set(keys)].map((k) => deps.remove(k).catch(() => undefined)));
  await Promise.all([...m.videos].map((v) => deps.removeVideo(v).catch(() => undefined)));
}

// ── The creator's own pictures and videos (owner, 14 Dec 2026: "Preview cover image should allow writer to upload, even scenes should
// have that option too. One should be able to delete uploaded image or video.") ──
// A picture: the page asks for a one-time upload address for the cover or one scene, puts the file straight into R2 under
// drama/<series>/, then says it's done; only then does the series point at it (imageDone checks the file is there). A scene video
// goes to Cloudflare Stream the same way as an episode's (videoStart with a scene). removeMedia takes any of them off and deletes the file.
export type MediaTarget = { kind: "cover" } | { kind: "image"; episode: number; scene: number } | { kind: "scene-video"; episode: number; scene: number } | { kind: "episode-video"; episode: number } | { kind: "episode-cover"; episode: number };
export type MediaDeps = {
  presign: (key: string, type: string, size: number) => Promise<string>;
  exists: (key: string) => Promise<{ size: number; type: string } | null>;
  remove: (key: string) => Promise<void>;
  removeVideo: (uid: string) => Promise<void>;
  publicUrl: (key: string) => string;
};
export const realMediaDeps = (): MediaDeps => ({
  presign: async (key, type, size) => {
    if (!r2Ready()) throw new DramaError(503, "Pictures can't be uploaded here: the media storage isn't set up.");
    const { getR2Client, R2_BUCKET } = await import("./r2");
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    return getSignedUrl(getR2Client(), new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: type, ContentLength: size }), { expiresIn: 300 });
  },
  exists: async (key) => {
    const { getR2Client, R2_BUCKET } = await import("./r2");
    const { HeadObjectCommand } = await import("@aws-sdk/client-s3");
    const h = await getR2Client().send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => null);
    return h ? { size: Number(h.ContentLength) || 0, type: String(h.ContentType ?? "") } : null;
  },
  remove: async (key) => { const { deleteMediaObject } = await import("./r2"); await deleteMediaObject(key); },
  removeVideo: async (uid) => { const { deleteVideo, streamConfigured } = await import("./stream"); if (streamConfigured()) await deleteVideo(uid); },
  publicUrl: (key) => { const base = (setting("NEXT_PUBLIC_R2_PUBLIC_URL") || "").replace(/\/$/, ""); return `${base}/${key}`; },
});
export const DRAMA_IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif" };
export const DRAMA_IMAGE_MAX = 10 * 1024 * 1024;
// The R2 key of one of this series' own pictures, from its address; null for anything else (never delete what isn't ours).
function ownKey(id: string, url: string, deps: MediaDeps): string | null {
  const prefix = deps.publicUrl(`drama/${id}/`);
  if (!url.startsWith(prefix)) return null;
  const rest = url.slice(prefix.length);
  return /^[\w.-]{1,120}$/.test(rest) ? `drama/${id}/${rest}` : null;
}
export function readMediaTarget(raw: unknown): MediaTarget | null {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const e = Number(o.episode), n = Number(o.scene);
  const ok = (x: number) => Number.isInteger(x) && x >= 0 && x < 1000;
  if (o.kind === "cover") return { kind: "cover" };
  if ((o.kind === "image" || o.kind === "scene-video") && ok(e) && ok(n)) return { kind: o.kind, episode: e, scene: n };
  if ((o.kind === "episode-video" || o.kind === "episode-cover") && ok(e)) return { kind: o.kind, episode: e };
  return null;
}
const sceneAt = (s: DramaSeries, t: { episode: number; scene: number }) => s.episodes[t.episode]?.scenes[t.scene];

export async function imageStart(db: Firestore, uid: string, id: string, rawTarget: unknown, input: { type?: unknown; size?: unknown }, deps: MediaDeps = realMediaDeps(), now = new Date()): Promise<{ uploadId: string; uploadUrl: string }> {
  const s = await mine(db, uid, id);
  const target = readMediaTarget(rawTarget);
  if (!target || (target.kind !== "cover" && target.kind !== "image" && target.kind !== "episode-cover")) throw new DramaError(400, "Say where the picture goes: the cover, an episode or a scene.");
  if (target.kind === "image" && !sceneAt(s, target)) throw new DramaError(404, "That scene wasn't found. Save your changes and try again.");
  if (target.kind === "episode-cover" && !s.episodes[target.episode]) throw new DramaError(404, "That episode wasn't found. Save your changes and try again.");
  const type = String(input.type ?? ""), size = Number(input.size);
  const ext = DRAMA_IMAGE_TYPES[type];
  if (!ext) throw new DramaError(400, "Use a JPEG, PNG, WebP, AVIF or GIF picture.");
  if (!Number.isInteger(size) || size <= 0) throw new DramaError(400, "That file looks empty.");
  if (size > DRAMA_IMAGE_MAX) throw new DramaError(413, `Pictures can be up to ${DRAMA_IMAGE_MAX / 1048576} MB.`);
  const key = `drama/${id}/up-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const uploadUrl = await deps.presign(key, type, size);
  const ref = db.collection("dramaUploads").doc();
  await ref.set({ uid, seriesId: id, kind: "image", key, target, size, type, createdAt: now.toISOString(), expireAt: new Date(now.getTime() + 2 * 86_400_000) });
  return { uploadId: ref.id, uploadUrl };
}
export async function imageDone(db: Firestore, uid: string, uploadId: unknown, deps: MediaDeps = realMediaDeps(), now = new Date()): Promise<DramaSeries> {
  if (typeof uploadId !== "string" || !/^[\w-]{1,64}$/.test(uploadId)) throw new DramaError(404, "That upload wasn't found.");
  const upRef = db.collection("dramaUploads").doc(uploadId);
  const up = (await upRef.get()).data();
  if (!up || up.uid !== uid || up.kind !== "image") throw new DramaError(404, "That upload wasn't found.");
  const s = await mine(db, uid, String(up.seriesId));
  const key = String(up.key);
  const target = readMediaTarget(up.target);
  if (!target || !key.startsWith(`drama/${s.id}/`)) throw new DramaError(404, "That upload wasn't found.");
  const there = await deps.exists(key);
  if (!there || there.size <= 0 || there.size > DRAMA_IMAGE_MAX) throw new DramaError(400, "The picture didn't arrive. Check your connection and try again.");
  const url = deps.publicUrl(key);
  const updatedAt = now.toISOString();
  let patch: Partial<DramaSeries>, old: string | undefined;
  if (target.kind === "cover") {
    old = s.coverMine ? s.cover : undefined;
    patch = { cover: url, coverMine: true };
  } else if (target.kind === "image") {
    const sc = sceneAt(s, target);
    if (!sc) { await deps.remove(key); throw new DramaError(404, "That scene wasn't found. Save your changes and try again."); }
    old = sc.image;
    const episodes = s.episodes.map((e, i) => (i !== target.episode ? e : { ...e, scenes: e.scenes.map((x, j) => {
      if (j !== target.scene) return x;
      const { imagePrompt: _p, ...rest } = x;
      return { ...rest, image: url, imageMine: true };
    }) }));
    const cover = s.cover && s.cover === old && !s.coverMine ? url : s.cover ?? url;
    patch = { episodes, cover };
  } else if (target.kind === "episode-cover") {
    const ep = s.episodes[target.episode];
    if (!ep) { await deps.remove(key); throw new DramaError(404, "That episode wasn't found. Save your changes and try again."); }
    old = ep.cover;
    const episodes = s.episodes.map((e, i) => (i !== target.episode ? e : (({ coverPrompt: _p, ...rest }) => ({ ...rest, cover: url, coverMine: true }))(e)));
    patch = { episodes };
  } else throw new DramaError(400, "That upload wasn't a picture.");
  await db.collection(COL).doc(s.id).set({ ...patch, updatedAt }, { merge: true });
  await upRef.delete();
  // The picture it replaced: gone from the series, so its file goes too, unless it's still used somewhere (the cover, another scene).
  const next = { ...s, ...patch, updatedAt } as DramaSeries;
  if (old && old !== url && !stillUsed(next, old)) { const k = ownKey(s.id, old, deps); if (k) await deps.remove(k).catch(() => undefined); }
  return next;
}
const stillUsed = (s: DramaSeries, url: string) => s.cover === url || mediaOf(s).images.has(url);

export async function removeMedia(db: Firestore, uid: string, id: string, rawTarget: unknown, deps: MediaDeps = realMediaDeps(), now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  const target = readMediaTarget(rawTarget);
  if (!target) throw new DramaError(400, "Say which picture or video to remove.");
  const updatedAt = now.toISOString();
  let next: DramaSeries, file: string | undefined, video: string | undefined;
  if (target.kind === "cover") {
    if (!s.cover) throw new DramaError(404, "There's no cover to remove.");
    file = s.coverMine ? s.cover : undefined;
    // Back to a scene picture or an episode's first frame, if there is one; else no cover.
    const fallback = coverFor(s, { ...s, cover: undefined, coverMine: false });
    next = { ...s, cover: fallback, coverMine: undefined };
  } else if (target.kind === "episode-cover") {
    const ep = s.episodes[target.episode];
    if (!ep?.cover) throw new DramaError(404, "That episode has no cover.");
    file = ep.cover;
    next = { ...s, episodes: s.episodes.map((e, i) => (i !== target.episode ? e : (({ cover: _c, coverMine: _m, coverPrompt: _p, ...rest }) => rest)(e))) };
  } else if (target.kind === "episode-video") {
    const ep = s.episodes[target.episode];
    if (!ep?.video) throw new DramaError(404, "That episode has no video.");
    video = ep.video;
    next = { ...s, episodes: s.episodes.map((e, i) => (i !== target.episode ? e : (({ video: _v, ...rest }) => rest)(e))) };
  } else {
    const sc = sceneAt(s, target);
    if (!sc) throw new DramaError(404, "That scene wasn't found. Save your changes and try again.");
    if (target.kind === "image") { if (!sc.image) throw new DramaError(404, "That scene has no picture."); file = sc.image; }
    else { if (!sc.video) throw new DramaError(404, "That scene has no video."); video = sc.video; }
    next = { ...s, episodes: s.episodes.map((e, i) => (i !== target.episode ? e : { ...e, scenes: e.scenes.map((x, j) => {
      if (j !== target.scene) return x;
      if (target.kind === "image") { const { image: _i, imageMine: _m, imagePrompt: _p, ...rest } = x; return rest; }
      const { video: _v, ...rest } = x; return rest;
    }) })) };
  }
  if (target.kind !== "cover") {
    const cover = next.coverMine ? next.cover : coverFor(next, s);
    next = { ...next, cover };
  }
  next.updatedAt = updatedAt;
  await db.collection(COL).doc(id).set({ episodes: next.episodes, cover: next.cover ?? FieldValue.delete(), coverMine: next.coverMine || FieldValue.delete(), updatedAt }, { merge: true });
  if (file && !stillUsed(next, file)) { const k = ownKey(id, file, deps); if (k) await deps.remove(k).catch(() => undefined); }
  if (video && !mediaOf(next).videos.has(video)) await deps.removeVideo(video).catch(() => undefined);
  return next;
}

// ── Finished video episodes (Cloudflare Stream, public playback like Media videos) ──
// The browser asks for an upload address for one episode, posts the file straight to Stream, then says it's done; only then does the
// episode point at the video. An upload that never finishes leaves nothing behind but its `dramaUploads` note, which expires.
// `input.scene`: a short clip for one scene, not the whole episode.
export async function videoStart(db: Firestore, uid: string, id: string, ep: unknown, input: { durationSec?: unknown; size?: unknown; name?: unknown; scene?: unknown }, now = new Date()): Promise<{ uploadId: string; uploadURL: string }> {
  const s = await mine(db, uid, id);
  const e = Number(ep);
  if (!Number.isInteger(e) || !s.episodes[e]) throw new DramaError(404, "That episode wasn't found. Save your changes and try again.");
  const sc = input.scene === undefined || input.scene === null ? null : Number(input.scene);
  if (sc !== null && (!Number.isInteger(sc) || !s.episodes[e].scenes[sc])) throw new DramaError(404, "That scene wasn't found. Save your changes and try again.");
  const { streamConfigured, createPublicDirectUpload, STREAM_MAX_BYTES } = await import("./stream");
  if (!streamConfigured()) throw new DramaError(503, "Video episodes aren't switched on yet. You can write the series as a story meanwhile.");
  const durationSec = Number(input.durationSec), size = Number(input.size);
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new DramaError(400, "We couldn't read the video's length.");
  if (durationSec > DRAMA_VIDEO_MAX_SECONDS + 1) throw new DramaError(413, `An episode can be up to ${DRAMA_VIDEO_MAX_SECONDS / 60} minutes. Split it into two episodes.`);
  if (!Number.isInteger(size) || size <= 0) throw new DramaError(400, "That file looks empty.");
  if (size > STREAM_MAX_BYTES) throw new DramaError(413, `Videos can be up to ${Math.round(STREAM_MAX_BYTES / 1048576)} MB.`);
  const up = await createPublicDirectUpload(uid, DRAMA_VIDEO_MAX_SECONDS, `NotesDrama: ${s.title} · ep ${e + 1}${sc !== null ? ` · scene ${sc + 1}` : ""}`.slice(0, 120));
  const ref = db.collection("dramaUploads").doc();
  await ref.set({ uid, seriesId: id, episode: e, ...(sc !== null ? { scene: sc } : {}), streamUid: up.uid, durationSec: Math.round(durationSec), size, createdAt: now.toISOString(), expireAt: new Date(now.getTime() + 2 * 86_400_000) });
  return { uploadId: ref.id, uploadURL: up.uploadURL };
}
export async function videoDone(db: Firestore, uid: string, uploadId: unknown, now = new Date()): Promise<DramaSeries> {
  if (typeof uploadId !== "string" || !/^[\w-]{1,64}$/.test(uploadId)) throw new DramaError(404, "That upload wasn't found.");
  const up = (await db.collection("dramaUploads").doc(uploadId).get()).data();
  if (!up || up.uid !== uid) throw new DramaError(404, "That upload wasn't found.");
  const s = await mine(db, uid, String(up.seriesId));
  const e = Number(up.episode);
  if (!s.episodes[e]) throw new DramaError(404, "That episode wasn't found.");
  const sc = typeof up.scene === "number" ? up.scene : null;
  if (sc !== null && !s.episodes[e].scenes[sc]) throw new DramaError(404, "That scene wasn't found.");
  const vid = String(up.streamUid);
  const replaced = sc !== null ? s.episodes[e].scenes[sc].video : s.episodes[e].video;
  const episodes = s.episodes.map((x, i) => (i !== e ? x : sc === null ? { ...x, video: vid } : { ...x, scenes: x.scenes.map((y, j) => (j === sc ? { ...y, video: vid } : y)) }));
  const updatedAt = now.toISOString();
  const { streamPoster } = await import("./media-rules");
  const cover = s.cover ?? (sc === null ? streamPoster(vid) : undefined);
  await db.collection(COL).doc(s.id).set({ episodes, cover: cover ?? FieldValue.delete(), updatedAt, source: s.source === "idea" && !s.episodes.some((x) => x.scenes.length) ? "video" : s.source }, { merge: true });
  await db.collection("dramaUploads").doc(uploadId).delete();
  if (replaced && replaced !== vid) await realMediaDeps().removeVideo(replaced).catch(() => undefined); // the video it replaced
  return { ...s, episodes, cover, updatedAt };
}

// ── My list (owner, 3 Dec 2026: "both notescube and notesdrama should have saved that favorites and stores in my saved on both the app
// and notesapp"): series a member keeps to watch, dramaList/{uid}_{seriesId} (server only, private to them). It shows as My list in
// NotesDrama and in Saved on the main site and the app, each with how far they got.
const listRef = (db: Firestore, uid: string, id: string) => db.collection("dramaList").doc(`${uid}_${id}`);
export const DRAMA_LIST_MAX = 200;
export async function setInList(db: Firestore, uid: string, id: string, add: unknown, now = new Date()): Promise<{ inList: boolean }> {
  if (typeof add !== "boolean") throw new DramaError(400, "Say whether to add or remove it.");
  if (!add) {
    if (!/^[\w-]{1,64}$/.test(id)) return { inList: false };
    const ref = listRef(db, uid, id);
    // The series' saves count goes down only when a save really went (statsRef: "saves").
    const gone = await db.runTransaction(async (t) => { if (!(await t.get(ref)).exists) return false; t.delete(ref); return true; });
    if (gone) await statsRef(db, id).set({ saves: FieldValue.increment(-1), updatedAt: now.toISOString() }, { merge: true }).catch(() => undefined);
    return { inList: false };
  }
  const s = await getSeries(db, id, uid);
  if (s.status !== "published") throw new DramaError(409, "Publish the series first.");
  const ref = listRef(db, uid, id);
  if (!(await ref.get()).exists) {
    const n = (await db.collection("dramaList").where("uid", "==", uid).count().get()).data().count;
    if (n >= DRAMA_LIST_MAX) throw new DramaError(409, `Your list holds ${DRAMA_LIST_MAX} series. Remove one first.`);
    await ref.set({ uid, seriesId: id, addedAt: now.toISOString() });
    await bumpStats(db, id, now, { saves: 1 }).catch(() => undefined);
  }
  return { inList: true };
}
export async function myList(db: Firestore, uid: string): Promise<DramaListCard[]> {
  const rows = (await db.collection("dramaList").where("uid", "==", uid).limit(DRAMA_LIST_MAX).get()).docs.map((d) => d.data() as { seriesId: string; addedAt: string });
  if (!rows.length) return [];
  const [series, progress] = await Promise.all([
    db.getAll(...rows.map((r) => db.collection(COL).doc(r.seriesId))),
    db.getAll(...rows.map((r) => progressRef(db, uid, r.seriesId))),
  ]);
  const out: DramaListCard[] = [];
  rows.forEach((r, i) => {
    const s = read(r.seriesId, series[i].data());
    if (!s || s.status !== "published") return; // unpublished or deleted since: kept off the list until it's back
    const p = readProgress(progress[i].data());
    out.push({ ...toCard(s), addedAt: String(r.addedAt ?? ""), seen: p.seen.length, done: p.done.length, last: p.last });
  });
  return out.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

// ── Watch history (Adams, 17 Dec 2026: sample looks, Library's History tab and Continue watching on the home page) ──
// What a member has started, newest first, from dramaProgress (their own documents only, found by uid as My list is). Unpublished or
// deleted series are left off until they're back.
export const DRAMA_HISTORY_MAX = 60;
export async function myHistory(db: Firestore, uid: string): Promise<DramaHistoryCard[]> {
  const rows = (await db.collection("dramaProgress").where("uid", "==", uid).limit(300).get()).docs
    .map((d) => ({ id: String(d.data().seriesId ?? ""), at: String(d.data().updatedAt ?? ""), p: readProgress(d.data()) }))
    .filter((r) => /^[\w-]{1,64}$/.test(r.id) && r.p.seen.length)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, DRAMA_HISTORY_MAX);
  if (!rows.length) return [];
  const docs = await db.getAll(...rows.map((r) => db.collection(COL).doc(r.id)));
  const out: DramaHistoryCard[] = [];
  rows.forEach((r, i) => {
    const s = read(r.id, docs[i].data());
    if (!s || s.status !== "published") return;
    out.push({ ...toCard(s), watchedAt: r.at, seen: r.p.seen.length, done: r.p.done.length, last: r.p.last });
  });
  return out;
}

// ── The home page (Adams, 17 Dec 2026: sample looks): the published dramas with their plays for the top charts and their saves ──
// One read of dramaStats per drama on top of the feed; the API caches the answer for a minute like the feed.
export async function dramaHome(db: Firestore, now = new Date()): Promise<DramaHomeCard[]> {
  const cards = await listPublished(db, 60);
  if (!cards.length) return [];
  const stats = await db.getAll(...cards.map((c) => statsRef(db, c.id)));
  return cards.map((c, i) => {
    const d = stats[i].data();
    return { ...c, plays: chartPlays(d, now), saves: Math.max(0, Number(d?.saves) || 0) };
  });
}

// ── Watching: what a viewer may see (lib/drama-unlock.ts) ──
// Locked episodes go to the page with their title and hook only: no scenes, lines or video, so nothing locked reaches the browser.
// key: a member's uid, or a signed-out visitor's guest key ("guest-…", lib/guest-viewers.ts), so a visitor can unlock episodes with ads
// too (Adams, 18 Dec 2026). Paying stays for members.
const unlockRef = (db: Firestore, key: string, id: string) => db.collection("dramaUnlocks").doc(`${key}_${id}`);
// A viewer's unlocks of one series. A visitor with no guest cookie yet has none (and may start on the ads, which gives them one).
async function unlocksOf(db: Firestore, key: string | null | undefined, id: string): Promise<DramaUnlocks> {
  return key ? cleanUnlocks((await unlockRef(db, key, id).get()).data()) : noUnlocks();
}
export type Watch = { series: DramaSeries; access: EpisodeAccess[]; parts: { episodes: number[]; ads: number; priceKobo: number }[]; paidLive: boolean; progress?: DramaProgress; inList?: boolean; seasons?: DramaSeason[];
  saves?: number; // viewers who have it on My list (the Details sheet)
  // listen: each episode's listen time in seconds, worked out here from the full script because a locked episode reaches the page empty.
  listen: number[] };
// guest: a signed-out visitor's unlock key (lib/guest-viewers-server.ts guestUnlockKeyOf), or null when they have no guest cookie yet.
export async function watchSeries(db: Firestore, id: string, uid: string | null | undefined, now = new Date(), guest: string | null = null): Promise<Watch> {
  const s = await getSeries(db, id, uid);
  const creator = !!uid && uid === s.ownerUid;
  const u = creator ? null : await unlocksOf(db, uid || guest, id);
  const n = s.episodes.length;
  const seasons = await seasonsOf(db, s, uid);
  const gate = creator ? null : await seasonGate(db, s, seasons, uid, now, guest);
  const access = s.episodes.map((_, i) => seasonLocked(episodeAccess(n, i, u, now, creator), i, gate));
  const prices = s.prices ?? cleanPrices(null);
  const parts = partsOf(n).map((episodes, p) => ({ episodes, ads: p === 0 ? 0 : (p * (p + 1)) / 2, priceKobo: p === 0 ? 0 : partPriceKobo(prices, episodes.length) }));
  // A locked episode keeps its cover (a picture on its tile, like a poster), never its scenes.
  const episodes = s.episodes.map((e, i) => (access[i].state === "open" ? e : { title: e.title, hook: "", scenes: [], ...(e.cover ? { cover: e.cover } : {}) }));
  const listen = s.episodes.map((e) => episodeListenSeconds(e, s.characters, s.sayings ?? []));
  const progress = uid && !creator ? readProgress((await progressRef(db, uid, id).get()).data()) : null;
  const inList = uid ? (await listRef(db, uid, id).get()).exists : false;
  const saves = Math.max(0, Number((await statsRef(db, id).get().catch(() => null))?.data()?.saves) || 0);
  return { series: { ...s, episodes, idea: creator ? s.idea : "" }, access, parts, listen, saves, paidLive: DRAMA_PAID_UNLOCKS_LIVE, ...(progress ? { progress } : {}), ...(uid ? { inList } : {}), ...(seasons.length ? { seasons } : {}) };
}
// A later season's first locked-by-season episode: the earliest season before it that this viewer hasn't fully unlocked (lib/drama-unlock.ts
// seasonLocked). Seasons the viewer can't see (drafts) don't count. null: nothing to finish first.
export async function seasonGate(db: Firestore, s: DramaSeries, seasons: DramaSeason[], uid: string | null | undefined, now = new Date(), guest: string | null = null): Promise<{ season: number; id: string } | null> {
  if (!s.seasonOf || (uid && uid === s.ownerUid)) return null;
  const no = s.season ?? 1;
  const before = seasons.filter((x) => x.season < no && x.status === "published").sort((a, b) => a.season - b.season);
  if (!before.length) return null;
  const key = uid || guest;
  const docs = key ? await db.getAll(...before.map((x) => unlockRef(db, key, x.id))) : [];
  for (const [i, x] of before.entries()) {
    if (!seasonFullyOpen(x.episodes, key ? cleanUnlocks(docs[i].data()) : noUnlocks(), now)) return { season: x.season, id: x.id };
  }
  return null;
}
async function refuseBySeason(db: Firestore, s: DramaSeries, uid: string | null, ep: number | null, now: Date, guest: string | null = null) {
  if (ep !== null && ep < SEASON_TASTER_EPISODES) return;
  const gate = await seasonGate(db, s, await seasonsOf(db, s, uid), uid, now, guest);
  if (gate) throw new DramaError(409, `Unlock every episode of Season ${gate.season} first, then this season opens.`);
}
// One ad watched for an episode (the page shows it for DRAMA_AD_SECONDS first). A member (uid), or a signed-out visitor (uid null) by their
// guest key: their unlocks are kept on their device's guest cookie, for GUEST_UNLOCK_DAYS after their last unlock ad.
export async function watchedAd(db: Firestore, uid: string | null, id: string, ep: unknown, now = new Date(), guest: string | null = null): Promise<Watch> {
  const key = uid || guest;
  if (!key) throw new DramaError(400, "Open the episode again to watch its ads.");
  const s = await getSeries(db, id, uid); // a draft is its creator's only
  const e = Number(ep);
  if (!Number.isInteger(e) || !s.episodes[e]) throw new DramaError(404, "That episode wasn't found.");
  if (uid && s.ownerUid === uid) return watchSeries(db, id, uid, now);
  await refuseBySeason(db, s, uid, e, now, uid ? null : guest);
  const ref = unlockRef(db, key, id);
  await db.runTransaction(async (t) => {
    const u = cleanUnlocks((await t.get(ref)).data());
    const r = recordAd(s.episodes.length, e, u, now);
    if ("error" in r) throw new DramaError(409, r.error);
    t.set(ref, uid
      ? { ...r.unlocks, uid, seriesId: id, updatedAt: now.toISOString() }
      : { ...r.unlocks, guest: true, seriesId: id, updatedAt: now.toISOString(), expireAt: new Date(now.getTime() + GUEST_UNLOCK_DAYS * 86_400_000) });
    // The creator's ad views for the month's ad share (DRAMA_AD_SHARE): one per finished unlock ad, by Lagos day.
    if (r.unlocks === u) return; // the episode was already open: nothing watched to count
    const day = lagosDay(now);
    t.set(db.doc(`dramaAdViews/${day}_${s.ownerUid}`), { ownerUid: s.ownerUid, day, month: day.slice(0, 7), views: FieldValue.increment(1), bySeries: { [id]: FieldValue.increment(1) } }, { merge: true });
    countDramaAd(t, db, id, s.ownerUid, day); // the series' own count, for the creator's Ad share and Admin → Content → NotesDrama
    t.set(statsRef(db, id), statsPatch(now, { adViews: 1, ...(r.open ? { adUnlocks: 1 } : {}) }, { [e]: { adViews: 1, ...(r.open ? { adUnlocks: 1 } : {}) } }), { merge: true });
  });
  return watchSeries(db, id, uid, now, uid ? null : guest);
}
// Paying to unlock an episode or a part, from NotesApp Credit and Bonus Credits (lib/drama-unlock.ts): in one transaction the viewer
// pays, the episodes open, the creator's share lands in their wallet, whoever invited the creator gets their referral earning, and
// the sale is kept in dramaSales/{reference}.
export async function paidUnlock(db: Firestore, uid: string, id: string, body: Record<string, unknown>, now = new Date()): Promise<Watch & { paid: { kobo: number; creditKobo: number; bonusKobo: number } }> {
  if (!DRAMA_PAID_UNLOCKS_LIVE) throw new DramaError(503, "Paying to unlock opens soon. Meanwhile, episodes unlock with short ads.");
  const s = await getSeries(db, id, uid);
  if (s.status !== "published") throw new DramaError(409, "This series isn't published.");
  if (s.ownerUid === uid) throw new DramaError(409, "It's your series: you can already watch all of it.");
  const target = readTarget(body);
  if (!target) throw new DramaError(400, "Choose an episode or a part to unlock.");
  await refuseBySeason(db, s, uid, "episode" in target ? target.episode : null, now);
  // Who invited the creator, if they still earn from it: checked before the transaction (it reads their account).
  const inviter = await dramaInviter(db, s.ownerUid, uid, now);
  const reference = `drama_${uid}_${now.getTime()}`;
  const paid = await db.runTransaction(async (t) => {
    const ref = unlockRef(db, uid, id);
    const [us, buyerW, creatorW] = await Promise.all([t.get(ref), t.get(walletDoc(db, uid)), t.get(walletDoc(db, s.ownerUid))]);
    const u = cleanUnlocks(us.data());
    const q = unlockQuote(s.episodes.length, s.prices ?? cleanPrices(null), target, u, now);
    if ("error" in q) throw new DramaError(409, q.error);
    const label = `NotesDrama: ${s.title}, ${q.label}`;
    const split = spendInTx(t, db, { uid, walletData: buyerW.data(), kobo: q.kobo, bonusAllowed: true, label, kind: "drama_unlock", reference, now });
    const cut = creatorCut(split);
    if (cut.creditKobo + cut.bonusKobo > 0) {
      earnInTx(t, db, { uid: s.ownerUid, walletData: creatorW.data(), creditKobo: cut.creditKobo, bonusKobo: cut.bonusKobo, label: `NotesDrama earnings: ${s.title}`, kind: "drama_earnings", id: `${reference}_creator`, now });
    }
    const invKobo = inviter ? referrerCut(cut.creditKobo) : 0;
    if (inviter && invKobo > 0) {
      const at = now.toISOString();
      const e: Earning = {
        id: `drama_${reference}`, uid: inviter.uid, source: "drama", paymentReference: reference, buyerUid: uid, sellerUid: s.ownerUid, itemId: id,
        title: `${s.title} (NotesDrama, by ${s.ownerName})`, baseKobo: cut.creditKobo, percent: Math.round(DRAMA_REFERRER_SHARE * 100), kobo: invKobo, status: "held",
        releaseAfter: new Date(now.getTime() + HOLD_DAYS.drama * 86_400_000).toISOString(), createdAt: at,
      };
      t.set(db.doc(`referralEarnings/${e.id}`), e);
    }
    t.set(ref, { ...recordPaid(u, target, q.part), uid, seriesId: id, updatedAt: now.toISOString() });
    const firstBuy = !u.paidEpisodes.length && !u.paidParts.length;
    t.set(statsRef(db, id), statsPatch(now,
      { ...("episode" in target ? { paidEpisodes: 1 } : { paidParts: 1 }), earnedKobo: cut.creditKobo + cut.bonusKobo, ...(firstBuy ? { buyers: 1 } : {}) },
      Object.fromEntries(q.episodes.map((e) => [e, { paid: 1 }]))), { merge: true });
    t.set(db.doc(`dramaSales/${reference}`), {
      reference, seriesId: id, title: s.title, buyerUid: uid, creatorUid: s.ownerUid, target, episodes: q.episodes, kobo: q.kobo,
      creditKobo: split.creditKobo, bonusKobo: split.bonusKobo, creatorCreditKobo: cut.creditKobo, creatorBonusKobo: cut.bonusKobo,
      ...(inviter && invKobo > 0 ? { inviterUid: inviter.uid, inviterKobo: invKobo } : {}), at: now.toISOString(),
    });
    return { kobo: q.kobo, creditKobo: split.creditKobo, bonusKobo: split.bonusKobo };
  });
  return { ...(await watchSeries(db, id, uid, now)), paid };
}

// The month's NotesDrama ad share (DRAMA_AD_SHARE), run by Admin → Ad share with the month's ad revenue per view: one statement per
// creator, adShareStatements/{month}_{uid}_drama (kind "drama", impressions = their series' finished unlock ads), reviewed, approved and
// paid like the rest. A decided statement is never redone.
// Who invited a creator, if they still earn from the creator's NotesDrama (within DRAMA_REFERRER_MONTHS, an adult in good standing, and
// not the buyer themselves). Used by paid unlocks and the monthly ad share.
async function dramaInviter(db: Firestore, creatorUid: string, buyerUid: string | null, now: Date): Promise<{ uid: string; username: string } | null> {
  const inv = (await db.doc(`referrals/${creatorUid}`).get()).data();
  if (!inv?.referredBy || inv.referredBy === buyerUid || inv.referredBy === creatorUid || !withinReferrerWindow(inv.referredAt, now)) return null;
  const u = (await db.doc(`users/${inv.referredBy}`).get()).data();
  if (!u || u.suspended === true || u.teen === true || u.kid === true) return null;
  return { uid: String(inv.referredBy), username: String(inv.referredByUsername ?? "") };
}

// When an admin approves (or rolls over) a NotesDrama ad-share statement, the inviter's share becomes a held referral earning.
export function dramaAdInviterEarning(s: { id: string; uid: string; username: string; month: string; inviterUid?: string; inviterKobo?: number; shareKobo: number }, now: Date): Earning | null {
  if (!s.inviterUid || !(Number(s.inviterKobo) > 0)) return null;
  return {
    id: `dramaad_${s.id}`, uid: s.inviterUid, source: "drama", paymentReference: `adshare_${s.id}`, buyerUid: "platform", sellerUid: s.uid, itemId: s.id,
    title: `NotesDrama ad share, ${s.month} (by @${s.username})`, baseKobo: s.shareKobo, percent: Math.round(DRAMA_REFERRER_SHARE * 100), kobo: Number(s.inviterKobo),
    status: "held", releaseAfter: new Date(now.getTime() + HOLD_DAYS.drama * 86_400_000).toISOString(), createdAt: now.toISOString(),
  };
}

// `rate`: the share set on Admin → Ad share (lib/ad-earnings-server.ts getAdShareSettings), DRAMA_AD_SHARE unless changed; 0 makes none.
export async function computeDramaAdShares(db: Firestore, month: string, rpmKobo: number, nowIso: string, rate: number = DRAMA_AD_SHARE): Promise<{ statements: number; views: number }> {
  const rows = (await db.collection("dramaAdViews").where("month", "==", month).get()).docs.map((d) => d.data());
  const byOwner = new Map<string, { views: number; days: Set<string> }>();
  for (const r of rows) {
    const t = byOwner.get(String(r.ownerUid)) ?? { views: 0, days: new Set<string>() };
    t.views += Number(r.views ?? 0) || 0; t.days.add(String(r.day)); byOwner.set(String(r.ownerUid), t);
  }
  const views = [...byOwner.values()].reduce((n, t) => n + t.views, 0);
  if (!(rpmKobo > 0) || !(views > 0) || !(rate > 0)) return { statements: 0, views };
  let statements = 0;
  for (const [uid, t] of byOwner) {
    const u = (await db.doc(`users/${uid}`).get()).data();
    if (!u || u.suspended) continue;
    const id = `${month}_${uid}_drama`;
    const ref = db.doc(`adShareStatements/${id}`);
    const existing = (await ref.get()).data();
    if (existing && existing.status !== "pending_review") continue;
    const grossKobo = Math.floor(t.views * rpmKobo);
    const shareKobo = Math.floor(grossKobo * rate);
    // The inviter's 10% of the creator's share (owner, 2 Dec 2026), from NotesApp's 40%: the creator still gets all of shareKobo.
    const inviter = await dramaInviter(db, uid, null, new Date(nowIso));
    const inviterKobo = inviter ? referrerCut(shareKobo) : 0;
    await ref.set({
      id, uid, username: String(u.username ?? ""), month, kind: "drama",
      impressions: t.views, clicks: 0, rpmKobo, grossKobo, rate, shareKobo,
      ...(inviter && inviterKobo > 0 ? { inviterUid: inviter.uid, inviterKobo } : {}),
      flags: t.days.size === 1 && t.views >= 500 ? ["one-day spike in unlock ads"] : [],
      status: "pending_review", createdAt: existing?.createdAt ?? nowIso,
    });
    statements++;
  }
  return { statements, views };
}

// ── Analytics for the creator (/drama/studio/<id>/analytics) ──
export type DramaDayRow = { day: string; opens: number; plays: number; people: number; completes: number; adViews: number; unlocks: number; earnedKobo: number };
export type DramaEpisodeRow = { n: number; title: string; part: number; free: boolean; plays: number; viewers: number; completes: number; adViews: number; adUnlocks: number; paid: number; reach: number; finish: number };
export type DramaPartRow = { part: number; from: number; to: number; ads: number; viewers: number; adUnlocks: number; paid: number; reach: number };
export type DramaAnalytics = {
  series: { id: string; title: string; status: DramaSeries["status"]; episodes: number; publishedAt?: string; cover?: string; episodeKobo: number };
  totals: Record<DramaStatKey, number>;
  rates: { completion: number; avgEpisodes: number; buyerRate: number; adUnlockShare: number; openToPlay: number };
  days: DramaDayRow[]; episodes: DramaEpisodeRow[]; parts: DramaPartRow[];
  earnings: { creditKobo: number; bonusKobo: number; sales: number; adShare: { month: string; shareKobo: number; status: string }[] };
  biggestDrop: { from: number; to: number; lost: number } | null;
};
const STAT_KEYS: DramaStatKey[] = ["opens", "plays", "viewers", "completes", "adViews", "adUnlocks", "paidEpisodes", "paidParts", "earnedKobo", "buyers", "people", "saves"];
const num = (v: unknown) => Number(v) || 0;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export async function dramaAnalytics(db: Firestore, uid: string, id: string, daysBack = 30, now = new Date()): Promise<DramaAnalytics> {
  const s = await mine(db, uid, id);
  const d = (await statsRef(db, id).get()).data() ?? {};
  const totals = Object.fromEntries(STAT_KEYS.map((k) => [k, num(d[k])])) as Record<DramaStatKey, number>;
  const dayMap = (d.days ?? {}) as Record<string, Record<string, unknown>>;
  const span = Math.min(90, Math.max(7, Math.floor(daysBack) || 30));
  const days: DramaDayRow[] = Array.from({ length: span }, (_, i) => {
    const day = lagosDay(new Date(now.getTime() - (span - 1 - i) * 86_400_000));
    const x = dayMap[day] ?? {};
    return { day, opens: num(x.opens), plays: num(x.plays), people: num(x.people), completes: num(x.completes), adViews: num(x.adViews), unlocks: num(x.adUnlocks) + num(x.paidEpisodes) + num(x.paidParts), earnedKobo: num(x.earnedKobo) };
  });
  const epMap = (d.eps ?? {}) as Record<string, Record<string, unknown>>;
  const parts = partsOf(s.episodes.length);
  const first = num(epMap["0"]?.viewers);
  const episodes: DramaEpisodeRow[] = s.episodes.map((e, n) => {
    const x = epMap[String(n)] ?? {};
    const viewers = num(x.viewers), completes = num(x.completes);
    const part = parts.findIndex((p) => p.includes(n));
    return { n, title: e.title, part, free: part === 0, plays: num(x.plays), viewers, completes, adViews: num(x.adViews), adUnlocks: num(x.adUnlocks), paid: num(x.paid), reach: pct(viewers, first), finish: pct(completes, viewers) };
  });
  const partRows: DramaPartRow[] = parts.map((eps, p) => {
    const rows = eps.map((n) => episodes[n]);
    return { part: p, from: eps[0] + 1, to: eps[eps.length - 1] + 1, ads: p === 0 ? 0 : (p * (p + 1)) / 2, viewers: rows[0]?.viewers ?? 0, adUnlocks: rows.reduce((a, r) => a + r.adUnlocks, 0), paid: rows.reduce((a, r) => a + r.paid, 0), reach: rows[0]?.reach ?? 0 };
  });
  let biggestDrop: DramaAnalytics["biggestDrop"] = null;
  for (let n = 1; n < episodes.length; n++) {
    const lost = episodes[n - 1].viewers - episodes[n].viewers;
    if (lost > 0 && (!biggestDrop || lost > biggestDrop.lost)) biggestDrop = { from: n, to: n + 1, lost };
  }
  const last = episodes[episodes.length - 1];
  const unlocks = totals.adUnlocks + episodes.reduce((a, r) => a + r.paid, 0);
  const sales = await db.collection("dramaSales").where("seriesId", "==", id).limit(2000).get();
  let creditKobo = 0, bonusKobo = 0;
  for (const x of sales.docs) { creditKobo += num(x.data().creatorCreditKobo); bonusKobo += num(x.data().creatorBonusKobo); }
  const st = await db.collection("adShareStatements").where("uid", "==", uid).limit(60).get().catch(() => null);
  const adShare = (st?.docs ?? []).map((x) => x.data()).filter((x) => x.kind === "drama").sort((a, b) => String(b.month).localeCompare(String(a.month))).slice(0, 6)
    .map((x) => ({ month: String(x.month), shareKobo: num(x.shareKobo), status: String(x.status ?? "") }));
  return {
    series: { id, title: s.title, status: s.status, episodes: s.episodes.length, publishedAt: s.publishedAt, cover: s.cover, episodeKobo: (s.prices ?? cleanPrices(null)).episodeKobo },
    totals,
    rates: {
      completion: pct(last?.completes ?? 0, totals.people), avgEpisodes: totals.people ? Math.round((totals.viewers / totals.people) * 10) / 10 : 0,
      buyerRate: pct(totals.buyers, totals.people), adUnlockShare: pct(totals.adUnlocks, unlocks), openToPlay: pct(totals.people, totals.opens),
    },
    days, episodes, parts: partRows, earnings: { creditKobo, bonusKobo, sales: sales.size, adShare }, biggestDrop,
  };
}

// The creator's series side by side (the studio's Analytics overview).
export type DramaOverviewRow = { id: string; title: string; status: DramaSeries["status"]; episodes: number; cover?: string; opens: number; people: number; completes: number; adViews: number; unlocks: number; earnedKobo: number; last7: number[] };
export async function dramaOverview(db: Firestore, uid: string, now = new Date()): Promise<DramaOverviewRow[]> {
  const q = await db.collection(COL).where("ownerUid", "==", uid).limit(50).get();
  const series = q.docs.map((x) => read(x.id, x.data())!);
  if (!series.length) return [];
  const stats = await db.getAll(...series.map((x) => statsRef(db, x.id)));
  const week = Array.from({ length: 7 }, (_, i) => lagosDay(new Date(now.getTime() - (6 - i) * 86_400_000)));
  return series.map((x, i) => {
    const d = stats[i].data() ?? {};
    const days = (d.days ?? {}) as Record<string, Record<string, unknown>>;
    const eps = (d.eps ?? {}) as Record<string, Record<string, unknown>>;
    const lastEp = eps[String(x.episodes.length - 1)] ?? {};
    return {
      id: x.id, title: x.title, status: x.status, episodes: x.episodes.length, cover: x.cover, opens: num(d.opens), people: num(d.people), completes: num(lastEp.completes),
      adViews: num(d.adViews), unlocks: num(d.adUnlocks) + num(d.paidEpisodes) + num(d.paidParts), earnedKobo: num(d.earnedKobo), last7: week.map((day) => num(days[day]?.plays)),
    };
  }).sort((a, b) => b.people - a.people || b.opens - a.opens);
}
