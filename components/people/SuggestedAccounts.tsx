"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { auth } from "@/lib/firebase";
import { followJournal } from "@/lib/follows";
import type { Suggested } from "@/lib/suggestions";
import { followedFromSuggestions, useNear, useSuggestions } from "@/lib/suggestions-client";

// Suggested accounts (Adams, 24 Dec 2026; the sample he approved the same day): each person with their picture, name, @username, why
// they're here, Follow (Follow back if they follow you), ✕ to take them away for good, and their newest videos. One list for the feed
// (light, with the site's Night colours) and ClockIt-Na (dark, over the video). Who is picked: lib/suggestions-server.ts.
//   <SuggestedAccounts look="feed" />       a feed card, between posts
//   <SuggestedAccounts look="clockit" />    on black: the For you slide, the empty Following tab, under a list of followers
// It draws nothing until it has someone to show. onFollow and following let a page keep its own follow state; without them it follows by
// itself. profileHref: where a person's picture and name go (their #NotesApp profile unless said otherwise).
type Props = {
  look: "feed" | "clockit";
  limit?: number; // shown before "Show more people"
  following?: Set<string>;
  onFollow?: (p: Suggested) => void;
  profileHref?: (username: string) => string;
  more?: boolean;
  className?: string;
};

export default function SuggestedAccounts({ look, limit = 3, following, onFollow, profileHref = (u) => `/u/${u}`, more = true, className = "" }: Props) {
  const [ref, near] = useNear<HTMLDivElement>();
  const { people, dismiss } = useSuggestions("people", near);
  return (
    <div ref={ref} data-suggested={look}>
      {!!people?.length && <SuggestedList {...{ look, limit, following, onFollow, profileHref, more, className, people, dismiss }} />}
    </div>
  );
}

// The list itself, for a page that already has the people (ClockIt-Na's slide asks first, to know whether to make the slide).
export function SuggestedList({ look, limit = 3, following, onFollow, profileHref = (u) => `/u/${u}`, more = true, className = "", people, dismiss }: Props & { people: Suggested[]; dismiss: (uid: string) => void }) {
  const router = useRouter();
  const path = usePathname();
  const dark = look === "clockit";
  const [all, setAll] = useState(false);
  const [why, setWhy] = useState(false);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const shown = all ? people : people.slice(0, limit);

  async function follow(p: Suggested) {
    const me = auth.currentUser;
    if (!me) return router.push(`/login?next=${encodeURIComponent(path || "/journals")}`);
    setError("");
    setMine((s) => new Set(s).add(p.username));
    if (onFollow) { onFollow(p); followedFromSuggestions("people", p.uid); return; }
    try { await followJournal(me.uid, p.username); followedFromSuggestions("people", p.uid); }
    catch { setMine((s) => { const n = new Set(s); n.delete(p.username); return n; }); setError(`Couldn't follow @${p.username} just now.`); }
  }

  const quiet = dark ? "text-white/60" : "text-slate";
  return (
    <section aria-label="Suggested accounts" className={`${dark ? "text-white" : "border-b-[10px] border-field bg-card px-4 py-6 lg:border-b lg:border-rule lg:px-6"} ${className}`}>
      <div className="flex items-center gap-2">
        <h2 className={dark ? "font-ui text-[17px] font-bold" : "font-display text-[1.75rem] text-ink"}>Suggested accounts</h2>
        <button type="button" onClick={() => setWhy((v) => !v)} aria-expanded={why} aria-label="Why these accounts?"
          className={`grid h-5 w-5 place-items-center rounded-full border font-ui text-[11px] font-bold ${dark ? "border-white/40 text-white/70 hover:text-white" : "border-slate/50 text-slate hover:text-ink"}`}>i</button>
      </div>
      {why && <p className={`mt-2 text-[13px] leading-relaxed ${quiet}`}>Picked from who follows you, who the people you follow also follow, whose videos you watch, and what&apos;s popular. Your phone&apos;s contacts are never used. Tap ✕ and we won&apos;t suggest that person again.</p>}
      <ul className={`mt-4 divide-y ${dark ? "divide-white/10" : "divide-rule"}`}>
        {shown.map((p) => <Row key={p.uid} p={p} dark={dark} href={profileHref(p.username)} on={following ? following.has(p.username) : mine.has(p.username)} onFollow={() => void follow(p)} onDismiss={() => dismiss(p.uid)} />)}
      </ul>
      {error && <p role="alert" className={`mt-3 text-[13px] ${dark ? "text-red-300" : "text-crimson"}`}>{error}</p>}
      {more && (people.length > limit && !all
        ? <button type="button" onClick={() => setAll(true)} className={`mt-4 font-ui text-sm font-semibold ${dark ? "text-white/85 hover:text-white" : "text-crimson-bright hover:text-crimson"}`}>Show more people</button>
        : !dark && <Link href="/explore?tab=people" className="mt-4 inline-block font-ui text-sm font-semibold text-crimson-bright hover:text-crimson">Find more people on Explore</Link>)}
    </section>
  );
}

