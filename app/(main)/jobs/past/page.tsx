import type { Metadata } from "next";
import JobCard from "@/components/jobs/JobCard";
import JobsSubTabs from "@/components/jobs/JobsSubTabs";
import NoticeCardView from "@/components/jobs/NoticeCardView";
import { getAdminDb } from "@/lib/firebase-admin";
import { pastJobs, sharedNotices } from "@/lib/jobs-server";
import type { Job } from "@/lib/jobs";
import type { NoticeCard } from "@/lib/shared-jobs";

export const revalidate = 300;
export const metadata: Metadata = { title: "Past jobs · NotesJob", description: "Jobs on NotesJob that have closed, the latest first: who hired, and for what." };

// Jobs → Past jobs (the owner, 30 Dec 2026: "the job archives as past jobs after the due date"). A job comes here by itself when it closes.
export default async function PastJobsPage() {
  const load = async () => { const db = getAdminDb(); return Promise.all([pastJobs(db), sharedNotices(db, "past")]); };
  const [jobs, notices] = await load().catch((e): [Job[], NoticeCard[]] => { console.error("past jobs", e); return [[], []]; });
  const items = [...jobs.map((j) => ({ at: j.closesAt, id: j.id, el: <JobCard key={j.id} job={j} past /> })), ...notices.map((n) => ({ at: n.closesAt, id: n.slug, el: <NoticeCardView key={n.slug} notice={n} past /> }))]
    .sort((a, b) => (a.at < b.at ? 1 : -1));
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <JobsSubTabs active="past" />
      <h1 className="mt-6 font-display text-3xl text-ink">Past jobs</h1>
      <p className="mt-1 text-sm text-slate">These have closed. They stay here so you can see who hires, and for what.</p>
      {items.length === 0 ? <p className="mt-6 text-sm text-ink">No jobs have closed yet.</p> : <div className="mt-5 grid items-start gap-3 sm:grid-cols-2">{items.map((i) => i.el)}</div>}
    </div>
  );
}
