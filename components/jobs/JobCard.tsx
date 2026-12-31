import Link from "@/components/IntentLink";
import { JOB_TYPE_LABEL, WORK_MODE_LABEL, closeDay, payText, whereText, type Job, type WorkMode } from "@/lib/jobs";

// Remote, Hybrid or On-site at a glance (owner, 31 Dec 2026).
export const MODE_TAG: Record<WorkMode, string> = { remote: "bg-[#e9f0fb] text-[#1f4f9a]", hybrid: "bg-[#fff3df] text-[#8a5a00]", onsite: "bg-[#f3e8f0] text-[#7a1f5c]" };
export const ModeTag = ({ mode }: { mode: WorkMode }) => <span className={`ml-2 inline-block rounded-full px-2 py-0.5 align-middle font-ui text-[11px] font-bold ${MODE_TAG[mode]}`} data-mode-tag>{WORK_MODE_LABEL[mode]}</span>;

// One job in a list (Explore → Jobs, a firm's list): title, firm, where, type and pay, and why it fits when we know. past: when it closed, for Past jobs.
export default function JobCard({ job, reasons, past }: { job: Job; reasons?: string[]; past?: boolean }) {
  const pay = payText(job);
  return (
    <Link href={`/jobs/${job.id}`} className="card block p-5 hover:border-crimson">
      <p className="flex flex-wrap items-center justify-between gap-2 font-ui text-xs font-semibold uppercase tracking-wide text-crimson">{job.orgName}
        {past && <span className="rounded-full bg-rule/60 px-2.5 py-0.5 normal-case tracking-normal text-slate">Closed {closeDay(job.closesAt, "short")}</span>}
      </p>
      <p className="mt-1 font-display text-xl text-ink">{job.title}<ModeTag mode={job.mode} /></p>
      <p className="mt-1 text-sm text-slate">{whereText(job)} · {JOB_TYPE_LABEL[job.type]}{pay ? ` · ${pay}` : ""}</p>
      <p className="mt-2 line-clamp-2 text-sm text-ink">{job.summary}</p>
      {reasons && reasons.length > 0 && <p className="mt-2 text-xs text-green-800">Fits you: {reasons.join(" · ")}</p>}
    </Link>
  );
}
