import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { createHash } from "crypto";
import { CommunityError } from "./community-server";
import { getAdminApp } from "./firebase-admin";
import { setting } from "./config";
import { checkOnly } from "./content-checks-server";
import { addFanPoints, topFanList } from "./fans-server";
import { onClockit } from "./live-destinations";
import { isRoomMod, listenerCap, roomSettings, type RoomDoc, type RoomSettings } from "./rooms";
import { keptOffLists } from "./young";
import {
  NEW_ACCOUNT_DAYS, NO_PARTS, POP_ROWS, POP_WEIGHT_MS, POP_WINDOW_MIN, TAP_BATCH_MAX, addPoints, commentMark, giftPopPoints, inWindow, keepsPoints, minuteOf, onBoard, rankLives, scoreOf, shardField, shardFor, shardIds, topLiveOf,
  type PopBoard, type PopHost, type PopKind, type PopParts, type PopPerson, type PopRow, type PopShard, type PopWeight, type Ranked, type TopLive,
} from "./live-popularity";

// Live popularity on the server (lib/live-popularity.ts says what counts; docs/LIVE_POPULARITY.md). All of it is server-only in
// firestore.rules:
//   communityRooms/{id}/pop/{uid}      what one person added in the last ten minutes, and what their points are worth (their limits)
//   communityRooms/{id}/popShards/{x}  the live's counters by minute, spread over ten documents per ten minutes
//   liveScores/{id}                    the live's points now, brought up to date on the host's heartbeat (every ~20 s)
//   liveRanking/top                    whose turn it is to be shown to members online, and when each turn began
// The first two and the score go when the live ends. An action costs one small read and two writes, and none once that person's points
// are full for now (remembered in memory), so a busy live costs cents. Nothing here is written on the room document.

// ── Who is adding points ──
export type PopAuth = { emailVerified: boolean; createdAt: number };
export type PopDeps = { auth: (uid: string) => Promise<PopAuth | null>; check: typeof checkOnly };
const realDeps: PopDeps = {
  auth: async (uid) => {
    if (setting("FIRESTORE_EMULATOR_HOST") && !setting("FIREBASE_AUTH_EMULATOR_HOST")) return null; // tests with no sign-in system
    const u = await getAuth(getAdminApp()).getUser(uid).catch(() => null);
    return u ? { emailVerified: u.emailVerified === true, createdAt: Date.parse(u.metadata.creationTime) || 0 } : null;
  },
  check: checkOnly,
};
let injected: Partial<PopDeps> | null = null;
export const setPopDeps = (d: Partial<PopDeps> | null) => { injected = d; };
const deps = (): PopDeps => ({ ...realDeps, ...injected });

const roomRef = (db: Firestore, id: string) => db.doc(`communityRooms/${id}`);
const VALID_ID = /^[A-Za-z0-9_-]{1,80}$/;
async function weightOf(db: Firestore, uid: string, now: number): Promise<PopWeight> {
  const [u, a] = await Promise.all([db.doc(`users/${uid}`).get().then((d) => d.data()), deps().auth(uid)]);
  if (!u || u.suspended === true || u.kid === true || uid.startsWith("kid_") || !a?.emailVerified) return "none";
  return now - a.createdAt < NEW_ACCOUNT_DAYS * 86_400_000 ? "new" : "full";
}
// Nothing for your own live: the host, whoever is on stage and the moderators.
const runsIt = (r: Pick<RoomDoc, "hostUid" | "speakers" | "mods">, uid: string) => uid === r.hostUid || r.speakers.includes(uid) || isRoomMod(r, uid);

// People whose points of a kind are full for now, so their next action costs nothing here (per server; the record itself is the limit).
const full = new Map<string, number>();
const fullKey = (roomId: string, uid: string, kind: PopKind) => `${roomId}|${uid}|${kind}`;
const isFull = (k: string, now: number) => { const t = full.get(k); if (t === undefined) return false; if (t > now) return true; full.delete(k); return false; };
export const resetPopMemory = () => { full.clear(); lives = null; };

