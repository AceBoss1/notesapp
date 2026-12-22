// Stream a game (lib/live-games.ts, lib/live-games-play.ts): the host's setup, which games stream and how, a new game, the moves kept as a
// list and replayed with the Arcade's rules (chess and draughts), whose turn, the end of a game, the vote count and the captions. Pure; no
// network, no database. Run: npm run test:live-games → "LIVE GAMES OK".
import assert from "node:assert/strict";
import {
  NANA, STREAM_GAMES, VOTE_REFRESH_MS, VOTE_SECONDS, VOTE_SHOWN, cleanGameSetup, gameCaption, gameRow, hostMoves, isStreamGameId, newRoomGame, openVote, resultLine,
  resultPhrase, seatOf, showsGameBoard, tallyVotes, voteOpen, votePercent, voteRefreshDue, type RoomGame,
} from "../../lib/live-games";
import { labelOf, legalOf, nanaMove, outcomeOf, playKey, pliesOf, replay, seatToMove, startOf } from "../../lib/live-games-play";
import { FORMAT_ROWS } from "../../lib/live-wars";

const T0 = new Date("2026-12-21T18:00:00Z");
const emma = { uid: "emma", name: "Emmanuel", username: "emmanuel" };
const amaka = { uid: "amaka", name: "Amaka", username: "amaka" };

// ── Which games stream, and how ──
assert.ok(FORMAT_ROWS.some((f) => f.id === "game" && !f.soon), "Stream a game is on the Go live picker");
assert.deepEqual(STREAM_GAMES.filter((g) => !g.soon).map((g) => [g.id, g.how]), [["chess", "board"], ["draughts", "board"], ["run", "video"], ["puffpuff", "video"]]);
assert.ok(STREAM_GAMES.filter((g) => g.soon).every((g) => !g.how && !gameRow(g.id)), "the rest show as Coming soon and can't be chosen");
assert.ok(isStreamGameId("chess") && !isStreamGameId("ludo") && !isStreamGameId(""));

// ── The host's setup ──
assert.match((cleanGameSetup({ id: "ludo" }) as { error: string }).error, /Choose a game/);
assert.match((cleanGameSetup(null) as { error: string }).error, /Choose a game/);
assert.deepEqual(cleanGameSetup({ id: "chess", mode: "vote", pip: "avatar" }), { ok: true, setup: { id: "chess", mode: "vote", pip: "avatar" } });
assert.deepEqual(cleanGameSetup({ id: "chess", mode: "nonsense", pip: "x" }), { ok: true, setup: { id: "chess", mode: "solo", pip: "camera" } }, "unknown choices fall back");
assert.deepEqual(cleanGameSetup({ id: "draughts", mode: "vs" }), { ok: true, setup: { id: "draughts", mode: "vs", pip: "camera", variant: "african10" } });
assert.deepEqual(cleanGameSetup({ id: "draughts", variant: "english" }), { ok: true, setup: { id: "draughts", mode: "solo", pip: "camera", variant: "english" } });
assert.match((cleanGameSetup({ id: "run", mode: "vote" }) as { error: string }).error, /on your own/, "a canvas game has no moves to vote on");

// ── A new game ──
const solo = newRoomGame({ id: "chess", mode: "solo", pip: "camera" }, emma, 1, T0);
assert.equal(solo.status, "on"); assert.deepEqual(solo.players.map((p) => p.uid), ["emma", NANA]); assert.deepEqual(solo.moves, []);
const vs = newRoomGame({ id: "chess", mode: "vs", pip: "camera" }, emma, 2, T0);
assert.equal(vs.status, "waiting", "vs waits for the invited player"); assert.deepEqual(vs.players.map((p) => p.uid), ["emma"]);
assert.equal(newRoomGame({ id: "chess", mode: "vs", pip: "camera" }, emma, 3, T0, amaka).status, "on");
const run = newRoomGame({ id: "run", mode: "solo", pip: "camera" }, emma, 1, T0);
assert.equal(run.how, "video"); assert.deepEqual(run.players.map((p) => p.uid), ["emma"]); assert.ok(!showsGameBoard(run) && showsGameBoard(solo));
assert.equal(seatOf(solo, "emma"), 0); assert.equal(seatOf(solo, NANA), 1); assert.equal(seatOf(solo, "ada"), -1);

