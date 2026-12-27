"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { auth } from "@/lib/firebase";
import { capi } from "@/components/community/api";
import { clockitLiveHref } from "@/lib/live-destinations";
import type { TopLive } from "@/lib/live-popularity";

// The top live, offered to members who are online or open the app (Adams, 27 Dec 2026: "the more visible they are made to every notesapp
// user online or comes online"; lib/live-popularity-server.ts currentTop). A bar at the top of the page for a few seconds, never a push,
// an email or a bell; each live's turn once, and only so many times a day (Admin → Limits → Live popularity). Not while watching, hosting
// or browsing lives or ClockIt-Na, in a call, paying or signing in, and the server gives nothing to teen mode, across a block or for your
// own live. What was seen is kept on the device only.
const KEY = "na-top-live";
const FIRST_MS = 5_000, EVERY_MS = 3 * 60_000, SHOW_MS = 15_000;
const QUIET = /^\/(lives?|clockit|cube|login|signup|forgot-password|orders|book|ppm|meetings|kids|admin|teams|console|checkout)(\/|$)/;
type Seen = { day: string; n: number; ids: string[] };
const today = () => new Date().toLocaleDateString("en-CA");
const readSeen = (): Seen => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "") as Seen; if (s.day === today() && Array.isArray(s.ids)) return s; } catch { /* none yet */ } return { day: today(), n: 0, ids: [] }; };
const busyPage = () => document.hidden || !!document.querySelector("[aria-modal='true'],[role='alertdialog'],[data-away-live],[data-gift-burst]");

export default function TopLiveBar() {
  const path = usePathname();
  const [top, setTop] = useState<TopLive | null>(null);
  const quiet = QUIET.test(path ?? "");
  useEffect(() => {
    if (quiet) { setTop(null); return; }
    let dead = false, perDay = 20;
    const look = async () => {
      if (dead || busyPage() || !auth.currentUser) return;
      const seen = readSeen();
      if (seen.n >= perDay) return;
      // Whose turn it is: the same answer for everyone, held at the edge. Only a new one asks for this member's own.
      const t = await fetch("/api/lives/popularity?top=1").then((r) => (r.ok ? r.json() : null)).catch(() => null) as { id: string | null; since?: number } | null;
      if (dead || !t?.id || seen.ids.includes(t.id)) return;
      const me = await capi<{ top: TopLive | null; perDay: number }>("/api/lives/popularity?top=me").catch(() => null);
      if (dead || !me) return;
      perDay = me.perDay;
      const l = me.top;
      if (!l || seen.n >= me.perDay || seen.ids.includes(l.id) || busyPage()) return;
      try { localStorage.setItem(KEY, JSON.stringify({ day: seen.day, n: seen.n + 1, ids: [...seen.ids, l.id].slice(-20) })); } catch { return; } // can't remember it was seen: not shown over and over
      setTop(l);
    };
    const first = window.setTimeout(() => void look(), FIRST_MS), t = window.setInterval(() => void look(), EVERY_MS);
    return () => { dead = true; window.clearTimeout(first); window.clearInterval(t); };
  }, [quiet]);
  useEffect(() => {
    if (!top) return;
    const t = window.setTimeout(() => setTop(null), SHOW_MS);
    return () => window.clearTimeout(t);
  }, [top]);
  if (!top || quiet) return null;
  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)_+_0.5rem)] z-[150] flex justify-center px-3" role="status" aria-live="polite" data-top-live>
      <div className="top-live flex w-full max-w-lg items-center gap-3 rounded-2xl bg-ink px-3 py-2.5 text-white shadow-2xl ring-1 ring-[#FE2C55]/60">
        <span className="relative shrink-0 rounded-full ring-2 ring-[#FE2C55]"><Avatar src={top.avatar} alt="" size={42} /></span>
        <p className="min-w-0 flex-1 leading-snug"><b className="block truncate font-ui text-sm">{top.name} has the top live</b><span className="block truncate text-xs text-white/75">{[top.category, `${top.watching.toLocaleString("en-GB")} watching`].filter(Boolean).join(" · ")}</span></p>
        <Link href={top.clockit ? clockitLiveHref(top.id) : `/live/${top.id}`} onClick={() => setTop(null)} className="shrink-0 rounded-full bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold text-white hover:bg-[#c90f28]">Watch</Link>
        <button type="button" onClick={() => setTop(null)} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/75 hover:text-white">✕</button>
      </div>
      <style>{`.top-live{animation:top-live-in .4s ease-out both}@keyframes top-live-in{from{transform:translateY(-120%);opacity:0}to{transform:none;opacity:1}}@media (prefers-reduced-motion:reduce){.top-live{animation:none}}`}</style>
    </div>
  );
}
