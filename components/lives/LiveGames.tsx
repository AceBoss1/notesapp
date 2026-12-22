"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { capi } from "@/components/community/api";
import { stageOf, type RoomDoc } from "@/lib/rooms";
import {
  DRAUGHTS_BOARD_LABEL, DRAUGHTS_STREAM_BOARDS, GAME_PIPS, MODE_HINT, MODE_LABEL, NANA_ANYONE_MS, NANA_NAME, NANA_WAIT_MS, PIP_LABEL, STREAM_GAMES,
  gameRow, playingNana, resultPhrase, seatOf, showsGameBoard, tag, voteOpen, votePercent,
  type GameSetup, type GamePlayer, type RoomGame,
} from "@/lib/live-games";
import { legalOf, replay, seatToMove } from "@/lib/live-games-play";
import { ArcadeEmbed } from "@/components/games/ArcadeShell";
import { StreamBoard } from "./GameBoards";

// Stream a game on screen (lib/live-games.ts; the approved ClockIt-Na live mockups, screens 1 to 4 and 14, 21 Dec 2026). Everything a
// board game shows is drawn from the room doc the live already listens to (RoomDoc.game), so every screen has the same board:
// - GameSetupFields: Go live → Stream a game (screen 3): the game, how you play it (Me vs Nana, Let viewers vote, Invite a player) and
//   what sits in the corner (your camera, your avatar, nothing). Games that can't stream yet show as "Coming soon".
// - GameStage: a board game in the live (screens 2 and 4): the board, the players' camera tiles (smaller when two people play, as the
//   owner asked: "the player video should be made smaller if multiplayers are playing the game"), whose turn, the vote, the result.
//   The players move on it; in vote mode viewers tap the move they want; everyone else watches.
// - GameSheet: the host's sheet in the live: change the game, invite a player from the stage (screen 14), stop.
// - GameCapture: a canvas game (Naija Run, Puff-Puff Rush) played inside the live by the host; their phone sends the game, with their
//   camera in a corner, as their video (phones can't share their screen).

const RED = "#FE2C55";
const post = (id: string, body: Record<string, unknown>) => capi<{ game: RoomGame | null; voted?: string }>("/api/community/rooms", { action: "game", id, ...body });
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export const DEFAULT_GAME: GameSetup = { id: "chess", mode: "solo", pip: "camera" };
export const showsGameStage = (room: RoomDoc | null): boolean => !!room && showsGameBoard(room.game);