function Row({ p, dark, href, on, onFollow, onDismiss }: { p: Suggested; dark: boolean; href: string; on: boolean; onFollow: () => void; onDismiss: () => void }) {
  return (
    <li className="py-4 first:pt-0 last:pb-0" data-suggested-row={p.username}>
      <div className="flex items-center gap-3">
        <Link href={href} className="shrink-0" tabIndex={-1} aria-hidden><Avatar src={p.avatar} alt="" size={52} square={p.isOrg} className={dark ? "!border-white/20" : ""} /></Link>
        <Link href={href} className="min-w-0 flex-1">
          <span className={`flex items-center font-ui text-[15px] font-bold leading-tight ${dark ? "text-white" : "text-ink"}`}><span className="truncate">{p.name}</span><NameBadgeIcons username={p.username} badges={p.badges} size={13} onDark={dark} /></span>
          <span className={`block truncate text-[13px] ${dark ? "text-white/60" : "text-slate"}`}>@{p.username}</span>
          <span className={`block truncate text-[12.5px] font-medium ${dark ? "text-[#ff9db5]" : "text-crimson-bright"}`}>{p.why}</span>
        </Link>
        {on
          ? <span className={`shrink-0 px-2 font-ui text-sm font-semibold ${dark ? "text-white/80" : "text-ink"}`}>Following</span>
          : <button type="button" onClick={onFollow} aria-label={`${p.followsYou ? "Follow back" : "Follow"} @${p.username}`} className={`shrink-0 rounded-full bg-crimson-bright px-4 py-2 font-ui text-[13.5px] font-bold hover:bg-crimson ${dark ? "text-white" : "text-paper"}`}>{p.followsYou ? "Follow back" : "Follow"}</button>}
        {!on && (
          <button type="button" onClick={onDismiss} aria-label={`Don't suggest @${p.username}`} className={`-mr-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${dark ? "text-white/50 hover:text-white" : "text-slate/70 hover:text-ink"}`}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        )}
      </div>
      {p.videos.length > 0 && (
        <div className="mt-3 grid grid-cols-4 gap-1 overflow-hidden rounded-xl">
          {p.videos.map((v) => <Tile key={v.id} v={v} dark={dark} by={p.username} />)}
        </div>
      )}
    </li>
  );
}

// A video of theirs; one whose picture no longer loads goes, rather than showing a broken picture.
function Tile({ v, dark, by }: { v: Suggested["videos"][number]; dark: boolean; by: string }) {
  const [gone, setGone] = useState(false);
  useEffect(() => setGone(false), [v.cover]);
  if (gone) return null;
  return (
    <Link href={v.href} aria-label={v.title ? `${v.title}, by @${by}` : `A video by @${by}`} className={`relative block aspect-[3/4] ${dark ? "bg-white/10" : "bg-field"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={v.cover} alt="" loading="lazy" onError={() => setGone(true)} className="h-full w-full object-cover" />
      {v.fresh && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 font-ui text-[10px] font-bold text-white">New</span>}
    </Link>
  );
}
