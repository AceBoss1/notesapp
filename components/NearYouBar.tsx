"use client";

// Near you (lib/member-place.ts), shared by the Journals feed, Explore → People, ClockIt-Na, NotesCube and Notes Live.
// - useMyPlace(): the member's own saved place (private, /api/place), so a teen or someone who shows nobody can still look near them.
// - <NearYouBar>: the place chips, widest first and starting on the country (owner, 31 Dec 2026: "default space should be country then
//   suggesting try a narrower space as in state or city"), with "Try a narrower place: …"; without a place, an Add my place prompt.
// - nearSections(): a list nearest first inside the chosen place, then further out ("That's everything from Ikeja. Next, Lagos State."),
//   so a place with few posts still fills the screen. Items are matched by their author's place as shown today, so old posts come up
//   once their author adds a place.
import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import YourPlace, { loadPlaceState, type MyPlace } from "@/components/YourPlace";
import { rings } from "@/lib/member-place";
export { nearSections, livesNearFirst, liveStateLabel, type NearSection } from "@/lib/member-place";

export function useMyPlace() {
  const [place, setPlace] = useState<MyPlace | null | undefined>(undefined); // undefined while loading; null = none (or signed out)
  const [allowed, setAllowed] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => auth.onAuthStateChanged((u) => {
    setSignedIn(!!u);
    if (!u) return setPlace(null);
    loadPlaceState().then((j) => { setPlace(j.place); setAllowed(j.allowed !== false); }).catch(() => setPlace(null));
  }), []);
  const wide = useMemo(() => rings(place, { teen: place?.teen }).reverse(), [place]); // country, state, city
  return { place, setPlace, allowed, signedIn, rings: wide };
}

const chip = (on: boolean, dark: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 font-ui text-xs font-semibold ${on
    ? dark ? "border-white bg-white text-ink" : "border-crimson bg-crimson text-paper"
    : dark ? "border-white/30 bg-white/10 text-white hover:border-white" : "border-rule bg-card text-ink hover:border-crimson"}`;

export default function NearYouBar({ near, chosen, onChoose, dark = false, className = "", what = "people, journals, videos and lives" }: {
  near: ReturnType<typeof useMyPlace>; chosen: number; onChoose: (i: number) => void; dark?: boolean; className?: string; what?: string;
}) {
  const [open, setOpen] = useState(false);
  if (near.place === undefined) return <p className={`text-xs ${dark ? "text-white/70" : "text-slate"} ${className}`}>Loading…</p>;
  if (!near.signedIn) return <p className={`text-sm ${dark ? "text-white/80" : "text-slate"} ${className}`}><a href="/login" className="font-semibold underline">Sign in</a> and add your place to see {what} near you.</p>;
  if (!near.allowed) return null;
  const editor = (
    <div className={`mt-3 rounded-xl border border-rule bg-card p-4 text-ink ${className}`}>
      <YourPlace heading={false} onSaved={(p) => { near.setPlace(p); setOpen(false); onChoose(0); }} />
      {near.place && <button type="button" onClick={() => setOpen(false)} className="mt-2 font-ui text-xs text-slate underline">Cancel</button>}
    </div>
  );
  if (!near.place || !near.rings.length) {
    return open ? editor : (
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${dark ? "border-white/20 bg-white/5 text-white" : "border-rule bg-card"} ${className}`}>
        <span className="text-xl" aria-hidden>📍</span>
        <p className="min-w-0 flex-1 text-sm"><span className="font-semibold">Add your place</span> <span className={dark ? "text-white/70" : "text-slate"}>to see {what} near you. You choose who sees it.</span></p>
        <button type="button" onClick={() => setOpen(true)} className="btn-primary !px-4 !py-2 text-xs">Add my place</button>
      </div>
    );
  }
  const narrower = chosen < 0 ? [] : near.rings.slice(chosen + 1); // none chosen (Jobs → anywhere in the world): no "narrower"
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Near you">
        {near.rings.map((r, i) => (
          <button key={r.level} type="button" onClick={() => onChoose(i)} aria-pressed={chosen === i} className={chip(chosen === i, dark)}>📍 {r.label}</button>
        ))}
        <button type="button" onClick={() => setOpen((o) => !o)} className={`font-ui text-xs underline ${dark ? "text-white/70" : "text-slate"}`}>Change</button>
      </div>
      {narrower.length > 0 && (
        <p className={`mt-2 text-xs ${dark ? "text-white/70" : "text-slate"}`}>Try a narrower place: {narrower.map((r, i) => (
          <span key={r.level}>{i > 0 && " or "}<button type="button" onClick={() => onChoose(chosen + 1 + i)} className={`font-semibold underline ${dark ? "text-white" : "text-crimson"}`}>{r.label}</button></span>
        ))}.</p>
      )}
      {open && editor}
    </div>
  );
}

// The divider between rings.
export function NearNote({ text, dark = false, className = "" }: { text: string; dark?: boolean; className?: string }) {
  if (!text) return null;
  return <p className={`px-4 py-3 text-center text-xs ${dark ? "bg-white/5 text-white/70" : "bg-field text-slate"} ${className}`} data-near-note>{text}</p>;
}

