import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomInt } from "crypto";
import { setting } from "@/lib/config";
import { CommunityError } from "./community-server";
import {
  CROWD_CHAT, CROWD_NOW_MS, CROWD_SIZES, cleanSample, crowdKey, masterPlaylist, mediaPlaylist, pieceKey, readPiece, sampleFor, takePiece,
  type CrowdLinks, type CrowdNow, type CrowdState,
} from "./crowd";
import { DEFAULT_PROMOS, promoCards, type PromoId, type PromoState } from "./crowd-promos";
import { standbyHtml } from "./crowd-standby";
import { TUBE_ASK_MS, TUBE_CROWD, TUBE_TICK_MS, readTube, type Tube, type TubeCheck, type TubeNow, type CrowdPlace, type PlaceCounts } from "./crowd-tube";
import { ELECTION_SITE, ELECTION_TAG } from "./election-coverage";
import { getElectionCoverage, isElectionLive } from "./election-coverage-server";
import { showsSources } from "./live-destinations";
import { guestChat, openToGuests } from "./live-guests";
import { type ElectionPageInfo, type OnNow } from "./election-page";
import { getPictureConfig } from "./picture-size-server";
import type { RecordingDoc } from "./live-recording";
import { lineOpenOf } from "./studio-crew";
import type { RoomChat, RoomDoc } from "./rooms";

// Server side of the crowd page (lib/crowd.ts, docs/ELECTION_COVERAGE.md). Server only.
//   liveCrowds/{roomId}: CrowdState, the newest pieces and their numbers.
//   liveCrowds/{roomId}/beats/{slot}_{shard}: { m, n }: people counted in minute m. Ten slots used in turn, so nothing piles up.
// Everything a viewer needs is a file in the public bucket, behind Cloudflare's cache. If this app is slow or down, the files stay up.

export type CrowdStore = { put(key: string, body: Uint8Array | string, type: string, cache: string): Promise<void>; del(key: string): Promise<void> };
export function realCrowdStore(): CrowdStore {
  const lib = async () => { const s3 = await import("@aws-sdk/client-s3"); const { getR2Client, R2_BUCKET } = await import("./r2"); return { s3, c: getR2Client(), Bucket: R2_BUCKET }; };
  return {
    async put(Key, Body, ContentType, CacheControl) { const { s3, c, Bucket } = await lib(); await c.send(new s3.PutObjectCommand({ Bucket, Key, Body, ContentType, CacheControl })); },
    async del(Key) { const { s3, c, Bucket } = await lib(); await c.send(new s3.DeleteObjectCommand({ Bucket, Key })).catch(() => {}); },
  };
}
export const mediaBase = () => (setting("NEXT_PUBLIC_R2_PUBLIC_URL") || "").trim().replace(/\/$/, "");
const PIECE_CACHE = "public, max-age=3600", LIST_CACHE = "public, max-age=2", NOW_CACHE = "public, max-age=5", PAGE_CACHE = "public, max-age=60";
const LIST_TYPE = "application/vnd.apple.mpegurl", JSON_TYPE = "application/json; charset=utf-8";
const crowdRef = (db: Firestore, id: string) => db.doc(`liveCrowds/${id}`);

// Whether a live has a crowd page: it's on the election list, and its host lets anyone watch without an account (never a paid live, a
// followers' or subscribers' live, a community's own, or a teen's).
export async function crowdLive(db: Firestore, r: RoomDoc | undefined, id: string, now = new Date()): Promise<boolean> {
  if (!r || !mediaBase() || !openToGuests(r, { guestsOn: 1 }) || !(await isElectionLive(db, r, id, now))) return false;
  return (await db.doc(`users/${r.hostUid}`).get()).get("teen") !== true;
}
// Set up and going: the first piece has arrived.
export const crowdOn = async (db: Firestore, id: string): Promise<boolean> => !!((await crowdRef(db, id).get()).data() as CrowdState | undefined)?.pieces?.length;

