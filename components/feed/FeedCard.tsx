"use client";

import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { hashtag } from "@/lib/topics";
import { MIX_ACTION, MIX_LABEL, type MixItem } from "@/lib/feed-mix";
import WorkPost from "@/components/work/WorkPost";
import { ago, compact } from "./FeedPost";

const PLAYS = new Set(["drama", "clockit", "cube"]);

// One post in the mixed feed that isn't a journal (lib/feed-mix.ts): a NotesDrama series, a ClockIt-Na video, Media pictures, a
// NotesCube video, a Notes Live, an event, a Notes Market item or a Notes Academy course. Who posted it, what kind it is and when, the
// title, the picture, one fact (a price, a date, a length) and a button to open it. Its own page has the likes, comments and the rest.
export default function FeedCard({ item, follow }: { item: MixItem; follow?: React.ReactNode }) {
  if (item.work) return <WorkPost post={item.work} follow={follow} />; // a new-job post is shown whole
  const topic = item.topics[0];
  const tall = item.kind === "clockit";
  return (
    <article className="border-b-[10px] border-field bg-card px-4 py-5 lg:border-b lg:border-rule lg:px-6 lg:py-6">
      <header className="flex items-start gap-3">
        {item.ownerUsername
          ? <Link href={`/u/${item.ownerUsername}`} className="shrink-0"><Avatar src={item.ownerAvatar} alt={item.ownerName} size={44} square={item.ownerIsOrg} /></Link>
          : <span className="shrink-0"><Avatar src={item.ownerAvatar} alt={item.ownerName} size={44} square={item.ownerIsOrg} /></span>}
        <div className="min-w-0 flex-1">
          <p className="flex items-center font-ui text-[15px] font-bold leading-tight text-ink">
            {item.ownerUsername ? <Link href={`/u/${item.ownerUsername}`} className="truncate hover:text-crimson">{item.ownerName || `@${item.ownerUsername}`}</Link> : <span className="truncate">{item.ownerName}</span>}
            {item.ownerUsername && <NameBadgeIcons username={item.ownerUsername} />}
          </p>
          <p className="mt-0.5 truncate text-sm text-slate">{[item.ownerUsername && `@${item.ownerUsername}`, ago(item.at)].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="shrink-0 rounded-full bg-crimson/[0.07] px-2.5 py-1 font-mono text-[10px] uppercase tracking-eyebrow text-crimson">{MIX_LABEL[item.kind]}</span>
        {follow && <div className="hidden shrink-0 lg:block">{follow}</div>}
      </header>

      <div className="mt-3 lg:flex lg:gap-6">
        <div className="min-w-0 flex-1">
          {item.title && <Link href={item.href}><h2 className="line-clamp-3 font-display text-[1.45rem] font-semibold leading-[1.15] text-ink hover:text-crimson lg:text-[1.6rem]">{item.title}</h2></Link>}
          {item.text && <p className="mt-3 line-clamp-3 text-[15px] leading-relaxed text-slate lg:text-base">{item.text}</p>}
        </div>
        {item.cover && (
          <Link href={item.href} className={`relative mt-4 block shrink-0 lg:mt-1 ${tall ? "mx-auto w-2/3 max-w-[260px] lg:w-[160px]" : ""}`} aria-label={`${MIX_ACTION[item.kind]}: ${item.title || MIX_LABEL[item.kind]}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.cover} alt="" loading="lazy"
              className={`w-full rounded-2xl bg-field object-cover ${tall ? "aspect-[9/16]" : "aspect-[16/9] lg:aspect-auto lg:h-[180px] lg:w-[220px]"}`} />
            {PLAYS.has(item.kind) && (
              <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/60 text-xl text-paper">▶</span>
              </span>
            )}
          </Link>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
          {topic && <Link href={`/journals?topic=${topic}`} className="font-mono uppercase tracking-wideish text-crimson hover:underline">{hashtag(topic)}</Link>}
          {item.meta && <span className="text-slate">{item.meta}</span>}
          {item.views > 0 && <span className="text-slate">{compact(item.views)} views</span>}
        </p>
        <Link href={item.href} className="shrink-0 rounded-full border border-rule px-4 py-1.5 font-ui text-sm font-semibold text-ink hover:border-crimson hover:text-crimson">{MIX_ACTION[item.kind]}</Link>
      </div>
    </article>
  );
}
