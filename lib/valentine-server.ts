// The Valentine creator challenge on the server (docs/VALENTINE.md). lib/valentine.ts has the rules; this file reads and writes.
//
// Collections (all server-only: no client rule, so browsers can't read or write them):
//   serverConfig/valentine                 the settings and the two switches (Admin → Growth → Valentine challenge)
//   valentineEntrants/{uid}                a creator who entered: their group, their count, and out (with why) if an admin took them out
//   valentineEntries/{kind_ref}            one story: whose, its tags, the promises they ticked, the judges' marks, its status
//   valentineEntries/{id}/kept/{uid}       who watched a NotesCube entry (its view count keeps no account), and what each member did in a
//                                          live (its chat and people are deleted when it ends). Deleted once the winners are settled.
//   valentineEntrants/{uid}/members/{m}    each new member they brought: counted, waiting, held or not
//   valentineRequests/{id}                 "This story is about me": who, why, and what a person decided
//   valentinePrizes/{prize_uid}            a named winner's prize and what has been given
//   valentineReminders/{uid}               "Remind me" for the closing show
//   valentineLog/{auto}                    every admin action, with who and why
//
// The checks for fake, shared and linked accounts are the ₦1m challenge's own (lib/challenge.ts, lib/challenge-server.ts).
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { notifyBell } from "./email";
import { ttlCache } from "./ttl-cache";
import { grantBonus, walletDoc } from "./wallet-server";
import { accountSignals, addMonths, excluded, score, verdictFor, type Account, type Signal } from "./challenge";
import { accountsOf, deviceSignals, getMany, isStaffRole, linkSignups, linkedTo, liveChallengeDeps, standingReasons, throwawayCheck, watchOf, type ChallengeDeps } from "./challenge-server";
import {
  PRIZES, REQUEST_HOURS, REQUEST_MAX, allPromised, averageMark, byPoints, cleanMark, cleanValentineSettings, contendersOf, entryHref, entryId, isEntryKind, mergeEngaged, missingFor,
<<<<<<< HEAD
  parseEntryId, phaseOf, rankOf, tagsIn, tally, valentineSettingsWith, winnersOf,
=======
  notYet, parseEntryId, phaseOf, rankOf, tagsIn, tally, valentineSettingsWith, winnersOf,
>>>>>>> push/valentine-visible
  type Engaged, type Entrant, type EntryKind, type Judged, type Mark, type Missing, type PrizeId, type RequestStatus, type Tally, type ValentinePhase, type ValentineSettings, type ValentineTag, type Winner,
} from "./valentine";

export class ValentineError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ── Settings ──
let DB: Firestore;
const settingsCache = ttlCache(30_000, async () => valentineSettingsWith((await DB.doc("serverConfig/valentine").get()).data()));
export const valentineSettings = (db: Firestore): Promise<ValentineSettings> => { DB = db; return settingsCache(); };
export async function saveValentineSettings(db: Firestore, by: string, input: unknown, now = new Date()): Promise<ValentineSettings> {
  const before = await valentineSettings(db);
  const clean = cleanValentineSettings(input, before);
  if (typeof clean === "string") throw new ValentineError(400, clean);
  await db.doc("serverConfig/valentine").set({ ...clean, updatedBy: by, updatedAt: now.toISOString() }, { merge: true });
  settingsCache.invalidate(); boardCache.invalidate();
  await log(db, by, "settings", { changed: Object.keys(clean) }, now);
  if (clean.show?.champion !== undefined && clean.show.champion !== before.show.champion) await crown(db, before.show.champion, clean.show.champion);
  return valentineSettings(db);
}
async function log(db: Firestore, by: string, op: string, detail: Record<string, unknown>, now = new Date()) {
  await db.collection("valentineLog").add({ op, byUid: by, ...detail, at: now.toISOString() });
}
// Fans' champion: a crown on their profile (users/{uid}.fansChampion), moved if the result is corrected.
async function crown(db: Firestore, from: string, to: string) {
  if (from) await db.doc(`users/${from}`).update({ fansChampion: FieldValue.delete() }).catch(() => {});
  if (to) await db.doc(`users/${to}`).update({ fansChampion: "Valentine 2027" }).catch(() => {});
}

// ── Docs ──
export type EntrantDoc = {
  uid: string; username: string; enteredAt: string; followersAtEntry: number; rising: boolean;
  watched: number; liked: number; commented: number; members: number; waiting: number; held: number; points: number;
  reachedAt: string; fiveAt?: string; countedAt?: string; final?: boolean; out?: boolean; outWhy?: string;
};
export type EntryStatus = "in" | "withdrawn" | "hidden" | "removed";
export type EntryDoc = {
  id: string; kind: EntryKind; ref: string; uid: string; username: string; title: string; tags: ValentineTag[]; at: string; promisedAt: string;
  status: EntryStatus; marks?: Record<string, Mark>; liveKept?: boolean; keptGone: boolean; // keptGone: who watched has been deleted
};
type Kept = { watched?: boolean; liked?: boolean; commented?: boolean; at: string };
const entrantRef = (db: Firestore, uid: string) => db.doc(`valentineEntrants/${uid}`);
const entryRef = (db: Firestore, id: string) => db.doc(`valentineEntries/${id}`);

