// Stream a game against the Firestore emulator (lib/live-games-server.ts): going live from ClockIt-Na with Stream a game puts the game on
// the room; only the player whose turn it is moves, with a legal move, and Nana replies through our server; in vote mode viewers vote
// once each on the host's move while the vote is open and the room shows the top votes; the host invites someone on stage to play them,
// and the two play with every move checked; a checkmate or a resignation ends the game with the result in the chat; when the live ends
// the votes go and the last game stays on the room for its highlight's caption.
// Run: npm run test:live-games-server → "LIVE GAMES SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { startProfileLive } from "../../lib/profile-lives-server";
import { answerInvite, endRoom, inviteToStage, joinRoom } from "../../lib/rooms-server";
import { castVote, gameStep, nanaReply, playMove, refreshVotes } from "../../lib/live-games-server";
import { CommunityError } from "../../lib/community-server";
import { NANA, NANA_ANYONE_MS, VOTE_SECONDS, gameCaption } from "../../lib/live-games";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const user = (uid: string) => Promise.all([
  db.doc(`users/${uid}`).set({ uid, username: uid, displayName: uid[0].toUpperCase() + uid.slice(1), avatar: "", role: "publisher", accountTier: "basic" }),
  db.doc(`usernames/${uid}`).set({ uid }),
]);
const rejects = (p: Promise<unknown>, status: number, re: RegExp) => assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status && re.test(e.message));
const room = async (id: string) => (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc;
const lines = async (id: string) => (await db.collection(`communityRooms/${id}/chat`).where("ev", "==", "game").get()).docs.map((d) => String(d.data().text)).sort();

async function main() {
  await Promise.all(["emma", "amaka", "ada", "bola", "chidi", "dayo"].map((u) => user(u)));
  const tell = async () => 0;

  // Going live from ClockIt-Na with Stream a game: the game is on the room as it opens. A game that can't stream yet is refused.
  await rejects(startProfileLive(db, "emma", { title: "Chess night", format: "game", game: { id: "ludo" }, notify: false }, new Date(), undefined, tell), 400, /Choose a game/);
  const t0 = new Date();
  const at = (ms: number) => new Date(t0.getTime() + ms);
  const { id } = await startProfileLive(db, "emma", { title: "Chess night", format: "game", game: { id: "chess", mode: "solo", pip: "camera" }, notify: false }, t0, undefined, tell);
  let r = await room(id);
  assert.equal(r.format, "game");
  assert.equal(r.game!.status, "on"); assert.deepEqual(r.game!.players.map((p) => p.uid), ["emma", NANA]); assert.equal(r.game!.round, 1);
  for (const u of ["amaka", "ada", "bola", "chidi"]) await joinRoom(db, u, id);
  assert.ok((await lines(id)).some((l) => /@emma is streaming Chess against Nana/.test(l)));

  // ── Me vs Nana: only the player whose turn it is, a legal move, at the board as it stands ──
  await rejects(playMove(db, "ada", id, 0, "e2e4", at(1_000)), 403, /Only the players move/);
  await rejects(playMove(db, "emma", id, 1, "e2e4", at(1_000)), 409, /board has moved on/);
  await rejects(playMove(db, "emma", id, 0, "e2e5", at(1_000)), 400, /isn't legal/);
  let g = await playMove(db, "emma", id, 0, "e2e4", at(1_000));
  assert.deepEqual(g.moves, ["e2e4"]); assert.equal(g.last!.label, "e4");
  await rejects(playMove(db, "emma", id, 1, "d2d4", at(1_500)), 409, /Nana's turn/);
  // Nana: the host's screen asks at once; anyone else only once NANA_ANYONE_MS has passed; a second ask for the same move does nothing.
  await rejects(nanaReply(db, "ada", id, 1, at(2_000)), 409, /thinking/);
  g = (await nanaReply(db, "emma", id, 1, at(2_000)))!;
  assert.equal(g.moves.length, 2); assert.equal(g.last!.seat, 1);
  assert.equal((await nanaReply(db, "ada", id, 1, at(2_000 + NANA_ANYONE_MS)))!.moves.length, 2, "asked twice: still one reply");
  await rejects(castVote(db, "ada", id, 2, "d2d4", at(3_000)), 409, /no vote on/);

  // ── Let viewers vote: one vote each on the host's move, while it's open; the room shows the top votes ──
  const t1 = at(10_000);
  const u1 = (ms: number) => new Date(t1.getTime() + ms);
  g = (await gameStep(db, "emma", id, { op: "setup", game: { id: "chess", mode: "vote" } }, t1)).game!;
  assert.equal(g.round, 2); assert.equal(g.vote!.ply, 0); assert.deepEqual(g.moves, []);
  await rejects(gameStep(db, "ada", id, { op: "setup", game: { id: "chess" } }, t1), 403, /Only the host/);
  await castVote(db, "ada", id, 0, "e2e4", u1(500));
  await rejects(castVote(db, "ada", id, 0, "d2d4", u1(600)), 409, /voted on this move already/);
  await rejects(castVote(db, "bola", id, 0, "e2e5", u1(600)), 400, /isn't legal/);
  await rejects(castVote(db, "emma", id, 0, "e2e4", u1(600)), 403, /Your viewers vote/);
  await rejects(castVote(db, "dayo", id, 0, "e2e4", u1(600)), 403, /Join the live/);
  await rejects(castVote(db, "bola", id, 1, "e2e4", u1(600)), 409, /closed/);
  await castVote(db, "bola", id, 0, "d2d4", u1(700));
  await castVote(db, "chidi", id, 0, "e2e4", u1(800));
  await refreshVotes(db, id, 2, 0, u1(900), true);
  r = await room(id);
  assert.deepEqual(r.game!.vote!.top.map((v) => [v.label, v.n]), [["e4", 2], ["d4", 1]]); assert.equal(r.game!.vote!.total, 3);
  const voters = await db.collection(`communityRooms/${id}/games/g2/turns/p0/people`).get();
  assert.equal(voters.size, 3, "one vote each, kept server-side");
  await rejects(castVote(db, "amaka", id, 0, "e2e4", u1(VOTE_SECONDS * 1000 + 1)), 409, /closed/);
  // The host plays the top vote (or not): the vote closes with the move; after Nana's reply the next one opens.
  g = await playMove(db, "emma", id, 0, "e2e4", u1(VOTE_SECONDS * 1000 + 2_000));
  assert.equal(g.last!.voted, true); assert.equal(g.vote, null);
  g = (await nanaReply(db, "emma", id, 1, u1(VOTE_SECONDS * 1000 + 3_000)))!;
  assert.equal(g.vote!.ply, 2); assert.deepEqual(g.vote!.top, []);
  await castVote(db, "ada", id, 2, "d2d4", u1(VOTE_SECONDS * 1000 + 4_000));
  g = await playMove(db, "emma", id, 2, "g1f3", u1(VOTE_SECONDS * 1000 + 5_000));
  assert.equal(g.last!.voted, false, "the first vote brought the count in (d4), and the host went their own way");

  // ── Invite a player: someone on stage, who says yes; then every move is checked (times kept inside ROOM_GONE_MS of joining, so the
  // stage still counts them as here) ──
  const t2 = at(40_000);
  g = (await gameStep(db, "emma", id, { op: "setup", game: { id: "chess", mode: "vs" } }, t2)).game!;
  assert.equal(g.status, "waiting"); assert.deepEqual(g.players.map((p) => p.uid), ["emma"]);
  await rejects(gameStep(db, "emma", id, { op: "invite", uid: "amaka" }, t2), 400, /on your stage/);
  await inviteToStage(db, "emma", id, "amaka");
  await answerInvite(db, "amaka", id, true);
  await gameStep(db, "emma", id, { op: "invite", uid: "amaka" }, t2);
  await rejects(gameStep(db, "ada", id, { op: "answer", yes: true }, t2), 409, /invitation has gone/);
  g = (await gameStep(db, "amaka", id, { op: "answer", yes: true }, t2)).game!;
  assert.equal(g.status, "on"); assert.deepEqual(g.players.map((p) => p.uid), ["emma", "amaka"]);
  await rejects(playMove(db, "amaka", id, 0, "e7e5", t2), 409, /not your turn/);
  await rejects(playMove(db, "ada", id, 0, "e2e4", t2), 403, /Only the players/);
  assert.equal((await nanaReply(db, "emma", id, 0, t2))!.moves.length, 0, "no Nana in a game between two people");
  // Fool's mate: Amaka wins in 2.
  await playMove(db, "emma", id, 0, "f2f3", t2);
  await playMove(db, "amaka", id, 1, "e7e5", t2);
  await playMove(db, "emma", id, 2, "g2g4", t2);
  g = await playMove(db, "amaka", id, 3, "d8h4", t2);
  assert.equal(g.status, "done"); assert.deepEqual(g.result && [g.result.winner, g.result.why, g.result.plies], [1, "Checkmate", 4]);
  await rejects(playMove(db, "emma", id, 4, "e2e4", t2), 409, /no game on/);
  assert.ok((await lines(id)).some((l) => l === "🏁 Chess: @amaka beat @emma in 2 moves (checkmate)"));
  assert.equal(gameCaption((await room(id)).game), "Streamed chess with @amaka · lost to @amaka in 2 moves");

  // A new game with the same player (still on stage): they're asked again. Resigning ends it.
  g = (await gameStep(db, "emma", id, { op: "again" }, at(42_000))).game!;
  assert.equal(g.status, "waiting"); assert.equal(g.invite!.uid, "amaka");
  await gameStep(db, "amaka", id, { op: "answer", yes: true }, at(42_000));
  await rejects(gameStep(db, "ada", id, { op: "resign" }, at(43_000)), 403, /Only a player/);
  g = (await gameStep(db, "emma", id, { op: "resign" }, at(43_000))).game!;
  assert.equal(g.status, "done"); assert.equal(g.result!.winner, 1); assert.equal(g.result!.why, "Resigned");

  // Draughts and a canvas game: the host can switch; a canvas game is just "on" (its picture is the host's video).
  g = (await gameStep(db, "emma", id, { op: "setup", game: { id: "draughts", mode: "solo", variant: "english" } }, at(44_000))).game!;
  assert.equal(g.variant, "english");
  g = await playMove(db, "emma", id, 0, "22-18", at(45_000));
  assert.equal(g.last!.label, "22-18");
  g = (await gameStep(db, "emma", id, { op: "setup", game: { id: "run" } }, at(46_000))).game!;
  assert.equal(g.how, "video"); assert.equal(g.status, "on");
  await rejects(playMove(db, "emma", id, 0, "e2e4", at(47_000)), 409, /no game on/);

  // A last chess game against Nana, still on when the live ends: the votes go, the game stays (for its highlight's caption).
  await gameStep(db, "emma", id, { op: "setup", game: { id: "chess", mode: "vote" } }, at(48_000));
  await castVote(db, "ada", id, 0, "e2e4", at(48_500));
  await endRoom(db, id);
  r = await room(id);
  assert.equal(r.status, "ended"); assert.equal(r.game!.id, "chess");
  assert.equal((await db.collection(`communityRooms/${id}/games/g7/turns/p0/people`).get()).size, 0, "the votes are deleted with the live");
  assert.equal(gameCaption(r.game), "Streamed chess");

  // Stop: back to a plain live.
  const { id: id2 } = await startProfileLive(db, "emma", { title: "Run night", format: "game", game: { id: "puffpuff" }, notify: false }, new Date(), undefined, tell);
  assert.equal((await room(id2)).game!.title, "Puff-Puff Rush");
  await gameStep(db, "emma", id2, { op: "stop" });
  assert.equal((await room(id2)).game, null);

  console.log("LIVE GAMES SERVER OK");
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
