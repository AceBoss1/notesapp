import Link from "@/components/IntentLink";
import Image from "next/image";
import type { Metadata } from "next";
import { ChallengeHeroStatus, ChallengeClosing } from "@/components/challenge/ChallengeStatus";
import { DEFAULT_CHALLENGE, naira, type ChallengeSettings } from "@/lib/challenge";
import { getAdminDb } from "@/lib/firebase-admin";
import { challengeSettings } from "@/lib/challenge-server";

// /challenge, redesigned from the owner's Moda canvas "Challenge page redesign" (desktop and mobile, 21 Dec 2026): a dark hero with the
// banner and three headline figures, four step cards, the prize split as a bar and three cards, the numbered ground rules, and a dark
// closing band with Nana. Every bar and amount is read from Admin → Growth → Challenge (lib/challenge.ts), never typed here, so the
// page follows the settings; with no database (a build without credentials) it shows the defaults.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "#1MillionNairaNotesAppChallenge",
  description:
    "The #1MillionNairaNotesAppChallenge for influencers: bring your audience to #NotesApp, go live, and open a giveaway for you and for the followers who show up.",
};

async function settings(): Promise<ChallengeSettings> {
  try {
    return await challengeSettings(getAdminDb());
  } catch {
    return DEFAULT_CHALLENGE;
  }
}

const n = (x: number) => x.toLocaleString("en-NG");
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