// ── What a member may enter ──
export type Enterable = { kind: EntryKind; ref: string; title: string; tags: ValentineTag[]; at: string; cover?: string };
type Source = Enterable & { uid: string; open: boolean; ready: boolean };
const line = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
type D = FirebaseFirestore.DocumentData;
const fromClockit = (id: string, d: D): Source => ({
  kind: "clockit", ref: id, uid: String(d.ownerUid ?? ""), title: line(d.title || d.caption) || "ClockIt", tags: tagsIn(d.title, d.caption), at: String(d.createdAt ?? ""),
  open: d.audience === "everyone" && d.kind === "video", ready: d.status === "ready" || d.status === "processing",
});
const fromCube = (id: string, d: D): Source => ({
  kind: "cube", ref: id, uid: String(d.channelUid ?? ""), title: line(d.title) || "NotesCube video", tags: tagsIn(d.title, d.description, ...((d.tags as string[] | undefined) ?? []).map((t) => `#${String(t).replace(/^#/, "")}`)),
  at: String(d.publishedAt || d.createdAt || ""), open: d.visibility === "public" && d.kind !== "live", ready: d.status === "ready",
});
const fromLive = (id: string, d: D): Source => ({
  kind: "live", ref: id, uid: String(d.hostUid ?? ""), title: line(d.title) || "Live", tags: tagsIn(d.title, d.description), at: String(d.createdAt ?? ""),
  open: !!d.profile && (d.profile.audience ?? "everyone") === "everyone", ready: d.status === "live",
});
const PATH: Record<EntryKind, (ref: string) => string> = { clockit: (r) => `mediaPosts/${r}`, cube: (r) => `cubeVideos/${r}`, live: (r) => `communityRooms/${r}` };
const READ: Record<EntryKind, (id: string, d: D) => Source> = { clockit: fromClockit, cube: fromCube, live: fromLive };
async function sourceOf(db: Firestore, kind: EntryKind, ref: string): Promise<Source | null> {
  const d = (await db.doc(PATH[kind](ref)).get()).data();
  return d ? READ[kind](ref, d) : null;
}
// Their own tagged stories since entries opened that aren't in yet, newest first.
async function enterable(db: Firestore, uid: string, s: ValentineSettings): Promise<Enterable[]> {
  const [media, cube, live, mine] = await Promise.all([
    db.collection("mediaPosts").where("ownerUid", "==", uid).get(), db.collection("cubeVideos").where("channelUid", "==", uid).get(),
    db.collection("communityRooms").where("hostUid", "==", uid).where("status", "==", "live").get(), db.collection("valentineEntries").where("uid", "==", uid).get(),
  ]);
  const inAlready = new Set(mine.docs.filter((d) => d.data().status !== "withdrawn").map((d) => d.id));
  return [...media.docs.map((d) => fromClockit(d.id, d.data())), ...cube.docs.map((d) => fromCube(d.id, d.data())), ...live.docs.map((d) => fromLive(d.id, d.data()))]
    .filter((x) => x.open && x.ready && x.tags.length > 0 && Date.parse(x.at) >= Date.parse(s.opensAt) && !inAlready.has(entryId(x.kind, x.ref)))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20).map(({ kind, ref, title, tags, at }) => ({ kind, ref, title, tags, at }));
}

// ── Entering ──
export type Me = { uid: string; emailVerified: boolean };
export async function enter(db: Firestore, me: Me, input: { kind?: unknown; ref?: unknown; promises?: unknown }, now = new Date()): Promise<EntryDoc> {
  const s = await valentineSettings(db);
  const phase = phaseOf(s, now);
  if (phase === "hidden") throw new ValentineError(404, "Not found.");
<<<<<<< HEAD
  if (phase === "soon") throw new ValentineError(409, "Entries aren't open yet.");
=======
  if (phase === "teaser" || phase === "soon") throw new ValentineError(409, "Entries aren't open yet.");
>>>>>>> push/valentine-visible
  if (phase !== "open") throw new ValentineError(409, "Entries have closed.");
  if (!isEntryKind(input.kind) || !/^[A-Za-z0-9_-]{1,80}$/.test(String(input.ref ?? ""))) throw new ValentineError(400, "Choose a video or live to enter.");
  if (!allPromised(input.promises)) throw new ValentineError(400, "Tick all three boxes to enter.");
  if (!me.emailVerified) throw new ValentineError(403, "Confirm your email first, then enter.");
  const kind = input.kind, ref = String(input.ref), id = entryId(kind, ref);
  const [u, src] = await Promise.all([db.doc(`users/${me.uid}`).get().then((d) => d.data()), sourceOf(db, kind, ref)]);
  if (!u?.username) throw new ValentineError(409, "Choose a username first: people find you by it.");
  if (u.suspended === true) throw new ValentineError(403, "Your account can't enter right now.");
  if (u.teen === true || u.kid === true || me.uid.startsWith("kid_")) throw new ValentineError(403, "The challenge is for adults (18 and over).");
  if (isStaffRole(u.role)) throw new ValentineError(403, "NotesApp staff and contractors can't take part in the challenge.");
  if (s.judges.includes(String(u.username).toLowerCase())) throw new ValentineError(403, "Judges can't enter.");
  if (!src || src.uid !== me.uid) throw new ValentineError(404, "That isn't one of your videos or lives.");
  if (!src.open) throw new ValentineError(409, "Only stories everyone can see can enter. Change who can see it to Everyone, then enter.");
  if (!src.ready) throw new ValentineError(409, kind === "live" ? "That live has ended. Enter a live while it's on." : "That video isn't ready yet. Try again in a minute.");
  if (Date.parse(src.at) < Date.parse(s.opensAt)) throw new ValentineError(409, "Only stories posted after the challenge opened can enter.");
  if (!src.tags.length) throw new ValentineError(409, "Add #NaLoveDoAm, #ForMyDayOnes or #NaMyPersonBeThis to it first.");
  const followers = (await db.collection("follows").where("username", "==", String(u.username)).count().get()).data().count;
  const at = now.toISOString();
  const entry = await db.runTransaction(async (t) => {
    const [cur, mine, who] = await Promise.all([t.get(entryRef(db, id)), t.get(db.collection("valentineEntries").where("uid", "==", me.uid)), t.get(entrantRef(db, me.uid))]);
    const had = cur.data() as EntryDoc | undefined;
    if (who.data()?.out) throw new ValentineError(403, "Your entries were taken out of the challenge. Write to us from the Contact page if you think that's wrong.");
    if (had?.status === "in") return had;
    if (had && had.status !== "withdrawn") throw new ValentineError(409, "That story was taken out of the challenge.");
    if (mine.docs.filter((d) => d.id !== id && d.data().status !== "withdrawn").length >= s.maxEntries) throw new ValentineError(409, `You can enter up to ${s.maxEntries} stories.`);
    const e: EntryDoc = { id, kind, ref, uid: me.uid, username: String(u.username), title: src.title, tags: src.tags, at: src.at, promisedAt: at, status: "in", keptGone: false };
    t.set(entryRef(db, id), e);
    if (!who.exists) t.set(entrantRef(db, me.uid), { uid: me.uid, username: String(u.username), enteredAt: at, followersAtEntry: followers, rising: followers < s.risingUnder, watched: 0, liked: 0, commented: 0, members: 0, waiting: 0, held: 0, points: 0, reachedAt: at } satisfies EntrantDoc);
    t.update(db.doc(PATH[kind](ref)), { valentine: true });
    return e;
  });
  boardCache.invalidate();
  return entry;
}
export async function withdraw(db: Firestore, uid: string, id: unknown): Promise<void> {
  const p = parseEntryId(id);
  const e = p ? ((await entryRef(db, String(id)).get()).data() as EntryDoc | undefined) : undefined;
  if (!p || !e || e.uid !== uid) throw new ValentineError(404, "That isn't one of your entries.");
  if (e.status !== "in") return;
  await entryRef(db, e.id).update({ status: "withdrawn" });
  await db.doc(PATH[p.kind](p.ref)).update({ valentine: FieldValue.delete() }).catch(() => {});
}

