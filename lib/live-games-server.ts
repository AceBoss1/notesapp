import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { stageOf, type RoomDoc } from "./rooms";
import { postRoomEvent } from "./room-events-server";
import {
  NANA, NANA_ANYONE_MS, NANA_NAME, VOTE_SHARDS, cleanGameSetup, isPlayer, newRoomGame, openVote, resultLine, seatOf, tag, tallyVotes, voteOpen, voteRefreshDue,
  type GamePlayer, type GameSetup, type GameSetupIn, type RoomGame,
} from "./live-games";
import { labelOf, legalOf, nanaMove, outcomeOf, playKey, pliesOf, replay, seatToMove, type Played } from "./live-games-play";

// Stream a game on the server (lib/live-games.ts says what it is). The game lives on the room doc (RoomDoc.game), which only this
// server writes, so every screen in the live draws the same board, the same last move, the same vote and the same result through the
// room doc it already listens to. Every move is checked here with the Arcade's own rules (lib/live-games-play.ts): whose turn it is (the
// host is seat 0, Nana or the invited player seat 1) and that the move is legal from the position the move list gives.
// What a game keeps besides, server-only (firestore.rules), deleted when the live ends:
//   communityRooms/{id}/games/g{round}/turns/p{ply}/people/{uid}   who voted on that move (one vote each, never changed)
//   communityRooms/{id}/games/g{round}/turns/p{ply}/shards/{0-9}   the vote counters ({ n: { move: votes } }): votes add here
// Writes stay cheap: a vote goes to the voter's own doc and a random counter, and the room doc's top votes are brought up to date at most
// every VOTE_REFRESH_MS by whichever vote finds them due (claimed, so one at a time), as Tap wars' taps are (lib/live-wars-server.ts).

const turnRef = (db: Firestore, roomId: string, round: number, ply: number) => db.doc(`communityRooms/${roomId}/games/g${round}/turns/p${ply}`);
async function player(db: Firestore, uid: string): Promise<GamePlayer> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  return { uid, name: String(u.displayName || u.username || "Someone"), username: String(u.username ?? "") };
}
async function roomOf(db: Firestore, id: unknown) {
  const ref = db.doc(`communityRooms/${String(id ?? "")}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  if (r.status !== "live") throw new CommunityError(410, "The live has ended.");
  return { ref, r };
}
// The board as the game's moves give it. A move list that doesn't replay (never written by this server) stops the game rather than guess.
function boardOf(g: RoomGame): Played {
  const { p, error } = replay(g);
  if (error) throw new CommunityError(409, "This game can't go on. Start a new one.");
  return p;
}
const startLine = (g: RoomGame, host: GamePlayer) => g.how === "video"
  ? `🎮 ${tag(host)} is streaming ${g.title}. Enjoy the game!`
  : g.mode === "vs"
    ? g.players[1] ? `🎮 ${g.title}: ${tag(host)} vs ${tag(g.players[1])}. Let's play!` : `🎮 ${tag(host)} is streaming ${g.title} and inviting a player.`
    : `🎮 ${tag(host)} is streaming ${g.title} against ${NANA_NAME}${g.mode === "vote" ? ". Vote on each of their moves!" : "."}`;

// A new game on the room: from Go live ("Stream a game", lib/profile-lives-server.ts) or the host's in-live sheet. guest: vs, someone
// already on stage, invited at once.
export async function startGame(db: Firestore, hostUid: string, roomId: string, setup: GameSetup, now = new Date(), guest?: string): Promise<RoomGame> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const host = await player(db, hostUid);
  const invitee = guest && setup.mode === "vs" ? await player(db, guest) : null;
  const g = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!cur || cur.status !== "live") throw new CommunityError(410, "The live has ended.");
    const game = newRoomGame(setup, host, (cur.game?.round ?? 0) + 1, now);
    if (invitee) {
      if (!stageOf(cur, now.getTime()).includes(invitee.uid) || invitee.uid === hostUid) throw new CommunityError(400, "Invite someone who's on your stage.");
      game.invite = { uid: invitee.uid, name: invitee.name, at: now.toISOString() };
    }
    if (game.how === "board" && game.mode === "vote" && game.status === "on") game.vote = openVote(0, now);
    t.update(ref, { game, format: "game" });
    return game;
  });
  await postRoomEvent(db, roomId, "game", startLine(g, host), now).catch(() => false);
  return g;
}