// Screen 3. dark: inside the live (the sheet); light: the Go live form.
export function GameSetupFields({ value, onChange, dark = false }: { value: GameSetup; onChange: (s: GameSetup) => void; dark?: boolean }) {
  const row = gameRow(value.id);
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? (dark ? "bg-white text-ink" : "bg-crimson text-white") : dark ? "bg-white/10 text-white hover:bg-white/20" : "border border-rule bg-white text-ink"}`;
  const muted = dark ? "text-white/60" : "text-slate";
  const head = `text-xs font-bold ${dark ? "text-white" : "text-ink"}`;
  return (
    <div className="space-y-3" data-game-setup>
      <div>
        <p className={head}>Game</p>
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-5" role="radiogroup" aria-label="Game">
          {STREAM_GAMES.map((g) => {
            const on = value.id === g.id;
            return (
              <button key={g.id} type="button" role="radio" aria-checked={on} disabled={g.soon}
                onClick={() => !g.soon && onChange({ ...value, id: g.id as GameSetup["id"], mode: g.modes?.includes(value.mode) ? value.mode : "solo", ...(g.id === "draughts" ? { variant: value.variant ?? "african10" } : { variant: undefined }) })}
                className={`flex flex-col items-center gap-0.5 rounded-xl border p-2 text-center text-[11px] font-semibold ${on ? (dark ? "border-white bg-white/15" : "border-crimson bg-crimson/5 text-ink") : dark ? "border-white/15 bg-white/[0.04]" : "border-rule bg-card text-ink"} ${g.soon ? "opacity-50" : ""}`}>
                <span aria-hidden className="text-xl leading-none">{g.icon}</span>
                <span className="leading-tight">{g.title}</span>
                {g.soon && <span className={`text-[9px] font-bold uppercase tracking-wide ${muted}`}>Coming soon</span>}
              </button>
            );
          })}
        </div>
        {row && <p className={`mt-1 text-[11px] ${muted}`}>{row.how === "board" ? "Your moves go to everyone's screen as a board, so it's sharp on any phone." : "Your game goes out as your video, with you in the corner. Play it on this phone or computer."}</p>}
      </div>
      {value.id === "draughts" && (
        <div><p className={head}>Rules</p>
          <div className="mt-1.5 flex flex-wrap gap-2">{DRAUGHTS_STREAM_BOARDS.map((b) => <button key={b} type="button" aria-pressed={(value.variant ?? "african10") === b} onClick={() => onChange({ ...value, variant: b })} className={chip((value.variant ?? "african10") === b)}>{DRAUGHTS_BOARD_LABEL[b]}</button>)}</div>
        </div>
      )}
      {row?.how === "board" && (
        <div><p className={head}>Who you play</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Who you play">
            {row.modes!.map((m) => <button key={m} type="button" role="radio" aria-checked={value.mode === m} onClick={() => onChange({ ...value, mode: m })} className={chip(value.mode === m)}>{m === "solo" ? "🤖" : m === "vote" ? "📊" : "🤝"} {MODE_LABEL[m]}</button>)}
          </div>
          <p className={`mt-1 text-[11px] ${muted}`}>{MODE_HINT[value.mode]}</p>
        </div>
      )}
      <div><p className={head}>In the corner</p>
        <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="In the corner">
          {GAME_PIPS.map((p) => <button key={p} type="button" role="radio" aria-checked={value.pip === p} onClick={() => onChange({ ...value, pip: p })} className={chip(value.pip === p)}>{PIP_LABEL[p]}</button>)}
        </div>
        <p className={`mt-1 text-[11px] ${muted}`}>Your mic carries the commentary{row?.how === "video" ? "; the game's own sounds stay on your phone" : ""}.</p>
      </div>
    </div>
  );
}

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

function Cam({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className={`absolute inset-0 h-full w-full object-cover ${mirror ? "-scale-x-100" : ""}`} />;
}
// A player's tile: their camera, else their picture. small: two people playing.
function Tile({ stream, avatar, name, mirror, small, side }: { stream: MediaStream | null; avatar: string; name: string; mirror: boolean; small: boolean; side: "left" | "right" }) {
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-xl border-2 border-white/80 bg-black shadow-lg ${small ? "h-[68px] w-[52px]" : "h-[104px] w-[78px]"}`} data-game-tile={side}>
      {stream ? <Cam stream={stream} mirror={mirror} /> : (
        <span className="absolute inset-0 grid place-items-center bg-[#16241e]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {avatar ? <img src={avatar} alt="" className={`${small ? "h-9 w-9" : "h-12 w-12"} rounded-full object-cover`} /> : <span className={`${small ? "h-9 w-9" : "h-12 w-12"} rounded-full bg-white/15`} />}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 text-center font-ui text-[9.5px] font-bold text-white">{name}</span>
    </div>
  );
}

