import type { Metadata } from "next";
import Link from "@/components/IntentLink";
import SignedIn from "@/components/studio/CrewTeamPage";

export const metadata: Metadata = { title: "Your show's team", robots: { index: false } };
// /studio/team: the host's reporters, producers, private links and NotesChat groups, for every show they run (components/studio/CrewManager.tsx).
export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">Media Studio Pro</p>
      <h1 className="mt-2 font-display text-4xl leading-tight text-ink">Your show&apos;s team</h1>
      <p className="mt-2 text-slate">The people you can call up on any of your shows. During a live they&apos;re under <b>Callers</b> in the studio. <Link href="/lives/start" className="font-semibold text-crimson underline">Go live</Link></p>
      <div className="mt-6"><SignedIn /></div>
    </div>
  );
}
