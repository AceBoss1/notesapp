"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import FanList from "@/components/fans/FanList";
import { capi } from "@/components/community/api";
import { firstName } from "@/lib/fans";
import type { FanBoard } from "@/lib/fans-server";
import { clockitLiveHref, viaClockit } from "@/lib/live-destinations";
import { POP_KINDS, POP_LABEL, TAP_BATCH_MAX, TAP_SEND_MS, placeText, type PopBoard, type PopHost, type PopRow } from "@/lib/live-popularity";

// The two corners of a ClockIt-Na live (Adams, 27 Dec 2026; docs/LIVE_POPULARITY.md): top left, the live's popularity points and place;
// top right, ClockIt-Na's own top fans of the creator. Each opens a board only when it's tapped, floating over the live while it keeps
// playing; nothing leaves the page. The host's left corner opens on where their own points come from.
const n = (x: number) => x.toLocaleString("en-GB");
const POLL_MS = 20_000;

// The board for this live, every twenty seconds while the page is in view. Null until it answers, and for a live that isn't on ClockIt-Na.
export function usePopBoard(id: string, on = true): PopBoard | null {
  const [b, setB] = useState<PopBoard | null>(null);
  useEffect(() => {
    setB(null);
    if (!on || !id) return;
    let dead = false, stop = false;
    // Not through capi: the answer is the same for everyone, so it carries no sign-in and the edge can hold it.
    const load = () => {
      if (stop || document.hidden) return;
      void fetch(`/api/lives/popularity?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : null)).then((d: PopBoard | null) => {
        if (dead || !d) return;
        if (!d.clockit || !d.live) stop = true;
        setB(d);
      }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => { dead = true; window.clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [id, on]);
  return b?.clockit && b.live ? b : null;
}

// A viewer's hearts, sent in batches (lib/live-popularity-server.ts sendHearts) and not at all while their taps are full.
export function useHearts(id: string, on: boolean): () => void {
  const count = useRef(0), until = useRef(0);
  useEffect(() => {
    count.current = 0; until.current = 0;
    if (!on) return;
    const send = () => {
      const taps = Math.min(count.current, TAP_BATCH_MAX);
      if (!taps) return;
      count.current = 0;
      if (Date.now() < until.current) return;
      void capi<{ until?: number }>("/api/community/rooms", { action: "hearts", id, n: taps }).then((r) => { if (r.until) until.current = r.until; }).catch(() => {});
    };
    const t = window.setInterval(send, TAP_SEND_MS);
    return () => { window.clearInterval(t); send(); };
  }, [id, on]);
  return useCallback(() => { count.current += 1; }, []);
}

const Flame = () => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C4123B" strokeWidth="2.4" strokeLinejoin="round" className="shrink-0"><path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2.5-5 .3 2 1.2 2.8 2 3C10.5 9 10.5 6 12 3z" /></svg>
);
const Cup = () => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A5A00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 4.5 3.5 5M17 6h3c0 3-1 4.5-3.5 5M12 14v4M8 20h8" /></svg>
);
const CHIP = "flex h-11 max-w-full items-center gap-1.5 rounded-full bg-white px-3 font-ui text-[#26060F] shadow-md transition hover:bg-[#FFF4F6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export type PopCorners = { left: ReactNode; right: ReactNode; sheet: ReactNode };
// left and right: the two icons, for the live's own header; sheet: the open board. float "page": over the whole window (the host's classic
// screen and studio) instead of inside the player. crew: the host or someone on stage, whose rows aren't links (a tap mustn't end their live).
export function usePopCorners({ id, on = true, host, username, crew = false, isHost = false, float = "player" }: { id: string; on?: boolean; host: string; username: string; crew?: boolean; isHost?: boolean; float?: "player" | "page" }): PopCorners | null {
  const b = usePopBoard(id, on);
  const [open, setOpen] = useState<"" | "board" | "fans">("");
  const from = useRef<HTMLElement | null>(null);
  const show = (which: "board" | "fans") => (e: React.MouseEvent<HTMLElement>) => { from.current = e.currentTarget; setOpen((o) => (o === which ? "" : which)); };
  const shut = useCallback(() => { setOpen(""); from.current?.focus?.(); }, []);
  useEffect(() => { setOpen(""); }, [id]);
  if (!b) return null;
  const name = host || username, short = firstName(name);
  const place = b.place ? `#${n(b.place)} live now` : b.points ? "points" : "No points yet";
  const left = b.off ? null : (
    <button type="button" onClick={show("board")} aria-haspopup="dialog" aria-expanded={open === "board"} data-pop-corner="points" className={CHIP}
      aria-label={`${n(b.points)} popularity points${b.place ? `, number ${n(b.place)} of the lives on now` : ""}. Show popular lives`}>
      <Flame /><span className="text-[15px] font-extrabold tabular-nums">{n(b.points)}</span><span className="truncate text-[13px] font-bold text-[#A50F33]">{place}</span>
    </button>
  );
  const right = (
    <button type="button" onClick={show("fans")} aria-haspopup="dialog" aria-expanded={open === "fans"} data-pop-corner="fans" className={`${CHIP} !px-2.5`} aria-label={`Show ${short}'s top fans on ClockIt-Na`}>
      <Cup />
      {b.fans.length ? (
        <span className="flex -space-x-2">{b.fans.map((f, i) => f.avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img key={i} src={f.avatar} alt="" className="h-[26px] w-[26px] rounded-full border-2 border-white object-cover" />
          : <span key={i} className="flex h-[26px] w-[26px] items-center justify-center rounded-full border-2 border-white bg-[#7A0328] text-[11px] font-extrabold text-white">{f.name.slice(0, 1).toUpperCase()}</span>)}</span>
      ) : <span className="pr-0.5 text-[13px] font-bold">Fans</span>}
    </button>
  );
  const sheet = open === "board" ? <Floating float={float} label="Popular lives" onClose={shut}><LivesBoard b={b} isHost={isHost} links={!crew && !isHost} onClose={shut} /></Floating>
    : open === "fans" ? <Floating float={float} label={`${short}'s top fans on ClockIt-Na`} onClose={shut}><FansBoard username={username} name={name} isHost={isHost} onClose={shut} /></Floating> : null;
  return { left, right, sheet };
}

// The board itself: a light card over the lower part of the live, with the picture and both corners still showing above it.
function Floating({ float, label, onClose, children }: { float: "player" | "page"; label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  const inner = (
    <div className={`${float === "page" ? "fixed z-[160]" : "absolute z-30"} inset-0 text-ink`} onPointerUp={(e) => e.stopPropagation()} data-pop-sheet>
      {/* Tapping the live beside the board closes it. */}
      <button type="button" tabIndex={-1} aria-hidden onClick={onClose} className="absolute inset-0 cursor-default" />
      <section ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        className="pop-sheet absolute inset-x-2 bottom-[calc(env(safe-area-inset-bottom)_+_4.5rem)] mx-auto flex h-[56%] max-h-[30rem] max-w-md flex-col overflow-hidden rounded-[22px] bg-paper shadow-[0_14px_40px_rgba(0,0,0,.5)] outline-none">
        <style>{`.pop-sheet{animation:pop-sheet .22s ease-out}@keyframes pop-sheet{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}@media (prefers-reduced-motion:reduce){.pop-sheet{animation:none}}`}</style>
        {children}
      </section>
    </div>
  );
  return float === "page" ? createPortal(inner, document.body) : inner;
}
function Head({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 pb-2 pl-4 pr-2.5 pt-3">
      <div className="min-w-0"><p className="truncate font-ui text-[11px] font-bold uppercase tracking-[0.12em] text-slate">{eyebrow}</p><h2 className="font-display text-[28px] leading-tight text-ink">{title}</h2></div>
      <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-field text-xl leading-none text-ink">×</button>
    </div>
  );
}

function LivesBoard({ b, isHost, links, onClose }: { b: PopBoard; isHost: boolean; links: boolean; onClose: () => void }) {
  const tabs = [
    ...(isHost ? [{ id: "mine", label: "Your points" }] : []),
    ...(b.place ? [{ id: "all", label: "Everyone" }, ...(b.category ? [{ id: "category", label: b.category }] : []), ...(b.state ? [{ id: "state", label: b.state }] : [])] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.id ?? "");
  const rows = tab === "category" ? b.category_rows : tab === "state" ? b.state_rows : b.rows;
  return (
    <>
      <Head eyebrow={tab === "mine" ? "Your live" : "Live now"} title={tab === "mine" ? "Your points" : "Popular lives"} onClose={onClose} />
      {tabs.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto px-3.5 pb-2.5 [scrollbar-width:none]" role="group" aria-label="Which lives">
          {tabs.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={`h-11 shrink-0 rounded-full border px-4 font-ui text-[13px] font-bold ${tab === t.id ? "border-crimson bg-crimson text-white" : "border-rule bg-card text-ink"}`}>{t.label}</button>)}
        </div>
      )}
      {tab === "mine" ? <HostPoints id={b.id} /> : !b.place ? (
        <div className="mx-3 mb-3 flex-1 rounded-2xl border border-rule bg-card p-5 text-sm text-slate"><b className="block font-ui text-2xl text-ink">{n(b.points)} points</b><p className="mt-2">This live isn&apos;t open to everyone, so it has its points but no place on the board.</p></div>
      ) : (
        <>
          <ol className="mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-rule bg-card">
            {rows.map((r) => <LiveRow key={r.id} r={r} mine={r.id === b.id} link={links && r.id !== b.id} isHost={isHost} />)}
          </ol>
          <p className="px-4 pb-3.5 pt-2.5 text-xs leading-snug text-slate">Points come from taps, comments, reactions, shares and gifts in the last 10 minutes. Rising is a smaller live with very active viewers.</p>
        </>
      )}
    </>
  );
}
function LiveRow({ r, mine, link, isHost }: { r: PopRow; mine: boolean; link: boolean; isHost: boolean }) {
  const about = [mine ? (isHost ? "Your live" : "This live") : "", r.rising ? "Rising" : "", `${n(r.watching)} watching`, r.category, r.state].filter(Boolean).join(" · ");
  const cls = `flex items-center gap-2.5 border-b border-rule px-3 py-2.5 ${mine ? "bg-[#FFF4D6] text-[#1A1210]" : link ? "hover:bg-paper" : ""}`;
  const body = (
    <>
      <span className={`w-7 shrink-0 text-center font-ui text-sm font-extrabold ${mine ? "" : "text-slate"}`}>{r.rising ? <span aria-label="Rising">↗</span> : r.place}</span>
      <Avatar src={r.avatar} alt="" size={38} />
      <span className="min-w-0 flex-1"><b className={`block truncate font-ui text-sm ${mine ? "" : "text-ink"}`}>{r.name}</b><span className={`block truncate text-xs ${mine ? "" : "text-slate"}`}>{about}</span></span>
      <span className="font-ui text-sm font-extrabold text-crimson" aria-label={`${n(r.points)} points`}>{n(r.points)}</span>
    </>
  );
  const here = typeof window !== "undefined" && viaClockit(window.location.search);
  return <li>{link ? <Link href={here ? clockitLiveHref(r.id) : `/live/${r.id}`} className={cls}>{body}</Link> : <div className={cls} {...(mine ? { "data-pop-mine": "" } : {})}>{body}</div>}</li>;
}

// The host's own view: what brought the points in, and what the next place takes.
function HostPoints({ id }: { id: string }) {
  const [h, setH] = useState<PopHost | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let dead = false;
    const load = () => capi<PopHost>(`/api/lives/popularity?id=${encodeURIComponent(id)}&host=1`).then((r) => { if (!dead) { setH(r); setErr(""); } }).catch((e) => { if (!dead) setErr(e instanceof Error ? e.message : "Couldn't load your points."); });
    void load();
    const t = window.setInterval(load, POLL_MS);
    return () => { dead = true; window.clearInterval(t); };
  }, [id]);
  if (!h) return <p className="px-4 py-6 text-sm text-slate" role="status">{err || "Adding it up…"}</p>;
  const most = Math.max(1, ...POP_KINDS.map((k) => h.parts[k]));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
      <p className="font-ui text-4xl font-extrabold tabular-nums text-ink">{n(h.points)}</p>
      <p className="mt-0.5 text-sm text-slate">{h.place ? <>popularity points. You&apos;re {placeText(h.place)} of the {n(h.of ?? 1)} live{h.of === 1 ? "" : "s"} on now{h.category && h.inCategory ? `, and ${placeText(h.inCategory)} in ${h.category}` : ""}.</> : h.audience === "everyone" ? "popularity points." : `popularity points. A live for ${h.audience} only has no place on the board.`}</p>
      <ul className="mt-3 rounded-2xl border border-rule bg-card">
        {POP_KINDS.map((k) => k).sort((x, y) => h.parts[y] - h.parts[x]).map((k) => (
          <li key={k} className="border-b border-rule px-3.5 py-2.5 last:border-b-0">
            <span className="flex items-baseline justify-between gap-3 font-ui text-sm"><b className="text-ink">{POP_LABEL[k].label}</b><b className="tabular-nums text-crimson">{n(h.parts[k])}</b></span>
            <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-field"><span className="block h-full rounded-full bg-crimson" style={{ width: `${Math.round(h.parts[k] / most * 100)}%` }} /></span>
            <span className="mt-1 block text-xs text-slate">{POP_LABEL[k].rule}{k === "gifts" ? (h.giftPct > 0 ? `, and ${h.giftPct}% of the total at most` : " (switched off for now)") : ""}</span>
          </li>
        ))}
      </ul>
      {h.next && <p className="mt-3 rounded-2xl bg-[#FFF4D6] px-3.5 py-3 font-ui text-sm font-bold text-[#5A3A00]">{n(h.next.needed)} more point{h.next.needed === 1 ? "" : "s"} to reach {placeText(h.next.place)}</p>}
      <p className="mt-3 text-xs leading-snug text-slate">Points count people active in the last 10 minutes, {n(h.people)} right now. Ask a question or start a tap war to bring more of your viewers in.</p>
    </div>
  );
}

// ClockIt-Na's own fans, drawn exactly as the Top fans page draws a creator's list.
function FansBoard({ username, name, isHost, onClose }: { username: string; name: string; isHost: boolean; onClose: () => void }) {
  const [b, setB] = useState<FanBoard | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { capi<FanBoard>(`/api/fans/board?on=clockit&username=${encodeURIComponent(username)}`).then(setB).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load the fans.")); }, [username]);
  return (
    <>
      <Head eyebrow={`${name} · ClockIt-Na fans`} title="Top fans" onClose={onClose} />
      <div className="mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-rule bg-card">
        {b ? <FanList b={b} where="ClockIt-Na" /> : <p className="p-6 text-sm text-slate" role="status">{err || "Loading…"}</p>}
      </div>
      <p className="px-4 pb-3.5 pt-2.5 text-[13px] leading-snug text-slate">
        {b?.me ? (b.me.place ? <><b className="font-ui text-ink">You&apos;re #{n(b.me.place)} of {n(b.me.fans)} fan{b.me.fans === 1 ? "" : "s"}, with {n(b.me.points)} point{b.me.points === 1 ? "" : "s"}.</b> {b.me.next && <>{n(b.me.next.needed)} more point{b.me.next.needed === 1 ? "" : "s"} to reach {b.me.next.place === 1 ? "#1" : `the top ${b.me.next.place}`}.</>}</> : <><b className="font-ui text-ink">You&apos;re not on the list yet.</b> Comment, react, share or send a gift on ClockIt-Na to join it.</>)
          : isHost ? "Your fans on ClockIt-Na: comments, reactions, shares and gifts there." : b ? "Sign in to see your own place." : " "}
      </p>
    </>
  );
}
