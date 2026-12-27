import type { ReactNode } from "react";
import Image from "next/image";
import Link from "@/components/IntentLink";
import type { MyValentine, PublicValentine } from "@/lib/valentine-server";
import { PRIZES, RUNNING_ORDER, TAG_HINT, VALENTINE_TAGS, dayOf, daysLeft, naira, showTime, timeOf, weekdayOf, type PrizeId, type ValentineTag } from "@/lib/valentine";

// The Valentine challenge's screens as they look (docs/VALENTINE.md), from the samples Adams approved on 27 Dec 2026. No requests here: the
// pages pass in what to show, and Admin → Growth → Valentine challenge previews the same screens before they're switched on.
const HERO = "bg-[#2a0a14] text-[#FBF6F2]";
export const Eyebrow = ({ children, dark }: { children: ReactNode; dark?: boolean }) => <p className={`font-ui text-[11px] font-bold uppercase tracking-[0.1em] ${dark ? "text-[#e8859f]" : "text-crimson-bright"}`}>{children}</p>;
export const Note = ({ children, rose }: { children: ReactNode; rose?: boolean }) => <div className={`rounded-xl2 px-4 py-3 text-sm leading-relaxed ${rose ? "bg-crimson/10 text-ink" : "bg-field text-ink"}`}>{children}</div>;
export const Tag = ({ tag, dark }: { tag: ValentineTag; dark?: boolean }) => <span title={TAG_HINT[tag]} className={`inline-block rounded-full px-3 py-1.5 font-ui text-xs font-bold ${dark ? "bg-[#5a1a2c] text-white" : "bg-crimson/10 text-crimson"}`}>#{tag}</span>;
const Card = ({ title, children }: { title: string; children: ReactNode }) => <div className="card px-4 py-3.5"><h3 className="font-ui text-[15px] font-bold text-ink">{title}</h3><div className="mt-0.5 text-sm text-slate">{children}</div></div>;
const Line = ({ left, right }: { left: ReactNode; right: ReactNode }) => <div className="flex items-baseline justify-between gap-4 border-t border-rule py-2.5 text-[15px] text-ink first:border-t-0"><span>{left}</span><strong className="shrink-0 text-right font-ui text-[15px]">{right}</strong></div>;
export const wide = "btn-primary w-full !bg-crimson-bright !py-3.5 hover:!bg-crimson";
export function Hero({ eyebrow, title, children, art = true }: { eyebrow: string; title: string; children: ReactNode; art?: boolean }) {
  return (
    <header className={`${HERO} px-5 pb-7 pt-6 sm:rounded-xl2 sm:px-10 sm:py-10`}>
      {art && <Image src="/images/seasonal/valentine/notesapp.webp" alt="" width={72} height={72} className="float-right -mt-1 ml-3 h-14 w-auto sm:h-[72px]" unoptimized />}
      <Eyebrow dark>{eyebrow}</Eyebrow>
      <h1 className="mt-1.5 font-display text-[34px] leading-[1.1] sm:text-5xl">{title}</h1>
      <div className="mt-3 max-w-xl text-[15px] leading-relaxed text-[#dbd0ca] sm:text-lg">{children}</div>
    </header>
  );
}
export const Million = ({ title, children }: { title: string; children: ReactNode }) => (
  <Link href="/challenge" className={`${HERO} block rounded-xl2 px-5 py-4`}>
    <Eyebrow dark>Next level</Eyebrow>
    <span className="mt-1 block font-ui text-lg font-bold">{title}</span>
    <span className="mt-0.5 block text-sm text-[#dbd0ca]">{children}</span>
  </Link>
);
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

<<<<<<< HEAD
=======
// ── /valentine, while it only says what's coming ──
// No prizes, dates, points or rules here: those wait for the lawyer and the regulator. Nobody can enter, so the button does nothing.
export function TeaserView() {
  return (
    <div className="mx-auto max-w-5xl sm:px-6 sm:pt-8" data-valentine-teaser>
      <Hero eyebrow="Valentine challenge · Coming soon" title="Love did what?">
        <p>Tell us what love made you do. The best decision of your life, or the worst one.</p>
        <p className="mt-4 flex flex-wrap gap-2">{VALENTINE_TAGS.map((t) => <Tag key={t} tag={t} dark />)}</p>
        <button type="button" disabled className="mt-5 w-full cursor-not-allowed rounded-full bg-white/10 px-10 py-3.5 font-ui text-[15px] font-bold text-white/70 sm:w-auto">Entries aren&apos;t open yet</button>
        <p className="mt-3 text-sm">Nobody can enter yet. How it works will be on this page before entries open.</p>
      </Hero>
      <div className="grid gap-9 px-5 pb-16 pt-7 sm:px-0 lg:grid-cols-[1.2fr_1fr]">
        <section aria-labelledby="stories">
          <h2 id="stories" className="font-display text-2xl text-ink">Which story will you tell?</h2>
          <div className="mt-3 grid gap-3">{VALENTINE_TAGS.map((t) => <Card key={t} title={`#${t}`}>{TAG_HINT[t]}</Card>)}</div>
        </section>
        <div className="space-y-4">
          <Note rose><strong>Posting with a tag now doesn&apos;t enter you.</strong> Keep your story ready until entries open.</Note>
          <Note><strong>Telling a hard one?</strong> Change names, hide your face or use only your voice. If other people are in it, ask them first.</Note>
        </div>
      </div>
    </div>
  );
}