// ── What's kept for counting ──
// A NotesCube entry watched by a signed-in member (lib/cube/watch-server.ts countView): its own view count keeps no account.
export async function keepCubeViewer(db: Firestore, videoId: string, uid: string, now = new Date()): Promise<void> {
  await entryRef(db, entryId("cube", videoId)).collection("kept").doc(uid).set({ watched: true, at: now.toISOString() } satisfies Kept, { merge: true });
}
// An entered live is ending (lib/rooms-server.ts endRoom), before its people and chat are deleted: who watched long enough, liked and chatted.
export async function keepLive(db: Firestore, roomId: string, now = new Date()): Promise<number> {
  const s = await valentineSettings(db);
  const ref = db.doc(`communityRooms/${roomId}`);
  const [watch, chat, marks] = await Promise.all([watchOf(db, roomId, now), ref.collection("chat").select("from", "ev").limit(20_000).get(), ref.collection("marks").get()]);
  const by = new Map<string, Engaged>();
  for (const [uid, w] of watch) if (w.ms >= s.liveMinutes * 60_000) mergeEngaged(by, uid, { watched: true });
  for (const d of chat.docs) if (d.data().from && !d.data().ev) mergeEngaged(by, String(d.data().from), { commented: true });
  for (const d of marks.docs) if (d.id.startsWith("like_")) mergeEngaged(by, d.id.slice(5), { liked: true });
  const kept = entryRef(db, entryId("live", roomId)).collection("kept");
  const rows = [...by];
  for (let i = 0; i < rows.length; i += 400) {
    const b = db.batch();
    rows.slice(i, i + 400).forEach(([uid, p]) => b.set(kept.doc(uid), { ...p, at: now.toISOString() } satisfies Kept));
    await b.commit();
  }
  await entryRef(db, entryId("live", roomId)).update({ liveKept: true }).catch(() => {});
  return rows.length;
}

