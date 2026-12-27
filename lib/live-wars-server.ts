import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { createHash } from "crypto";
import { CommunityError } from "./community-server";
import { stageOf, type RoomDoc } from "./rooms";
import { postRoomEvent } from "./room-events-server";
import { findGift } from "./gift-catalogue";
import { studioOf, studioOn } from "./studio";
import { countInLive } from "./live-popularity-server";
import {
  FORMAT_LABEL, TAP_SHARDS, addToSide, battleOn, cleanSetup, finished, giftPoints, goalReached, goalText, newBattle, pickSides, refreshDue, resultLine, sideIndex, takeTaps, timeUp, withFan,
  type BattleFan, type LiveBattle, type TapBucket,
} from "./live-wars";

// ClockIt-Na live wars on the server (lib/live-wars.ts says what each one is). The round lives on the room doc (RoomDoc.battle), which only
// this server writes, so every screen in the live sees the same bar, timer and result through the room doc it already listens to.
// What each round keeps besides, all server-only (firestore.rules), deleted when the live ends:
//   communityRooms/{id}/wars/r{round}/people/{uid}   each fan's points per side (s0, s1) and, in Tap wars, their tap bucket
//   communityRooms/{id}/wars/r{round}/shards/{0-9}   Tap wars' counters (s0, s1): taps add here, not on the room doc
//   communityRooms/{id}/wars/r{round}/gifts/{ref}    a gift already counted (a payment settles once, but it is never counted twice)
// Writes stay cheap: a gift (rare) updates the room doc in one transaction; taps go to a fan's own doc and a random shard, and the room
// doc's totals are brought up to date at most every TAP_REFRESH_MS by whichever request finds them due (claimed, so one at a time).

const roundRef = (db: Firestore, roomId: string, round: number) => db.doc(`communityRooms/${roomId}/wars/r${round}`);
const sideKey = (i: number) => `s${i}`;
async function handle(db: Firestore, uid: string): Promise<{ name: string; username: string }> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  return { name: String(u.displayName || u.username || "Someone"), username: String(u.username ?? "") };
}
const fanName = (h: { name: string; username: string }) => (h.username ? `@${h.username}` : h.name);
// An anonymous gifter stays anonymous on the board: one entry for all their gifts, under a key nobody can trace back.
const anonKey = (uid: string) => `anon_${createHash("sha256").update(`battle:${uid}`).digest("hex").slice(0, 12)}`;

async function roomOf(db: Firestore, id: unknown) {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
  return { ref, r };
}

