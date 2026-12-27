"use client";

import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { capi } from "@/components/community/api";
import { stageOf, type RoomDoc } from "@/lib/rooms";
import { enabledGifts } from "@/lib/gift-catalogue";
import {
  BATTLE_MINUTES, FORFEIT_MAX, FORMAT_LABEL, FORMAT_ROWS, PROMISE_MAX, TAP_BATCH_MAX, TAP_GIFT_NAIRA, TAP_SEND_MS, battleOn, clock, goalText, isBattleKind, secondsLeft, unitOf,
  type BattleKind, type BattleSide, type LiveBattle, type LiveFormat,
} from "@/lib/live-wars";

// ClockIt-Na live wars on screen (lib/live-wars.ts; the approved ClockIt-Na live mockups, 21 Dec 2026). Everything is drawn from the room
// doc the live already listens to (RoomDoc.battle), so every screen shows the same bar, timer and result:
// - FormatPicker: Go live from ClockIt-Na: Just me, Fan wars, Tap wars, Gifting challenge (Stream a game, Play a friend live: Coming soon).
// - BattleBar: over the live, the two-colour bar with both scores, the ⚔️ timer and each side's top fans (a challenge: its goal bar), then
//   the result card when the round ends (the host gets Rematch, Next round and Done).
// - BattleStage: the two creators side by side while a war runs; in Tap wars each half is what viewers tap (+1 ripples, "You: N taps").
// - BattleSetup: the host's sheet to start a round.
// Taps are counted here and sent about once a second (TAP_SEND_MS); the server decides how many count.

const RED = "#FE2C55", CYAN = "#25F4EE";
const tag = (s: Pick<BattleSide, "username" | "name">) => (s.username ? `@${s.username}` : s.name);
const num = (n: number) => n.toLocaleString("en-GB");