// { action: "game", id, op, … } (app/api/community/rooms):
//   setup  { game: { id, mode, pip, variant? }, guest? }   host: a new game (replaces the one on)
//   invite { uid }                                        host, vs: invite someone on stage to play
//   answer { yes }                                        the invited player: take the seat, or not
//   move   { ply, move }                                  the player whose turn it is (ply: moves played so far, so a late tap can't land twice)
//   nana   { ply }                                        Nana's reply: the host once your move has landed; anyone else a little later
//   vote   { ply, move }                                  a viewer, in vote mode, while the vote on the host's move is open (castVote)
//   resign                                                a player (the host against Nana)
//   again                                                 host: a new game with the same setup (and the same player, if still on stage)
//   stop                                                  host: back to a plain live
export async function gameStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date(), rng: () => number = Math.random): Promise<{ game: RoomGame | null; voted?: string }> {
  const op = String(body.op ?? "");
  if (op === "vote") return castVote(db, uid, id, body.ply, body.move, now);
  if (op === "move") return { game: await playMove(db, uid, String(id ?? ""), body.ply, body.move, now) };
  if (op === "nana") return { game: await nanaReply(db, uid, String(id ?? ""), body.ply, now, rng) };
  const { ref, r } = await roomOf(db, id);
  const host = uid === r.hostUid;
  const g = r.game ?? null;
  if (op === "answer") {
    if (!g || g.invite?.uid !== uid) throw new CommunityError(409, "That invitation has gone.");
    if (body.yes !== true) {
      await ref.update({ "game.invite": null, "game.updatedAt": now.toISOString() });
      return { game: { ...g, invite: null } };
    }
    const me = await player(db, uid);
    const next = await db.runTransaction(async (t) => {
      const cur = (await t.get(ref)).data() as RoomDoc | undefined;
      const cg = cur?.game;
      if (!cur || cur.status !== "live" || !cg || cg.invite?.uid !== uid) throw new CommunityError(409, "That invitation has gone.");
      if (!stageOf(cur, now.getTime()).includes(uid)) throw new CommunityError(409, "You need to be on stage to play.");
      const at = now.toISOString();
      const ng: RoomGame = { ...cg, players: [cg.players[0], me], invite: null, status: "on", moves: [], last: null, vote: null, result: null, startedAt: at, updatedAt: at };
      t.update(ref, { game: ng });
      return ng;
    });
    await postRoomEvent(db, ref.id, "game", startLine(next, next.players[0]), now).catch(() => false);
    return { game: next };
  }
  if (op === "resign") {
    if (!g || g.status !== "on" || g.how !== "board") throw new CommunityError(409, "There's no game on.");
    const seat = seatOf(g, uid);
    if (seat < 0) throw new CommunityError(403, "Only a player can resign.");
    const done = await db.runTransaction(async (t) => {
      const cg = ((await t.get(ref)).data() as RoomDoc | undefined)?.game;
      if (!cg || cg.status !== "on" || cg.round !== g.round) return null;
      const at = now.toISOString();
      const ng: RoomGame = { ...cg, status: "done", vote: null, result: { winner: seat === 0 ? 1 : 0, why: "Resigned", plies: cg.moves.length, at }, updatedAt: at };
      t.update(ref, { game: ng });
      return ng;
    });
    if (done) await postRoomEvent(db, ref.id, "game", resultLine(done), now).catch(() => false);
    return { game: done ?? g };
  }
  if (!host) throw new CommunityError(403, "Only the host runs the game.");
  if (op === "stop") {
    await ref.update({ game: null });
    return { game: null };
  }
  if (op === "setup") {
    if (!r.profile) throw new CommunityError(400, "Stream a game is for lives from your profile and ClockIt-Na.");
    const clean = cleanGameSetup(body.game && typeof body.game === "object" ? body.game as GameSetupIn : null);
    if (!clean.ok) throw new CommunityError(400, clean.error);
    return { game: await startGame(db, uid, ref.id, clean.setup, now, typeof body.guest === "string" ? body.guest : undefined) };
  }
  if (!g) throw new CommunityError(409, "There's no game on. Choose one first.");
  if (op === "invite") {
    if (g.mode !== "vs") throw new CommunityError(400, "Choose Invite a player for this game first.");
    if (g.status === "on") throw new CommunityError(409, "A game is on. Finish it first.");
    const to = String(body.uid ?? "");
    if (!to || to === uid || !stageOf(r, now.getTime()).includes(to)) throw new CommunityError(400, "Invite someone who's on your stage.");
    const p = await player(db, to);
    const invite = { uid: to, name: p.name, at: now.toISOString() };
    await ref.update({ "game.invite": invite, "game.updatedAt": now.toISOString() });
    return { game: { ...g, invite } };
  }
  if (op === "again") {
    const setup: GameSetup = { id: g.id, mode: g.mode, pip: g.pip, ...(g.variant ? { variant: g.variant } : {}) };
    const guest = g.mode === "vs" ? g.players[1]?.uid : undefined;
    // The same player again only while they're still on stage (and they're asked again, as any invitation).
    const still = guest && stageOf(r, now.getTime()).includes(guest) ? guest : undefined;
    return { game: await startGame(db, uid, ref.id, setup, now, still) };
  }
  throw new CommunityError(400, "Unknown step.");
}