// ── A piece from the recorder ──
export async function ingestPiece(db: Firestore, rid: unknown, raw: Uint8Array, store: CrowdStore = realCrowdStore(), now = new Date()): Promise<{ ok: true; n?: number; duplicate?: true }> {
  const id = String(rid ?? "");
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) throw new CommunityError(404, "That recording wasn't found.");
  const p = readPiece(raw);
  if (!p) throw new CommunityError(400, "That piece can't be read.");
  const rec = (await db.doc(`roomRecordings/${id}`).get()).data() as RecordingDoc | undefined;
  if (!rec) throw new CommunityError(404, "That recording wasn't found.");
  const ref = crowdRef(db, rec.roomId);
  const [state, room] = await Promise.all([ref.get().then((d) => d.data() as CrowdState | undefined), db.doc(`communityRooms/${rec.roomId}`).get().then((d) => d.data() as RoomDoc | undefined)]);
  if (!room) throw new CommunityError(404, "That live wasn't found.");
  // The last pieces of a part that's over still count until the next part has sent its first.
  if (room.recording?.rid !== id && state?.rid !== id) throw new CommunityError(409, "Another recording has taken over.");
  if (!(await crowdLive(db, room.status === "live" ? room : { ...room, status: "live" }, rec.roomId, now))) throw new CommunityError(409, "This live has no crowd page.");
  const t = takePiece(state ?? null, { rid: id, seq: p.seq, d: p.d, sizes: p.files.map((f) => f.size), low: !!room.saver || (await getPictureConfig(db, now.getTime()).catch(() => null))?.saver === true });
  if (!t) return { ok: true, duplicate: true };
  await Promise.all(p.files.map((f) => store.put(pieceKey(rec.roomId, f.size, t.piece.n), f.bytes, "video/mp2t", PIECE_CACHE)));
  const nowDue = !state?.nowAt || now.getTime() - Date.parse(state.nowAt) >= CROWD_NOW_MS;
  const next: CrowdState = { ...t.state, pieceAt: now.toISOString(), ...(nowDue ? { nowAt: now.toISOString() } : {}) };
  await ref.set(next);
  await writeLists(store, rec.roomId, next, t.state.part !== state?.part || t.state.sizes.length !== state?.sizes.length);
  if (t.drop !== null) await Promise.all(CROWD_SIZES.map((s) => store.del(pieceKey(rec.roomId, s, t.drop!))));
  if (nowDue) await writeNow(db, rec.roomId, room, store, now).catch((e) => console.error("[crowd] now", e));
  if (!state) await writeStandby(db, store).catch((e) => console.error("[crowd] standby", e));
  return { ok: true, n: t.piece.n };
}
async function writeLists(store: CrowdStore, id: string, s: CrowdState, master: boolean, ended = false) {
  await Promise.all(s.sizes.map((x) => store.put(crowdKey(id, `${x}.m3u8`), mediaPlaylist(s, x, ended), LIST_TYPE, LIST_CACHE)));
  if (master) await store.put(crowdKey(id, "master.m3u8"), masterPlaylist(s.sizes), LIST_TYPE, NOW_CACHE);
}