>>>>>>> push/valentine-visible
// ── /valentine ──
export function ChallengeView({ p, now }: { p: PublicValentine; now: Date }) {
  const s = p.settings;
  const cta = p.phase === "open" ? { href: "/valentine/enter", text: "Enter with a video or live" } : p.phase === "soon" ? null : { href: "/valentine/points", text: "See my points" };
  const when = p.phase === "soon" ? `Entries open on ${dayOf(s.opensAt)}.` : p.phase === "open" ? `Entries close on ${dayOf(s.closesAt)}. ${daysLeft(s.closesAt, now)} ${daysLeft(s.closesAt, now) === 1 ? "day" : "days"} left.`
    : p.phase === "done" ? "The challenge has ended. Thank you for your stories." : `Entries have closed. Winners are announced on ${dayOf(s.winnersAt)}.`;
  const crowned = p.champion && now.getTime() < Date.parse(s.showAt) + 8 * 86_400_000;
  return (
    <div className="mx-auto max-w-5xl sm:px-6 sm:pt-8">
      <Hero eyebrow="Valentine challenge" title="Love did what?">
        <p>Tell us what love made you do. The best decision of your life, or the worst one. Both can win.</p>
        <p className="mt-4 flex flex-wrap gap-2">{VALENTINE_TAGS.map((t) => <Tag key={t} tag={t} dark />)}</p>
        <p className="mt-2 text-sm">One tag enters. All three in one story is welcome.</p>
        {cta && <Link href={cta.href} className={`${wide} mt-5 sm:!w-auto sm:!px-10`}>{cta.text}</Link>}
        <p className="mt-3 text-sm" data-valentine-when>{when}</p>
      </Hero>
      <div className="grid gap-9 px-5 pb-16 pt-7 sm:px-0 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-9">
          {crowned && <section className="card p-5"><Eyebrow>Fans&apos; champion</Eyebrow><p className="mt-1 font-display text-2xl text-ink">👑 <Link href={`/u/${p.champion!.username}`} className="hover:text-crimson">{p.champion!.name}</Link></p><p className="text-sm text-slate">Won the last battle of the closing show.</p></section>}
          {p.winners.length > 0 && <WinnersList winners={p.winners} />}
          <section aria-labelledby="ways">
            <h2 id="ways" className="font-display text-2xl text-ink">Three ways to win</h2>
            <div className="mt-3 grid gap-3">
              <Card title="Top creators">Most points. Open to everyone.</Card>
              <Card title="Rising creators">Most points among people with under {s.risingUnder.toLocaleString("en-NG")} followers.</Card>
              <Card title="Best story">Picked by three judges. No audience needed.</Card>
            </div>
          </section>
          <section aria-labelledby="count">
            <h2 id="count" className="font-display text-2xl text-ink">What counts</h2>
            <div className="mt-3 card px-4 py-1.5">
              <Line left="Someone watches" right={`${s.pointsWatch} ${s.pointsWatch === 1 ? "point" : "points"}`} />
              <Line left="They like it" right={`${s.pointsLike} more`} />
              <Line left="They comment" right={`${s.pointsComment} more`} />
              <Line left="They're new, joined through you and stayed" right={`${s.pointsMember} points`} />
            </div>
            <p className="mt-2 text-sm text-slate">Each real person counts once for you, however many of your stories they watch. To win on points you need {s.minMembers} new members who stayed. The Best story needs none.</p>
          </section>
        </div>
        <div className="space-y-9">
          <section aria-labelledby="prizes">
            <h2 id="prizes" className="font-display text-2xl text-ink">Prizes</h2>
            <div className="mt-3 border-t border-rule">
              <Line left="Phone kits and Starter kits" right="5 winners" />
              <Line left="Business plan" right={`${PRIZES.top2.planMonths} or ${PRIZES.top1.planMonths} months`} />
              <Line left="Ads credit, as Bonus Credits" right={`${naira(PRIZES.top2.creditKobo)} or ${naira(PRIZES.top1.creditKobo)}`} />
              <Line left="A Hail-Na message" right="For someone you love" />
              {s.thankYouPlaces > 0 && <Line left={`Next ${s.thankYouPlaces} creators with ${s.minMembers} new members`} right={`${naira(PRIZES.thanks.creditKobo)} credit`} />}
            </div>
            <p className="mt-2 text-sm text-slate">Winners are chosen by points or by judges, never by a draw. Bonus Credits last 90 days and can&apos;t be cashed out.</p>
          </section>
          <Link href="/valentine/show" className="card block p-5 transition-colors hover:border-crimson">
            <Eyebrow>Closing show</Eyebrow>
            <span className="mt-1 block font-display text-xl text-ink">Fan battles and music, live</span>
            <span className="mt-0.5 block text-sm text-slate">{weekdayOf(s.showAt)}, {timeOf(s.showAt)}. Free to watch.</span>
          </Link>
          <Note><strong>Telling a hard one?</strong> Change names, hide your face or use only your voice. If someone is hurting you now, <Link href="/valentine/enter#help" className="font-semibold text-crimson underline">get help</Link> first.</Note>
          {s.million && <Million title="Keep your crowd. Go for ₦1m.">Join the ₦1m challenge and bring your fans along.</Million>}
          <p className="text-sm text-slate"><Link href="/valentine/rules" className="font-semibold text-crimson">Read the rules</Link> · <Link href="/valentine/points" className="font-semibold text-crimson">My points</Link></p>
        </div>
      </div>
    </div>
  );
}
function WinnersList({ winners }: { winners: PublicValentine["winners"] }) {
  const main = (Object.keys(PRIZES) as PrizeId[]).filter((k) => k !== "thanks").flatMap((k) => winners.filter((w) => w.prize === k));
  const thanks = winners.filter((w) => w.prize === "thanks");
  return (
    <section aria-labelledby="winners">
      <h2 id="winners" className="font-display text-2xl text-ink">The winners</h2>
      <div className="mt-3 card px-4 py-1.5">{main.map((w) => <Line key={w.prize} left={PRIZES[w.prize].label} right={<Link href={w.href ?? `/u/${w.username}`} className="text-crimson hover:underline">{w.name}</Link>} />)}</div>
      {thanks.length > 0 && <p className="mt-2 text-sm text-slate">Thank-you prizes: {and(thanks.map((w) => `@${w.username}`))}.</p>}
    </section>
  );
}

