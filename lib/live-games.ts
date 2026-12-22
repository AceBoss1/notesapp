// Stream a game on ClockIt-Na (owner, 21 Dec 2026: "what about game streaming, lets build it"; the approved ClockIt-Na live mockups,
// screens 1 to 4 and 14). Going live from ClockIt-Na can now be "Stream a game": the host plays an Arcade game in the live, with their
// camera (or avatar) in a corner and their voice as the commentary. The choice is kept on the room (RoomDoc.format "game") and the game
// itself is RoomDoc.game, written only by our server (lib/live-games-server.ts). Pure and client-safe, with no imports: lib/rooms.ts
// names these types and the live-rooms worker compiles lib/rooms.ts on its own.
//
// Two ways a game reaches viewers, because phones can't share their screen (mobile browsers have no getDisplayMedia):
// - "board" games (Chess, Draughts): the moves. Every move goes through our server, which checks it with the game's own rules
//   (lib/live-games-play.ts, on lib/arcade/*) and puts the move list on the room doc everyone in the live already listens to, so each
//   screen draws the same board from it, read-only for viewers. A move is a few bytes, so this works on any phone and any connection.
// - "video" games (Naija Run, Puff-Puff Rush, drawn on a <canvas>): the picture. The host's phone draws the game's canvas and their
//   camera (as a small corner) onto one canvas and sends that as their video through the live's relay (components/lives/LiveGames.tsx
//   GameCapture), in place of their camera. Viewers just see the host's video.
//
// Modes (board games): solo, the host against Nana (the Arcade's computer player, run by our server); vote, the same but viewers vote
// on the host's next move each turn and the host sees the top votes and may follow them or not; vs, the host invites someone already on
// stage and the two play each other, each move checked by our server (whose turn, and whether it's legal). The host is always seat 0
// and moves first (White in chess, the light pieces in draughts).

export const STREAM_GAME_IDS = ["chess", "draughts", "run", "puffpuff"] as const;
export type StreamGameId = (typeof STREAM_GAME_IDS)[number];
export const isStreamGameId = (v: unknown): v is StreamGameId => typeof v === "string" && (STREAM_GAME_IDS as readonly string[]).includes(v);
export const GAME_MODES = ["solo", "vote", "vs"] as const;
export type GameMode = (typeof GAME_MODES)[number];
export const GAME_PIPS = ["camera", "avatar", "none"] as const;
export type GamePip = (typeof GAME_PIPS)[number];
export const DRAUGHTS_STREAM_BOARDS = ["african10", "african8", "english"] as const; // lib/arcade/replay-draughts.ts DRAUGHTS_BOARDS
export type DraughtsStreamBoard = (typeof DRAUGHTS_STREAM_BOARDS)[number];

// The games in the picker. how "board": moves on the room doc; "video": the host's screen as their video. soon: shown, not chosen yet
// (the other Arcade games need a move format of their own, or online play between people, first).
export type StreamGameRow = { id: string; title: string; icon: string; how?: "board" | "video"; modes?: readonly GameMode[]; soon?: boolean };
export const STREAM_GAMES: readonly StreamGameRow[] = [
  { id: "chess", title: "Chess", icon: "♟️", how: "board", modes: GAME_MODES },
  { id: "draughts", title: "Draughts", icon: "⚪", how: "board", modes: GAME_MODES },
  { id: "run", title: "Naija Run", icon: "🏃", how: "video", modes: ["solo"] },
  { id: "puffpuff", title: "Puff-Puff Rush", icon: "🍩", how: "video", modes: ["solo"] },
  { id: "ludo", title: "Ludo", icon: "🎲", soon: true },
  { id: "whot", title: "Whot", icon: "🃏", soon: true },
  { id: "achi", title: "Achi", icon: "⭕", soon: true },
  { id: "spades", title: "Ace of Spades", icon: "♠️", soon: true },
  { id: "ncho", title: "Ncho", icon: "🌰", soon: true },
];
export const gameRow = (id: string) => STREAM_GAMES.find((g) => g.id === id && !g.soon);
export const gameTitle = (id: string) => gameRow(id)?.title ?? "a game";
export const MODE_LABEL: Record<GameMode, string> = { solo: "Me vs Nana", vote: "Let viewers vote", vs: "Invite a player" };
export const MODE_HINT: Record<GameMode, string> = {
  solo: "You play Nana, the Arcade's computer player. Viewers watch, chat and gift.",
  vote: "You play Nana. On each of your turns viewers vote on your move; you see the top votes and play them or not.",
  vs: "Invite someone on your stage to play you. Both cameras shrink to small tiles so the board gets the room.",
};
export const PIP_LABEL: Record<GamePip, string> = { camera: "📷 My camera", avatar: "🙂 My avatar", none: "Nothing" };
export const DRAUGHTS_BOARD_LABEL: Record<DraughtsStreamBoard, string> = { african10: "African 10×10", african8: "African 8×8", english: "English 8×8" };