// ── What the page shows ──
// Whether each programme is on, from its own switch (read at most once a minute). One that can't be read isn't shown.
let states: { at: number; s: Partial<Record<PromoId, PromoState>> } | null = null;
export const resetPromoStates = () => { states = null; };
async function promoStates(db: Firestore, now: Date): Promise<Partial<Record<PromoId, PromoState>>> {
  if (states && Math.abs(now.getTime() - states.at) < 60_000) return states.s;
  const [{ challengeSettings }, { valentineSettings }, { phaseOf }] = await Promise.all([import("./challenge-server"), import("./valentine-server"), import("./valentine")]);
  const [challenge, valentine] = await Promise.all([
    challengeSettings(db).then((s): PromoState => (s.open ? "now" : "soon"), (): PromoState => "off"),
    valentineSettings(db).then((s): PromoState => { const p = phaseOf(s, now); return p === "open" ? "now" : p === "teaser" || p === "soon" ? "soon" : "off"; }, (): PromoState => "off"),
  ]);
  states = { at: now.getTime(), s: { challenge, valentine } };
  return states.s;
}
export async function crowdNow(db: Firestore, id: string, r: RoomDoc, now = new Date(), ended = r.status !== "live"): Promise<CrowdNow> {
  const [snap, cover, watching, state] = await Promise.all([
    db.collection(`communityRooms/${id}/chat`).orderBy("at", "desc").limit(CROWD_CHAT * 2).get(), getElectionCoverage(db, now.getTime()), crowdCount(db, id, now), crowdRef(db, id).get().then((d) => d.data() as CrowdState | undefined),
  ]);
  const low = state?.pieces?.[state.pieces.length - 1]?.low === true;
  const marks = showsSources(r.profile);
  // Teens' own lines never leave the live (lib/live-guests.ts guestChat); joins, likes and gifts stay in the room too.
  const chat = guestChat(snap.docs.reverse().map((d) => ({ id: d.id, m: d.data() as RoomChat & { teen?: boolean } })), marks).filter((c) => !c.ev).slice(-CROWD_CHAT)
    .map((c) => ({ id: c.id, name: c.name, text: c.text, ...(marks && c.src ? { src: c.src } : {}) }));
  return {
    v: 1, id, status: ended ? "ended" : "live", title: r.title, tag: ELECTION_TAG, poster: r.poster ?? "", host: { name: r.hostName, username: r.profile?.hostUsername ?? r.hostUsername ?? "", avatar: r.joined?.[r.hostUid]?.avatar ?? "" },
    watching: ended ? 0 : watching, sample: sampleFor(watching), at: now.toISOString(), callIn: lineOpenOf(r) === "everyone", chat, pinned: r.pinned?.text ?? "", links: cover.links ?? {},
    invite: (cover.promos ?? DEFAULT_PROMOS).invite, promos: promoCards(cover.promos ?? DEFAULT_PROMOS, await promoStates(db, now)), ...(low && !ended ? { low: true as const } : {}),
  };
}
// now.json for this live, and latest.json, which the backup page reads when its link names no live.
// With several crowd lives on at once latest.json stays with the one it has until that one goes quiet.
async function writeNow(db: Firestore, id: string, r: RoomDoc, store: CrowdStore, now: Date, ended = false) {
  const v = await crowdNow(db, id, r, now, ended), body = JSON.stringify(v);
  const top = db.doc("liveCrowds/_latest"), t = (await top.get()).data() as { id: string; at: string } | undefined;
  const mine = !t || t.id === id || now.getTime() - Date.parse(t.at) > 60_000;
  await noteOn(db, store, { id, title: r.title, host: r.hostName }, ended, now);
  await Promise.all([
    store.put(crowdKey(id, "now.json"), body, JSON_TYPE, NOW_CACHE), crowdRef(db, id).update({ sample: v.sample }),
    ...(mine ? [store.put("live/latest.json", body, JSON_TYPE, NOW_CACHE), top.set({ id, at: now.toISOString() })] : []),
  ]);
}
// The lives on now (live/on.json), for the election's own page: each live keeps its own line fresh, and takes it off when it ends.
const onRef = (db: Firestore) => db.doc("liveCrowds/_on");
async function noteOn(db: Firestore, store: CrowdStore, l: { id: string; title: string; host: string }, ended: boolean, now: Date) {
  const at = now.toISOString();
  const next = await db.runTransaction(async (t) => {
    const cur = (await t.get(onRef(db))).data() as OnNow | undefined;
    const old = cur?.lives?.find((x) => x.id === l.id);
    const o: OnNow = { v: 1, at, last: at, lives: [...(cur?.lives ?? []).filter((x) => x.id !== l.id), ...(ended ? [] : [{ ...l, since: old?.since ?? at, at }])].slice(-20), ...(cur?.yt ? { yt: cur.yt } : {}) };
    t.set(onRef(db), o);
    return o;
  });
  await store.put("live/on.json", JSON.stringify(next), JSON_TYPE, NOW_CACHE);
}
export const onNow = async (db: Firestore, now = new Date()): Promise<OnNow> => ((await onRef(db).get()).data() as OnNow | undefined) ?? { v: 1, at: now.toISOString(), lives: [] };
// What the page shows while nothing is on. "Watch it again" is the first listed host's own page, where their replays are.
export async function electionPageInfo(db: Firestore, now = new Date()): Promise<ElectionPageInfo> {
  const c = await getElectionCoverage(db, now.getTime()), host = c.entries.find((e) => e.kind === "host")?.label.replace(/^@/, "") ?? "";
  const p = c.promos ?? DEFAULT_PROMOS;
  return { dates: c.dates, links: c.links ?? {}, invite: p.invite, promos: promoCards(p, await promoStates(db, now)), again: host ? `/u/${encodeURIComponent(host)}` : "", ...(c.tube?.on && c.tube.id ? { yt: { id: c.tube.id, s: 1 } } : {}) };
}
// The parts of a live saved to NotesCube so far (lib/live-recording.ts ELECTION_SAVE_HOURS), the newest first, for its page there.
export type SavedPart = { id: string; title: string };
export async function savedParts(db: Firestore, liveId: string): Promise<SavedPart[]> {
  const snap = await db.collection("cubeVideos").where("fromLive.roomId", "==", liveId).limit(60).get();
  return snap.docs.map((d) => d.data()).filter((v) => v.status === "ready" && !!v.publishedAt && v.visibility === "public").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, 8).map((v) => ({ id: String(v.id), title: String(v.title) }));
}
// Whether someone with an account who opened a live's link goes to the page (its host and anyone with a job or a place in it don't).
export async function opensOnPage(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ page: boolean }> {
  const key = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(key)) return { page: false };
  const r = (await db.doc(`communityRooms/${key}`).get()).data() as RoomDoc | undefined;
  if (!r || uid === r.hostUid || r.mods?.[uid] || r.speakers?.includes(uid) || r.invites?.[uid] || r.callers?.[uid] || !(await crowdOn(db, key)) || !openToGuests(r, { guestsOn: 1 })) return { page: false };
  const [line, team] = await Promise.all([db.doc(`communityRooms/${key}/line/${uid}`).get(), db.collection("studioCrew").where("hostUid", "==", r.hostUid).where("uid", "==", uid).limit(5).get()]);
  return { page: !line.exists && !team.docs.some((d) => d.get("status") === "in") };
}