export type Added = { points: number; full: boolean; until?: number }; // until: when more of this kind can count again
export async function awardPop(db: Firestore, a: { roomId: string; uid: string; kind: PopKind; n?: number; mark?: string }, now = new Date()): Promise<Added> {
  const t0 = now.getTime(), k = fullKey(a.roomId, a.uid, a.kind);
  if (isFull(k, t0)) return { points: 0, full: true, until: full.get(k) };
  const ref = roomRef(db, a.roomId).collection("pop").doc(a.uid);
  const cur = (await ref.get()).data() as PopPerson | undefined;
  const w = cur && t0 - cur.wAt < POP_WEIGHT_MS ? cur.w : await weightOf(db, a.uid, t0);
  if (w === "none") {
    if (!cur || cur.w !== "none" || t0 - cur.wAt >= POP_WEIGHT_MS) await ref.set({ w, wAt: t0, last: t0 } satisfies PopPerson);
    full.set(k, t0 + POP_WEIGHT_MS);
    return { points: 0, full: true, until: t0 + POP_WEIGHT_MS };
  }
  const out = await db.runTransaction(async (t) => {
    const p = (await t.get(ref)).data() as PopPerson | undefined;
    const base: PopPerson = p && p.w !== "none" ? { ...p, ...(p.w !== w ? { w, wAt: t0 } : {}) } : { w, wAt: t0, last: t0 };
    if (!cur || t0 - cur.wAt >= POP_WEIGHT_MS) base.wAt = t0;
    const r = addPoints(base, a.kind, a.n ?? 1, t0, a.mark);
    // act: when they last added points, for how many different people are active (accounts over a week old).
    t.set(ref, { ...r.next, ...(r.points > 0 && w === "full" ? { act: t0 } : {}) });
    if (r.points > 0) t.set(roomRef(db, a.roomId).collection("popShards").doc(shardFor(t0)), { [String(minuteOf(t0))]: { [shardField(a.kind, w)]: FieldValue.increment(r.points) } }, { merge: true });
    return r;
  });
  if (!out.full) return { points: out.points, full: false };
  const first = Math.min(...Object.entries(out.next.m ?? {}).filter(([min, v]) => v[a.kind] && inWindow(Number(min), t0)).map(([min]) => Number(min)));
  const until = (first + POP_WINDOW_MIN) * 60_000;
  if (Number.isFinite(until)) { if (full.size > 50_000) full.clear(); full.set(k, until); }
  return { points: out.points, full: true, ...(Number.isFinite(until) ? { until } : {}) };
}

// Something a member did in a live: popularity points for the live, and, in a live on ClockIt-Na, fan points on ClockIt-Na's own list
// (lib/fans-server.ts, with its own daily caps). Never throws and never holds up what they did.
export async function countInLive(db: Firestore, roomId: string, r: RoomDoc, uid: string, kind: "taps" | "comments" | "reactions" | "shares", o: { n?: number; text?: string } = {}, now = new Date()): Promise<Added> {
  try {
    if (!uid || r.status !== "live" || !keepsPoints(r) || uid === r.hostUid) return { points: 0, full: true };
    const crew = runsIt(r, uid);
    const a = crew ? { points: 0, full: true } : await awardPop(db, { roomId, uid, kind, n: o.n, ...(kind === "comments" ? { mark: markOf(o.text ?? "") } : {}) }, now);
    if (kind !== "taps" && (a.points > 0 || crew) && onClockit(r.profile)) await addFanPoints(db, r.hostUid, uid, { action: kind === "comments" ? "comment" : kind === "shares" ? "share" : "reaction" }, now, "clockit").catch(() => 0);
    return a;
  } catch (e) { console.error("[live popularity]", kind, e); return { points: 0, full: false }; }
}
const markOf = (text: string) => createHash("sha256").update(commentMark(text) || text).digest("hex").slice(0, 10);

