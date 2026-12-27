"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { capi } from "@/components/community/api";
import { SHOW_PRODUCT, SHOW_SUITES } from "@/lib/live-shows";

// The two ways in at the top of Go live (owner, 27 Dec 2026, sample approved the same day):
// Go live now, the basic free live as it always was (from ClockIt-Na: Just me, Fan wars, Tap wars, a Gifting challenge or Stream a game),
// or Go live with Media Studio Pro, set up off air first. Shows already getting ready are listed to carry on with.
export default function GoLiveWays() {
  const router = useRouter();
  const [shows, setShows] = useState<{ id: string; title: string; suite: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [fromClockit, setFromClockit] = useState(false);
  useEffect(() => { setFromClockit(new URLSearchParams(window.location.search).get("from") === "clockit"); }, []);
  useEffect(() => { capi<{ shows: { id: string; title: string; suite: string }[] }>("/api/lives?shows=1").then((r) => setShows(r.shows)).catch(() => {}); }, []);
  const create = async () => {
    setBusy(true); setErr("");
    try { const r = await capi<{ show: { id: string } }>("/api/lives", { action: "show_create", clockit: true }); router.push(`/lives/show/${r.show.id}`); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't start setting up."); setBusy(false); }
  };
  return (
    <div className="mt-5 grid gap-3 sm:grid-cols-2" data-golive-ways>
      <a href="#golive-now" className="flex gap-3 rounded-2xl border-2 border-rule bg-card p-4 hover:border-crimson/50">
        <span className="text-2xl" aria-hidden>🔴</span>
        <span><b className="block font-ui text-base text-ink">Go live now</b>
          <span className="mt-1 block text-sm text-slate">{fromClockit ? "Free: Just me, Fan wars, Tap wars, a Gifting challenge or Stream a game. A title and go." : "Free: your camera, a title and go. Good for a quick chat with your followers."}</span></span>
      </a>
      <div className="flex gap-3 rounded-2xl border-2 border-crimson bg-crimson/5 p-4" data-golive-studio>
        <span className="text-2xl" aria-hidden>🎬</span>
        <div className="min-w-0">
          <b className="block font-ui text-base text-ink">Go live with {SHOW_PRODUCT}</b>
          <span className="mt-1 block text-sm text-slate">Set everything up first, off air: graphics, camera, Facebook and YouTube, your team and a sound check. Nobody sees anything until you press Go on air.</span>
          <span className="mt-2 flex flex-wrap gap-1.5">{["Weddings", "Church", "Sports", "News", "Podcasts"].map((t) => <span key={t} className="rounded-full bg-crimson/10 px-2 py-0.5 font-ui text-[10px] font-bold text-crimson">{t}</span>)}</span>
          <button type="button" disabled={busy} onClick={() => void create()} className="btn-primary mt-3 w-full disabled:opacity-60">{busy ? "Opening…" : "Set up my show →"}</button>
          {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
          {shows.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm" aria-label="Shows getting ready">
              {shows.map((s) => <li key={s.id}><Link href={`/lives/show/${s.id}`} className="text-crimson underline">{SHOW_SUITES.find((x) => x.id === s.suite)?.emoji ?? "🎬"} {s.title || "Untitled show"}</Link> <span className="text-xs text-slate">· carry on setting up</span></li>)}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
