import Link from "@/components/IntentLink";
import { closeDay } from "@/lib/jobs";
import type { NoticeCard } from "@/lib/shared-jobs";

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// One public notice we share, for all its jobs: on Explore → Jobs while it's open, in Past jobs after it closes.
export default function NoticeCardView({ notice: n, past }: { notice: NoticeCard; past?: boolean }) {
  const jobs = `${n.total} ${past ? "past job" : "job"}${n.total === 1 ? "" : "s"}`;
  return (
    <div className={`card p-5 ${past ? "" : "!border-crimson/50"}`}>
      <p className="flex flex-wrap items-center justify-between gap-2 font-ui text-xs font-semibold uppercase tracking-wide text-crimson">{n.kind}
        {past && <span className="rounded-full bg-rule/60 px-2.5 py-0.5 normal-case tracking-normal text-slate">Closed {closeDay(n.closesAt, "short")}</span>}
      </p>
      <p className="mt-1 font-display text-xl text-ink">{n.employer}</p>
      <p className="mt-1 text-sm text-slate">{n.total} jobs · {and(n.places)}{past ? "" : ` · Full-time · closes ${closeDay(n.closesAt)}`}</p>
      {!past && (
        <>
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Kinds of job">{n.counts.map((c) => <li key={c.cadre} className="rounded-full bg-crimson/10 px-2.5 py-1 font-ui text-xs font-semibold text-crimson">{c.cadre} {c.n}</li>)}</ul>
          <p className="mt-3 text-sm text-ink">A public notice shared by #NotesApp. You apply on the employer&apos;s own portal.</p>
        </>
      )}
      <Link href={`/jobs/at/${n.slug}`} className={`mt-4 inline-block rounded-full px-5 py-2 font-ui text-sm font-semibold ${past ? "border border-rule text-ink hover:border-crimson" : "bg-crimson text-paper"}`}>See {n.total > 1 ? "all " : ""}{jobs}</Link>
    </div>
  );
}