// ── Chess: moves as a list, replayed with the Arcade's rules ──
let p = startOf("chess")!;
assert.equal(legalOf(p).length, 20); assert.equal(seatToMove(p), 0, "the host plays White and moves first");
assert.equal(labelOf(p, "g1f3"), "Nf3"); assert.equal(labelOf(p, "e2e5"), null, "an illegal move has no label");
assert.equal(playKey(p, "e2e5"), null); assert.equal(playKey(p, "nonsense"), null);
// Fool's mate: White loses in 2 moves.
const fools = ["f2f3", "e7e5", "g2g4", "d8h4"];
for (const k of fools.slice(0, 3)) p = playKey(p, k)!;
assert.equal(seatToMove(p), 1);
assert.equal(labelOf(p, "d8h4"), "Qh4#");
p = playKey(p, "d8h4")!;
assert.deepEqual(outcomeOf(p), { over: true, winner: 1, why: "Checkmate" });
assert.equal(pliesOf(p), 4);
// The same game from its list (what every screen and our server do), and a list with a bad move in it.
const r = replay({ id: "chess", moves: fools });
assert.ok(!r.error && outcomeOf(r.p).over && pliesOf(r.p) === 4);
assert.match(replay({ id: "chess", moves: ["e2e4", "e2e4"] }).error!, /Move 2 isn't legal/);
// Promotion keys carry the piece ("a7a8q"), each its own legal move.
const promo = replay({ id: "chess", moves: ["b2b4", "a7a5", "b4a5", "b7b6", "a5b6", "a8a7", "b6a7", "c7c6"] });
assert.ok(!promo.error);
assert.deepEqual(legalOf(promo.p).filter((m) => m.from === 48 && m.to === 57).map((m) => m.key).sort(), ["a7b8b", "a7b8n", "a7b8q", "a7b8r"]);
// Nana always answers with a legal move, and none once the game is over.
const start = startOf("chess")!;
const nk = nanaMove(playKey(start, "e2e4")!, () => 0.5)!;
assert.ok(playKey(playKey(start, "e2e4")!, nk), "Nana's move is legal");
assert.equal(nanaMove(p), null);

// ── Draughts: standard numbering, the host on the light pieces ──
let d = startOf("draughts", "english")!;
assert.equal(seatToMove(d), 0);
const dm = legalOf(d);
assert.ok(dm.length === 7 && dm.every((m) => /^\d+-\d+$/.test(m.key) && m.label === m.key), "steps written as 22-18");
d = playKey(d, dm[0].key)!;
assert.equal(seatToMove(d), 1); assert.equal(pliesOf(d), 1);
assert.equal(playKey(d, dm[0].key), null, "the same move twice isn't legal");
const d10 = startOf("draughts")!;
assert.equal(d10.id === "draughts" && d10.s.board.length, 100, "African 10×10 by default");
assert.ok(replay({ id: "draughts", variant: "english", moves: [dm[0].key] }).p.id === "draughts");
const dn = nanaMove(d, () => 0.3)!;
assert.ok(playKey(d, dn), "Nana plays draughts legally too");

// ── The vote on the host's move ──
const v = openVote(4, T0);
assert.equal(Date.parse(v.endsAt) - T0.getTime(), VOTE_SECONDS * 1000);
assert.ok(voteOpen(v, 4, T0.getTime() + 1000)); assert.ok(!voteOpen(v, 5, T0.getTime()), "a vote is for one move");
assert.ok(!voteOpen(v, 4, T0.getTime() + VOTE_SECONDS * 1000), "closed when the time is up"); assert.ok(!voteOpen(null, 4));
assert.ok(voteRefreshDue(v, T0.getTime())); assert.ok(!voteRefreshDue({ countedAt: T0.toISOString() }, T0.getTime() + VOTE_REFRESH_MS - 1));
// Counters added up; moves that aren't legal now are dropped; ties go to the first legal move; only the top VOTE_SHOWN kept.
const labels: Record<string, string> = { e2e4: "e4", d2d4: "d4", g1f3: "Nf3", c2c4: "c4" };
const order = ["e2e4", "d2d4", "g1f3", "c2c4"];
const t = tallyVotes([{ e2e4: 3, d2d4: 2 }, { d2d4: 1, g1f3: 3, bogus: 9 }, { c2c4: 1, e2e4: "x" }], (k) => labels[k] ?? null, (k) => order.indexOf(k));
assert.deepEqual(t.top, [{ key: "e2e4", label: "e4", n: 3 }, { key: "d2d4", label: "d4", n: 3 }, { key: "g1f3", label: "Nf3", n: 3 }]);
assert.equal(t.top.length, VOTE_SHOWN); assert.equal(t.total, 10, "the total counts every legal vote, shown or not");
assert.equal(votePercent(t.top[0], t.total), 30); assert.equal(votePercent(t.top[0], 0), 0);
assert.deepEqual(tallyVotes([], () => "x"), { top: [], total: 0 });

// ── Results and captions ──
assert.equal(hostMoves(63), 32); assert.equal(hostMoves(0), 0);
const won: RoomGame = { ...solo, status: "done", moves: Array(63).fill("x"), result: { winner: 0, why: "Checkmate", plies: 63, at: T0.toISOString() } };
assert.equal(gameCaption(won), "Streamed chess · won in 32 moves");
assert.equal(resultLine(won), "🏁 Chess: @emmanuel beat Nana in 32 moves (checkmate)");
const lost: RoomGame = { ...won, result: { winner: 1, why: "Resigned", plies: 80, at: T0.toISOString() } };
assert.equal(resultPhrase(lost), "lost to Nana in 40 moves");
const vsDone: RoomGame = { ...newRoomGame({ id: "chess", mode: "vs", pip: "camera" }, emma, 3, T0, amaka), status: "done", result: { winner: -1, why: "Stalemate", plies: 101, at: T0.toISOString() } };
assert.equal(gameCaption(vsDone), "Streamed chess with @amaka · a draw after 51 moves");
assert.equal(resultLine(vsDone), "🏁 Chess: @emmanuel and @amaka drew after 51 moves (stalemate)");
assert.equal(gameCaption(solo), "Streamed chess", "a game still on: just the game");
assert.equal(gameCaption(run), "Streamed Naija Run");
assert.equal(gameCaption(null), null);

console.log("LIVE GAMES OK");