// ── /valentine/points ──
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
export function PointsView({ m, link, now, children }: { m: MyValentine; link: string; now: Date; children?: ReactNode }) {
  const s = m.settings, e = m.entrant!;
  const need = Math.max(0, s.minMembers - e.members);
  const left = daysLeft(s.countEndsAt, now);
  return (
    <div className="space-y-4">
      <div>
        <Eyebrow>{e.rising ? "Rising creators" : "Top creators"}</Eyebrow>
        <h1 className="mt-1 font-display text-3xl text-ink">Your love story points</h1>
        <div className="mt-3 flex items-end gap-4">
          <p className="font-display text-6xl leading-none text-crimson-bright" data-points>{e.points.toLocaleString("en-NG")}</p>
          <p className="pb-1 text-sm text-slate">{m.rank && <>{nth(m.rank.place)} of {m.rank.of.toLocaleString("en-NG")} {m.rank.group === "rising" ? "rising " : ""}{m.rank.of === 1 ? "creator" : "creators"}<br /></>}{e.final ? "Final count" : `${count(left, "day", "days")} left`}</p>
        </div>
      </div>
      <div className="card px-4 py-1.5">
        <Line left={count(e.watched, "person watched", "people watched")} right={(e.watched * s.pointsWatch).toLocaleString("en-NG")} />
        <Line left={`${e.liked.toLocaleString("en-NG")} liked`} right={(e.liked * s.pointsLike).toLocaleString("en-NG")} />
        <Line left={`${e.commented.toLocaleString("en-NG")} commented`} right={(e.commented * s.pointsComment).toLocaleString("en-NG")} />
        <Line left={count(e.members, "new member who stayed", "new members who stayed")} right={(e.members * s.pointsMember).toLocaleString("en-NG")} />
      </div>
      <div className="card px-4 py-3.5">
        <p className="font-ui text-[15px] font-bold text-ink">{count(e.members, "new member", "new members")}, and you need {s.minMembers} to win on points</p>
        <div role="progressbar" aria-label="New members" aria-valuemin={0} aria-valuemax={s.minMembers} aria-valuenow={Math.min(e.members, s.minMembers)} className="mt-2 h-2.5 overflow-hidden rounded-full bg-rule"><div className="h-full rounded-full bg-crimson-bright" style={{ width: `${s.minMembers ? Math.min(100, (e.members / s.minMembers) * 100) : 100}%` }} /></div>
        <p className="mt-2 text-sm text-slate">{need ? `${need} more to go.` : "You've qualified."}{e.waiting > 0 ? ` ${e.waiting} more joined and still ${e.waiting === 1 ? "needs" : "need"} to finish: confirm their email, add a name, come back on ${s.returnDays} later days, and like, comment, post or follow someone.` : ""}</p>
      </div>
      <div>
        <p className="font-ui text-[15px] font-bold text-ink">Your link brings people in</p>
        <p className="mt-2 break-all rounded-xl2 border border-dashed border-crimson-bright bg-card px-4 py-3 font-ui text-sm font-bold text-ink">{link.replace(/^https?:\/\/(www\.)?/, "").split("?")[0]}</p>
      </div>
      {children}
      {s.million && <Million title="Bring people who count twice">Join the ₦1m challenge too. New members who follow you after that count in both.</Million>}
    </div>
  );
}

