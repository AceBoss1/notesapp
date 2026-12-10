"use client";

import { useState } from "react";
import {
  RECOMMENDATIONS, RECOMMENDATION_LABEL, SCORE_MAX, SCORE_MIN, SCORE_NOTE_MAX, scoreCriteria, type JobScore, type NanaScore, type Recommendation, type ScoreSummary,
} from "@/lib/jobs";

// Interview scorecards on Your jobs (lib/jobs.ts): each person on the hiring team scores an applicant on what the job asks for, overall,
// with a recommendation and a private note. Everyone on the hiring team sees every scorecard and the averages; the applicant never does.
// Nana-HR's scores on the written application (lib/jobs.ts NanaScore) show beside them, marked as hers and kept out of the averages.
const SCALE = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);
const field = "mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

function Picker({ label, value, onChange }: { label: string; value: number | null; onChange: (n: number | null) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1">
      <span className="text-xs text-ink">{label}</span>
      <span className="flex gap-1" role="radiogroup" aria-label={label}>
        {SCALE.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(value === n ? null : n)}
            className={`h-7 w-7 rounded-full border text-xs font-semibold ${value === n ? "border-crimson bg-crimson text-paper" : "border-rule text-ink hover:border-crimson"}`}>{n}</button>
        ))}
      </span>
    </div>
  );
}

export function Scorecards({ requirements, scores, summary, myUid, onSave, nanaScore, onNanaScore }: {
  requirements: string[]; scores: JobScore[]; summary: ScoreSummary; myUid: string;
  nanaScore?: NanaScore; onNanaScore?: () => Promise<void>;
  onSave: (score: { ratings: { criterion: string; score: number }[]; overall: number | null; recommendation: Recommendation | ""; note: string }) => Promise<boolean>;
}) {
  const criteria = scoreCriteria(requirements);
  const mine = scores.find((s) => s.byUid === myUid);
  const [open, setOpen] = useState(false);
  const [ratings, setRatings] = useState<Record<string, number | null>>(() => Object.fromEntries(criteria.map((c) => [c, mine?.ratings.find((r) => r.criterion === c)?.score ?? null])));
  const [overall, setOverall] = useState<number | null>(mine?.overall ?? null);
  const [rec, setRec] = useState<Recommendation | "">(mine?.recommendation ?? "");
  const [note, setNote] = useState(mine?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [nanaBusy, setNanaBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await onSave({ ratings: criteria.filter((c) => ratings[c] != null).map((c) => ({ criterion: c, score: ratings[c] as number })), overall, recommendation: rec, note });
    setBusy(false);
    if (ok) setOpen(false);
  }

  return (
    <div className="mt-3 rounded bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">Interview scores{summary.count ? ` · ${summary.count} scorecard${summary.count === 1 ? "" : "s"}` : ""}</p>
        <button type="button" onClick={() => setOpen(!open)} className="rounded-full border border-rule px-3 py-1 text-xs font-semibold">{open ? "Close" : mine ? "Change my scores" : "Score this applicant"}</button>
      </div>
      {summary.count > 0 && (
        <div className="mt-2 text-xs text-ink">
          <p><strong>{summary.overall?.toFixed(1)}</strong> out of {SCORE_MAX} overall · {RECOMMENDATIONS.filter((r) => summary.recommendations[r]).map((r) => `${RECOMMENDATION_LABEL[r]} ${summary.recommendations[r]}`).join(" · ")}</p>
          {summary.criteria.length > 0 && <ul className="mt-1 space-y-0.5 text-slate">{summary.criteria.map((c) => <li key={c.criterion}>{c.criterion}: {c.average.toFixed(1)}{c.count < summary.count ? ` (${c.count} scored it)` : ""}</li>)}</ul>}
          <ul className="mt-2 space-y-1">
            {scores.map((s) => (
              <li key={s.id} className="border-t border-rule pt-1"><strong>{s.byUid === myUid ? "You" : s.byName}</strong>: {s.overall} overall, {RECOMMENDATION_LABEL[s.recommendation]}{s.note ? <span className="block whitespace-pre-wrap text-slate">{s.note}</span> : null}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-2 border-t border-rule pt-2 text-xs text-ink">
        {nanaScore ? (
          <>
            <p><strong>Nana-HR&apos;s scores</strong> on the written application · {new Date(nanaScore.at).toLocaleDateString("en-GB")}: <strong>{nanaScore.overall}</strong> out of {SCORE_MAX} overall</p>
            <ul className="mt-1 space-y-0.5 text-slate">{nanaScore.ratings.map((r) => <li key={r.criterion}>{r.criterion}: {r.score}{r.evidence ? <span className="block pl-2 italic">{r.evidence}</span> : null}</li>)}</ul>
            <p className="mt-1 text-[11px] text-slate">From what the applicant wrote only, not the interview, and not counted in your team&apos;s average. A person decides: Nana-HR never recommends hiring or rejecting anyone.</p>
          </>
        ) : null}
        {onNanaScore && criteria.length > 0 && (
          <button type="button" disabled={nanaBusy} onClick={async () => { setNanaBusy(true); try { await onNanaScore(); } finally { setNanaBusy(false); } }}
            className="mt-1 rounded-full border border-rule px-3 py-1 text-xs font-semibold disabled:opacity-50">{nanaBusy ? "Nana-HR is scoring…" : nanaScore ? "Ask Nana-HR to score again" : "Nana-HR: score the application"}</button>
        )}
      </div>
      {open && (
        <form onSubmit={save} className="mt-3 text-sm">
          {criteria.length > 0 && <p className="text-[11px] text-slate">What the job asks for. Leave one blank if the interview didn&apos;t cover it. 1 is weak, {SCORE_MAX} is strong.</p>}
          {criteria.map((c) => <Picker key={c} label={c} value={ratings[c] ?? null} onChange={(n) => setRatings({ ...ratings, [c]: n })} />)}
          <div className="mt-1 border-t border-rule pt-1"><Picker label="Overall" value={overall} onChange={setOverall} /></div>
          <label className="mt-2 block text-xs">Your recommendation
            <select value={rec} onChange={(e) => setRec(e.target.value as Recommendation | "")} className={field}>
              <option value="">Choose</option>
              {RECOMMENDATIONS.map((r) => <option key={r} value={r}>{RECOMMENDATION_LABEL[r]}</option>)}
            </select>
          </label>
          <label className="mt-2 block text-xs">Note for the hiring team (optional)<textarea rows={3} maxLength={SCORE_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className={field} /></label>
          <p className="mt-1 text-[11px] text-slate">Only your hiring team sees scores. The applicant never does.</p>
          <button disabled={busy || overall == null || !rec} className="mt-2 rounded-full bg-crimson px-4 py-1.5 font-ui text-xs font-semibold text-paper disabled:opacity-50">{mine ? "Save my scores" : "Add my scores"}</button>
        </form>
      )}
    </div>
  );
}
