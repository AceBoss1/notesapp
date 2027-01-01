"use client";

// Admin → Where people are → Trending by place (Places part 4, lib/place-boards.ts): switch each place level on Trending (countries, states
// and regions, cities and towns; all start off), and the Arcade and Notes Life boards by state (starts on). Beside each, how many members
// show that level on their profile, so a level can be switched on once enough people show it.
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { useAdminCall } from "@/lib/useAdminCall";
import type { PlaceSettings } from "@/lib/place-boards";
import type { PlaceCounts } from "@/lib/place-boards-server";

const ROWS: { key: keyof PlaceSettings; label: string; level?: "country" | "state" | "city"; noun?: string }[] = [
  { key: "trendCountry", label: "Countries", level: "country", noun: "countries" },
  { key: "trendState", label: "States and regions", level: "state", noun: "states and regions" },
  { key: "trendCity", label: "Cities and towns", level: "city", noun: "cities and towns" },
  { key: "boardsByState", label: "Arcade and Notes Life: boards by state" },
];

export default function PlaceSwitches({ user }: { user: User }) {
  const call = useAdminCall(user, "/api/admin/places");
  const [s, setS] = useState<PlaceSettings | null>(null);
  const [saved, setSaved] = useState<PlaceSettings | null>(null);
  const [counts, setCounts] = useState<PlaceCounts | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call(undefined, "?tab=switches").then((j) => { setS(j.settings); setSaved(j.settings); setCounts(j.counts); }).catch((e) => setMsg(e.message));
  }, [call]);
  const save = async () => {
    if (!s) return;
    setBusy(true); setMsg("");
    try { const j = await call(s); setS(j.settings); setSaved(j.settings); setMsg("Saved. Members see the change within a minute."); }
    catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };
  const changed = !!s && !!saved && ROWS.some((r) => s[r.key] !== saved[r.key]);
  return (
    <section className="card mt-8 p-5 sm:p-6" aria-labelledby="place-switches">
      <p className="eyebrow text-crimson">Trending by place</p>
      <h2 id="place-switches" className="mt-1 font-display text-2xl text-ink">Who sees place chips</h2>
      <p className="mt-1 max-w-2xl text-sm text-slate">Each switch adds a chip on every Trending tab (Notes, ClockIt-Na, Store, Courses, Events, Replays, Communities and Publishers). Everywhere stays first, and a place with little trending fills from the next wider one. Teens and members who hide their place only count in Everywhere.</p>
      {!s ? <p className="mt-4 text-sm text-slate">{msg || "Loading…"}</p> : (
        <>
          <ul className="mt-3 divide-y divide-rule">
            {ROWS.map((r) => {
              const c = r.level && counts ? counts[r.level] : null;
              const pct = c && counts?.members ? Math.round((c.people / counts.members) * 100) : 0;
              return (
                <li key={r.key} className="flex items-start gap-4 py-3">
                  <button type="button" role="switch" aria-checked={s[r.key]} aria-label={r.label} onClick={() => setS({ ...s, [r.key]: !s[r.key] })}
                    className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${s[r.key] ? "bg-crimson" : "bg-rule"}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${s[r.key] ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                  <span className="min-w-0 flex-1">
                    <b className="block font-ui text-sm text-ink">{r.label}</b>
                    {c ? (
                      <>
                        <span className="block text-xs text-slate">{c.people.toLocaleString("en-GB")} of {counts!.members.toLocaleString("en-GB")} members show their {r.level === "country" ? "country" : r.level === "state" ? "state" : "city"} ({pct}%) · {c.places.toLocaleString("en-GB")} {r.noun}</span>
                        <span className="mt-1.5 block h-1.5 rounded-full bg-[#f1e7e2]"><span className="block h-1.5 rounded-full bg-crimson" style={{ width: `${Math.min(100, pct)}%` }} /></span>
                      </>
                    ) : r.level ? null : <span className="block text-xs text-slate">On from launch: a state chip on each Arcade leaderboard and Near you on the Billionaires List. Never the city. Off shows only Everyone.</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} disabled={busy || !changed} className="btn-primary disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
            {msg && <p className="text-sm text-slate" role="status">{msg}</p>}
          </div>
        </>
      )}
    </section>
  );
}