// A move by the player whose turn it is. In vote mode the vote on the host's move closes with it (last.voted: they followed the top vote),
// and once Nana has replied the next one opens. The game ends here when the rules say so.
export async function playMove(db: Firestore, uid: string, roomId: string, plyIn: unknown, moveIn: unknown, now = new Date()): Promise<RoomGame> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const out = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as RoomDoc | undefined;
    if (!cur) throw new CommunityError(404, "That live wasn't found.");
    if (cur.status !== "live") throw new CommunityError(410, "The live has ended.");
    const g = cur.game;
    if (!g || g.how !== "board" || g.status !== "on") throw new CommunityError(409, "There's no game on.");
    if (!isPlayer(g, uid)) throw new CommunityError(403, "Only the players move. Watch, chat and gift!");
    if (Number(plyIn) !== g.moves.length) throw new CommunityError(409, "The board has moved on. Look again.");
    const p = boardOf(g);
    const seat = seatToMove(p);
    if (g.players[seat]?.uid !== uid) throw new CommunityError(409, g.players[seat]?.uid === NANA ? `It's ${NANA_NAME}'s turn.` : "It's not your turn.");
    const key = String(moveIn ?? "");
    const label = labelOf(p, key);
    const after = label === null ? null : playKey(p, key);
    if (!after || label === null) throw new CommunityError(400, "That move isn't legal.");
    // In vote mode, whether the host followed their viewers' top vote (only when anyone voted).
    const voted = g.mode === "vote" && seat === 0 && g.vote?.total ? { voted: g.vote.top[0]?.key === key } : {};
    const ng = advance(g, after, { key, label, seat, at: now.toISOString(), ...voted }, now);
    t.update(ref, { game: ng });
    return ng;
  });
  if (out.status === "done") await postRoomEvent(db, roomId, "game", resultLine(out), now).catch(() => false);
  return out;
}

// The game after a move: the list, the last move, the vote for the next turn (vote mode, the host's turn), the result if it's over.
function advance(g: RoomGame, after: Played, last: NonNullable<RoomGame["last"]>, now: Date): RoomGame {
  const at = now.toISOString();
  const o = outcomeOf(after);
  const moves = [...g.moves, last.key];
  const base: RoomGame = { ...g, moves, last, updatedAt: at, vote: null };
  if (o.over) return { ...base, status: "done", result: { winner: o.winner ?? -1, why: o.why, plies: pliesOf(after), at } };
  if (g.mode === "vote" && seatToMove(after) === 0) return { ...base, vote: openVote(moves.length, now) };
  return base;
}

// Nana's reply: worked out here (lib/live-games-play.ts nanaMove) from the position the room's moves give, outside the transaction (the
// search takes a few hundred milliseconds), then written only if the board hasn't moved meanwhile. The host's screen asks for it once their
// move has landed (NANA_WAIT_MS); anyone else in the live may ask after a few seconds, in case the host's phone is away. ply makes a
// second ask harmless.
export async function nanaReply(db: Firestore, uid: string, roomId: string, plyIn: unknown, now = new Date(), rng: () => number = Math.random): Promise<RoomGame | null> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r || r.status !== "live") throw new CommunityError(410, "The live has ended.");
  const g = r.game;
  if (!g || g.how !== "board" || g.status !== "on" || g.players[1]?.uid !== NANA) return g ?? null;
  const ply = Number(plyIn);
  if (ply !== g.moves.length) return g;
  const p = boardOf(g);
  if (seatToMove(p) !== 1) return g;
  if (uid !== r.hostUid && g.last && now.getTime() - Date.parse(g.last.at) < NANA_ANYONE_MS) throw new CommunityError(409, `${NANA_NAME} is thinking.`);
  const key = nanaMove(p, rng);
  if (!key) return g;
  const label = labelOf(p, key)!;
  const after = playKey(p, key)!;
  const next = await db.runTransaction(async (t) => {
    const cg = ((await t.get(ref)).data() as RoomDoc | undefined)?.game;
    if (!cg || cg.status !== "on" || cg.round !== g.round || cg.moves.length !== ply) return null;
    const ng = advance(cg, after, { key, label, seat: 1, at: now.toISOString() }, now);
    t.update(ref, { game: ng });
    return ng;
  });
  if (next?.status === "done") await postRoomEvent(db, roomId, "game", resultLine(next), now).catch(() => false);
  return next ?? (((await ref.get()).data() as RoomDoc | undefined)?.game ?? null);
}