// ── /valentine/show ──
export function ShowView({ p, now, remind }: { p: PublicValentine; now: Date; remind?: ReactNode }) {
  const s = p.settings, show = s.show;
  const live = !!show.roomId && !p.champion;
  const ended = !!p.champion || now.getTime() > Date.parse(s.showAt) + 4 * 3_600_000;
  const names = (g: "top" | "rising") => and(p.contenders.filter((c) => c.group === g).map((c) => c.name));
  return (
    <div className="mx-auto max-w-5xl sm:px-6 sm:pt-8">
      {p.champion ? (
        <div className="px-5 pt-7 sm:px-0">
          <Eyebrow>Fans&apos; champion</Eyebrow>
          <h1 className="mt-1 font-display text-4xl text-ink">{p.champion.name} wins the final</h1>
          <p className="mt-2 text-slate">The fans have spoken. <Link href={`/u/${p.champion.username}`} className="font-semibold text-crimson">See their profile</Link></p>
        </div>
      ) : (
        <Hero eyebrow="Closing show" title="Love did what? Live">
          <p>{weekdayOf(s.showAt)}, {timeOf(s.showAt)}. Free to watch on #NotesApp.</p>
          {live ? <Link href={`/live/${show.roomId}`} className={`${wide} mt-5 sm:!w-auto sm:!px-10`}>Watch it live</Link> : ended ? <p className="mt-3 text-sm">The show has ended.</p> : remind && <div className="mt-5 sm:max-w-xs">{remind}</div>}
        </Hero>
      )}
      <div className="grid gap-x-9 gap-y-7 px-5 pb-16 pt-7 sm:px-0 lg:grid-cols-[1.2fr_1fr] lg:grid-rows-[auto_1fr]">
        <section aria-labelledby="four" className="lg:col-start-2 lg:row-start-1">
          <h2 id="four" className="font-display text-2xl text-ink">The four contenders</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Card title="Top creators">{names("top") || "Named two days before"}</Card>
            <Card title="Rising creators">{names("rising") || "Named two days before"}</Card>
          </div>
        </section>
        {!p.champion && <section aria-labelledby="happening" className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <h2 id="happening" className="font-display text-2xl text-ink">What&apos;s happening</h2>
          <ol className="mt-3">
            {RUNNING_ORDER.map((r) => <li key={r.at} className="flex gap-6 border-t border-rule py-3 text-[15px] text-ink"><time className="w-20 shrink-0 font-ui text-sm font-bold leading-6 text-crimson-bright">{showTime(s, r.at)}</time><span>{r.text === "Music" ? (show.singer ? `Music from ${show.singer}` : "Music, singer to be announced") : r.text}</span></li>)}
          </ol>
        </section>}
        <div className="space-y-4 lg:col-start-2">
          <Card title="What the champion gets">The title, a crown on their profile and a week at the top of the challenge page.</Card>
          {!ended && <Note><strong>Bring your people.</strong> You need a free #NotesApp account to tap for your favourite. A tap is free and adds 1 point. Every ₦10 in gifts adds 1 more, and the gift goes to the creator. Battles don&apos;t change who wins the kits.</Note>}
          <Note rose>The main prizes are announced on {dayOf(s.winnersAt)}, after a person has checked every winner.</Note>
          {s.million && <Million title="Keep your crowd. Go for ₦1m.">Join the ₦1m challenge and bring your fans along.</Million>}
        </div>
      </div>
    </div>
  );
}