// A board game in the live. feed: inside Notes Live's full-screen player (the board under its header, clear of the chat).
export function GameStage({ id, room, me, videos, myCam, feed = false, onSetup, className = "" }: {
  id: string; room: RoomDoc; me: string; videos: Record<string, MediaStream>; myCam: MediaStream | null; feed?: boolean; onSetup?: () => void; className?: string;
}) {
  const g = room.game && room.game.how === "board" ? room.game : null;
  const movesKey = g ? `${g.id}:${g.variant ?? ""}:${g.moves.join(",")}` : "";
  const { p, error } = useMemo(() => (g ? replay(g) : replay({ id: "chess", moves: [] })), [movesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const legal = useMemo(() => legalOf(p), [p]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [myVote, setMyVote] = useState<{ round: number; ply: number; key: string } | null>(null);
  const toMove = seatToMove(p);
  const ply = g?.moves.length ?? 0;
  const voteLive = !!g && g.mode === "vote" && g.status === "on" && !!g.vote && g.vote.ply === ply;
  const now = useNow(voteLive);
  const host = me === room.hostUid;
  // Nana's reply: the host's screen asks once their move has landed; someone else on stage asks later if the host's phone is away.
  const nanaTurn = !!g && g.status === "on" && playingNana(g) && toMove === 1;
  useEffect(() => {
    if (!g || !nanaTurn || error) return;
    const helper = host || room.speakers.includes(me);
    if (!helper) return;
    const t = setTimeout(() => { void post(id, { op: "nana", ply: g.moves.length }).catch(() => {}); }, host ? NANA_WAIT_MS : NANA_ANYONE_MS + 1500 + Math.random() * 3000);
    return () => clearTimeout(t);
  }, [g?.round, ply, nanaTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g) return null;

  const seat = seatOf(g, me);
  const players = g.players;
  const myTurn = g.status === "on" && seat >= 0 && toMove === seat && !error;
  const voteOpenNow = voteLive && voteOpen(g.vote, ply, now);
  const voted = myVote && myVote.round === g.round && myVote.ply === ply ? myVote.key : "";
  const mayVote = voteOpenNow && seat < 0 && toMove === 0 && !voted && me !== "";
  const secs = g.vote ? Math.max(0, Math.ceil((Date.parse(g.vote.endsAt) - now) / 1000)) : 0;
  const pick = async (key: string) => {
    setErr("");
    if (myTurn) {
      setBusy("move");
      try { await post(id, { op: "move", ply, move: key }); } catch (e) { setErr(errText(e, "That move didn't go.")); } finally { setBusy(""); }
    } else if (mayVote) {
      setMyVote({ round: g.round, ply, key });
      try { await post(id, { op: "vote", ply, move: key }); } catch (e) { setErr(errText(e, "Your vote didn't count.")); if (!/already/i.test(errText(e, ""))) setMyVote(null); }
    }
  };
  const step = async (body: Record<string, unknown>, label: string) => {
    setBusy(label); setErr("");
    try { await post(id, body); } catch (e) { setErr(errText(e, "Couldn't do that.")); } finally { setBusy(""); }
  };

  const vs = g.mode === "vs";
  const tileOf = (pl: GamePlayer | undefined, i: number) => {
    if (!pl || pl.uid === "nana") return null;
    const isHost = pl.uid === room.hostUid;
    if (isHost && g.pip === "none") return null;
    const stream = isHost && g.pip === "avatar" ? null : pl.uid === me ? myCam : videos[pl.uid] ?? null;
    return <Tile stream={stream} avatar={room.joined[pl.uid]?.avatar ?? ""} name={pl.uid === me ? "You" : tag(pl)} mirror={pl.uid === me} small={vs} side={i ? "right" : "left"} />;
  };
  const nameAt = (i: number) => (players[i] ? (players[i].uid === me ? "You" : tag(players[i])) : "");
  const side = (i: number) => (g.id === "chess" ? (i ? "Black" : "White") : i ? "Dark" : "Light");
  const status = error ? "This game can't go on. The host can start a new one."
    : g.status === "waiting" ? (g.invite ? `Waiting for ${g.invite.uid === me ? "you" : g.invite.name} to take the seat…` : host ? "Invite someone on your stage to play you." : `${tag(players[0])} is choosing a player…`)
    : g.status === "done" ? ""
    : nanaTurn ? `${NANA_NAME} is thinking…`
    : myTurn ? (g.mode === "vote" && voteLive ? "Your move. Your viewers are voting below." : "Your move.")
    : `${nameAt(toMove)} to move${g.mode === "vote" && toMove === 0 ? " · viewers, tap the move you'd play" : ""}`;
  const w = g.result ? g.result.winner : null;
  const invitedMe = g.invite?.uid === me && g.status !== "on";

  return (
    <div className={`relative flex w-full flex-col items-center text-white ${feed ? "h-full justify-start bg-[#101a15] px-3 pt-[calc(env(safe-area-inset-top)_+_4.5rem)]" : ""} ${className}`} data-game-stage={g.id}>
      <div className="w-full" style={{ maxWidth: feed ? "min(100%, 44vh)" : 520 }}>
        <div className="mb-2 flex items-end gap-2">
          {tileOf(players[0], 0)}
          <div className="min-w-0 flex-1 pb-0.5">
            <p className="truncate font-ui text-[11px] font-bold uppercase tracking-[0.16em] text-white/60">{gameRow(g.id)?.icon} {g.title}{g.mode === "vote" ? " · viewers vote" : ""}</p>
            <p className="truncate text-xs"><b>{nameAt(0) || "…"}</b> <span className="text-white/55">({side(0)})</span> vs <b>{nameAt(1) || "an empty seat"}</b>{players[1] && <span className="text-white/55"> ({side(1)})</span>}</p>
            {status && <p className="mt-0.5 truncate text-[11px] text-white/80" role="status" aria-live="polite">{status}</p>}
          </div>
          {vs ? tileOf(players[1], 1) : playingNana(g) && <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 font-ui text-[10px] font-bold">🤖 {NANA_NAME}</span>}
        </div>
        <div className="relative">
          <StreamBoard p={p} flip={seat === 1} legal={myTurn || mayVote ? legal : []} can={(myTurn && !busy) || mayVote} last={g.last} pick={(k) => void pick(k)}
            marks={host && voteLive ? g.vote!.top : []} />
          {g.status === "done" && g.result && (
            <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-2xl bg-black/75 p-4 text-center backdrop-blur-sm" data-game-result>
              <p className="font-display text-2xl">{w === -1 ? "🤝 A draw" : <>👑 {nameAt(w ?? 0)} won</>}</p>
              <p className="mt-1 text-sm text-white/80">{g.result.why}{g.result.why ? " · " : ""}{tag(players[0])} {resultPhrase(g)}</p>
              {host && (
                <div className="mt-3 flex flex-wrap justify-center gap-2 text-xs">
                  <button type="button" disabled={!!busy} onClick={() => void step({ op: "again" }, "again")} className="rounded-full bg-white px-3.5 py-1.5 font-bold text-ink">{busy === "again" ? "Starting…" : "🔁 New game"}</button>
                  {onSetup && <button type="button" onClick={onSetup} className="rounded-full bg-white/15 px-3.5 py-1.5 font-bold">Another game</button>}
                </div>
              )}
            </div>
          )}
        </div>
        {g.last && g.status !== "done" && <p className="mt-1.5 text-center text-[11px] text-white/60">Last move: <b className="text-white">{g.last.label}</b> by {nameAt(g.last.seat)}{g.last.voted === true ? " · followed the vote" : g.last.voted === false ? " · went their own way" : ""}</p>}

        {/* Screen 4: the vote on the host's move. Viewers tap the board; the host sees the top votes and may play the winner, or not. */}
        {voteLive && toMove === 0 && (
          <section className="mt-2 rounded-2xl bg-black/55 p-2.5 font-ui backdrop-blur-sm" aria-label="Vote on the next move" data-game-vote>
            <p className="flex items-center justify-between gap-2 text-xs font-bold"><span className="min-w-0 truncate">📊 Which move should {host ? "you" : tag(players[0])} play?</span><span className="shrink-0 tabular-nums" aria-label={`${secs} seconds left`}>{voteOpenNow ? `0:${String(secs).padStart(2, "0")}` : "Closed"}</span></p>
            {g.vote!.top.length ? g.vote!.top.map((r) => {
              const pct = votePercent(r, g.vote!.total);
              return (
                <div key={r.key} className="relative mt-1.5 flex items-center justify-between overflow-hidden rounded-lg bg-white/10 px-2.5 py-1.5 text-xs">
                  <i className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: `${RED}66` }} aria-hidden />
                  <span className="relative font-semibold">{r.label}{voted === r.key ? " · your vote" : ""}</span>
                  <span className="relative tabular-nums">{host ? `${r.n.toLocaleString("en-GB")} · ` : ""}{pct}%</span>
                </div>
              );
            }) : <p className="mt-1 text-[11px] text-white/65">{host ? "No votes yet. Votes show here as they come in." : "No votes yet. Be the first!"}</p>}
            {!host && seat < 0 && <p className="mt-1.5 text-[11px] text-white/75">{voted ? "Your vote is in. Let's see if they follow it." : mayVote ? "Tap a piece, then where it should go, to vote." : "Voting has closed for this move."}</p>}
            {host && myTurn && g.vote!.top[0] && <button type="button" disabled={!!busy} onClick={() => void pick(g.vote!.top[0].key)} className="mt-2 w-full rounded-full py-1.5 text-xs font-bold" style={{ background: RED }}>Play {g.vote!.top[0].label} (top vote)</button>}
          </section>
        )}

        {invitedMe && (
          <div className="mt-2 rounded-2xl bg-white/[0.12] p-3" role="alertdialog" aria-label="Invitation to play">
            <p className="font-ui text-sm font-bold">🎮 {tag(players[0])} invited you to play {g.title}</p>
            <p className="mt-0.5 text-xs text-white/70">You play {side(1)}. Everyone in the live watches; your camera shows as a small tile.</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={!!busy} onClick={() => void step({ op: "answer", yes: true }, "answer")} className="rounded-full bg-white px-4 py-1.5 font-ui text-xs font-bold text-ink">Play</button>
              <button type="button" onClick={() => void step({ op: "answer", yes: false }, "no")} className="rounded-full bg-white/10 px-4 py-1.5 font-ui text-xs">Not now</button>
            </div>
          </div>
        )}
        {err && <p className="mt-1.5 text-center text-xs text-[#FFB4A2]" role="alert">{err}</p>}
        {(host || seat >= 0) && (
          <div className="mt-2 flex flex-wrap justify-center gap-2 text-[11px]">
            {host && onSetup && <button type="button" onClick={onSetup} className="rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20" data-game-open>🎮 {g.status === "waiting" ? "Invite a player" : "Game"}</button>}
            {g.status === "on" && seat >= 0 && <button type="button" disabled={!!busy} onClick={() => { if (confirm("Resign this game?")) void step({ op: "resign" }, "resign"); }} className="rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20">🏳 Resign</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// The host's sheet in the live: a new or different game, the player to invite (vs, screen 14), stop.
export function GameSheet({ id, room, onClose }: { id: string; room: RoomDoc; onClose: () => void }) {
  const g = room.game ?? null;
  const [setup, setSetup] = useState<GameSetup>(g ? { id: g.id, mode: g.mode, pip: g.pip, ...(g.variant ? { variant: g.variant } : {}) } : DEFAULT_GAME);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const stage = stageOf(room).filter((u) => u !== room.hostUid);
  const same = !!g && g.id === setup.id && g.mode === setup.mode && (g.variant ?? "") === (setup.variant ?? "");
  const run = async (label: string, body: Record<string, unknown>, close = false) => {
    setBusy(label); setErr("");
    try { await post(id, body); if (close) onClose(); } catch (e) { setErr(errText(e, "Couldn't do that.")); } finally { setBusy(""); }
  };
  const startNew = () => {
    if (g && g.status === "on" && g.moves.length && !confirm("Start a different game? The one on now ends.")) return;
    void run("setup", { op: "setup", game: setup }, setup.mode !== "vs");
  };
  const inviting = !!g && same && g.mode === "vs" && g.status !== "on";
  return (
    <div className="fixed inset-0 z-[160] flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label="Stream a game" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#1d1716] p-5 text-white sm:rounded-3xl" onClick={(e) => e.stopPropagation()} data-game-sheet>
        <div className="flex items-center justify-between"><h2 className="font-display text-2xl">🎮 {inviting ? `Invite a player · ${g!.title}` : "Stream a game"}</h2><button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-white/10 px-3 py-1 text-sm">✕</button></div>
        {inviting ? (
          <div className="mt-3">
            <p className="text-[11px] text-white/60">{g!.invite ? "1 invitation out · the game starts when they tap Play" : "Choose who plays you. They need to be on your stage, with their camera on if they like."}</p>
            <ul className="mt-3 space-y-2">
              <li className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {room.joined[room.hostUid]?.avatar ? <img src={room.joined[room.hostUid].avatar} alt="" className="h-9 w-9 rounded-full object-cover" /> : <span className="h-9 w-9 rounded-full bg-white/15" />}
                <span className="min-w-0 flex-1"><b className="block truncate text-sm">{room.hostName} (you)</b><span className="text-[11px] text-white/60">{g!.id === "chess" ? "White" : "Light"} · streaming</span></span>
              </li>
              {stage.map((u) => {
                const out = g!.invite?.uid === u;
                return (
                  <li key={u} className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {room.joined[u]?.avatar ? <img src={room.joined[u].avatar} alt="" className="h-9 w-9 rounded-full object-cover" /> : <span className="h-9 w-9 rounded-full bg-white/15" />}
                    <span className="min-w-0 flex-1"><b className="block truncate text-sm">{room.joined[u]?.name ?? "On stage"}</b><span className="text-[11px] text-white/60">{out ? "Invited · waiting for them" : room.videoOn?.[u] ? "On stage · camera on" : "On stage"}</span></span>
                    <button type="button" disabled={!!busy || out} onClick={() => void run(u, { op: "invite", uid: u })} className="rounded-full px-3 py-1 font-ui text-[11px] font-bold disabled:opacity-60" style={{ background: out ? "#ffffff22" : RED }}>{busy === u ? "…" : out ? "Invited" : "Invite"}</button>
                  </li>
                );
              })}
              {!stage.length && <li className="rounded-xl bg-white/[0.06] p-3 text-xs text-white/70">Nobody is on your stage yet. Invite a viewer on stage first (their name in People, or an empty seat), then invite them to play here.</li>}
            </ul>
            <button type="button" onClick={() => setSetup({ ...setup, mode: "solo" })} className="mt-3 text-xs text-white/60 underline">Play {NANA_NAME} instead</button>
          </div>
        ) : (
          <div className="mt-3"><GameSetupFields value={setup} onChange={setSetup} dark /></div>
        )}
        {err && <p className="mt-3 text-sm text-[#FFB4A2]" role="alert">{err}</p>}
        {!inviting && <button type="button" disabled={!!busy} onClick={startNew} className="mt-5 w-full rounded-full py-2.5 font-ui text-sm font-bold text-white disabled:opacity-50" style={{ background: RED }}>{busy === "setup" ? "Starting…" : g ? (same ? "Start a new game" : `Stream ${gameRow(setup.id)?.title ?? "it"} instead`) : `Stream ${gameRow(setup.id)?.title ?? "it"}`}</button>}
        {g && <button type="button" disabled={!!busy} onClick={() => void run("stop", { op: "stop" }, true)} className="mt-2 w-full rounded-full bg-white/10 py-2 font-ui text-xs font-semibold">Stop streaming the game</button>}
      </div>
    </div>
  );
}

// ── Canvas games: the host plays the Arcade game in the live; their screen and camera go out as their video ──
const CANVAS_GAMES: Record<string, ComponentType> = {
  run: dynamic(() => import("@/components/games/RunGame"), { ssr: false }) as ComponentType,
  puffpuff: dynamic(() => import("@/components/games/PuffPuffGame"), { ssr: false }) as ComponentType,
};
export const CAPTURE_FPS = 24;
const OUT_LONG = 960; // the long side of the picture sent (the relay's video settings cap it again)

// Draws the game's canvas and the corner (camera, avatar or nothing) onto one canvas, and hands its stream to the live once frames flow
// (onStream: the room sends it as the host's video in place of the camera). The game itself is the Arcade's, unchanged, in its embedded
// frame (components/games/ArcadeShell.tsx ArcadeEmbed). onStop: the host stopped, or the canvas can't be captured on this browser.
export function GameCapture({ room, me, onStream, onStop, canVideo }: { room: RoomDoc; me: string; onStream: (s: MediaStream) => Promise<void>; onStop: () => void; canVideo: boolean }) {
  const g = room.game;
  const Game = g ? CANVAS_GAMES[g.id] : undefined;
  const box = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLCanvasElement>(null);
  const [hidden, setHidden] = useState(false);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const pip = g?.pip ?? "camera";
  const avatar = room.joined[me]?.avatar ?? "";
  useEffect(() => {
    if (!g || !Game || !canVideo) return;
    let stop = false, raf = 0, sent = false;
    let cam: MediaStream | null = null;
    const camEl = document.createElement("video"); camEl.muted = true; camEl.playsInline = true;
    const face = new Image(); face.crossOrigin = "anonymous"; if (pip === "avatar" && avatar) face.src = avatar;
    const c = out.current!;
    const ctx = c.getContext("2d");
    if (!ctx || typeof c.captureStream !== "function") { setNote("This browser can't send a game as video. Try Chrome or Safari on a newer phone."); return; }
    if (pip === "camera") navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user", width: { ideal: 320 } }, audio: false })
      .then((s) => { if (stop) { s.getTracks().forEach((t) => t.stop()); return; } cam = s; camEl.srcObject = s; void camEl.play().catch(() => {}); })
      .catch(() => setNote("Allow the camera to show yourself in the corner. The game still goes out."));
    const draw = () => {
      if (stop) return;
      raf = requestAnimationFrame(draw);
      const src = box.current?.querySelector("canvas");
      if (!src || !src.width || !src.height) return;
      // The picture keeps the game's shape, its long side OUT_LONG.
      const ar = src.width / src.height;
      const W = ar >= 1 ? OUT_LONG : Math.round(OUT_LONG * ar), H = ar >= 1 ? Math.round(OUT_LONG / ar) : OUT_LONG;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      ctx.fillStyle = "#101a15"; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(src, 0, 0, W, H);
      // The corner: top left, as on screen 2, a quarter of the short side wide, 3:4.
      const pw = Math.round(Math.min(W, H) * 0.26), ph = Math.round(pw * 4 / 3), x = Math.round(pw * 0.08), y = x;
      const corner = (fill: () => void) => {
        ctx.save(); ctx.beginPath(); ctx.roundRect?.(x, y, pw, ph, 12); if (!ctx.roundRect) ctx.rect(x, y, pw, ph); ctx.clip(); fill(); ctx.restore();
        ctx.lineWidth = 3; ctx.strokeStyle = "#ffffffcc"; ctx.beginPath(); ctx.roundRect?.(x, y, pw, ph, 12); if (!ctx.roundRect) ctx.rect(x, y, pw, ph); ctx.stroke();
      };
      if (pip === "camera" && cam && camEl.videoWidth) corner(() => {
        // Cover the box, mirrored as a selfie.
        const s = Math.max(pw / camEl.videoWidth, ph / camEl.videoHeight), dw = camEl.videoWidth * s, dh = camEl.videoHeight * s;
        ctx.translate(x + pw, y); ctx.scale(-1, 1); ctx.drawImage(camEl, (pw - dw) / 2, (ph - dh) / 2, dw, dh);
      });
      else if (pip === "avatar" && face.complete && face.naturalWidth) corner(() => { ctx.fillStyle = "#16241e"; ctx.fillRect(x, y, pw, ph); const d = pw * 0.8; ctx.beginPath(); ctx.arc(x + pw / 2, y + ph / 2, d / 2, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(face, x + pw / 2 - d / 2, y + ph / 2 - d / 2, d, d); });
      if (!sent) {
        sent = true;
        const stream = c.captureStream(CAPTURE_FPS);
        setSending(true);
        onStream(stream).catch((e) => { setNote(errText(e, "Couldn't send the game.")); setSending(false); stream.getTracks().forEach((t) => t.stop()); });
      }
    };
    raf = requestAnimationFrame(draw);
    return () => { stop = true; cancelAnimationFrame(raf); cam?.getTracks().forEach((t) => t.stop()); };
  }, [g?.id, g?.round, pip, canVideo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g || !Game) return null;
  return (
    <div className={hidden ? "fixed bottom-24 left-3 z-[150]" : "fixed inset-0 z-[150] flex flex-col bg-[#101a15]"} role={hidden ? undefined : "dialog"} aria-label={`Streaming ${g.title}`} data-game-capture>
      <div className={`flex items-center gap-2 px-3 py-2 text-white ${hidden ? "rounded-full bg-black/80 shadow-lg" : "pt-[calc(env(safe-area-inset-top)_+_0.5rem)]"}`}>
        <span className="rounded px-1.5 py-0.5 font-ui text-[10px] font-extrabold" style={{ background: RED }}>LIVE</span>
        <b className="min-w-0 flex-1 truncate font-ui text-sm">🎮 {g.title}{sending ? "" : " · starting…"}</b>
        <button type="button" onClick={() => setHidden((h) => !h)} className="rounded-full bg-white/10 px-3 py-1 font-ui text-xs font-semibold">{hidden ? "Open the game" : "Chat and stage"}</button>
        {!hidden && <button type="button" onClick={onStop} className="rounded-full bg-white/10 px-3 py-1 font-ui text-xs font-semibold">Stop</button>}
      </div>
      {!canVideo && !hidden && <p className="mx-3 rounded-xl bg-[#E5383B]/20 p-3 text-xs text-[#FFB4A2]">Video isn&apos;t on for this live, so the game can&apos;t go out as video. Your viewers still hear you.</p>}
      {note && !hidden && <p className="mx-3 mb-2 rounded-xl bg-white/10 p-2 text-xs text-white/80" role="status">{note}</p>}
      <div ref={box} className={hidden ? "pointer-events-none fixed -left-[200vw] top-0 w-[min(100vw,720px)]" : "min-h-0 flex-1 overflow-y-auto"}>
        <ArcadeEmbed.Provider value><Game /></ArcadeEmbed.Provider>
      </div>
      {/* What viewers see, small in a corner of the host's screen (the canvas that is sent, scaled down). */}
      <div className={hidden ? "hidden" : "pointer-events-none absolute bottom-3 right-3 w-28 overflow-hidden rounded-lg border border-white/40 shadow-lg [&>canvas]:h-auto [&>canvas]:w-full"} aria-hidden>
        <canvas ref={out} width={OUT_LONG} height={540} />
      </div>
    </div>
  );
}