// { action: "battle", id, op, … } (app/api/community/rooms):
//   start  { kind, minutes, guest?, sides?, forfeit?, gifts?, goal? }  host: a round of Fan wars or Tap wars with a creator on stage, or a
//          challenge. sides: two people on stage play while the host presents; guest with a challenge: it's for them.
//   finish                                                     host any time (ends it now); anyone once the time is up
//   clear                                                      host: the result card goes
export async function battleStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date()): Promise<{ battle: LiveBattle | null }> {
  const op = String(body.op ?? "");
  if (op === "finish") return { battle: await finishBattle(db, String(id ?? ""), now, uid) };
  const { ref, r } = await roomOf(db, id);
  if (uid !== r.hostUid) throw new CommunityError(403, "Only the host runs the rounds.");
  if (op === "clear") {
    if (battleOn(r.battle, now.getTime())) throw new CommunityError(409, "A round is on. End it first.");
    await ref.update({ battle: null });
    return { battle: null };
  }
  if (op !== "start") throw new CommunityError(400, "Unknown step.");
  if (!r.profile) throw new CommunityError(400, "Live wars are for lives from your profile and ClockIt-Na.");
  if (r.battle && r.battle.status === "on" && !timeUp(r.battle, now.getTime())) throw new CommunityError(409, "A round is on already.");
  if (r.battle?.status === "on") await finishBattle(db, ref.id, now, uid); // its time was up: counted first
  const { ensurePricing } = await import("./pricing-server");
  await ensurePricing(db).catch(() => {});
  const clean = cleanSetup({ kind: body.kind, minutes: body.minutes, forfeit: body.forfeit, gifts: body.gifts, goal: body.goal && typeof body.goal === "object" ? body.goal as Record<string, unknown> : undefined },
    (gid) => { const g = findGift(gid); return g && g.enabled ? { id: g.id, name: g.name } : null; });
  if (!clean.ok) throw new CommunityError(400, clean.error);
  const s = clean.setup;
  if ((s.kind === "fans" || s.kind === "goal" || s.gifts) && r.profile.gifts === false) throw new CommunityError(400, "Gifts are off in this live, so it can only be Tap wars with taps only.");
  // The host plays, or presents: two people on stage against each other, or a challenge for someone on stage (lib/live-wars.ts pickSides).
  const picked = pickSides(s.kind, r.hostUid, stageOf(r, now.getTime()), { guest: body.guest, sides: body.sides });
  if (!picked.ok) throw new CommunityError(400, picked.error);
  const sides = picked.sides;
  const people = await Promise.all(sides.map(async (u) => ({ uid: u, ...(await handle(db, u)) })));
  const battle = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!cur || cur.status !== "live") throw new CommunityError(410, "The live has ended.");
    if (cur.battle?.status === "on") throw new CommunityError(409, "A round is on already.");
    const b = newBattle(s, people, (cur.battle?.round ?? 0) + 1, now);
    // Side by side while it runs: the studio's Auto layout with nobody in focus puts the two next to each other (lib/studio.ts).
    const studio = studioOn(cur) && s.kind !== "goal" ? { studio: { ...studioOf(cur), layout: "auto", focus: "", at: now.toISOString() } } : {};
    t.update(ref, { battle: b, ...studio });
    return b;
  });
  const names = people.map(fanName);
  const line = s.kind === "goal"
    ? `🎯 Gifting challenge${sides[0] === r.hostUid ? "" : ` for ${names[0]}`}: ${goalText(battle)} in ${s.minutes} minutes${battle.goal?.promise ? `. When we hit it: ${battle.goal.promise}` : ""}`
    : `⚔️ ${FORMAT_LABEL[s.kind]}: ${names[0]} vs ${names[1]} · ${s.minutes} minutes${s.kind === "fans" ? ". Gift your side!" : ". Tap your side!"}${s.forfeit ? ` Forfeit: ${s.forfeit}` : ""}`;
  await postRoomEvent(db, ref.id, "battle", line, now).catch(() => false);
  return { battle };
}

// The round is over: counted (Tap wars: a last count of the shards), marked done with the winner, and the result goes in the chat. The
// host may end it early; anyone else only once its time is up (the screens call this when their timer reaches 0). by "": the server
// itself (the live is ending). Returns the battle as it now stands.
export async function finishBattle(db: Firestore, roomId: string, now = new Date(), by = ""): Promise<LiveBattle | null> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r?.battle) return null;
  if (r.battle.status !== "on") return r.battle;
  if (by && by !== r.hostUid && !timeUp(r.battle, now.getTime())) throw new CommunityError(409, "The round isn't over yet.");
  if (r.battle.kind === "taps") await refreshTaps(db, roomId, r.battle.round, now, true);
  const done = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!cur?.battle || cur.battle.status !== "on" || cur.battle.round !== r.battle!.round) return null;
    const b = finished(cur.battle, now);
    t.update(ref, { battle: b });
    return b;
  });
  if (!done) return ((await ref.get()).data() as RoomDoc | undefined)?.battle ?? null;
  const tops = done.sides.map((s) => s.fans[0] ? `${s.fans[0].name} for ${s.username ? `@${s.username}` : s.name}` : "").filter(Boolean);
  const line = `${done.kind === "goal" ? "" : "🏁 "}${resultLine(done)}${tops.length ? ` · Top fan${tops.length > 1 ? "s" : ""}: ${tops.join(", ")}` : ""}${done.winner && done.forfeit && done.kind !== "goal" ? ` · Forfeit: ${done.forfeit}` : ""}`;
  await postRoomEvent(db, roomId, "battle", line, now).catch(() => false);
  return done;
}

