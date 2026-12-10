"use client";

import { longDate, type OfferDocument } from "@/lib/job-offers";

// An offer letter or contract as the applicant receives it (lib/job-offers.ts offerDocument), with Print / save as PDF.
export function OfferLetter({ doc, orgName, accepted }: { doc: OfferDocument; orgName: string; accepted?: { name: string; at: string } }) {
  return (
    <div className="offer-letter rounded border border-rule bg-card p-4 text-sm text-ink">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display text-lg">{doc.title}</p>
        <p className="text-xs text-slate">{orgName} · {longDate(doc.date)}</p>
      </div>
      {doc.sections.map((s, i) => (
        <div key={i} className="mt-3">
          {s.heading && <p className="eyebrow">{s.heading}</p>}
          {s.lines.map((l, j) => <p key={j} className="mt-1 whitespace-pre-wrap">{l}</p>)}
        </div>
      ))}
      {accepted && <p className="mt-4 border-t border-rule pt-2 text-xs">Accepted on #NotesApp by <strong>{accepted.name}</strong> on {new Date(accepted.at).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "long", timeStyle: "short" })} (Lagos time).</p>}
      <button type="button" onClick={() => window.print()} className="mt-3 rounded-full border border-rule px-3 py-1 text-xs font-semibold print:hidden">Print or save as PDF</button>
    </div>
  );
}