// ── Counting ──
// Everyone who watched, liked or commented on a creator's entries between opening and the end of counting, each once.
async function engagedWith(db: Firestore, entries: EntryDoc[], s: ValentineSettings): Promise<Map<string, Engaged>> {
  const by = new Map<string, Engaged>();
  const inTime = (at: unknown) => { const t = Date.parse(String(at ?? "")); return Number.isFinite(t) && t >= Date.parse(s.opensAt) && t <= Date.parse(s.countEndsAt); };
  await Promise.all(entries.map(async (e) => {
    if (e.kind === "clockit") {
      const p = db.doc(`mediaPosts/${e.ref}`);
      const [views, likes, comments] = await Promise.all([p.collection("views").get(), p.collection("reactions").get(), p.collection("mediaComments").select("uid", "createdAt", "removed").get()]);
      for (const d of views.docs) if (inTime(d.data().at)) mergeEngaged(by, d.id, { watched: true });
      for (const d of likes.docs) if (inTime(d.data().at)) mergeEngaged(by, d.id, { liked: true });
      for (const d of comments.docs) if (inTime(d.data().createdAt) && d.data().removed !== true) mergeEngaged(by, String(d.data().uid), { commented: true });
      return;
    }
    const kept = await entryRef(db, e.id).collection("kept").get();
    for (const d of kept.docs) { const k = d.data() as Kept; if (inTime(k.at)) mergeEngaged(by, d.id, { watched: k.watched, liked: k.liked, commented: k.commented }); }
    if (e.kind === "cube") {
      const [likes, comments] = await Promise.all([db.collection("cubeLikes").where("videoId", "==", e.ref).get(), db.collection(`cubeVideos/${e.ref}/cubeComments`).select("uid", "createdAt", "removed").get()]);
      for (const d of likes.docs) if (Number(d.data().value) === 1 && inTime(d.data().at)) mergeEngaged(by, String(d.data().uid), { liked: true });
      for (const d of comments.docs) if (inTime(d.data().createdAt) && d.data().removed !== true) mergeEngaged(by, String(d.data().uid), { commented: true });
    }
  }));
  return by;
}
type Check = { ok: boolean; why?: string; signals: Signal[] };
// Whether each account counts for this creator: a real adult member, not them, linked to them or staff, and under the hold-out bot score.
async function checkAccounts(db: Firestore, hostUid: string, uids: string[], s: ValentineSettings, now: Date, deps: ChallengeDeps, accts: Map<string, Account>): Promise<Map<string, Check>> {
  const out = new Map<string, Check>();
  if (!uids.length) return out;
  const [bank, dev, isThrowaway, bursts] = await Promise.all([linkedTo(db, hostUid, uids), deviceSignals(db, hostUid, uids, now), throwawayCheck(db), linkSignups(db, hostUid)]);
  for (const uid of uids) {
    const a = accts.get(uid)!;
    const ex = a.createdAt ? excluded(a, { hostUid, linked: bank.has(uid) || dev.linked.has(uid), at: now, minAgeDays: 0 }) : "gone";
    if (ex) { out.set(uid, { ok: false, why: ex, signals: [] }); continue; }
    const signals = accountSignals(a, isThrowaway);
    if (bursts.has(uid)) signals.push("linkBurst");
    if (dev.shared.has(uid)) signals.push("sharedDevice");
    if (dev.burst.has(uid)) signals.push("networkBurst");
    out.set(uid, verdictFor(score(signals), s) === "held" ? { ok: false, why: "held", signals } : { ok: true, signals });
  }
  return out;
}
export type MemberRow = { uid: string; username: string; status: "counted" | "waiting" | "held" | "not"; missing: Missing[]; why?: string; signals: Signal[]; joinedAt: string };
// The new members they brought (referrals/{uid}: the creator's link, or ?by= on a shared video or live), each decided afresh.
async function broughtBy(db: Firestore, uid: string, engaged: Map<string, Engaged>, s: ValentineSettings, now: Date, deps: ChallengeDeps): Promise<MemberRow[]> {
  const refs = await db.collection("referrals").where("referredBy", "==", uid).get();
  const from = Date.parse(s.opensAt), to = Date.parse(s.countEndsAt);
  const joined = new Map(refs.docs.map((d) => [d.id, String(d.data().referredAt ?? "")] as const).filter(([, at]) => { const t = Date.parse(at); return t >= from && t <= to; }));
  const ids = [...joined.keys()];
  if (!ids.length) return [];
  const [accts, users, grown] = await Promise.all([accountsOf(db, ids, deps), getMany(db, ids.map((i) => `users/${i}`)), getMany(db, ids.map((i) => `growthMembers/${i}`))]);
  const checks = await checkAccounts(db, uid, ids, s, now, deps, accts);
  // Did something themselves: liked or commented on an entry, or follows someone, or posted.
  const acted = async (i: string) => {
    const e = engaged.get(i);
    if (e?.commented || e?.liked) return true;
    const u = users.get(`users/${i}`);
    if (u?.postCount || u?.journalCount) return true;
    const [f, m] = await Promise.all([db.collection("follows").where("followerUid", "==", i).limit(1).get(), db.collection("mediaPosts").where("ownerUid", "==", i).limit(1).get()]);
    return !f.empty || !m.empty;
  };
  const rows: MemberRow[] = [];
  for (let k = 0; k < ids.length; k += 50) {
    rows.push(...await Promise.all(ids.slice(k, k + 50).map(async (i): Promise<MemberRow> => {
      const a = accts.get(i)!, u = users.get(`users/${i}`), c = checks.get(i)!;
      const base = { uid: i, username: String(u?.username ?? ""), signals: c.signals, joinedAt: joined.get(i)! };
      // Made before the challenge opened: not a new member, whatever the link says. An email not confirmed yet only waits.
      if (!(Date.parse(String(a.createdAt ?? "")) >= from)) return { ...base, status: "not", missing: [], why: "existing_member" };
      const onlyEmail = c.why === "held" && !a.emailVerified && verdictFor(score(c.signals.filter((x) => x !== "unverifiedEmail")), s) !== "held";
      if (!c.ok && !onlyEmail) return { ...base, status: c.why === "held" ? "held" : "not", missing: [], why: c.why };
      const missing = missingFor({
        joinedAt: base.joinedAt, emailVerified: a.emailVerified, username: !!u?.username, nameOrPhoto: !!(a.name?.trim() || a.avatar),
        seenDays: (grown.get(`growthMembers/${i}`)?.seenDays as string[] | undefined) ?? [], acted: await acted(i),
      }, s);
      return { ...base, status: missing.length ? "waiting" : "counted", missing };
    })));
  }
  return rows;
}
type Count = Tally & { waiting: number; held: number; rows: MemberRow[] };
async function countFor(db: Firestore, uid: string, s: ValentineSettings, now: Date, deps: ChallengeDeps): Promise<Count> {
  const entries = (await db.collection("valentineEntries").where("uid", "==", uid).get()).docs.map((d) => d.data() as EntryDoc).filter((e) => e.status === "in");
  const engaged = await engagedWith(db, entries, s);
  engaged.delete(uid);
  const ids = [...engaged.keys()];
  const accts = await accountsOf(db, ids, deps);
  const checks = await checkAccounts(db, uid, ids, s, now, deps, accts);
  const rows = entries.length ? await broughtBy(db, uid, engaged, s, now, deps) : [];
  const real = ids.filter((i) => checks.get(i)?.ok).map((i) => engaged.get(i)!);
  const t = tally(real, rows.filter((r) => r.status === "counted").length, s);
  return { ...t, waiting: rows.filter((r) => r.status === "waiting").length, held: ids.length - real.length + rows.filter((r) => r.status === "held").length, rows };
}
// Counts a creator again from scratch and keeps the numbers. After counting ends, the first count is the final one.
export async function recount(db: Firestore, uid: string, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<EntrantDoc> {
  const s = await valentineSettings(db);
  const e = (await entrantRef(db, uid).get()).data() as EntrantDoc | undefined;
  if (!e) throw new ValentineError(404, "You haven't entered yet.");
  if (e.final) return e;
  const c = await countFor(db, uid, s, now, deps);
  const members = db.collection(`valentineEntrants/${uid}/members`);
  for (let i = 0; i < c.rows.length; i += 400) {
    const b = db.batch();
    c.rows.slice(i, i + 400).forEach((r) => b.set(members.doc(r.uid), { ...r, at: now.toISOString() }));
    await b.commit();
  }
  const at = now.toISOString();
  const next: EntrantDoc = {
    ...e, watched: c.watched, liked: c.liked, commented: c.commented, members: c.members, waiting: c.waiting, held: c.held, points: c.points,
    reachedAt: c.points !== e.points ? at : e.reachedAt, countedAt: at,
    ...(now.getTime() > Date.parse(s.countEndsAt) ? { final: true } : {}),
  };
  if (c.members >= s.minMembers) { if (!e.fiveAt) next.fiveAt = at; } else delete next.fiveAt;
  await entrantRef(db, uid).set(next);
  boardCache.invalidate();
  return next;
}
const RECOUNT_MS = 3 * 3_600_000;
// The cron (app/api/cron/reminders): counts creators not counted for three hours, a few at a time; the show's reminders; and once the
// winners have been out for two weeks (the time to complain), who watched is deleted.
export async function sweepValentine(db: Firestore, now = new Date(), deps: ChallengeDeps = liveChallengeDeps, max = 15): Promise<number> {
  const s = await valentineSettings(db);
  const phase = phaseOf(s, now);
<<<<<<< HEAD
  if (phase === "hidden" || phase === "soon") return 0;
=======
  if (notYet(phase) || phase === "soon") return 0;
>>>>>>> push/valentine-visible
  let n = 0;
  if (phase !== "done") {
    const list = (await db.collection("valentineEntrants").get()).docs.map((d) => d.data() as EntrantDoc);
    const due = list.filter((e) => !e.final && !e.out && (!e.countedAt || now.getTime() - Date.parse(e.countedAt) >= RECOUNT_MS || now.getTime() > Date.parse(s.countEndsAt)))
      .sort((a, b) => (a.countedAt ?? "").localeCompare(b.countedAt ?? "")).slice(0, max);
    for (const e of due) { await recount(db, e.uid, now, deps).then(() => n++).catch((err) => console.error("[valentine] count", e.uid, err)); }
  }
  const show = Date.parse(s.showAt) - now.getTime();
  if (show <= 30 * 60_000 && show > -60 * 60_000) {
    const waiting = await db.collection("valentineReminders").where("sent", "==", false).limit(400).get();
    for (const d of waiting.docs) {
      await d.ref.update({ sent: true });
      await notifyBell({ uid: d.id, type: "challenge", linkHref: "/valentine/show", message: "The Valentine show is about to start. Come and tap for your favourite creator." }).catch(() => {});
      n++;
    }
  }
  if (now.getTime() > Date.parse(s.winnersAt) + 14 * 86_400_000) n += await dropKept(db);
  return n;
}
async function dropKept(db: Firestore): Promise<number> {
  const left = (await db.collection("valentineEntries").where("keptGone", "==", false).limit(20).get()).docs;
  for (const d of left) { await db.recursiveDelete(d.ref.collection("kept")); await d.ref.update({ keptGone: true }); }
  return left.length;
}

// ── The board, cached for five minutes ──
const boardCache = ttlCache(300_000, async (): Promise<EntrantDoc[]> => (await DB.collection("valentineEntrants").get()).docs.map((d) => d.data() as EntrantDoc));
const board = (db: Firestore) => { DB = db; return boardCache(); };

// ── The public pages ──
export type Person = { uid: string; username: string; name: string; avatar: string };
async function peopleOf(db: Firestore, uids: string[]): Promise<Person[]> {
  const got = await getMany(db, uids.map((u) => `users/${u}`));
  return uids.flatMap((u) => { const d = got.get(`users/${u}`); return d?.username ? [{ uid: u, username: String(d.username), name: String(d.displayName || d.username), avatar: String(d.avatar ?? "") }] : []; });
}
export type PublicValentine = {
  phase: ValentinePhase; settings: Omit<ValentineSettings, "judges" | "flagAt" | "holdAt">; creators: number;
  contenders: (Person & { group: "top" | "rising" })[]; champion: Person | null; winners: { prize: PrizeId; username: string; name: string; href?: string }[];
};
export async function publicValentine(db: Firestore, now = new Date()): Promise<PublicValentine> {
  const s = await valentineSettings(db);
  const { judges: _j, flagAt: _f, holdAt: _h, ...settings } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
  const phase = phaseOf(s, now);
<<<<<<< HEAD
  if (phase === "hidden") return { phase, settings, creators: 0, contenders: [], champion: null, winners: [] };
=======
  if (notYet(phase)) return { phase, settings, creators: 0, contenders: [], champion: null, winners: [] };
>>>>>>> push/valentine-visible
  const [list, contenders, champion, prizes] = await Promise.all([
    board(db), peopleOf(db, s.show.contenders), s.show.champion ? peopleOf(db, [s.show.champion]).then((p) => p[0] ?? null) : null,
    db.collection("valentinePrizes").where("announced", "==", true).get(),
  ]);
  return {
    phase, settings, creators: list.filter((e) => !e.out).length,
    // Named in order: the two Top creators, then the two Rising ones (contendersOf).
    contenders: contenders.map((p) => ({ ...p, group: s.show.contenders.indexOf(p.uid) < 2 ? "top" as const : "rising" as const })), champion,
    winners: prizes.docs.map((d) => d.data() as PrizeDoc).filter((p) => p.status !== "cancelled").map((p) => { const e = p.entry ? parseEntryId(p.entry) : null; return { prize: p.prize, username: p.username, name: p.name, ...(e ? { href: entryHref(e.kind, e.ref) } : {}) }; }),
  };
}

// A creator's own page: their numbers, their entries, and what else they could enter. Never who wasn't counted or why.
export type MyValentine = {
  phase: ValentinePhase; settings: PublicValentine["settings"]; username: string;
  entrant: Pick<EntrantDoc, "watched" | "liked" | "commented" | "members" | "waiting" | "points" | "rising" | "countedAt" | "final"> | null; out: string | null;
  rank: ReturnType<typeof rankOf>; entries: (Pick<EntryDoc, "id" | "kind" | "title" | "tags" | "status"> & { href: string })[]; enterable: Enterable[];
  reminded: boolean; judge: boolean; prizes: { prize: PrizeId; status: PrizeDoc["status"]; given: PrizeDoc["given"]; claimBy: string }[];
};
export async function myValentine(db: Firestore, uid: string, now = new Date()): Promise<MyValentine> {
  const s = await valentineSettings(db);
  const pub = await publicValentine(db, now);
<<<<<<< HEAD
  if (pub.phase === "hidden") throw new ValentineError(404, "Not found.");
=======
  if (notYet(pub.phase)) throw new ValentineError(404, "Not found.");
>>>>>>> push/valentine-visible
  const [u, me, entries, can, list, rem, prizes] = await Promise.all([
    db.doc(`users/${uid}`).get().then((d) => d.data()), entrantRef(db, uid).get().then((d) => d.data() as EntrantDoc | undefined),
    db.collection("valentineEntries").where("uid", "==", uid).get(), pub.phase === "open" ? enterable(db, uid, s) : [], board(db), db.doc(`valentineReminders/${uid}`).get(),
    db.collection("valentinePrizes").where("uid", "==", uid).get(),
  ]);
  return {
    phase: pub.phase, settings: pub.settings, username: String(u?.username ?? ""),
    entrant: me ? { watched: me.watched, liked: me.liked, commented: me.commented, members: me.members, waiting: me.waiting, points: me.points, rising: me.rising, ...(me.countedAt ? { countedAt: me.countedAt } : {}), ...(me.final ? { final: true } : {}) } : null,
    out: me?.out ? me.outWhy || "Your entries were taken out of the challenge." : null, rank: rankOf(list, uid),
    entries: entries.docs.map((d) => d.data() as EntryDoc).filter((e) => e.status !== "withdrawn").map((e) => ({ id: e.id, kind: e.kind, title: e.title, tags: e.tags, status: e.status, href: entryHref(e.kind, e.ref) })),
    enterable: can, reminded: rem.exists, judge: s.judges.includes(String(u?.username ?? "").toLowerCase()),
    prizes: prizes.docs.map((d) => d.data() as PrizeDoc).filter((p) => p.announced).map((p) => ({ prize: p.prize, status: p.status, given: p.given, claimBy: p.claimBy })),
  };
}
export async function recountMine(db: Firestore, uid: string, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<{ note?: string }> {
  const e = (await entrantRef(db, uid).get()).data() as EntrantDoc | undefined;
  if (!e) throw new ValentineError(404, "Enter a story first.");
  if (e.final) return { note: "Counting has ended, so these are your final numbers." };
  if (e.countedAt && now.getTime() - Date.parse(e.countedAt) < 10 * 60_000) return { note: "Counted in the last 10 minutes." };
  await recount(db, uid, now, deps);
  return {};
}
export async function remindMe(db: Firestore, uid: string, now = new Date()): Promise<void> {
<<<<<<< HEAD
  if (phaseOf(await valentineSettings(db), now) === "hidden") throw new ValentineError(404, "Not found.");
=======
  if (notYet(phaseOf(await valentineSettings(db), now))) throw new ValentineError(404, "Not found.");
>>>>>>> push/valentine-visible
  const ref = db.doc(`valentineReminders/${uid}`);
  if (!(await ref.get()).exists) await ref.set({ uid, sent: false, at: now.toISOString() });
}

// ── "This story is about me" ──
export type RequestDoc = { id: string; entry: string; entryTitle: string; ownerUid: string; ownerUsername: string; name: string; contact: string; why: string; byUid?: string; at: string; dueAt: string; status: RequestStatus; note?: string; decidedBy?: string; decidedAt?: string; prev?: string };
export async function askAbout(db: Firestore, input: { entry?: unknown; name?: unknown; contact?: unknown; why?: unknown }, byUid: string | null, now = new Date()): Promise<{ id: string }> {
<<<<<<< HEAD
  if (phaseOf(await valentineSettings(db), now) === "hidden") throw new ValentineError(404, "Not found.");
=======
  if (notYet(phaseOf(await valentineSettings(db), now))) throw new ValentineError(404, "Not found.");
>>>>>>> push/valentine-visible
  const e = parseEntryId(input.entry) ? ((await entryRef(db, String(input.entry)).get()).data() as EntryDoc | undefined) : undefined;
  if (!e || e.status === "withdrawn") throw new ValentineError(404, "That story isn't in the challenge.");
  const name = line(input.name).slice(0, 80), contact = line(input.contact), why = String(input.why ?? "").trim().slice(0, REQUEST_MAX);
  if (!name) throw new ValentineError(400, "Tell us your name.");
  if (!/^\S+@\S+\.\S+$|^\+?[\d\s-]{7,20}$/.test(contact)) throw new ValentineError(400, "Give an email or phone number, so we can answer you.");
  if (why.length < 10) throw new ValentineError(400, "Tell us which part is about you.");
  const ref = db.collection("valentineRequests").doc();
  await ref.set({ id: ref.id, entry: e.id, entryTitle: e.title, ownerUid: e.uid, ownerUsername: e.username, name, contact, why, ...(byUid ? { byUid } : {}), at: now.toISOString(), dueAt: new Date(now.getTime() + REQUEST_HOURS * 3_600_000).toISOString(), status: "open" } satisfies RequestDoc);
  return { id: ref.id };
}
// A person's decision. hidden: the post is hidden while they look. kept: it stays (and comes back if it was hidden). removed: it stays
// hidden and its points go. The storyteller hears what happened, never who asked.
const HIDE: Record<EntryKind, { field: string; hidden: Record<string, unknown> }> = {
  clockit: { field: "status", hidden: { status: "rejected", rejectedReason: "Hidden while we look at a request from someone in this story." } },
  cube: { field: "visibility", hidden: { visibility: "private" } },
  live: { field: "", hidden: {} },
};
export async function decideRequest(db: Firestore, by: string, id: unknown, decision: unknown, note: unknown, now = new Date()): Promise<RequestDoc> {
  const ref = db.doc(`valentineRequests/${String(id ?? "-")}`);
  const r = (await ref.get()).data() as RequestDoc | undefined;
  if (!r) throw new ValentineError(404, "No such request.");
  if (decision !== "hidden" && decision !== "kept" && decision !== "removed") throw new ValentineError(400, "Hide it, keep it or take it down.");
  if (r.status === "kept" || r.status === "removed") throw new ValentineError(409, "That one is already decided.");
  const p = parseEntryId(r.entry)!, post = db.doc(PATH[p.kind](p.ref)), h = HIDE[p.kind];
  const update: Partial<RequestDoc> = { status: decision, note: line(note), decidedBy: by, decidedAt: now.toISOString() };
  if (decision !== "kept" && !r.prev && h.field) {
    const cur = (await post.get()).data();
    if (cur) { update.prev = String(cur[h.field] ?? ""); await post.update(h.hidden); }
  }
  if (decision === "kept" && r.prev && h.field) await post.update({ [h.field]: r.prev, ...(p.kind === "clockit" ? { rejectedReason: FieldValue.delete() } : {}) }).catch(() => {});
  await entryRef(db, r.entry).update({ status: decision === "kept" ? "in" : decision === "hidden" ? "hidden" : "removed" });
  await ref.update(update);
  await log(db, by, "request", { id: r.id, entry: r.entry, decision, note: update.note }, now);
  const say = { hidden: "We've hidden your Valentine story for now, because someone says it's about them. A person is looking at it.", kept: "Your Valentine story stays up.", removed: "We've taken your Valentine story down, because someone in it hadn't agreed. Its points are gone too." }[decision];
  if (decision !== "kept" || r.prev) await notifyBell({ uid: r.ownerUid, type: "challenge", linkHref: "/valentine/points", message: say }).catch(() => {});
  return { ...r, ...update };
}

// ── The judges ──
export type JudgeRow = { id: string; title: string; username: string; tags: ValentineTag[]; href: string; mine: Mark | null };
async function judgeName(db: Firestore, uid: string, s: ValentineSettings): Promise<void> {
  const name = String((await db.doc(`users/${uid}`).get()).data()?.username ?? "").toLowerCase();
  if (!name || !s.judges.includes(name)) throw new ValentineError(403, "This page is for the challenge's judges.");
}
export async function judgeList(db: Firestore, uid: string): Promise<JudgeRow[]> {
  await judgeName(db, uid, await valentineSettings(db));
  return (await db.collection("valentineEntries").where("status", "==", "in").get()).docs.map((d) => d.data() as EntryDoc).sort((a, b) => a.promisedAt.localeCompare(b.promisedAt))
    .map((e) => ({ id: e.id, title: e.title, username: e.username, tags: e.tags, href: entryHref(e.kind, e.ref), mine: e.marks?.[uid] ?? null }));
}
export async function judgeMark(db: Firestore, uid: string, id: unknown, marks: unknown, now = new Date()): Promise<Mark> {
  const s = await valentineSettings(db);
  await judgeName(db, uid, s);
<<<<<<< HEAD
  if (["soon", "hidden", "done"].includes(phaseOf(s, now))) throw new ValentineError(409, "Judging isn't open.");
=======
  if (["soon", "teaser", "hidden", "done"].includes(phaseOf(s, now))) throw new ValentineError(409, "Judging isn't open.");
>>>>>>> push/valentine-visible
  const m = cleanMark(marks);
  if (typeof m === "string") throw new ValentineError(400, m);
  const e = parseEntryId(id) ? ((await entryRef(db, String(id)).get()).data() as EntryDoc | undefined) : undefined;
  if (!e || e.status !== "in") throw new ValentineError(404, "That story isn't in the challenge.");
  await entryRef(db, e.id).update({ [`marks.${uid}`]: m });
  return m;
}

// ── Admin ──
export type PrizeDoc = {
  id: string; prize: PrizeId; uid: string; username: string; name: string; entry?: string; status: "named" | "done" | "cancelled"; announced: boolean;
  given: { credit?: string; plan?: string; kit?: string; hailna?: string }; claimBy: string; at: string; by: string; note?: string;
};
const judgedOf = (entries: EntryDoc[]): Judged[] => entries.filter((e) => e.status === "in" && e.marks).map((e) => ({ entry: e.id, uid: e.uid, tags: e.tags.length, marks: Object.values(e.marks!) }));
export type AdminValentine = {
  settings: ValentineSettings; phase: ValentinePhase; entrants: EntrantDoc[]; entries: (EntryDoc & { average: number; judged: number; href: string })[]; requests: RequestDoc[];
  prizes: PrizeDoc[]; proposed: (Winner & { username: string })[]; suggested: string[]; ready: string[]; log: { op: string; byUid: string; at: string; note?: string }[];
};
export async function adminValentine(db: Firestore, now = new Date()): Promise<AdminValentine> {
  const s = await valentineSettings(db);
  const [en, es, rq, pr, lg] = await Promise.all([
    db.collection("valentineEntrants").get(), db.collection("valentineEntries").get(), db.collection("valentineRequests").get(), db.collection("valentinePrizes").get(),
    db.collection("valentineLog").orderBy("at", "desc").limit(30).get(),
  ]);
  const entrants = en.docs.map((d) => d.data() as EntrantDoc).sort(byPoints);
  const entries = es.docs.map((d) => d.data() as EntryDoc);
  const names = new Map(entrants.map((e) => [e.uid, e.username]));
  const ready = [
    ...(now.getTime() <= Date.parse(s.countEndsAt) ? ["Counting hasn't ended yet."] : []),
    ...(entrants.some((e) => !e.out && !e.final) && now.getTime() > Date.parse(s.countEndsAt) ? ["Some creators still need their final count (press Recount, or wait for the hourly run)."] : []),
    ...(judgedOf(entries).length ? [] : ["No story has been judged yet."]),
    ...(rq.docs.some((d) => d.data().status === "open" || d.data().status === "hidden") ? ["A \"This story is about me\" request is still open."] : []),
  ];
  return {
    settings: s, phase: phaseOf(s, now), entrants,
    entries: entries.map((e) => ({ ...e, average: averageMark(Object.values(e.marks ?? {})), judged: Object.keys(e.marks ?? {}).length, href: entryHref(e.kind, e.ref) })).sort((a, b) => b.average - a.average || b.promisedAt.localeCompare(a.promisedAt)),
    requests: rq.docs.map((d) => d.data() as RequestDoc).sort((a, b) => a.at.localeCompare(b.at)), prizes: pr.docs.map((d) => d.data() as PrizeDoc),
    proposed: winnersOf(entrants, judgedOf(entries), s).map((w) => ({ ...w, username: names.get(w.uid) ?? "" })), suggested: contendersOf(entrants), ready,
    log: lg.docs.map((d) => d.data() as AdminValentine["log"][number]),
  };
}
export async function adminMembers(db: Firestore, uid: string): Promise<MemberRow[]> {
  return (await db.collection(`valentineEntrants/${String(uid)}/members`).get()).docs.map((d) => d.data() as MemberRow).sort((a, b) => a.status.localeCompare(b.status) || a.joinedAt.localeCompare(b.joinedAt));
}
export async function setOut(db: Firestore, by: string, uid: unknown, out: unknown, why: unknown, now = new Date()): Promise<void> {
  const ref = entrantRef(db, String(uid ?? "-"));
  if (!(await ref.get()).exists) throw new ValentineError(404, "Not an entrant.");
  if (out === true && !line(why)) throw new ValentineError(400, "Say why: they see the reason.");
  await ref.update(out === true ? { out: true, outWhy: line(why) } : { out: FieldValue.delete(), outWhy: FieldValue.delete() });
  boardCache.invalidate();
  await log(db, by, out === true ? "out" : "back", { uid: String(uid), note: line(why) }, now);
}
// Names the winners the counting proposes, after every check is clear. Named once; correct one by cancelling its prize.
export async function nameWinners(db: Firestore, by: string, now = new Date()): Promise<PrizeDoc[]> {
  const v = await adminValentine(db, now);
  if (v.prizes.some((p) => p.status !== "cancelled")) throw new ValentineError(409, "The winners are named already.");
  if (v.ready.length) throw new ValentineError(409, v.ready[0]);
  if (!v.proposed.length) throw new ValentineError(409, "Nobody has qualified.");
  const who = new Map((await peopleOf(db, v.proposed.map((w) => w.uid))).map((p) => [p.uid, p]));
  const claimBy = new Date(now.getTime() + 30 * 86_400_000).toISOString();
  const docs = v.proposed.map((w): PrizeDoc => ({ id: `${w.prize}_${w.uid}`, prize: w.prize, uid: w.uid, username: who.get(w.uid)?.username ?? w.username, name: who.get(w.uid)?.name ?? w.username, ...(w.entry ? { entry: w.entry } : {}), status: "named", announced: false, given: {}, claimBy, at: now.toISOString(), by }));
  for (let i = 0; i < docs.length; i += 400) { const b = db.batch(); docs.slice(i, i + 400).forEach((p) => b.set(db.doc(`valentinePrizes/${p.id}`), p)); await b.commit(); }
  await log(db, by, "winners", { note: docs.map((d) => `${d.prize} @${d.username}`).join(", ").slice(0, 900) }, now);
  return docs;
}
// Shows the named winners on /valentine and tells each of them.
export async function announceWinners(db: Firestore, by: string, now = new Date()): Promise<number> {
  const list = (await db.collection("valentinePrizes").get()).docs.map((d) => d.data() as PrizeDoc).filter((p) => p.status !== "cancelled" && !p.announced);
  for (const p of list) {
    await db.doc(`valentinePrizes/${p.id}`).update({ announced: true });
    await notifyBell({ uid: p.uid, type: "challenge", linkHref: "/valentine/points", message: `You won in the Valentine challenge: ${PRIZES[p.prize].label}. Open your points page to see your prize.` }).catch(() => {});
  }
  await log(db, by, "announce", { note: `${list.length} winners` }, now);
  return list.length;
}
const prizeOf = async (db: Firestore, id: unknown) => {
  const p = (await db.doc(`valentinePrizes/${String(id ?? "-")}`).get()).data() as PrizeDoc | undefined;
  if (!p) throw new ValentineError(404, "No such prize.");
  if (p.status === "cancelled") throw new ValentineError(409, "That prize was cancelled.");
  return p;
};
const allGiven = (p: PrizeDoc) => { const w = PRIZES[p.prize]; return (!w.creditKobo || !!p.given.credit) && (!w.planMonths || !!p.given.plan) && (!w.kit || !!p.given.kit) && (!w.hailna || !!p.given.hailna); };
// Finance gives the ads credit (Bonus Credits, 90 days) once, after the winner is checked for good standing.
export async function giveCredit(db: Firestore, by: string, id: unknown, now = new Date()): Promise<PrizeDoc> {
  const p = await prizeOf(db, id);
  const why = await standingReasons(db, p.uid);
  if (why.length) throw new ValentineError(409, `It waits: ${why.join("; ")}.`);
  const ref = db.doc(`valentinePrizes/${p.id}`), w = PRIZES[p.prize];
  await db.runTransaction(async (t) => {
    const [cur, wallet] = await Promise.all([t.get(ref), t.get(walletDoc(db, p.uid))]);
    if ((cur.data() as PrizeDoc).given.credit) throw new ValentineError(409, "Given already.");
    grantBonus(t, db, p.uid, wallet.data(), w.creditKobo, `Valentine challenge: ${w.label}`, `valentine_${p.id}`, now, "challenge");
    t.update(ref, { "given.credit": now.toISOString() });
  });
  return settle(db, by, p.id, "credit", now);
}
// The Business plan for its months. It rides on the trial fields like a promo plan (lib/promos-server.ts), so it ends by itself. Someone
// already paying for a plan, or on a longer one, is left alone: the team agrees something with them by hand.
export async function givePlan(db: Firestore, by: string, id: unknown, now = new Date()): Promise<PrizeDoc> {
  const p = await prizeOf(db, id);
  const w = PRIZES[p.prize];
  if (!w.planMonths) throw new ValentineError(409, "This prize has no plan.");
  const why = await standingReasons(db, p.uid);
  if (why.length) throw new ValentineError(409, `It waits: ${why.join("; ")}.`);
  const ref = db.doc(`valentinePrizes/${p.id}`), uref = db.doc(`users/${p.uid}`);
  await db.runTransaction(async (t) => {
    const [cur, u, sub] = await Promise.all([t.get(ref), t.get(uref), t.get(db.doc(`tierSubscriptions/${p.uid}`))]);
    if ((cur.data() as PrizeDoc).given.plan) throw new ValentineError(409, "Given already.");
    const d = u.data() ?? {};
    const until = addMonths(undefined, now, w.planMonths);
    if (sub.data()?.status === "active") throw new ValentineError(409, "They already pay for a plan. Agree the prize with them, then mark it as given.");
    if (d.trialUntil && Date.parse(d.trialUntil) > now.getTime() && (d.trialTier === "enterprise" || Date.parse(d.trialUntil) >= Date.parse(until))) throw new ValentineError(409, "They already have a plan as good, for longer. Agree the prize with them, then mark it as given.");
    if (!d.accountTier || d.accountTier === "standard") throw new ValentineError(409, "Plans are for publishers: they switch to Free Basic first (Settings → Plan).");
    if (d.accountTier === "enterprise" && !d.trialUntil) throw new ValentineError(409, "Their account already has a higher plan. Agree the prize with them, then mark it as given.");
    t.set(uref, { accountTier: "business", trialTier: "business", trialUntil: until, trialSource: "promo:valentine-2027", trialReminderSent: FieldValue.delete() }, { merge: true });
    t.update(ref, { "given.plan": now.toISOString() });
  });
  return settle(db, by, p.id, "plan", now);
}
// What happens away from the site: the kit was sent, the Hail-Na message recorded, or a plan agreed by hand.
export async function markGiven(db: Firestore, by: string, id: unknown, what: unknown, note: unknown, now = new Date()): Promise<PrizeDoc> {
  const p = await prizeOf(db, id);
  if (what !== "kit" && what !== "hailna" && what !== "plan") throw new ValentineError(400, "Unknown step.");
  if (what === "plan" && !line(note)) throw new ValentineError(400, "Say what you agreed instead of the plan.");
  await db.doc(`valentinePrizes/${p.id}`).update({ [`given.${what}`]: now.toISOString(), ...(line(note) ? { note: line(note) } : {}) });
  return settle(db, by, p.id, String(what), now);
}
async function settle(db: Firestore, by: string, id: string, step: string, now: Date): Promise<PrizeDoc> {
  const ref = db.doc(`valentinePrizes/${id}`);
  const p = (await ref.get()).data() as PrizeDoc;
  if (allGiven(p) && p.status !== "done") { await ref.update({ status: "done" }); p.status = "done"; }
  await log(db, by, `given:${step}`, { note: `${p.prize} @${p.username}` }, now);
  return p;
}
export async function cancelPrize(db: Firestore, by: string, id: unknown, note: unknown, now = new Date()): Promise<void> {
  const p = await prizeOf(db, id);
  if (Object.keys(p.given).length) throw new ValentineError(409, "Part of this prize was given already.");
  if (!line(note)) throw new ValentineError(400, "Say why.");
  await db.doc(`valentinePrizes/${p.id}`).update({ status: "cancelled", announced: false, note: line(note) });
  await log(db, by, "cancel", { note: `${p.prize} @${p.username}: ${line(note)}` }, now);
}
// After a cancelled prize, it goes to the next person who qualifies. They're picked by the team from the list and named here.
export async function nameOne(db: Firestore, by: string, prize: unknown, uid: unknown, now = new Date()): Promise<PrizeDoc> {
  if (!(String(prize) in PRIZES)) throw new ValentineError(400, "Which prize?");
  const e = (await entrantRef(db, String(uid ?? "-")).get()).data() as EntrantDoc | undefined;
  if (!e || e.out) throw new ValentineError(404, "They aren't in the challenge.");
  const all = (await db.collection("valentinePrizes").get()).docs.map((d) => d.data() as PrizeDoc).filter((p) => p.status !== "cancelled");
  if (prize !== "thanks" && all.some((p) => p.prize === prize)) throw new ValentineError(409, "That prize has a winner. Cancel it first.");
  if (all.some((p) => p.uid === e.uid)) throw new ValentineError(409, "They have a prize already.");
  const [who] = await peopleOf(db, [e.uid]);
  const p: PrizeDoc = { id: `${prize}_${e.uid}`, prize: prize as PrizeId, uid: e.uid, username: e.username, name: who?.name ?? e.username, status: "named", announced: false, given: {}, claimBy: new Date(now.getTime() + 30 * 86_400_000).toISOString(), at: now.toISOString(), by };
  await db.doc(`valentinePrizes/${p.id}`).set(p);
  await log(db, by, "named", { note: `${p.prize} @${p.username}` }, now);
  return p;
}

// Deleting an account takes its place in the challenge with it (lib/account-server.ts).
export async function dropValentine(db: Firestore, uid: string): Promise<void> {
  const mine = await db.collection("valentineEntries").where("uid", "==", uid).get();
  for (const d of mine.docs) await db.recursiveDelete(d.ref);
  await db.recursiveDelete(entrantRef(db, uid));
  await db.doc(`valentineReminders/${uid}`).delete();
}
export type { Entrant };