export const NANA = "nana"; // the uid of Nana's seat
export const NANA_NAME = "Nana";
export const VOTE_SECONDS = 20; // how long viewers have to vote on each of the host's turns
export const VOTE_REFRESH_MS = 2_000; // the room's vote counts are brought up to date at most this often (one write, not one a vote)
export const VOTE_SHOWN = 3; // the top votes shown
export const VOTE_SHARDS = 10; // vote counters per turn, so many viewers never queue on one document
export const NANA_WAIT_MS = 900; // Nana "thinks" this long after your move, so viewers see your move land before her reply
export const NANA_ANYONE_MS = 5_000; // if the host's phone hasn't asked for Nana's reply by then, someone else on stage may
export const GAME_MAX_MOVES = 600; // both sides' moves; the games' own draw rules end real games long before

export type GamePlayer = { uid: string; name: string; username: string };
export type GameVoteRow = { key: string; label: string; n: number };
// The vote on the host's turn (mode "vote"): open until endsAt; top and total are brought up to date in batches (VOTE_REFRESH_MS).
export type GameVote = { ply: number; endsAt: string; top: GameVoteRow[]; total: number; countedAt?: string };
// communityRooms/{id}.game (server-written).
// status: "waiting" (vs: the host still has to invite a player, or they haven't answered), "on", "done" (result kept until the next game,
// so the result card stays up and the highlight can name it). moves: every move so far in the game's own notation (lib/live-games-play.ts).
// last: the last move, for the board's highlight and the line under it. result.winner: a seat (0 the host, 1 the other), or -1 for a draw.
export type RoomGame = {
  id: StreamGameId; title: string; how: "board" | "video"; mode: GameMode; pip: GamePip; variant?: DraughtsStreamBoard;
  players: GamePlayer[]; invite?: { uid: string; name: string; at: string } | null;
  round: number; status: "waiting" | "on" | "done"; moves: string[];
  last?: { key: string; label: string; seat: number; at: string; voted?: boolean } | null;
  vote?: GameVote | null;
  result?: { winner: number; why: string; plies: number; at: string } | null;
  startedAt: string; updatedAt: string;
};

export const cleanLine = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// The host's choice (the Go live form, or the in-live sheet), checked. Returns what to keep, or why not.
export type GameSetupIn = { id?: unknown; mode?: unknown; pip?: unknown; variant?: unknown };
export type GameSetup = { id: StreamGameId; mode: GameMode; pip: GamePip; variant?: DraughtsStreamBoard };
export function cleanGameSetup(s: GameSetupIn | null | undefined): { ok: true; setup: GameSetup } | { ok: false; error: string } {
  const row = s && isStreamGameId(s.id) ? gameRow(s.id) : undefined;
  if (!s || !row) return { ok: false, error: "Choose a game to stream." };
  const mode: GameMode = (GAME_MODES as readonly unknown[]).includes(s.mode) ? (s.mode as GameMode) : "solo";
  if (!row.modes!.includes(mode)) return { ok: false, error: `${row.title} streams as you playing it on your own.` };
  const pip: GamePip = (GAME_PIPS as readonly unknown[]).includes(s.pip) ? (s.pip as GamePip) : "camera";
  const variant = row.id === "draughts" ? ((DRAUGHTS_STREAM_BOARDS as readonly unknown[]).includes(s.variant) ? (s.variant as DraughtsStreamBoard) : "african10") : undefined;
  return { ok: true, setup: { id: row.id as StreamGameId, mode, pip, ...(variant ? { variant } : {}) } };
}

export const NANA_PLAYER: GamePlayer = { uid: NANA, name: NANA_NAME, username: "" };
// A new game. A board game against Nana starts at once; vs waits for the invited player; a video game is "on" while the host plays.
export function newRoomGame(setup: GameSetup, host: GamePlayer, round: number, now: Date, guest?: GamePlayer | null): RoomGame {
  const row = gameRow(setup.id)!;
  const at = now.toISOString();
  const players = row.how === "video" ? [host] : setup.mode === "vs" ? (guest ? [host, guest] : [host]) : [host, NANA_PLAYER];
  return {
    id: setup.id, title: row.title, how: row.how!, mode: setup.mode, pip: setup.pip, ...(setup.variant ? { variant: setup.variant } : {}),
    players, invite: null, round, status: setup.mode === "vs" && !guest ? "waiting" : "on", moves: [], last: null, vote: null, result: null,
    startedAt: at, updatedAt: at,
  };
}

