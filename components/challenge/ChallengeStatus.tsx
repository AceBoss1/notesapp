"use client";

import Link from "@/components/IntentLink";
import { useChallengeStatus } from "@/lib/challenge-client";

// /challenge: whether it's on (an admin opens it in Admin → Growth → Challenge), this month's paid places and the winners announced so far.
export default function ChallengeStatus() {
  const s = useChallengeStatus();
  if (!s?.open) {
    return (
      <section className="mt-12 card border-dashed p-7">
        <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">Not live yet</span>
        <p className="mt-3 text-sm text-slate">
          Until the challenge opens, nothing here can be claimed. We&apos;ll confirm the full rules before launch, including how views, followers and live audiences are counted and checked, and amounts and conditions may change before then.
        </p>
        <p className="mt-3 text-sm text-slate">
          Want to be first to know? <Link href="/signup" className="text-crimson underline underline-offset-2">Create your #NotesApp account</Link> and keep an eye on the <Link href="/roadmap" className="text-crimson underline underline-offset-2">roadmap</Link> and <Link href="/changelog" className="text-crimson underline underline-offset-2">changelog</Link>.
        </p>
      </section>
    );
  }
  const left = Math.max(0, s.slots - s.taken);
  return (
    <section className="mt-12 card border-crimson p-7" aria-labelledby="enter">
      <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">Now on</span>
      <h2 id="enter" className="mt-2 font-display text-2xl text-ink">Enter the challenge</h2>
      <p className="mt-2 text-sm text-slate">
        Enrol to get your private challenge dashboard. It counts your views and the new followers who join through your link, and once you pass both bars every live you start counts, wherever you start it: your profile, ClockIt-Na, NotesCube, Notes Live or a community room.
      </p>
      <p className="mt-2 text-sm font-semibold text-ink">{left > 0 ? `${left} of ${s.slots} paid places left this month.` : `This month's ${s.slots} paid places are taken. A live that reaches the bar now is recorded, and you can try again next month.`}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Link href="/profile/challenge" className="rounded-full bg-crimson px-6 py-3 font-ui text-sm font-bold text-white hover:opacity-90">Enrol and see my progress</Link>
        <Link href="/signup" className="rounded-full border border-rule px-6 py-3 font-ui text-sm font-bold text-ink hover:bg-field">Create an account</Link>
      </div>
      {s.winners.length > 0 && (
        <div className="mt-6">
          <h3 className="font-ui text-sm font-bold text-ink">Winners</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {s.winners.map((w) => <li key={w.username + w.at}><Link href={`/u/${w.username}`} className="rounded-full bg-field px-3 py-1 text-sm text-ink">@{w.username}</Link></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