// A paid gift sent in a live (lib/payments.ts notifyGift): counted for the round if it's to one of its sides while it runs.
export type BattleGift = { liveId: string; reference: string; fromUid: string; toUid: string; kobo: number; animId?: string; quantity?: number; anonymous?: boolean; senderName?: string };
export async function countBattleGift(db: Firestore, g: BattleGift, now = new Date()): Promise<{ counted: number; reached?: boolean }> {
  if (!g.liveId || !/^[A-Za-z0-9_-]{1,80}$/.test(g.liveId)) return { counted: 0 };
  const ref = db.doc(`communityRooms/${g.liveId}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  const b0 = r?.status === "live" ? r.battle : null;
  if (!b0 || !battleOn(b0, now.getTime())) return { counted: 0 };
  const side = sideIndex(b0, g.toUid);
  const pts = giftPoints(b0, { kobo: g.kobo, animId: g.animId, quantity: g.quantity });
  if (side < 0 || pts <= 0) return { counted: 0 };
  const key = g.anonymous ? anonKey(g.fromUid) : g.fromUid;
  const name = g.anonymous ? "Someone" : fanName(await handle(db, g.fromUid).catch(() => ({ name: g.senderName || "Someone", username: "" })));
  const round = roundRef(db, g.liveId, b0.round);
  const mark = round.collection("gifts").doc(g.reference.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120) || "gift");
  const pref = round.collection("people").doc(key);
  const out = await db.runTransaction(async (t) => {
    const [cur, seen, p] = await Promise.all([t.get(ref), t.get(mark), t.get(pref)]);
    const b = (cur.data() as RoomDoc | undefined)?.battle;
    if (seen.exists || !b || b.round !== b0.round || !battleOn(b, now.getTime())) return { counted: 0 };
    const total = Number(p.data()?.[sideKey(side)] ?? 0) + pts;
    t.set(mark, { at: now.toISOString(), side, pts });
    t.set(pref, { name, [sideKey(side)]: total, at: now.getTime() }, { merge: true });
    // Tap wars: the boost goes to a counter like taps do (the room's totals come from the counters).
    if (b.kind === "taps") { t.set(round.collection("shards").doc(String(Math.floor(Math.random() * TAP_SHARDS))), { [sideKey(side)]: FieldValue.increment(pts) }, { merge: true }); return { counted: pts, taps: true }; }
    let next = addToSide(b, side, pts, { uid: key, name, total });
    const reached = b.kind === "goal" && !b.goal?.reachedAt && goalReached(next);
    if (reached) next = { ...next, goal: { ...next.goal!, reachedAt: now.toISOString() } };
    t.update(ref, { battle: next });
    return { counted: pts, reached };
  });
  if ("taps" in out && out.taps) await refreshTaps(db, g.liveId, b0.round, now).catch((e) => console.error("[battle] tap count", e));
  if ("reached" in out && out.reached) {
    const s = b0.sides[0];
    await postRoomEvent(db, g.liveId, "battle", `🎉 Goal reached: ${goalText(b0)} for ${s.username ? `@${s.username}` : s.name}!${b0.goal?.promise ? ` Now: ${b0.goal.promise}` : ""}`, now).catch(() => false);
  }
  return { counted: out.counted, ...("reached" in out && out.reached ? { reached: true } : {}) };
}

// Tap wars: a viewer's batch of taps for one side ({ action: "taps", id, side, n }). Kept to TAP_RATE a second each (lib/live-wars.ts
// takeTaps); the creators on the two sides can't tap for themselves. Returns how many counted and their own total for that side.
export async function sendTaps(db: Firestore, uid: string, id: unknown, sideIn: unknown, n: unknown, now = new Date()): Promise<{ took: number; mine: number }> {
  const { ref, r } = await roomOf(db, id);
  const b = r.battle;
  if (!b || b.kind !== "taps" || !battleOn(b, now.getTime())) throw new CommunityError(409, "There's no tap war on right now.");
  const side = Number(sideIn);
  if (!Number.isInteger(side) || !b.sides[side]) throw new CommunityError(400, "Tap one of the two sides.");
  if (b.sides.some((s) => s.uid === uid)) throw new CommunityError(403, "Your fans tap for you; you can't tap for yourself.");
  // In the live: on stage or in `joined` (phone to phone), or a listener with their people doc (relay rooms).
  if (!r.joined?.[uid] && !(await ref.collection("people").doc(uid).get()).exists) throw new CommunityError(403, "Join the live to tap.");
  const round = roundRef(db, ref.id, b.round);
  const pref = round.collection("people").doc(uid);
  const h = await handle(db, uid);
  const res = await db.runTransaction(async (t) => {
    const p = (await t.get(pref)).data() ?? {};
    const { take, bucket } = takeTaps(p.bucket as TapBucket | undefined, Number(n), now.getTime());
    const mine = Number(p[sideKey(side)] ?? 0) + take;
    t.set(pref, { name: fanName(h), bucket, ...(take ? { [sideKey(side)]: mine } : {}), at: now.getTime() }, { merge: true });
    if (take) t.set(round.collection("shards").doc(String(Math.floor(Math.random() * TAP_SHARDS))), { [sideKey(side)]: FieldValue.increment(take) }, { merge: true });
    return { took: take, mine };
  });
  if (refreshDue(b, now.getTime())) await refreshTaps(db, ref.id, b.round, now).catch((e) => console.error("[battle] tap count", e));
  if (res.took) await countInLive(db, ref.id, r, uid, "taps", { n: res.took }, now); // they count for the live's popularity too
  return res;
}

// Brings Tap wars' totals and top fans on the room doc up to date from the counters. Claimed (countedAt) so busy rooms do it once per
// TAP_REFRESH_MS; force: the last count when the round ends. Totals never go down (a slower request can't undo a newer count).
export async function refreshTaps(db: Firestore, roomId: string, roundNo: number, now = new Date(), force = false): Promise<void> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const claimed = await db.runTransaction(async (t) => {
    const b = ((await t.get(ref)).data() as RoomDoc | undefined)?.battle;
    if (!b || b.kind !== "taps" || b.status !== "on" || b.round !== roundNo) return false;
    if (!force && !refreshDue(b, now.getTime())) return false;
    t.update(ref, { "battle.countedAt": now.toISOString() });
    return true;
  });
  if (!claimed) return;
  const round = roundRef(db, roomId, roundNo);
  const [shards, ...tops] = await Promise.all([
    round.collection("shards").get(),
    ...[0, 1].map((i) => round.collection("people").orderBy(sideKey(i), "desc").limit(3).get()),
  ]);
  const totals = [0, 1].map((i) => shards.docs.reduce((n, d) => n + Number(d.data()[sideKey(i)] ?? 0), 0));
  const fans: BattleFan[][] = tops.map((q, i) => q.docs.map((d) => ({ uid: d.id, name: String(d.data().name ?? "Someone"), n: Number(d.data()[sideKey(i)] ?? 0) })).filter((f) => f.n > 0));
  await db.runTransaction(async (t) => {
    const b = ((await t.get(ref)).data() as RoomDoc | undefined)?.battle;
    if (!b || b.kind !== "taps" || b.status !== "on" || b.round !== roundNo) return;
    const sides = b.sides.map((s, i) => ({ ...s, score: Math.max(s.score, totals[i] ?? 0), fans: (fans[i] ?? []).reduce((list, f) => withFan(list, f), s.fans) }));
    t.update(ref, { "battle.sides": sides });
  });
}

// The live is ending (lib/rooms-server.ts endRoom): a round still on is counted first, so the result stays on the room (and its highlight).
export async function battleAtEnd(db: Firestore, r: Pick<RoomDoc, "battle">, roomId: string, now = new Date()): Promise<void> {
  if (r.battle?.status === "on") await finishBattle(db, roomId, now);
}
// Once it has ended: the rounds' working documents go.
export async function dropBattleDocs(db: Firestore, roomId: string): Promise<void> {
  await db.recursiveDelete(db.collection(`communityRooms/${roomId}/wars`));
}
