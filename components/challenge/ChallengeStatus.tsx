"use client";

import Link from "@/components/IntentLink";
import Image from "next/image";
import { useChallengeStatus } from "@/lib/challenge-client";

// /challenge: the parts of the page that follow whether the challenge is on (an admin opens it in Admin → Growth → Challenge).
// ChallengeHeroStatus is the third figure in the hero; ChallengeClosing is the dark band at the foot of the page, which
// carries this month's paid places and the winners announced so far once it's open.

export function ChallengeHeroStatus() {
  const s = useChallengeStatus();
  const open = !!s?.open;
  const left = s ? Math.max(0, s.slots - s.taken) : 0;
  return (
    <div className="sm:pl-8">
      <dt className="font-display text-[30px] font-medium text-white sm:text-[34px]">{open ? "Open now" : "Not live yet"}</dt>
      <dd className="mt-1 text-[15px] text-[#a99f9a]">
        {open ? (left > 0 ? `${left} of ${s!.slots} paid places left this month` : `This month's ${s!.slots} paid places are taken`) : "We'll confirm the full rules before launch"}
      </dd>
    </div>
  );
}

export function ChallengeClosing() {
  const s = useChallengeStatus();
  const open = !!s?.open;
  const left = s ? Math.max(0, s.slots - s.taken) : 0;
  return (
    <section className="bg-[#1a1210] text-[#fbf6f2]" aria-labelledby="closing-title">
      <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_320px] lg:px-8 lg:py-20">
        <div>
          <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-[#e8859f]">{open ? "Now on" : "Not live yet"}</p>
          <h2 id="closing-title" className="mt-3 font-display text-4xl font-medium leading-tight sm:text-[46px]">
            {open ? "Enter the challenge" : "Want to be first to know?"}
          </h2>
          {open ? (
            <>
              <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-[#a99f9a]">
                Enrol to get your private challenge dashboard. It counts your views and the new followers who join through your link, and once you pass both bars every live you start counts, wherever you start it: your profile, ClockIt-Na, NotesCube, Notes Live or a community room.
              </p>
              <p className="mt-4 font-ui text-base font-semibold text-white">
                {left > 0 ? `${left} of ${s!.slots} paid places left this month.` : `This month's ${s!.slots} paid places are taken. A live that reaches the bar now is recorded, and you can try again next month.`}
              </p>
            </>
          ) : (
            <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-[#a99f9a]">
              Until the challenge opens, nothing here can be claimed. We&apos;ll confirm the full rules before launch, including how views, followers and live audiences are counted and checked, and amounts and conditions may change before then.
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
            {open ? (
              <>
                <Link href="/profile/challenge" className="rounded-full bg-crimson-bright px-7 py-4 font-ui text-base font-semibold text-white hover:opacity-90">Enrol and see my progress</Link>
                <Link href="/signup" className="font-ui text-base font-semibold text-[#fbf6f2] hover:underline">Create an account →</Link>
              </>
            ) : (
              <>
                <Link href="/signup" className="rounded-full bg-crimson-bright px-7 py-4 font-ui text-base font-semibold text-white hover:opacity-90">Create your #NotesApp account</Link>
                <Link href="/roadmap" className="font-ui text-base font-semibold text-[#fbf6f2] hover:underline">Roadmap →</Link>
                <Link href="/changelog" className="font-ui text-base font-semibold text-[#fbf6f2] hover:underline">Changelog →</Link>
              </>
            )}
          </div>
          {open && s!.winners.length > 0 && (
            <div className="mt-8">
              <h3 className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-[#e8859f]">Winners</h3>
              <ul className="mt-3 flex flex-wrap gap-2">
                {s!.winners.map((w) => (
                  <li key={w.username + w.at}>
                    <Link href={`/u/${w.username}`} className="rounded-full bg-white/10 px-3 py-1 text-sm text-white hover:bg-white/20">@{w.username}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <Image src="/images/nana/nana.webp" alt="" aria-hidden width={320} height={320} className="mx-auto h-56 w-56 object-contain drop-shadow-2xl sm:h-72 sm:w-72 lg:h-80 lg:w-80" />
      </div>
    </section>
  );
}