export default async function ChallengePage() {
  const s = await settings();
  const prizeKobo = s.creditKobo + s.cashKobo + s.followersPoolKobo;
  const prize = naira(prizeKobo);
  const cashNet = naira(Math.round(s.cashKobo * (1 - s.vatPct / 100)));
  const watch = plural(s.watchMinutes, "minute");
  const badge = plural(s.badgeMonths, "month");

  const steps = [
    {
      title: "Reach the bar",
      body: `${n(s.viewsBar)} views and ${n(s.followersBar)} followers, and the ${n(s.followersBar)} must be new: people who joined #NotesApp through you after you enrolled, not members who were already here. Hit both and your lives start to count.`,
    },
    {
      title: "Go live",
      body: "Start a live on #NotesApp for your audience, from anywhere a live can start: your profile, ClockIt-Na, NotesCube, Notes Live or a community room. Only registered #NotesApp members count towards your live audience.",
    },
    {
      title: `Reach ${n(s.liveBar)} in one live`,
      body: `${n(s.liveBar)} registered members watching in a single live, each for at least ${watch}. It has to happen in one live: viewers from separate lives are not added together.`,
    },
    {
      title: "The giveaway opens",
      body: `Once a live you started reaches ${n(s.liveBar)} counted viewers, the giveaway opens for that live automatically. It is split three ways below.`,
    },
  ];

  // The split, in the order of the bar: the followers' share, the influencer's credit, the influencer's cash.
  const pct = (kobo: number) => (prizeKobo > 0 ? (kobo / prizeKobo) * 100 : 0);
  const split = [
    { label: "Your followers", kobo: s.followersPoolKobo, cls: "bg-crimson-bright/35 text-crimson-deep" },
    { label: "You", kobo: s.creditKobo, cls: "bg-crimson-bright text-white" },
    { label: "You, in cash", kobo: s.cashKobo, cls: "bg-crimson-deep text-white" },
  ].filter((x) => x.kobo > 0);

  const rules = [
    "Every view, follower and live viewer is counted and checked. Fake accounts, bots and self-viewing don't count, and an account that tries them is disqualified.",
    "Enrolled influencers get a private challenge dashboard showing their qualified followers, views and live audience against each bar, and the status of any prize.",
    `Each influencer can win once, and the first ${n(s.monthlySlots)} influencers to qualify each month are paid.`,
    `A viewer counts after ${watch} of watching. Your follower picks come from a list of the viewers who were most active in the last ${plural(s.pickWindowMinutes, "minute")} of your live, ranked by shares, then likes, then comments. You can't pick yourself, your own other accounts, or accounts linked to you.`,
    `Before the ${naira(s.cashKobo)} cash payout we confirm your identity (NIN and a face match, through Dojah) and handle any tax that applies.`,
    `The influencer also gets ${badge} of the identity-checked gold ✔ badge, free. Every prize has a ${n(s.claimDays)}-day claim window, and an unclaimed prize expires.`,
    "Bonus Credits can't be transferred or cashed out.",
    "Before any prize is granted or paid, we check again that the account is in good standing: not suspended, posting not paused or closed, no content strike still counting and no open report. A prize waits until that's cleared, within its claim window.",
    "A winning live is looked at by a person when our automatic checks find something or can't run, and its prizes wait until then. We may hold any prize while we look into suspected fraud.",
    "To spot fake and linked accounts, we keep a scrambled code for each browser you sign in from and a scrambled note of the network you signed up from.",
    "NotesApp staff, contractors and the people who live with them can't win a prize or be picked as a follower winner.",
    "If you think a count, a decision or a prize is wrong, email us at the address on our Contact page within 14 days of it, with your username and what you think is wrong. We'll look at it again and reply within 14 days.",
    "We may pause or end the challenge. If we do, we'll say so on this page first, and any win already confirmed is still granted and paid under these rules.",
    // Gifts toward the win (Adams, 27 Dec 2026): shown only once an admin switches it on in Admin → Growth → Challenge.
    ...(s.giftsCount ? [`Gifts count too: someone who gifts you ${naira(s.giftViewerKobo)} or more during a live counts as one viewer of that live, at most ${n(s.giftViewersMax)} in one live. Each person counts once, whether they watch, gift or both, and gifts from your own or linked accounts, or from accounts under ${plural(s.accountAgeDays, "day")} old, don't count. Watching is always free.`] : []),
  ];

  return (
    <>
      {/* Hero */}
      <section className="bg-[linear-gradient(135deg,#1a1210_0%,#2a0a14_60%,#4e0119_100%)] text-[#fbf6f2]">
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-12 sm:px-6 lg:px-8 lg:pt-20">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-[#e8859f]">For influencers</p>
              <h1 className="mt-4 break-words font-display text-[40px] font-medium leading-[1.1] sm:text-5xl lg:text-[58px]">
                #1MillionNaira<br />NotesAppChallenge
              </h1>
              <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-[#dbd0ca] sm:text-[19px]">
                Bring your audience to #NotesApp, go live, and open a {prize} giveaway, for you and for the followers who show up.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
                <Link href="/signup" className="rounded-full bg-crimson-bright px-7 py-4 font-ui text-base font-semibold text-white hover:opacity-90">
                  Create your #NotesApp account
                </Link>
                <a href="#how" className="font-ui text-base font-semibold text-[#fbf6f2] hover:underline">How it works ↓</a>
              </div>
            </div>
            <Image
              src="/images/challenge/challenge-banner.webp"
              alt="#1MillionNairaNotesAppChallenge for influencers."
              width={2000}
              height={1125}
              priority
              sizes="(min-width: 1024px) 540px, 100vw"
              className="aspect-video h-auto w-full rounded-[20px] object-cover lg:ml-auto lg:max-w-[540px]"
            />
          </div>

          <dl className="mt-14 grid gap-6 border-t border-white/10 pt-8 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[#5a2a36]">
            <div className="sm:pr-8">
              <dt className="font-display text-[30px] font-medium text-white sm:text-[34px]">Up to {naira(prizeKobo * s.monthlySlots)}</dt>
              <dd className="mt-1 text-[15px] text-[#a99f9a]">a month</dd>
            </div>
            <div className="sm:px-8">
              <dt className="font-display text-[30px] font-medium text-white sm:text-[34px]">{prize} each</dt>
              <dd className="mt-1 text-[15px] text-[#a99f9a]">for the first {n(s.monthlySlots)} influencers who qualify</dd>
            </div>
            <ChallengeHeroStatus />
          </dl>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6 lg:px-8 lg:py-24" aria-labelledby="how-title">
        <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-crimson-bright">Four steps</p>
        <h2 id="how-title" className="mt-3 font-display text-4xl font-medium leading-tight text-ink sm:text-[52px]">How it works</h2>
        <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, i) => {
            const last = i === steps.length - 1;
            return (
              <li key={step.title} className={`rounded-[20px] p-6 ${last ? "bg-crimson-bright text-white" : "border border-rule bg-card"}`}>
                <span className={`block font-display text-[58px] font-medium leading-none ${last ? "text-white" : "text-crimson-bright"}`}>{i + 1}</span>
                <h3 className={`mt-6 font-display text-2xl font-semibold ${last ? "text-white" : "text-ink"}`}>{step.title}</h3>
                <p className={`mt-3 text-base leading-relaxed ${last ? "text-[#fbe4ea]" : "text-slate"}`}>{step.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      {/* The prize */}
      <section className="bg-field" aria-labelledby="prize-title">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <h2 id="prize-title" className="font-display text-4xl font-medium leading-tight text-ink sm:text-[52px]">What each {prize} is made of</h2>
          <p className="mt-4 text-lg leading-relaxed text-slate">
            Up to {naira(prizeKobo * s.monthlySlots)} a month: {prize} each for the first {n(s.monthlySlots)} influencers who qualify.
          </p>

          <div className="mt-8 flex gap-1.5" aria-hidden>
            {split.map((x) => (
              <div key={x.label} style={{ width: `${pct(x.kobo)}%` }} className={`flex h-10 min-w-0 items-center justify-center rounded-lg px-2 font-ui text-[11px] font-bold sm:text-[13px] ${x.cls}`}>
                <span className="truncate"><span className="hidden sm:inline">{x.label} · </span>{naira(x.kobo)}</span>
              </div>
            ))}
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-[468fr_708fr]">
            <div className="flex min-h-[320px] flex-col justify-end rounded-3xl bg-crimson-deep p-8 text-white lg:min-h-[560px] lg:p-10">
              <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-[#e8859f]">You, in cash</p>
              <p className="mt-3 font-display text-6xl font-medium sm:text-[83px] sm:leading-none">{naira(s.cashKobo)}</p>
              <p className="mt-5 text-lg leading-relaxed text-[#dbd0ca]">
                Paid to your bank account, less {s.vatPct}% VAT ({cashNet} reaches you).
              </p>
            </div>
            <div className="grid gap-6">
              <div className="flex flex-col gap-4 rounded-3xl border border-rule bg-card p-8 sm:flex-row sm:items-center sm:gap-8">
                <div className="sm:w-56 sm:shrink-0">
                  <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-crimson-bright">You</p>
                  <p className="mt-1 font-display text-5xl font-medium text-ink">{naira(s.creditKobo)}</p>
                </div>
                <p className="text-base leading-relaxed text-slate">In NotesApp Credit, to spend on anything on the platform: shops, services, calls, boosts and more.</p>
              </div>
              <div className="rounded-3xl border border-rule bg-card p-8">
                <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-crimson-bright">Your followers</p>
                <p className="mt-1 font-display text-5xl font-medium text-ink">{naira(s.followersPoolKobo)}</p>
                <p className="mt-4 text-[15px] leading-relaxed text-slate">
                  In Bonus Credits, between {naira(s.followerMinKobo)} and {naira(s.followerMaxKobo)} each, for followers who watched your live for at least {watch}, chosen by you from a list of the most active. Any follower can be picked, as long as they aren&apos;t a bot and didn&apos;t get on the list by fraud. Each follower also gets {badge} of the personal maroon ✔, and both arrive automatically once they are identity-checked (NIN and face match, through Dojah). They can upgrade to the gold ✔ with their Bonus Credits. Bonus Credits can be spent on boosts, badges, advert banner payments and games.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ground rules */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24" aria-labelledby="rules-title">
        <div className="grid gap-8 lg:grid-cols-[340px_1fr] lg:gap-14">
          <div>
            <p className="font-ui text-[13px] font-bold uppercase tracking-eyebrow text-crimson-bright">Fair play</p>
            <h2 id="rules-title" className="mt-3 font-display text-4xl font-medium leading-tight text-ink sm:text-[52px]">The ground rules</h2>
            {/* Desktop only (owner, 21 Dec 2026): the challenge artwork from /brand fills the column under the heading. */}
            <Image
              src="/images/brand/challenge-graphic.webp"
              alt="#1MillionNairaNotesAppChallenge: a creator going live on a phone"
              width={1536}
              height={1024}
              sizes="340px"
              className="mt-10 hidden h-auto w-full rounded-[20px] border border-rule lg:block"
            />
          </div>
          <ol className="divide-y divide-rule">
            {rules.map((r, i) => (
              <li key={i} className="flex gap-5 py-5 first:pt-0 sm:gap-6">
                <span className="w-8 shrink-0 font-display text-[28px] font-medium leading-none text-crimson-bright sm:w-12">{i + 1}</span>
                <p className="text-[17px] leading-relaxed text-ink">{r}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ChallengeClosing />
    </>
  );
}