// The live is over: the playlists say so (players stop by themselves at the last piece), and the page offers what's next.
export async function endCrowd(db: Firestore, id: string, store: CrowdStore = realCrowdStore(), now = new Date()): Promise<boolean> {
  const ref = crowdRef(db, id);
  const [s, r] = await Promise.all([ref.get().then((d) => d.data() as CrowdState | undefined), db.doc(`communityRooms/${id}`).get().then((d) => d.data() as RoomDoc | undefined)]);
  if (!s?.pieces?.length || !r || r.status === "live") return false;
  await Promise.all([writeLists(store, id, s, false, true), writeNow(db, id, r, store, now, true)]);
  return true;
}
// The same words from our own server, for a browser that can't read the bucket (its CORS isn't set yet). Cached by Vercel for a moment.
export async function crowdView(db: Firestore, id: unknown, now = new Date()): Promise<CrowdNow> {
  const key = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(key)) throw new CommunityError(404, "That live wasn't found.");
  const [r, on] = await Promise.all([db.doc(`communityRooms/${key}`).get().then((d) => d.data() as RoomDoc | undefined), crowdOn(db, key)]);
  if (!r || !on || !openToGuests(r, { guestsOn: 1 })) throw new CommunityError(404, "That live wasn't found.");
  return crowdNow(db, key, r, now);
}

