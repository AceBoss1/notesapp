import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import PageHero from "@/components/PageHero";
import { JobApplyForm, ReportJob } from "@/components/jobs/JobApply";
import { getAdminDb } from "@/lib/firebase-admin";
import RoleView from "@/components/careers/RoleView";
import { openRole, rolesIn } from "@/lib/careers-server";
import { fullTitle, rolePath, showsOn } from "@/lib/careers";
import { getJob } from "@/lib/jobs-server";
import { JOBS_BRAND, JOB_TYPE_LABEL, closeDay, consentText, payText, placeText } from "@/lib/jobs";
import SharedJobView from "@/components/jobs/SharedJobView";
import { INDUSTRY_LABEL, isIndustry } from "@/lib/profile-work";

export const revalidate = 300; // 5 minutes (was a minute): what it lists changes often, so it stays fairly fresh (owner, 14 Dec 2026: fewer requests)

const live = (status: string, closesAt: string) => status === "open" && closesAt > new Date().toISOString();

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const j = await getJob(getAdminDb(), params.id).catch(() => null);
  if (!j) {
    const r = await openRole(getAdminDb(), params.id).catch(() => null); // on both pages, Careers is the one search engines keep
    if (r) return { title: `${fullTitle(r)} at #NotesApp · ${JOBS_BRAND}`, description: r.summary, alternates: { canonical: rolePath(r) } };
  }
  return j && j.status !== "removed" ? { title: `${j.title} at ${j.orgName} · ${JOBS_BRAND}`, description: j.summary } : { title: JOBS_BRAND };
}

// A job on Notes Jobs: what it is, where and what it pays, the requirements, and applying with a NotesApp account.
// #NotesApp's own roles that show on NotesJob open here too (lib/careers.ts ShowOn); one that shows only on Careers opens there.
export default async function JobPage({ params }: { params: { id: string } }) {
  const j = await getJob(getAdminDb(), params.id).catch(() => null);
  if (!j) {
    const r = await openRole(getAdminDb(), params.id).catch(() => null);
    if (!r) notFound();
    if (!showsOn(r, "jobs")) redirect(rolePath(r));
    return <RoleView role={r} page="jobs" roles={await rolesIn(getAdminDb(), r, "jobs").catch(() => [])} />;
  }
  if (j.status === "removed") notFound();
  if (j.shared) return <SharedJobView job={j} open={live(j.status, j.closesAt)} />; // a public notice we share (lib/shared-jobs.ts)
  const open = live(j.status, j.closesAt);
  const pay = payText(j);
  return (
    <>
      <PageHero eyebrow={`${JOBS_BRAND} / ${j.orgName}`} title={<>{j.title}</>} compact>
        <p>{j.summary}</p>
      </PageHero>
      <div className="mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr,1fr]">
        <article>
          <p className="text-sm text-ink">
            <Link href={`/u/${j.orgUsername}`} className="font-semibold text-crimson">{j.orgName}</Link> · {placeText(j)} · {JOB_TYPE_LABEL[j.type]}
            {pay ? ` · ${pay}` : ""}{isIndustry(j.industry) ? ` · ${INDUSTRY_LABEL[j.industry]}` : ""}
          </p>
          <p className="mt-1 text-xs text-slate">{open ? `Applications close ${closeDay(j.closesAt)}` : `This job closed on ${closeDay(j.closesAt)}. It's kept here as a past job.`}</p>
          {j.about && <p className="mt-6 whitespace-pre-wrap text-ink">{j.about}</p>}
          {j.responsibilities.length > 0 && (<><h2 className="mt-8 font-display text-2xl text-ink">What you&apos;ll do</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{j.responsibilities.map((x) => <li key={x}>{x}</li>)}</ul></>)}
          <h2 className="mt-8 font-display text-2xl text-ink">What they&apos;re looking for</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{j.requirements.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="mt-8 text-sm text-slate">Posted by a CAC-verified organisation. Never pay to apply for a job: report any job that asks you for money. <Link href="/explore?tab=jobs" className="text-crimson underline">All jobs</Link></p>
          <div className="mt-3"><ReportJob jobId={j.id} /></div>
        </article>
        <aside id="apply" className="card h-fit scroll-mt-20 p-6">
          <h2 className="font-display text-2xl text-ink">Apply</h2>
          {open && j.applyWithNotesApp === false && j.applyUrl ? (
            <div className="mt-3 text-sm text-ink">
              <p>{j.orgName} takes applications for this job on its own site.</p>
              <a href={j.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="btn-primary mt-4 inline-block !px-6 !py-2">Apply on {j.orgName}&apos;s site</a>
              <p className="mt-3 text-xs text-slate">You&apos;re leaving NotesApp. Never pay to apply.</p>
            </div>
          ) : open ? <JobApplyForm jobId={j.id} jobTitle={j.title} org={j.orgName} consent={consentText(j.orgName)} /> : <p className="mt-3 text-sm text-slate">This job has closed. <Link href="/explore?tab=jobs" className="text-crimson underline">See open jobs</Link> or <Link href="/jobs/past" className="text-crimson underline">past jobs</Link></p>}
        </aside>
      </div>
    </>
  );
}
