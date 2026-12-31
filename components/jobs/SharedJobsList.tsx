"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { matchesWords } from "@/lib/jobs";
import type { SharedRow } from "@/lib/shared-jobs";

const PAGE = 30;

export function SharedRowCard({ row: r }: { row: SharedRow }) {
  return (
    <Link href={`/jobs/${r.id}`} className="card block px-5 py-4 hover:border-crimson">
      <p className="font-ui text-xs font-semibold uppercase tracking-wide text-crimson">{r.cadre} · {r.grade}</p>
      <p className="mt-1 font-display text-lg leading-snug text-ink">{r.title}</p>
      <p className="mt-1 text-sm text-slate">{r.faculty ? `${r.faculty} · ` : ""}{r.campus}</p>
    </Link>
  );
}

// Every job of one public notice we share, with a search and filters (/jobs/at/{slug}). ?q= starts it with a search.
export default function SharedJobsList({ rows, past }: { rows: SharedRow[]; past?: boolean }) {
  const [q, setQ] = useState("");
  const [cadre, setCadre] = useState("");
  const [rank, setRank] = useState("");
  const [faculty, setFaculty] = useState("");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { const q0 = new URLSearchParams(window.location.search).get("q"); if (q0) setQ(q0.slice(0, 80)); }, []);
  const uniq = (k: "cadre" | "rank" | "faculty") => Array.from(new Set(rows.map((r) => r[k]).filter(Boolean)));
  const cadres = useMemo(() => uniq("cadre"), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranks = useMemo(() => uniq("rank"), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const faculties = useMemo(() => uniq("faculty").sort(), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => rows.filter((r) => (!cadre || r.cadre === cadre) && (!rank || r.rank === rank) && (!faculty || r.faculty === faculty)
    && matchesWords(q, [r.title, r.dept, r.faculty, r.cadre, r.campus, r.grade])), [rows, q, cadre, rank, faculty]);
  useEffect(() => setShown(PAGE), [q, cadre, rank, faculty]);
  const academic = !cadre || cadre === "Academic"; // only academic jobs have a rank and a faculty
  const pickCadre = (c: string) => { setCadre(c); if (c && c !== "Academic") { setRank(""); setFaculty(""); } };
  const field = "w-full rounded-full border border-rule bg-card px-4 py-2 text-sm text-ink outline-none focus:border-crimson";
  return (
    <div>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Search, like nursing or driver" aria-label="Search these jobs" className={field} />
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Kind of job">
        {["", ...cadres].map((c) => (
          <button key={c || "all"} type="button" aria-pressed={cadre === c} onClick={() => pickCadre(c)}
            className={`rounded-full border px-3.5 py-1.5 font-ui text-sm font-semibold ${cadre === c ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`}>{c || "All"}</button>
        ))}
      </div>
      {academic && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <select value={rank} onChange={(e) => setRank(e.target.value)} aria-label="Rank" className={field}><option value="">Any rank</option>{ranks.map((r) => <option key={r}>{r}</option>)}</select>
          <select value={faculty} onChange={(e) => setFaculty(e.target.value)} aria-label="Faculty" className={field}><option value="">Any faculty</option>{faculties.map((f) => <option key={f}>{f}</option>)}</select>
        </div>
      )}
      <p className="mt-4 text-sm text-slate" role="status">{hits.length === 0 ? "No jobs match. Try another word, or take a filter off." : `${hits.length} ${past ? "past " : ""}job${hits.length === 1 ? "" : "s"}`}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{hits.slice(0, shown).map((r) => <SharedRowCard key={r.id} row={r} />)}</div>
      {hits.length > shown && <p className="mt-5 text-center"><button type="button" onClick={() => setShown((n) => n + PAGE)} className="rounded-full border border-rule bg-card px-6 py-2 font-ui text-sm font-semibold hover:border-crimson">Show more</button></p>}
    </div>
  );
}