// ── The backup page: one file beside the video, apart from this app ──
export const standbyUrl = (id?: string) => (mediaBase() ? `${mediaBase()}/live/watch.html${id ? `?live=${encodeURIComponent(id)}` : ""}` : "");
export async function writeStandby(db: Firestore, store: CrowdStore = realCrowdStore(), links?: CrowdLinks): Promise<void> {
  await store.put("live/on.json", JSON.stringify(await onNow(db)), JSON_TYPE, NOW_CACHE); // there before the first live, so nobody is told it is missing
  await store.put("live/watch.html", standbyHtml({ site: ELECTION_SITE, tag: ELECTION_TAG, links: links ?? (await getElectionCoverage(db, 0)).links ?? {} }), "text/html; charset=utf-8", PAGE_CACHE);
}

// ── The crowd on YouTube's player (lib/crowd-tube.ts) ──
//   liveCrowds/_on: { yt } beside the lives, as live/on.json has it · liveCrowds/_election: { sample, tickAt, askAt } and its beats
// YouTube is asked about one video: whether it plays on other sites, whether it's live, and how many are watching.
export type AskTube = (id: string) => Promise<TubeCheck | null>;
export const tubeKey = () => (setting("YOUTUBE_API_KEY") || "").trim();
export const askTube: AskTube = async (id) => {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status,snippet,liveStreamingDetails&id=${encodeURIComponent(id)}&key=${encodeURIComponent(tubeKey())}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!r.ok) throw new Error(`YouTube answered ${r.status}.`);
  return readTube(await r.json());
};
// Before it's switched on: one that YouTube says can't play here is refused, with what to change.
export async function checkTube(id: string, ask: AskTube = askTube, key = tubeKey()): Promise<TubeCheck | "nokey" | "unsure"> {
  if (key.length < 20) return "nokey";
  let c: TubeCheck | null;
  try { c = await ask(id); } catch (e) { console.error("[crowd] youtube", e); return "unsure"; }
  if (!c) throw new CommunityError(400, "YouTube can't find that video. Check the link, and that the live is Public or Unlisted.");
  if (!c.embeds) throw new CommunityError(400, "YouTube won't play that video on other sites. In YouTube Studio open the live, choose Edit, tick Allow embedding, save, and try again.");
  return c;
}
// Admin's switch reaches everyone watching: the page reads on.json every few seconds.
export async function setTube(db: Firestore, tube: Tube | undefined, store: CrowdStore = realCrowdStore(), now = new Date()): Promise<void> {
  const on = !!tube?.on && !!tube.id, at = now.toISOString();
  const next = await db.runTransaction(async (t) => {
    const cur = (await t.get(onRef(db))).data() as OnNow | undefined;
    const { yt, ...rest } = cur ?? ({ v: 1, at, lives: [] } as OnNow);
    // The same video keeps its numbers; a new one keeps ours and waits for YouTube's.
    const o: OnNow = { ...rest, at, ...(on ? { yt: yt?.id === tube!.id ? yt : { id: tube!.id, s: yt?.s ?? 1, ...(yt?.l ? { l: yt.l } : {}), ...(yt?.at ? { n: yt.n, at: yt.at, ...(yt.p ? { p: yt.p } : {}) } : {}) } } : {}) };
    t.set(onRef(db), o);
    return o;
  });
  if (on) await crowdRef(db, TUBE_CROWD).set({ sample: next.yt!.s, askAt: 0 }, { merge: true }); else await crowdRef(db, TUBE_CROWD).delete();
  samples.delete(TUBE_CROWD);
  await store.put("live/on.json", JSON.stringify(next), JSON_TYPE, NOW_CACHE);
}
// New numbers for the page, from whichever "still watching" comes when they're due. One of our servers at a time (tickAt).
let ticked = 0;
export const resetTubeTicks = () => { ticked = 0; };
export async function tickTube(db: Firestore, store: CrowdStore = realCrowdStore(), now = new Date(), ask: AskTube | null = tubeKey().length < 20 ? null : askTube): Promise<TubeNow | null> {
  const ms = now.getTime(), ref = crowdRef(db, TUBE_CROWD);
  if (ms - ticked < TUBE_TICK_MS) return null; // this server looked a moment ago, so a crowd's calls don't queue for one doc
  ticked = ms;
  const due = await db.runTransaction(async (t) => {
    const d = (await t.get(ref)).data() as { tickAt?: number; askAt?: number } | undefined;
    if (!d || ms - (d.tickAt ?? 0) < TUBE_TICK_MS) return null;
    const asks = !!ask && ms - (d.askAt ?? 0) >= TUBE_ASK_MS;
    t.update(ref, { tickAt: ms, ...(asks ? { askAt: ms } : {}) });
    return { asks };
  });
  const id = due && ((await onRef(db).get()).data() as OnNow | undefined)?.yt?.id;
  if (!due || !id) return null;
  const [{ n, ...p }, l, said] = await Promise.all([crowdCounts(db, TUBE_CROWD, now), crowdLikes(db), due.asks ? ask!(id).catch((e) => { console.error("[crowd] youtube", e); return null; }) : null]);
  const next = await db.runTransaction(async (t) => {
    const cur = (await t.get(onRef(db))).data() as OnNow | undefined;
    if (cur?.yt?.id !== id) return null; // moved on meanwhile
    const { y: oldY, yAt: oldAt } = cur.yt, at = now.toISOString();
    const y = said ? said.viewers ?? undefined : oldY, yAt = said ? at : oldAt;
    // YouTube's number says how big the crowd is before ours has been counted, so a rush never has every page calling home.
    const yt: TubeNow = { id, n, p, l, at, s: sampleFor(Math.max(n, y ?? 0)), ...(y !== undefined && yAt ? { y, yAt } : {}) };
    const o: OnNow = { ...cur, yt };
    t.set(onRef(db), o);
    return o;
  });
  if (!next) return null;
  await Promise.all([ref.update({ sample: next.yt!.s }), store.put("live/on.json", JSON.stringify(next), JSON_TYPE, NOW_CACHE)]);
  return next.yt!;
}

