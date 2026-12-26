"use client";

import Link from "@/components/IntentLink";
import HiringBoard from "@/components/admin/HiringBoard";
import NanaPanel from "@/components/NanaPanel";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Nana-HR and hiring (the Nana-HR spec): every staff member asks Nana-HR about the handbook, their SOPs and briefs and their own hours,
// leave and pay; whoever reviews hiring (lib/admin-access.ts canReviewHiring: super admins, the Chief of Staff and People & HR) also
// runs hiring here (components/admin/HiringBoard.tsx, the same board as on Your jobs on NotesJob): roles (a super admin opens them on
// Careers, NotesJob or both), applications with Nana-HR's screening summaries, onboarding drafts (offer, option grant, announcement) and the questions Nana-HR couldn't answer.
export default function NanaHrPage() {
  const { user, loading } = useAdminAuth();
  if (loading || !user) return <p className="p-8 text-slate">Loading…</p>;
  return (
    <section className="mx-auto max-w-5xl px-4 py-10">
      <p className="eyebrow"><Link href="/admin/team" className="underline">Team hub</Link></p>
      <h1 className="mt-2 font-display text-4xl text-ink">Nana-HR</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate">Ask about the Employee Handbook, your SOP manual and brief, and your own hours, leave and pay. Nana-HR answers only from those, says where the answer came from, and tells you who to ask when she can&apos;t: your team lead, then the C-suite, then the founder. She can&apos;t change anything and never sees anyone else&apos;s records.</p>

      <div className="mt-6 overflow-hidden rounded-xl border border-rule">
        <NanaPanel context="hr" className="h-[520px]" autoFocus={false} />
      </div>

      <HiringBoard user={user} place="hub" />
    </section>
  );
}
