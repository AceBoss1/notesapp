import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PageHero from "@/components/PageHero";
import SharedJobsList from "@/components/jobs/SharedJobsList";
import { getAdminDb } from "@/lib/firebase-admin";
import { closeDay, closeTime } from "@/lib/jobs";
import { removedShared } from "@/lib/jobs-server";
import { jobsOfNotice, noticeBySlug, noticeOpen, sharedRow } from "@/lib/shared-jobs";

export const revalidate = 300; // so a notice turns into past jobs within five minutes of closing

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const n = noticeBySlug(params.slug);
  if (!n) return { title: "NotesJob" };
  const open = noticeOpen(n), total = jobsOfNotice(n).length;
  return { title: `${total} ${open ? "jobs" : "past jobs"} at ${n.short} · NotesJob`, description: open ? `${n.employer} is hiring for ${total} jobs. Search them here, and apply on its own portal by ${closeDay(n.closesAt)}. A public notice shared by #NotesApp.` : `${n.employer}'s recruitment that closed on ${closeDay(n.closesAt)}.` };
}

// Every job of one public notice we share (lib/shared-jobs.ts), open or past.
export default async function NoticePage({ params }: { params: { slug: string } }) {
  const n = noticeBySlug(params.slug);
  if (!n) notFound();
  const open = noticeOpen(n);
  const removed = await removedShared(getAdminDb()).catch(() => new Set<string>());
  const rows = jobsOfNotice(n).filter((j) => !removed.has(j.id)).map(sharedRow);
  return (
    <>
      <PageHero eyebrow={`NotesJob / ${n.short}`} title={<>{rows.length} {open ? "jobs" : "past jobs"} at {n.short}</>} compact>
        <p>{open ? <>{n.employer}. Closes {closeDay(n.closesAt)}, {closeTime(n.closesAt)}.</> : <>{n.employer}. This recruitment closed on {closeDay(n.closesAt)}.</>}</p>
      </PageHero>
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <p className="mb-5 text-sm text-slate">A public notice shared by #NotesApp. {n.short} didn&apos;t post it here.{open ? " Open a job, and Apply takes you to that job on its own portal." : ""} <Link href={open ? "/explore?tab=jobs" : "/jobs/past"} className="text-crimson underline">{open ? "All jobs" : "Past jobs"}</Link></p>
        <SharedJobsList rows={rows} past={!open} />
      </div>
    </>
  );
}