// ── Counting ──
const SLOTS = 10, SHARDS = 10;
const samples = new Map<string, { at: number; max: number }>();
export const resetCrowdSamples = () => { samples.clear(); };
const minuteOf = (now: Date) => Math.floor(now.getTime() / 60_000);
// "Still watching", once a minute from one page in `sample`: it stands for that many, never more than the count now allows.
export async function crowdBeat(db: Firestore, id: unknown, sample: unknown, now = new Date(), place?: CrowdPlace): Promise<{ ok: true }> {
  const key = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(key)) throw new CommunityError(404, "That live wasn't found.");
  // Read outside the transaction: this doc is written with every piece, and a beat mustn't wait on it.
  const hit = samples.get(key);
  const max = hit && now.getTime() - hit.at < 10_000 ? hit.max : await crowdRef(db, key).get().then((d) => (d.exists ? Number(d.get("sample")) || 1 : 0));
  if (!max) throw new CommunityError(404, "That live wasn't found.");
  if (max !== hit?.max || now.getTime() - hit.at >= 10_000) samples.set(key, { at: now.getTime(), max });
  const m = minuteOf(now);
  const ref = crowdRef(db, key).collection("beats").doc(`${m % SLOTS}_${randomInt(SHARDS)}`);
  const w = Math.min(cleanSample(sample), max);
  await db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as Beats | undefined, old = c?.m === m ? c : undefined;
    t.set(ref, { ...(old ?? {}), m, n: (old?.n ?? 0) + w, ...(place ? { [place]: (old?.[place] ?? 0) + w } : {}) });
  });
  return { ok: true };
}
type Beats = { m: number; n: number } & Partial<PlaceCounts>; // n: everyone; cube, clockit: those of them who watch there
// The last whole minute, or this one if it's already ahead (the first minute, or a rush in).
export const crowdCount = async (db: Firestore, id: string, now = new Date()): Promise<number> => (await crowdCounts(db, id, now)).n;
export async function crowdCounts(db: Firestore, id: string, now = new Date()): Promise<{ n: number } & PlaceCounts> {
  const m = minuteOf(now), beats = crowdRef(db, id).collection("beats");
  const refs = [m - 1, m].flatMap((x) => Array.from({ length: SHARDS }, (_, i) => beats.doc(`${x % SLOTS}_${i}`)));
  const docs = (await db.getAll(...refs)).map((d) => d.data() as Beats | undefined);
  const sum = (x: number, k: "n" | CrowdPlace) => docs.reduce((n, d) => n + (d?.m === x ? d[k] ?? 0 : 0), 0);
  const at = sum(m, "n") > sum(m - 1, "n") ? m : m - 1;
  return { n: sum(at, "n"), cube: sum(at, "cube"), clockit: sum(at, "clockit") };
}