// A gift paid in a live (lib/payments.ts notifyGift): counted for whoever paid, anonymous or not (nothing on screen says who).
export async function countGiftInLive(db: Firestore, g: { liveId: string; fromUid: string; kobo: number }, now = new Date()): Promise<number> {
  if (!VALID_ID.test(g.liveId) || !g.fromUid) return 0;
  const r = (await roomRef(db, g.liveId).get()).data() as RoomDoc | undefined;
  if (!r || r.status !== "live" || !keepsPoints(r) || runsIt(r, g.fromUid)) return 0;
  return (await awardPop(db, { roomId: g.liveId, uid: g.fromUid, kind: "gifts", n: giftPopPoints(g.kobo) }, now)).points;
}

// { action: "hearts", id, n }: a viewer's hearts since the last batch (components/lives/LivePlayer.tsx, about every ten seconds). They
// have to be in the live. until: their taps are full, so the browser stops sending till then.
export async function sendHearts(db: Firestore, uid: string, id: unknown, n: unknown, now = new Date()): Promise<{ points: number; until?: number }> {
  const roomId = String(id ?? "");
  if (!VALID_ID.test(roomId)) throw new CommunityError(404, "That live wasn't found.");
  const k = fullKey(roomId, uid, "taps");
  if (isFull(k, now.getTime())) return { points: 0, until: full.get(k) };
  const r = (await roomRef(db, roomId).get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
  const taps = Math.min(TAP_BATCH_MAX, Math.max(0, Math.floor(Number(n)) || 0));
  if (!taps) return { points: 0 };
  if (!r.joined?.[uid] && !(await roomRef(db, roomId).collection("people").doc(uid).get()).exists) throw new CommunityError(403, "Join the live first.");
  const a = await countInLive(db, roomId, r, uid, "taps", { n: taps }, now);
  return { points: a.points, ...(a.until ? { until: a.until } : {}) };
}

// The live-rooms worker's batch of comments (lib/live-rooms-server.ts ingestLive): each person's in turn, people side by side.
export async function countComments(db: Firestore, roomId: string, r: RoomDoc, list: { from: string; text: string }[], now = new Date()): Promise<void> {
  if (!keepsPoints(r)) return;
  const by = new Map<string, string[]>();
  for (const m of list) by.set(m.from, [...(by.get(m.from) ?? []), m.text].slice(0, 4));
  await Promise.all([...by].map(async ([uid, texts]) => { for (const text of texts) await countInLive(db, roomId, r, uid, "comments", { text }, now); }));
}
// A phone-to-phone room's chat is written by the phones themselves: the host's heartbeat counts what's new since the last one.
async function countPhoneChat(db: Firestore, roomId: string, r: RoomDoc, since: string, now: Date): Promise<void> {
  const snap = await roomRef(db, roomId).collection("chat").where("at", ">", since).orderBy("at").limit(60).get();
  await countComments(db, roomId, r, snap.docs.map((d) => d.data()).filter((m) => m.from && !m.ev && r.joined?.[String(m.from)]).map((m) => ({ from: String(m.from), text: String(m.text ?? "") })), now);
}

// ── The live's points now (liveScores/{id}) ──
export type LiveScore = { points: number; parts: PopParts; people: number; at: number };
const NO_SCORE: LiveScore = { points: 0, parts: NO_PARTS, people: 0, at: 0 };
async function settingsOf(db: Firestore): Promise<RoomSettings> {
  const { getRoomSettings } = await import("./rooms-server"); // rooms-server calls this file, so it is asked for when needed
  return getRoomSettings(db).catch(() => roomSettings());
}
export async function refreshScore(db: Firestore, roomId: string, now = new Date(), s?: RoomSettings): Promise<LiveScore> {
  const t = now.getTime(), ref = roomRef(db, roomId);
  const settings = s ?? (await settingsOf(db));
  const [shards, people] = await Promise.all([
    db.getAll(...shardIds(t).map((id) => ref.collection("popShards").doc(id))),
    ref.collection("pop").where("act", ">", t - POP_WINDOW_MIN * 60_000).count().get().then((c) => c.data().count),
  ]);
  const score: LiveScore = { ...scoreOf(shards.map((d) => d.data() as PopShard | undefined), t, settings.popGiftPct), people, at: t };
  await db.doc(`liveScores/${roomId}`).set(score);
  return score;
}
// On the host's heartbeat (lib/rooms-server.ts beatRoom).
export async function hostBeatScore(db: Firestore, roomId: string, r: RoomDoc, now = new Date()): Promise<void> {
  if (!keepsPoints(r)) return;
  if (r.mode !== "relay") {
    const last = Number((await db.doc(`liveScores/${roomId}`).get()).data()?.at) || Date.parse(r.createdAt);
    await countPhoneChat(db, roomId, r, new Date(last).toISOString(), now);
  }
  await refreshScore(db, roomId, now);
}
export async function dropPopularity(db: Firestore, roomId: string): Promise<void> {
  await db.doc(`liveScores/${roomId}`).delete();
  for (const sub of ["pop", "popShards"]) await db.recursiveDelete(db.collection(`communityRooms/${roomId}/${sub}`));
}

// ── Every live open to everyone, in the order it's shown ──
export type RankedLive = Ranked & { place: number; rising: boolean; r: RoomDoc; avatar: string; score: LiveScore };
const FRESH_MS = 15_000; // read again at most this often on each server
const STALE_SCORE_MS = 60_000; // a score older than this (the host has stepped away) is counted again here
let lives: { at: number; list: Promise<RankedLive[]> } | null = null;
export const resetRankedLives = () => { lives = null; };
export function rankedLives(db: Firestore, now = Date.now()): Promise<RankedLive[]> {
  if (lives && now - lives.at < FRESH_MS) return lives.list;
  const list = readRanked(db, now);
  lives = { at: now, list };
  list.catch(() => { if (lives?.list === list) lives = null; });
  return list;
}
async function readRanked(db: Firestore, now: number): Promise<RankedLive[]> {
  const settings = await settingsOf(db);
  const snap = await db.collection("communityRooms").where("status", "==", "live").limit(200).get();
  const rooms = snap.docs.map((d) => ({ id: d.id, r: d.data() as RoomDoc })).filter((x) => onBoard(x.r));
  if (!rooms.length) return [];
  const hosts = [...new Set(rooms.map((x) => x.r.hostUid))];
  const [users, scores] = await Promise.all([db.getAll(...hosts.map((u) => db.doc(`users/${u}`))), db.getAll(...rooms.map((x) => db.doc(`liveScores/${x.id}`)))]);
  const who = new Map(users.map((d) => [d.id, d.data() ?? {}]));
  // Hosts kept off lists (teen mode) or suspended aren't listed.
  const shown = rooms.map((x, i) => ({ ...x, score: (scores[i].data() as LiveScore | undefined) ?? NO_SCORE })).filter((x) => { const u = who.get(x.r.hostUid)!; return !keptOffLists(u) && u.suspended !== true; });
  // Only a score that has something to lose is counted again: an empty one stays empty until its host's next heartbeat.
  const stale = shown.filter((x) => x.score.points > 0 && now - x.score.at > STALE_SCORE_MS).slice(0, 20);
  await Promise.all(stale.map(async (x) => { x.score = await refreshScore(db, x.id, new Date(now), settings).catch(() => ({ ...x.score, points: 0 })); }));
  const list = shown.map((x) => ({
    id: x.id, r: x.r, avatar: String(who.get(x.r.hostUid)?.avatar ?? ""), score: x.score, points: settings.popOn ? x.score.points : 0, people: x.score.people,
    watching: Math.max(x.r.listening ?? 0, Object.keys(x.r.joined ?? {}).length), startedAt: x.r.createdAt,
  }));
  return rankLives(list, settings.popSmallMax);
}

const rowOf = (l: RankedLive, place = l.place): PopRow => ({
  id: l.id, name: l.r.hostName, username: l.r.profile!.hostUsername, avatar: l.avatar, points: l.points, place, watching: l.watching,
  ...(l.r.profile!.category ? { category: l.r.profile!.category } : {}), ...(l.r.profile!.state ? { state: l.r.profile!.state } : {}), ...(l.rising ? { rising: true } : {}),
});
// The first POP_ROWS and, further down, this live itself.
function rowsFor(all: RankedLive[], id: string, group = false): { rows: PopRow[]; place?: number } {
  const list = group ? [...all].sort((a, b) => a.place - b.place) : all;
  const rows = list.map((l, i) => rowOf(group ? { ...l, rising: false } : l, group ? i + 1 : l.place));
  const mine = rows.find((x) => x.id === id);
  return { rows: mine && !rows.slice(0, POP_ROWS).includes(mine) ? [...rows.slice(0, POP_ROWS), mine] : rows.slice(0, POP_ROWS), place: mine?.place };
}

// GET /api/lives/popularity?id=: the two corners of a live and the board that floats over it. The same answer for everyone watching, so
// it's cached at the edge.
export async function popBoard(db: Firestore, id: string, now = Date.now()): Promise<PopBoard | null> {
  if (!VALID_ID.test(id)) return null;
  const all = await rankedLives(db, now);
  const l = all.find((x) => x.id === id);
  const r = l?.r ?? ((await roomRef(db, id).get()).data() as RoomDoc | undefined);
  if (!r || !keepsPoints(r)) return null;
  const empty = { ...(onClockit(r.profile) ? { clockit: true } : {}), rows: [], category_rows: [], state_rows: [], fans: [] };
  if (r.status !== "live") return { id, live: false, points: 0, ...empty };
  if (!(await settingsOf(db)).popOn) return { id, live: true, off: true, points: 0, ...empty, ...(await fanFaces(db, r.hostUid).catch(() => ({ fans: [] }))) };
  const points = l ? l.points : Number((await db.doc(`liveScores/${id}`).get()).data()?.points) || 0;
  const fans = await fanFaces(db, r.hostUid).catch(() => ({ fans: [] }));
  const cat = r.profile!.category, st = r.profile!.state;
  // A followers', subscribers' or unlisted live shows its points alone: no place, and nobody else's live.
  if (!l) return { id, live: true, points, ...empty, ...fans, ...(cat ? { category: cat } : {}) };
  const every = rowsFor(all, id), byCat = cat ? rowsFor(all.filter((x) => x.r.profile!.category === cat), id, true) : null, bySt = st ? rowsFor(all.filter((x) => x.r.profile!.state === st), id, true) : null;
  return {
    id, live: true, ...(onClockit(r.profile) ? { clockit: true } : {}), points, place: l.place, of: all.length, ...(cat ? { category: cat, inCategory: byCat!.place } : {}), ...(st ? { state: st, inState: bySt!.place } : {}),
    rows: every.rows, category_rows: byCat?.rows ?? [], state_rows: bySt?.rows ?? [], ...fans,
  };
}
// The three faces on the fans icon: ClockIt-Na's own top fans of this creator, unless the creator keeps their list private.
const faces = new Map<string, { at: number; v: Pick<PopBoard, "fans" | "fansHidden"> }>();
async function fanFaces(db: Firestore, hostUid: string, now = Date.now()): Promise<Pick<PopBoard, "fans" | "fansHidden">> {
  const hit = faces.get(hostUid);
  if (hit && now - hit.at < 60_000) return hit.v;
  const [pub, host, list] = await Promise.all([db.doc(`publisherSettings/${hostUid}`).get(), db.doc(`users/${hostUid}`).get(), topFanList(db, hostUid, now, "clockit")]);
  let v: Pick<PopBoard, "fans" | "fansHidden"> = { fans: [] };
  if (pub.data()?.fansHidden === true || keptOffLists(host.data())) v = { fans: [], fansHidden: true };
  else if (list.length) {
    const users = await db.getAll(...list.slice(0, 8).map((f) => db.doc(`users/${f.uid}`)));
    v = { fans: users.map((d) => d.data()).filter((u): u is FirebaseFirestore.DocumentData => !!u && !!u.username && u.suspended !== true && !keptOffLists(u)).slice(0, 3).map((u) => ({ name: String(u.displayName || u.username), avatar: String(u.avatar ?? "") })) };
  }
  if (faces.size > 500) faces.clear();
  faces.set(hostUid, { at: now, v });
  return v;
}
export const resetFanFaces = () => faces.clear();

// The host's own view: where the points come from and what the next place takes.
export async function hostBoard(db: Firestore, uid: string, id: string, now = Date.now()): Promise<PopHost> {
  const r = VALID_ID.test(id) ? ((await roomRef(db, id).get()).data() as RoomDoc | undefined) : undefined;
  if (!r || !keepsPoints(r)) throw new CommunityError(404, "That live wasn't found.");
  if (r.hostUid !== uid) throw new CommunityError(403, "Only the host sees this.");
  const [all, settings, doc] = await Promise.all([rankedLives(db, now), settingsOf(db), db.doc(`liveScores/${id}`).get()]);
  const score = (doc.data() as LiveScore | undefined) ?? NO_SCORE;
  const l = all.find((x) => x.id === id), above = l && l.place > 1 ? all.find((x) => x.place === l.place - 1) : undefined;
  const cat = r.profile!.category;
  return {
    points: score.points, parts: score.parts, people: score.people, giftPct: settings.popGiftPct, audience: r.profile!.audience,
    ...(l ? { place: l.place, of: all.length } : {}), ...(cat ? { category: cat, ...(l ? { inCategory: rowsFor(all.filter((x) => x.r.profile!.category === cat), id, true).place } : {}) } : {}),
    ...(l && above ? { next: { place: l.place - 1, needed: Math.max(1, above.points - score.points + 1) } } : {}),
  };
}

// ── The top live, shown to members online ──
type TopDoc = { id?: string; since?: number; at?: number; held?: Record<string, number>; checks?: Record<string, { mark: string; ok: boolean; at: number }> };
const topRef = (db: Firestore) => db.doc("liveRanking/top");
const TOP_EVERY_MS = 30_000;
const CHECK_AGAIN_MS = 5 * 60_000; // a check that couldn't run is tried again after this
// Its title and poster go through the content checks first, and a host Trust & safety stopped, or with open reports from three people or
// more, isn't put in front of everyone. A check that can't answer counts as not passed.
async function mayBeShown(db: Firestore, l: RankedLive): Promise<"yes" | "no" | "later"> {
  const poster = typeof l.r.poster === "string" && /^https:\/\//.test(l.r.poster) ? [l.r.poster] : [];
  const [blocked, reports, check] = await Promise.all([
    db.doc(`liveBlocks/${l.r.hostUid}`).get(),
    db.collection("contentReports").where("targetUid", "==", l.r.hostUid).where("status", "==", "open").limit(3).get(),
    deps().check(db, { uid: l.r.hostUid, text: l.r.title, pictures: poster }).catch(() => "down" as const),
  ]);
  if (blocked.exists || reports.size >= 3 || check === "hold") return "no";
  return check === "pass" ? "yes" : "later";
}
const lookMark = (r: RoomDoc) => createHash("sha256").update(`${r.title}\n${r.poster ?? ""}`).digest("hex").slice(0, 12);
export async function currentTop(db: Firestore, now = Date.now()): Promise<{ live: RankedLive; since: number } | null> {
  const settings = await settingsOf(db);
  if (!settings.popOn || !settings.popTopOn || !settings.popTopPerDay) return null;
  const [all, doc] = await Promise.all([rankedLives(db, now), topRef(db).get()]);
  const d = (doc.data() ?? {}) as TopDoc;
  const still = (id?: string) => all.find((l) => l.id === id);
  if (d.at && now - d.at < TOP_EVERY_MS) { const l = still(d.id); return l && d.since ? { live: l, since: d.since } : null; }
  const rules = { on: true, minPoints: settings.popTopPoints, minPeople: settings.popTopPeople, minutes: settings.popTopMinutes, perDay: settings.popTopPerDay };
  const held = Object.fromEntries(Object.entries(d.held ?? {}).filter(([id]) => still(id))), checks = Object.fromEntries(Object.entries(d.checks ?? {}).filter(([id]) => still(id)));
  const cards = all.map((l) => ({ ...l, full: l.watching >= listenerCap(l.r.mode, settings), checked: undefined as boolean | undefined }));
  // A check that couldn't run is forgotten after a while, so the live gets another chance.
  for (const [id, k] of Object.entries(checks)) if (!k.ok && k.at && now - k.at > CHECK_AGAIN_MS) delete checks[id];
  let top: RankedLive | null = null;
  for (let tries = 0; tries < 5; tries++) {
    for (const c of cards) { const k = checks[c.id]; if (k && k.mark === lookMark(c.r) && !k.ok) c.checked = false; }
    const pick = topLiveOf(cards, rules, held, now);
    if (!pick) break;
    const mark = lookMark(pick.r), k = checks[pick.id];
    if (k?.mark === mark && k.ok) { top = pick; break; }
    const may = await mayBeShown(db, pick);
    checks[pick.id] = { mark, ok: may === "yes", at: may === "later" ? now : 0 };
    if (may === "yes") { top = pick; break; }
  }
  if (top && held[top.id] === undefined) held[top.id] = now;
  const since = top ? held[top.id] : undefined;
  await topRef(db).set({ ...(top ? { id: top.id, since } : {}), at: now, held, checks } satisfies TopDoc);
  return top ? { live: top, since: since! } : null;
}
// What one member sees: nothing in teen mode or for a child, nothing for your own live, and nothing across a block.
export async function topFor(db: Firestore, uid: string, now = Date.now()): Promise<{ top: TopLive | null; perDay: number }> {
  const settings = await settingsOf(db), none = { top: null, perDay: settings.popTopPerDay };
  const t = await currentTop(db, now);
  if (!t || t.live.r.hostUid === uid) return none;
  const host = t.live.r.hostUid;
  const [me, a, b] = await db.getAll(db.doc(`users/${uid}`), db.doc(`dmBlocks/${uid}_${host}`), db.doc(`dmBlocks/${host}_${uid}`));
  const u = me.data();
  if (!u || u.suspended === true || u.teen === true || u.kid === true || uid.startsWith("kid_") || a.exists || b.exists) return none;
  const l = t.live, p = l.r.profile!;
  return { perDay: settings.popTopPerDay, top: { id: l.id, name: l.r.hostName, username: p.hostUsername, avatar: l.avatar, title: l.r.title, ...(p.category ? { category: p.category } : {}), watching: l.watching, clockit: onClockit(p), since: t.since } };
}

// Lives by someone you blocked, or who blocked you, aren't in your lists. Kept five minutes per member on each server.
const blocks = new Map<string, { at: number; uids: Set<string> }>();
export async function blockedWith(db: Firestore, uid: string, now = Date.now()): Promise<Set<string>> {
  const hit = blocks.get(uid);
  if (hit && now - hit.at < 5 * 60_000) return hit.uids;
  const [mine, theirs] = await Promise.all([db.collection("dmBlocks").where("blocker", "==", uid).get(), db.collection("dmBlocks").where("blocked", "==", uid).get()]);
  const uids = new Set([...mine.docs.map((d) => String(d.data().blocked)), ...theirs.docs.map((d) => String(d.data().blocker))]);
  if (blocks.size > 5_000) blocks.clear();
  blocks.set(uid, { at: now, uids });
  return uids;
}
