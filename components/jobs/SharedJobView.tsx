import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import { ReportJob } from "@/components/jobs/JobApply";
import { JOB_TYPE_LABEL, closeDay, closeTime, placeText, type Job } from "@/lib/jobs";

// One job of a public notice we share (lib/shared-jobs.ts): what the employer's portal says, who is sharing it, and Apply, which opens this
// job on the employer's own portal. After the closing time the same page stays as a past job, without Apply.
export default function SharedJobView({ job: j, open }: { job: Job; open: boolean }) {
  const s = j.shared!;
  const h2 = "mt-8 font-display text-2xl text-ink", ul = "mt-3 list-disc space-y-1 pl-5 text-ink";
  return (
    <>
      <PageHero eyebrow={`NotesJob / ${s.short}`} title={<>{j.title}</>} compact>
        <p>{j.orgName}</p>
      </PageHero>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1.4fr,1fr] lg:gap-10 lg:py-12">
        <aside id="apply" className="card h-fit scroll-mt-20 p-6 lg:order-last">
          {open ? (
            <>
              <h2 className="font-display text-2xl text-ink">Apply</h2>
              <p className="mt-2 text-sm text-ink">Applications close {closeDay(j.closesAt)}, {closeTime(j.closesAt)}.</p>
              <a href={j.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="btn-primary mt-4 block !px-6 !py-2.5 text-center">Apply on {s.short}&apos;s portal</a>
              <p className="mt-3 text-xs text-slate">You&apos;re leaving NotesApp. {s.short} asks you to make an account there. Never pay to apply.</p>
            </>
          ) : (
            <>
              <h2 className="font-display text-2xl text-ink">This job closed on {closeDay(j.closesAt)}</h2>
              <p className="mt-2 text-sm text-ink">It&apos;s kept here as a past job.</p>
              <Link href="/explore?tab=jobs" className="mt-4 inline-block rounded-full bg-crimson px-5 py-2 font-ui text-sm font-semibold text-paper">See open jobs</Link>
            </>
          )}
        </aside>
        <article>
          <p className="text-sm text-ink"><span className="font-semibold">{j.orgName}</span> · {placeText(j)} · {JOB_TYPE_LABEL[j.type]} · {s.grade}</p>
          {j.responsibilities.length > 0 && (<><h2 className={h2}>What you&apos;ll do</h2><ul className={ul}>{j.responsibilities.map((x) => <li key={x}>{x}</li>)}</ul></>)}
          <h2 className={h2}>What they{open ? "'re" : " were"} looking for</h2>
          <ul className={ul}>{j.requirements.map((x) => <li key={x}>{x}</li>)}</ul>
          <h2 className={h2}>About this job</h2>
          <ul className={ul}>
            {s.faculty && <li>{s.faculty}</li>}
            {s.dept && <li>{s.dept}</li>}
            <li>{s.campus} campus, 1 position</li>
            <li>{s.cadre} job on salary grade {s.grade}</li>
            <li>{s.short}&apos;s reference: {s.ref}</li>
          </ul>
          <p className="mt-8 rounded-2xl bg-crimson/10 p-4 text-sm text-ink"><strong>Shared by #NotesApp.</strong> This {open ? "is" : "was"} a public notice from {s.short}&apos;s careers portal, checked on {closeDay(`${s.checkedOn}T12:00:00.000Z`)}. {s.short} didn&apos;t post it here and doesn&apos;t see your NotesApp account.{open ? ` Its portal has the full rules for this job. Never pay to apply for a job.` : ""}</p>
          <p className="mt-4 text-sm"><Link href={`/jobs/at/${s.slug}`} className="font-semibold text-crimson underline">All {s.short} jobs</Link></p>
          <div className="mt-3"><ReportJob jobId={j.id} /></div>
        </article>
      </div>
    </>
  );
}
