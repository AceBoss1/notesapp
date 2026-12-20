"use client";

import Link from "@/components/IntentLink";
import ChallengeDashboard from "@/components/challenge/ChallengeDashboard";
import { useMember } from "@/lib/member-client";

// /profile/challenge: the influencer's private #1MillionNairaNotesAppChallenge dashboard (components/challenge/ChallengeDashboard.tsx),
// and where a picked follower checks their identity and sees their prize. Signed in only; the API checks everything again.
export default function ProfileChallengePage() {
  const { user } = useMember();
  return (
    <section className="mx-auto max-w-[900px] px-4 pb-16 pt-8 sm:px-6">
      <h1 className="font-display text-3xl text-ink">#1MillionNairaNotesAppChallenge</h1>
      <p className="mt-1 text-sm text-slate">Your private dashboard. Only you see it. <Link href="/challenge" className="font-semibold text-crimson">How the challenge works</Link></p>
      <div className="mt-6">
        {user === null ? <p className="text-sm text-slate"><Link href="/login?next=/profile/challenge" className="text-crimson underline">Sign in</Link> to see your challenge dashboard.</p>
          : !user ? <p className="text-sm text-slate">Loading…</p>
          : <ChallengeDashboard user={user} />}
      </div>
    </section>
  );
}