export const seatOf = (g: Pick<RoomGame, "players">, uid: string) => g.players.findIndex((p) => p.uid === uid);
export const isPlayer = (g: Pick<RoomGame, "players">, uid: string) => seatOf(g, uid) >= 0;
export const playingNana = (g: Pick<RoomGame, "players">) => g.players[1]?.uid === NANA;
export const tag = (p: Pick<GamePlayer, "username" | "name">) => (p.username ? `@${p.username}` : p.name);
// Whether this game's board should take the live's screen now (a board game set up, waiting, on, or just finished).
export const showsGameBoard = (g: RoomGame | null | undefined): g is RoomGame => !!g && g.how === "board";

// ── Voting (mode "vote") ──
export function openVote(ply: number, now: Date): GameVote {
  return { ply, endsAt: new Date(now.getTime() + VOTE_SECONDS * 1000).toISOString(), top: [], total: 0 };
}
export const voteOpen = (v: Pick<GameVote, "ply" | "endsAt"> | null | undefined, ply: number, now = Date.now()) => !!v && v.ply === ply && now < Date.parse(v.endsAt);
export const voteRefreshDue = (v: Pick<GameVote, "countedAt">, now: number) => !v.countedAt || now - Date.parse(v.countedAt) >= VOTE_REFRESH_MS;
// Adds up the counters (each { key: votes }) and keeps the top VOTE_SHOWN, most votes first (ties: the first legal move first, so every
// screen and every count agrees). label: how to write a move (its notation to people, e.g. "Nf3", or "32-28"). Unknown keys are dropped.
export function tallyVotes(shards: readonly Record<string, unknown>[], label: (key: string) => string | null, order: (key: string) => number = () => 0): { top: GameVoteRow[]; total: number } {
  const counts = new Map<string, number>();
  for (const s of shards) for (const [k, v] of Object.entries(s ?? {})) {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    if (n) counts.set(k, (counts.get(k) ?? 0) + n);
  }
  const rows: GameVoteRow[] = [];
  let total = 0;
  for (const [key, n] of counts) {
    const l = label(key);
    if (l === null) continue;
    total += n;
    rows.push({ key, label: l, n });
  }
  rows.sort((a, b) => b.n - a.n || order(a.key) - order(b.key) || (a.key < b.key ? -1 : 1));
  return { top: rows.slice(0, VOTE_SHOWN), total };
}
export const votePercent = (row: Pick<GameVoteRow, "n">, total: number) => (total ? Math.round((row.n / total) * 100) : 0);

// ── Results and captions ──
// The host's own moves so far (the host moves first): what "won in 32 moves" counts.
export const hostMoves = (plies: number) => Math.ceil(Math.max(0, plies) / 2);
const plural = (n: number, w: string) => `${n.toLocaleString("en-GB")} ${w}${n === 1 ? "" : "s"}`;
// "won in 32 moves", "lost to Nana in 40 moves", "a draw after 51 moves", seen from seat `me` (0: the host).
export function resultPhrase(g: Pick<RoomGame, "players" | "result">, me = 0): string {
  const r = g.result;
  if (!r) return "";
  const moves = plural(hostMoves(r.plies), "move");
  if (r.winner < 0) return `a draw after ${moves}`;
  const other = g.players[me === 0 ? 1 : 0];
  return r.winner === me ? `won in ${moves}` : `lost${other ? ` to ${tag(other)}` : ""} in ${moves}`;
}
// The line for the chat when a game ends ("🏁 Chess: @emmanuel beat Nana in 32 moves (checkmate)").
export function resultLine(g: RoomGame): string {
  const r = g.result;
  if (!r) return `🏁 ${g.title}`;
  const [a, b] = g.players;
  const moves = plural(hostMoves(r.plies), "move");
  const why = r.why ? ` (${r.why.toLowerCase()})` : "";
  if (!a || !b) return `🏁 ${g.title}${why}`;
  if (r.winner < 0) return `🏁 ${g.title}: ${tag(a)} and ${tag(b)} drew after ${moves}${why}`;
  const w = r.winner === 0 ? a : b, l = r.winner === 0 ? b : a;
  return `🏁 ${g.title}: ${tag(w)} beat ${tag(l)} in ${moves}${why}`;
}
// A recorded game stream's highlight caption on ClockIt-Na, from the host's side: "Streamed chess · won in 32 moves", "Streamed chess with
// @amaka · lost to @amaka in 40 moves", "Streamed Naija Run". Lower case for board games as people say them ("streamed chess").
export function gameCaption(g: RoomGame | null | undefined): string | null {
  if (!g) return null;
  const name = g.how === "board" ? g.title.toLowerCase() : g.title;
  const guest = g.mode === "vs" && g.players[1] ? ` with ${tag(g.players[1])}` : "";
  const done = g.status === "done" && g.result ? ` · ${resultPhrase(g)}` : "";
  return `Streamed ${name}${guest}${done}`.slice(0, 200);
}