// Likes on the pages that show YouTube's player: once for each browser, and again one in `sample` stands for that many. Shared out over
// a few docs, as the count is. They stay when the live moves to a new YouTube video.
const likesRef = (db: Firestore) => crowdRef(db, TUBE_CROWD).collection("likes");
export async function crowdLike(db: Firestore, sample: unknown): Promise<{ ok: true }> {
  const max = await crowdRef(db, TUBE_CROWD).get().then((d) => (d.exists ? Number(d.get("sample")) || 1 : 0));
  if (!max) throw new CommunityError(404, "That live wasn't found.");
  await likesRef(db).doc(String(randomInt(SHARDS))).set({ n: FieldValue.increment(Math.min(cleanSample(sample), max)) }, { merge: true });
  return { ok: true };
}
const crowdLikes = async (db: Firestore) => (await likesRef(db).get()).docs.reduce((n, d) => n + (Number(d.get("n")) || 0), 0);

// ── Whether Cloudflare is ready for a crowd (Admin → Election coverage) ──
// Two reads of a small file, as a browser on our site would make them: the second must come from Cloudflare's cache, with the short
// lifetime we gave it, and the site must be allowed to read it.
export type CrowdReady = { ok: boolean; cached: boolean; fresh: boolean; readable: boolean; why?: string };
export async function crowdReady(origin: string, store: CrowdStore = realCrowdStore(), get: typeof fetch = fetch): Promise<CrowdReady> {
  if (!mediaBase()) return { ok: false, cached: false, fresh: false, readable: false, why: "The public bucket's address isn't set (NEXT_PUBLIC_R2_PUBLIC_URL)." };
  try {
    await store.put("live/check.json", "{}", JSON_TYPE, "public, max-age=30");
    // The first read is a phone's own player's (no Origin), so the kept copy has to serve our page too, whoever asked first.
    const read = (headers: Record<string, string>) => get(`${mediaBase()}/live/check.json`, { headers, cache: "no-store", signal: AbortSignal.timeout(8_000) });
    await read({});
    const r = await read({ Origin: origin });
    if (!r.ok) return { ok: false, cached: false, fresh: false, readable: false, why: `The bucket answered ${r.status}.` };
    const cached = /^(HIT|REVALIDATED|UPDATING|STALE)$/i.test(r.headers.get("cf-cache-status") ?? "");
    const fresh = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 1e9) <= 30;
    const allow = r.headers.get("access-control-allow-origin");
    const readable = allow === "*" || allow === origin;
    return { ok: cached && fresh && readable, cached, fresh, readable };
  } catch (e) {
    return { ok: false, cached: false, fresh: false, readable: false, why: e instanceof Error ? e.message.slice(0, 160) : "The check didn't finish." };
  }
}