// A viewer's vote on the host's move (vote mode): one each per move, a legal move, while the vote is open. Players don't vote.
export async function castVote(db: Firestore, uid: string, id: unknown, plyIn: unknown, moveIn: unknown, now = new Date()): Promise<{ game: RoomGame | null; voted: string }> {
  const { ref, r } = await roomOf(db, id);
  const g = r.game;
  if (!g || g.how !== "board" || g.mode !== "vote" || g.status !== "on") throw new CommunityError(409, "There's no vote on right now.");
  const ply = Number(plyIn);
  if (!voteOpen(g.vote, ply, now.getTime()) || ply !== g.moves.length) throw new CommunityError(409, "Voting on this move has closed.");
  if (isPlayer(g, uid)) throw new CommunityError(403, "Your viewers vote; you play the move.");
  // In the live: on stage or in `joined` (phone to phone), or a listener with their people doc (relay rooms).
  if (!r.joined?.[uid] && !(await ref.collection("people").doc(uid).get()).exists) throw new CommunityError(403, "Join the live to vote.");
  const key = String(moveIn ?? "");
  const p = boardOf(g);
  if (!legalOf(p, false).some((m) => m.key === key)) throw new CommunityError(400, "That move isn't legal.");
  const turn = turnRef(db, ref.id, g.round, ply);
  const mine = turn.collection("people").doc(uid);
  await db.runTransaction(async (t) => {
    if ((await t.get(mine)).exists) throw new CommunityError(409, "You've voted on this move already.");
    t.set(mine, { key, at: now.getTime() });
    t.set(turn.collection("shards").doc(String(Math.floor(Math.random() * VOTE_SHARDS))), { n: { [key]: FieldValue.increment(1) } }, { merge: true });
  });
  if (voteRefreshDue(g.vote!, now.getTime())) await refreshVotes(db, ref.id, g.round, ply, now).catch((e) => console.error("[game] vote count", e));
  return { game: g, voted: key };
}

// Brings the room's top votes up to date from the counters. Claimed (vote.countedAt) so a busy live does it once per VOTE_REFRESH_MS;
// force: count now whatever the time (tests, and a host who wants the latest).
export async function refreshVotes(db: Firestore, roomId: string, round: number, ply: number, now = new Date(), force = false): Promise<void> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const g = await db.runTransaction(async (t) => {
    const cg = ((await t.get(ref)).data() as RoomDoc | undefined)?.game;
    if (!cg || cg.round !== round || cg.status !== "on" || !cg.vote || cg.vote.ply !== ply) return null;
    if (!force && !voteRefreshDue(cg.vote, now.getTime())) return null;
    t.update(ref, { "game.vote.countedAt": now.toISOString() });
    return cg;
  });
  if (!g) return;
  const shards = await turnRef(db, roomId, round, ply).collection("shards").get();
  const p = boardOf(g);
  const legal = legalOf(p);
  const { top, total } = tallyVotes(shards.docs.map((d) => (d.data().n ?? {}) as Record<string, unknown>), (k) => legal.find((m) => m.key === k)?.label ?? null, (k) => legal.findIndex((m) => m.key === k));
  await db.runTransaction(async (t) => {
    const cg = ((await t.get(ref)).data() as RoomDoc | undefined)?.game;
    if (!cg || cg.round !== round || !cg.vote || cg.vote.ply !== ply) return;
    // Counts only grow: a slower count never undoes a newer one.
    if (total < (cg.vote.total ?? 0)) return;
    t.update(ref, { "game.vote.top": top, "game.vote.total": total });
  });
}

// Once the live has ended: the games' vote documents go (the last game stays on the room doc, for its highlight).
export async function dropGameDocs(db: Firestore, roomId: string): Promise<void> {
  await db.recursiveDelete(db.collection(`communityRooms/${roomId}/games`));
}