export function FormatPicker({ value, onChange }: { value: LiveFormat; onChange: (f: LiveFormat) => void }) {
  return (
    <div className="mt-4 rounded-xl border border-rule p-3" role="radiogroup" aria-label="Kind of live" data-live-format>
      <p className="text-xs font-bold text-ink">What kind of live?</p>
      <ul className="mt-2 space-y-1.5">
        {FORMAT_ROWS.map((f) => {
          const on = value === f.id;
          return (
            <li key={f.id}>
              <button type="button" role="radio" aria-checked={on} disabled={f.soon} onClick={() => !f.soon && onChange(f.id as LiveFormat)}
                className={`flex w-full items-start gap-3 rounded-xl border p-2.5 text-left text-sm ${on ? "border-crimson bg-crimson/5" : "border-rule bg-card"} ${f.soon ? "opacity-55" : ""}`}>
                <span aria-hidden className="text-lg leading-none">{f.icon}</span>
                <span className="min-w-0 flex-1"><b className="text-ink">{f.label}</b>{f.soon && <span className="ml-2 rounded-full bg-field px-2 py-px font-ui text-[10px] font-bold uppercase tracking-wide text-slate">Coming soon</span>}
                  <span className="block text-xs text-slate">{f.hint}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Ticks once a second while a round runs, and calls "finish" when the time is up (the host at once; anyone else a few seconds later, in
// case the host's phone is away). The server counts it once whoever asks first.
function useBattleClock(id: string, room: RoomDoc | null, me: string): number {
  const [now, setNow] = useState(() => Date.now());
  const b = room?.battle;
  const asked = useRef("");
  useEffect(() => {
    if (!b || b.status !== "on") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [b?.status, b?.round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!b || b.status !== "on" || !room || now < Date.parse(b.endsAt)) return;
    const key = `${id}:${b.round}`;
    if (asked.current === key) return;
    asked.current = key;
    const wait = me === room.hostUid ? 0 : 2_000 + Math.random() * 4_000;
    const t = setTimeout(() => { void capi("/api/community/rooms", { action: "battle", id, op: "finish" }).catch(() => {}); }, wait);
    return () => clearTimeout(t);
  }, [now, b, id, me, room]);
  return now;
}

// Tap wars: taps waiting to go, sent together about once a second; my own count per side, as the server last said.
function useTaps(id: string, b: LiveBattle | null | undefined) {
  const pending = useRef([0, 0]);
  const [mine, setMine] = useState([0, 0]);
  const round = b?.kind === "taps" && b.status === "on" ? b.round : 0;
  useEffect(() => { pending.current = [0, 0]; setMine([0, 0]); }, [round]);
  useEffect(() => {
    if (!round) return;
    const t = setInterval(() => {
      pending.current.forEach((n, side) => {
        if (!n) return;
        const send = Math.min(n, TAP_BATCH_MAX);
        pending.current[side] -= send;
        void capi<{ took: number; mine: number }>("/api/community/rooms", { action: "taps", id, side, n: send })
          .then((r) => setMine((m) => m.map((x, i) => (i === side ? r.mine + pending.current[side] : x))))
          .catch(() => {});
      });
    }, TAP_SEND_MS);
    return () => clearInterval(t);
  }, [id, round]);
  const tap = (side: number) => { pending.current[side] += 1; setMine((m) => m.map((x, i) => (i === side ? x + 1 : x))); };
  return { mine, tap };
}

export type BattleGiftTo = (s: { uid: string; name: string; username: string; kind: "host" | "speaker" }) => void;

// The bar over the live (and the result card). onGift: open the gift sheet for one side (viewers pick a side by who they gift).
export function BattleBar({ id, room, me, onGift, onNextRound, dark = true }: { id: string; room: RoomDoc | null; me: string; onGift?: BattleGiftTo; onNextRound?: () => void; dark?: boolean }) {
  const now = useBattleClock(id, room, me);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const b = room?.battle;
  if (!room || !b) return null;
  const host = me === room.hostUid;
  const step = async (body: Record<string, unknown>, label: string) => {
    setBusy(label); setErr("");
    try { await capi("/api/community/rooms", { action: "battle", id, ...body }); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't do that."); } finally { setBusy(""); }
  };
  const on = battleOn(b, now);
  const left = secondsLeft(b, now);
  const giftable = room.profile?.gifts !== false && (b.kind !== "taps" || b.gifts);
  const isSide = b.sides.some((s) => s.uid === me);
  const shell = `pointer-events-auto rounded-2xl p-2.5 font-ui text-white shadow-lg ${dark ? "bg-black/50 backdrop-blur-sm" : "bg-ink"}`;

  if (b.status === "done") {
    const w = b.sides.find((s) => s.uid === b.winner);
    const rematch = () => step({ op: "start", kind: b.kind, minutes: b.minutes, ...(b.kind === "goal" ? (b.sides[0].uid !== room.hostUid ? { guest: b.sides[0].uid } : {}) : { sides: b.sides.map((x) => x.uid) }), ...(b.forfeit ? { forfeit: b.forfeit } : {}), ...(b.kind === "taps" ? { gifts: !!b.gifts } : {}), ...(b.goal ? { goal: { giftId: b.goal.giftId, target: b.goal.target, promise: b.goal.promise } } : {}) }, "rematch");
    return (
      <section className={shell} aria-label={`${FORMAT_LABEL[b.kind]} result`} data-battle-result>
        <p className="text-center text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">{FORMAT_LABEL[b.kind]} · round {b.round}</p>
        <p className="mt-1 text-center font-display text-2xl">{b.kind === "goal" ? (w ? "🎉 Goal reached!" : "⏱ Time's up") : w ? <>👑 {tag(w)} wins!</> : "🤝 It's a draw"}</p>
        {b.kind === "goal"
          ? <p className="mt-1 text-center text-sm">{unitOf(b, b.sides[0].score)} of {goalText(b)}{b.sides[0].fans[0] ? ` · Top gifter: ${b.sides[0].fans[0].name}` : ""}</p>
          : <div className="mt-2 grid grid-cols-2 gap-2 text-center text-sm">
              {b.sides.map((s, i) => (
                <div key={s.uid} className="rounded-xl bg-white/10 p-2">
                  <b className="block truncate" style={{ color: i ? CYAN : "#ff8aa3" }}>{tag(s)}</b>
                  <span className="block font-display text-xl">{num(s.score)}</span>
                  {s.fans[0] && <span className="block truncate text-[11px] text-white/70">Top fan: {s.fans[0].name}</span>}
                </div>
              ))}
            </div>}
        {b.kind !== "goal" && b.forfeit && w && <p className="mt-2 text-center text-xs text-white/80">Forfeit: {b.forfeit}</p>}
        {b.kind === "goal" && w && b.goal?.promise && <p className="mt-2 text-center text-xs text-white/80">Now: {b.goal.promise}</p>}
        {host && (
          <div className="mt-2.5 flex flex-wrap justify-center gap-2 text-xs">
            <button type="button" disabled={!!busy} onClick={() => void rematch()} className="rounded-full bg-white px-3.5 py-1.5 font-bold text-ink disabled:opacity-60">{busy === "rematch" ? "Starting…" : "🔁 Rematch"}</button>
            {onNextRound && <button type="button" disabled={!!busy} onClick={onNextRound} className="rounded-full bg-white/15 px-3.5 py-1.5 font-bold">Next round</button>}
            <button type="button" disabled={!!busy} onClick={() => void step({ op: "clear" }, "clear")} className="rounded-full bg-white/15 px-3.5 py-1.5 font-bold">Done</button>
          </div>
        )}
        {err && <p className="mt-1.5 text-center text-xs text-[#FFB4A2]" role="alert">{err}</p>}
      </section>
    );
  }

  if (b.kind === "goal") {
    const s = b.sides[0];
    const target = b.goal?.target ?? 1;
    const pct = Math.min(100, Math.round((s.score / target) * 100));
    return (
      <section className={shell} aria-label="Gifting challenge" data-battle="goal">
        <div className="flex items-center justify-between gap-2 text-xs">
          <b>🎯 {unitOf(b, s.score)} / {goalText(b)}</b>
          <span className="rounded-full bg-white/15 px-2 py-0.5 font-bold tabular-nums" aria-label={`${left} seconds left`}>⏱ {clock(left)}</span>
        </div>
        <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${RED}, #FFB400)` }} />
        </div>
        <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-[11px] text-white/75">
          <span>{b.goal?.reachedAt ? "🎉 Goal reached!" : `${pct}%`}{b.goal?.promise ? ` · When we hit it: ${b.goal.promise}` : ""}</span>
          {s.fans[0] && <span>🥇 {s.fans[0].name}</span>}
        </p>
        {giftable && s.uid !== me && on && onGift && <button type="button" onClick={() => onGift({ uid: s.uid, name: s.name, username: s.username, kind: s.uid === room.hostUid ? "host" : "speaker" })} className="mt-1.5 w-full rounded-full px-3 py-1.5 text-xs font-bold" style={{ background: RED }}>🎁 Gift {b.goal?.giftName ? `a ${b.goal.giftName}` : tag(s)}</button>}
      </section>
    );
  }

  const [a, c] = b.sides;
  if (!a || !c) return null;
  const total = a.score + c.score;
  const pa = total ? Math.max(6, Math.min(94, Math.round((a.score / total) * 100))) : 50;
  return (
    <section className={shell} aria-label={FORMAT_LABEL[b.kind]} data-battle={b.kind}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <b className="min-w-0 truncate">{tag(a)} <span className="tabular-nums">{num(a.score)}</span></b>
        <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 font-bold tabular-nums" aria-label={`${left} seconds left`}>⚔️ {clock(left)}</span>
        <b className="min-w-0 truncate text-right"><span className="tabular-nums">{num(c.score)}</span> {tag(c)}</b>
      </div>
      <div className="mt-1.5 flex h-3 overflow-hidden rounded-full" aria-hidden>
        <div className="h-full transition-all duration-500" style={{ width: `${pa}%`, background: RED }} />
        <div className="h-full flex-1 transition-all duration-500" style={{ background: CYAN }} />
      </div>
      <div className="mt-1 flex justify-between gap-2 text-[10.5px] text-white/75">
        <span className="min-w-0 truncate">{a.fans.map((f, i) => `${["🥇", "🥈", "🥉"][i]} ${f.name}`).join(" ")}</span>
        <span className="min-w-0 truncate text-right">{c.fans.map((f, i) => `${["🥇", "🥈", "🥉"][i]} ${f.name}`).join(" ")}</span>
      </div>
      {giftable && !isSide && on && onGift && (
        <div className="mt-1.5 grid grid-cols-2 gap-2 text-xs font-bold">
          {[a, c].map((s, i) => <button key={s.uid} type="button" onClick={() => onGift({ uid: s.uid, name: s.name, username: s.username, kind: s.uid === room.hostUid ? "host" : "speaker" })} className="truncate rounded-full px-2 py-1.5" style={{ background: i ? CYAN : RED, color: i ? "#111" : "#fff" }}>🎁 Gift {tag(s)}</button>)}
        </div>
      )}
      {b.kind === "taps" && !isSide && on && <p className="mt-1 text-center text-[11px] text-white/80">Tap your creator&apos;s half. Every tap is a point.</p>}
      {err && <p className="mt-1.5 text-center text-xs text-[#FFB4A2]" role="alert">{err}</p>}
      {host && on && <button type="button" disabled={!!busy} onClick={() => { if (confirm("End this round now?")) void step({ op: "finish" }, "finish"); }} className="mt-1.5 w-full text-center text-[11px] text-white/60 underline">End the round now</button>}
    </section>
  );
}

// The two creators side by side while a war runs (their cameras, or their picture). In Tap wars each half is a tap target for viewers.
// feed: in the full-screen player the header covers the top of the picture and the comment box the bottom, so each half's name and the
// viewer's own taps sit together just under the battle bar (--lp-below is where LivePlayer's header ends).
export function BattleStage({ id, room, me, videos, myCam, feed, className = "" }: { id: string; room: RoomDoc; me: string; videos: Record<string, MediaStream>; myCam: MediaStream | null; feed?: boolean; className?: string }) {
  const b = room.battle;
  const { mine, tap } = useTaps(id, b);
  const [pops, setPops] = useState<{ k: number; x: number; y: number; side: number }[]>([]);
  const seq = useRef(0);
  if (!b || b.kind === "goal" || b.sides.length !== 2) return null;
  const tapping = b.kind === "taps" && battleOn(b) && !b.sides.some((s) => s.uid === me);
  const onTap = (side: number) => (e: RPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    tap(side);
    const box = e.currentTarget.getBoundingClientRect();
    const k = ++seq.current;
    setPops((p) => [...p.slice(-12), { k, x: e.clientX - box.left, y: e.clientY - box.top, side }]);
    setTimeout(() => setPops((p) => p.filter((q) => q.k !== k)), 700);
  };
  return (
    <div className={`grid h-full w-full grid-cols-2 gap-0.5 ${className}`} data-battle-stage>
      <style>{`.bw-pop{position:absolute;pointer-events:none;font:800 18px/1 system-ui;color:#fff;text-shadow:0 1px 3px #000;animation:bw-up .7s ease-out forwards}@keyframes bw-up{from{transform:translate(-50%,-50%) scale(.6);opacity:1}to{transform:translate(-50%,-160%) scale(1.2);opacity:0}}@media (prefers-reduced-motion:reduce){.bw-pop{animation:none;opacity:0}}`}</style>
      {b.sides.map((s, i) => {
        const stream = s.uid === me ? myCam : videos[s.uid];
        const face = room.joined[s.uid]?.avatar ?? "";
        const inner = (
          <>
            {stream ? <Cam stream={stream} mirror={s.uid === me} /> : (
              <span className={`absolute grid place-items-center ${feed ? "bottom-0 left-0 right-6 top-24 lg:right-0" : "inset-0"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {face ? <img src={face} alt="" className="h-20 w-20 rounded-full object-cover" /> : <span className="h-20 w-20 rounded-full bg-white/15" />}
              </span>
            )}
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1" style={{ background: i ? CYAN : RED }} />
            <span className={`pointer-events-none absolute flex flex-col items-start gap-1 text-left font-ui text-[11px] font-bold text-white ${feed ? "left-3 right-16 top-[calc(env(safe-area-inset-top)_+_var(--lp-below,4rem)_+_8.75rem)] lg:right-3" : "left-1.5 right-1.5 top-1.5"}`} data-battle-name={i}>
              <span className="max-w-full truncate rounded bg-black/55 px-1.5 py-0.5">{tag(s)}</span>
              {feed && tapping && mine[i] > 0 && <span className="rounded bg-black/55 px-1.5 py-0.5 tabular-nums" data-my-taps={i}>You: {num(mine[i])} {mine[i] === 1 ? "tap" : "taps"}</span>}
            </span>
            {!feed && tapping && mine[i] > 0 && <span className="pointer-events-none absolute inset-x-0 bottom-2 text-center font-ui text-[11px] font-bold text-white drop-shadow">You: {num(mine[i])} taps for {tag(s)}</span>}
            {pops.filter((p) => p.side === i).map((p) => <span key={p.k} className="bw-pop" style={{ left: p.x, top: p.y }}>+1</span>)}
          </>
        );
        return tapping
          ? <button key={s.uid} type="button" onPointerUp={onTap(i)} aria-label={`Tap for ${tag(s)}`} className="relative overflow-hidden bg-black active:brightness-110" data-tap-side={i}>{inner}</button>
          : <div key={s.uid} className="relative overflow-hidden bg-black">{inner}</div>;
      })}
    </div>
  );
}

function Cam({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className={`absolute inset-0 h-full w-full object-cover ${mirror ? "-scale-x-100" : ""}`} />;
}

// Whether the stage should be the two creators side by side now (a war with both on stage).
export const showsBattleStage = (room: RoomDoc | null): boolean => !!room?.battle && room.battle.kind !== "goal" && room.battle.status === "on" && room.battle.sides.length === 2;

// The host's sheet: which kind, against whom (Fan wars and Tap wars: someone on stage), how long, the forfeit; a challenge's goal.
export function BattleSetup({ id, room, onClose }: { id: string; room: RoomDoc; onClose: () => void }) {
  const last = room.battle;
  const [kind, setKind] = useState<BattleKind>(isBattleKind(room.format) ? room.format : last?.kind ?? "fans");
  const stage = stageOf(room).filter((u) => u !== room.hostUid);
  const [guest, setGuest] = useState(last?.sides[1]?.uid && stage.includes(last.sides[1].uid) ? last.sides[1].uid : stage[0] ?? "");
  // Presenting: the host leaves themselves out, and two people on stage play (or the challenge is for one of them).
  const wasPresenting = !!last && last.sides.length > 0 && !last.sides.some((s) => s.uid === room.hostUid);
  const [present, setPresent] = useState(wasPresenting);
  const [rival, setRival] = useState(wasPresenting && last?.sides[0] && stage.includes(last.sides[0].uid) ? last.sides[0].uid : stage.find((u) => u !== guest) ?? "");
  const presenting = present && (kind === "goal" ? stage.length > 0 : stage.length > 1);
  const [minutes, setMinutes] = useState(BATTLE_MINUTES[kind][BATTLE_MINUTES[kind].length - 1]);
  const [forfeit, setForfeit] = useState(last?.forfeit ?? "");
  const [gifts, setGifts] = useState(!!last?.gifts);
  const gs = enabledGifts();
  const [goalGift, setGoalGift] = useState<string>(last?.goal?.giftId ?? "jollof");
  const [target, setTarget] = useState(String(last?.goal?.target ?? 50));
  const [promise, setPromise] = useState(last?.goal?.promise ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const giftsOff = room.profile?.gifts === false;
  useEffect(() => { setMinutes(BATTLE_MINUTES[kind][BATTLE_MINUTES[kind].length - 1]); }, [kind]);
  const start = async () => {
    setBusy(true); setErr("");
    try {
      await capi("/api/community/rooms", {
        action: "battle", id, op: "start", kind, minutes,
        ...(kind === "goal" ? { goal: { ...(goalGift ? { giftId: goalGift } : {}), target: Number(target), promise }, ...(presenting ? { guest } : {}) } : { ...(presenting ? { sides: [rival, guest] } : { guest }), forfeit, ...(kind === "taps" ? { gifts } : {}) }),
      });
      onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't start the round."); } finally { setBusy(false); }
  };
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-white text-ink" : "bg-white/10 text-white hover:bg-white/20"}`;
  const Who = ({ label, value, onPick }: { label: string; value: string; onPick: (u: string) => void }) => (
    <div className="mt-4">
      <p className="text-xs font-bold">{label}</p>
      <div className="mt-1.5 flex flex-wrap gap-2">{stage.map((u) => <button key={u} type="button" onClick={() => onPick(u)} aria-pressed={value === u} className={chip(value === u)}>{room.joined[u]?.name ?? "On stage"}{room.videoOn?.[u] ? " 🎥" : ""}</button>)}</div>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[160] flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label="Start a round" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#1d1716] p-5 text-white sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="font-display text-2xl">⚔️ Start a round</h2><button type="button" onClick={onClose} aria-label="Close" className="rounded-full bg-white/10 px-3 py-1 text-sm">✕</button></div>
        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Kind">
          {(["fans", "taps", "goal"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>{FORMAT_ROWS.find((f) => f.id === k)?.icon} {FORMAT_LABEL[k]}</button>)}
        </div>
        <p className="mt-2 text-xs text-white/65">{FORMAT_ROWS.find((f) => f.id === kind)?.hint}</p>
        {(kind === "goal" ? stage.length > 0 : stage.length > 1) && (
          <div className="mt-4" data-battle-who>
            <p className="text-xs font-bold">Your part</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button type="button" onClick={() => setPresent(false)} aria-pressed={!present} className={chip(!present)}>I&apos;m playing</button>
              <button type="button" onClick={() => { setPresent(true); if (!present && guest === stage[0] && stage[1]) { setRival(stage[0]); setGuest(stage[1]); } }} aria-pressed={present} className={chip(present)}>I&apos;m presenting</button>
            </div>
            {present && <p className="mt-1 text-[11px] text-white/55">{kind === "goal" ? "The gifts go to the person you choose." : "Two people on your stage play each other. Gifts go to them."}</p>}
          </div>
        )}
        {kind !== "goal" && !stage.length && <p className="mt-4 text-xs text-[#FFB4A2]">Invite another creator on stage first (tap an empty seat, or their name in People). Once they&apos;re up with their camera on, start the round.</p>}
        {kind !== "goal" && presenting && <Who label="On the left" value={rival} onPick={(u) => { if (u === guest) setGuest(rival); setRival(u); }} />}
        {stage.length > 0 && (kind !== "goal" || presenting) && <Who label={kind === "goal" ? "For" : presenting ? "On the right" : "Against"} value={guest} onPick={(u) => { if (presenting && u === rival) setRival(guest); setGuest(u); }} />}
        <p className="mt-4 text-xs font-bold">How long</p>
        <div className="mt-1.5 flex gap-2">{BATTLE_MINUTES[kind].map((m) => <button key={m} type="button" onClick={() => setMinutes(m)} aria-pressed={minutes === m} className={chip(minutes === m)}>{m} min</button>)}</div>
        {kind === "taps" && (
          <div className="mt-4"><p className="text-xs font-bold">Points from</p>
            <div className="mt-1.5 flex gap-2">
              <button type="button" onClick={() => setGifts(false)} aria-pressed={!gifts} className={chip(!gifts)}>Taps only</button>
              <button type="button" disabled={giftsOff} onClick={() => setGifts(true)} aria-pressed={gifts} className={`${chip(gifts)} disabled:opacity-40`}>Taps and gifts</button>
            </div>
            <p className="mt-1 text-[11px] text-white/55">With gifts on, every ₦{TAP_GIFT_NAIRA} gifted to a side adds a point to it.</p>
          </div>
        )}
        {kind !== "goal" && (
          <label className="mt-4 block text-xs font-bold">Forfeit (agreed before you start)
            <input value={forfeit} onChange={(e) => setForfeit(e.target.value)} maxLength={FORFEIT_MAX} placeholder="e.g. The loser sings the winner's song" className="mt-1.5 w-full rounded-xl bg-white/10 px-3 py-2 text-sm font-normal outline-none placeholder:text-white/40 focus:bg-white/15" />
          </label>
        )}
        {kind === "goal" && (
          <div className="mt-4 space-y-3">
            <div><p className="text-xs font-bold">Goal</p>
              <div className="mt-1.5 flex gap-2">
                <input type="number" min={1} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="How many" className="w-24 rounded-xl bg-white/10 px-3 py-2 text-sm outline-none" />
                <select value={goalGift} onChange={(e) => setGoalGift(e.target.value)} aria-label="Of which gift" className="min-w-0 flex-1 rounded-xl bg-white/10 px-3 py-2 text-sm outline-none">
                  {gs.map((g) => <option key={g.id} value={g.id} className="text-ink">{g.name}</option>)}
                  <option value="" className="text-ink">Naira in gifts (any gift)</option>
                </select>
              </div>
            </div>
            <label className="block text-xs font-bold">What I&apos;ll do when we hit it (optional)
              <input value={promise} onChange={(e) => setPromise(e.target.value)} maxLength={PROMISE_MAX} placeholder="e.g. Dance to the top fan's song" className="mt-1.5 w-full rounded-xl bg-white/10 px-3 py-2 text-sm font-normal outline-none placeholder:text-white/40" />
            </label>
          </div>
        )}
        {giftsOff && kind !== "taps" && <p className="mt-3 text-xs text-[#FFB4A2]">Gifts are off in this live, so only Tap wars with taps only can run.</p>}
        {err && <p className="mt-3 text-sm text-[#FFB4A2]" role="alert">{err}</p>}
        <button type="button" disabled={busy || (kind !== "goal" && !guest) || (presenting && kind !== "goal" && (!rival || rival === guest))} onClick={() => void start()} className="mt-5 w-full rounded-full py-2.5 font-ui text-sm font-bold text-white disabled:opacity-50" style={{ background: RED }}>{busy ? "Starting…" : `Start ${FORMAT_LABEL[kind]}`}</button>
      </div>
    </div>
  );
}
