"use client";
// The NotesJob card in the journal feed and on Explore (lib/job-card.ts): "Emmanuel, browse the latest Chief Executive Officer roles",
// "See jobs near you" or "You're a match for 3 roles", each opening Explore → Jobs already filtered. Signed-in members only, at most once a
// day, and not for 30 days after "Not interested" (both kept on this device). The name, job title and place are the member's own.
import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { HIDE_DAYS, HIDE_KEY, SEEN_KEY, cardLine, lagosDay, mayShow, type JobCard } from "@/lib/job-card";

const store = () => {
  try { return { seenDay: localStorage.getItem(SEEN_KEY), hideUntil: Number(localStorage.getItem(HIDE_KEY)) || 0 }; } catch { return { seenDay: null, hideUntil: 0 }; }
};

const BANNER: Record<JobCard["kind"], { cls: string; brand: string }> = {
  title: { cls: "bg-[#140b24]", brand: "NotesJob" },
  general: { cls: "bg-[#140b24]", brand: "NotesJob" },
  near: { cls: "bg-gradient-to-br from-[#0f3d2e] to-[#137a46]", brand: "NotesJob · Near you" },
  match: { cls: "bg-gradient-to-br from-crimson-deep to-crimson", brand: "NotesJob · Matched for you" },
};

export function JobCardView({ card, onTap, onHide }: { card: JobCard; onTap?: () => void; onHide?: () => void }) {
  const [menu, setMenu] = useState(false);
  const [why, setWhy] = useState(false);
  const line = cardLine(card);
  const b = BANNER[card.kind];
  const foot = card.kind === "match" ? ["Apply in one tap", "With your work profile", "See matches"]
    : card.kind === "near" ? [card.placeLabel ?? "", "Your place, on your own screen only", "See jobs"]
    : [`${card.count} new this week`, "Explore → Jobs", "See jobs"];
  const whyText = card.kind === "match" ? "NotesJob's match score: your job title, place and interests, the same one hiring teams see. It opens your matches."
    : card.kind === "title" ? `The job title on your profile (${card.jobTitle}). It opens NotesJob with roles like it.`
    : card.kind === "near" ? `Your place (${card.placeLabel}). It opens NotesJob near you, with remote roles after.`
    : "New roles opened on NotesJob this week.";
  return (
    <article className="relative overflow-hidden bg-card" data-job-card={card.kind}>
      <div className="flex items-center gap-3 px-4 pb-1.5 pt-4 lg:px-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-crimson-deep to-crimson font-ui text-base font-black text-white">na</span>
        <span className="min-w-0"><b className="block font-ui text-[15px] text-ink">NotesJob</b><span className="text-xs text-slate">#NotesApp · Promoted</span></span>
        <button type="button" aria-label="More" aria-expanded={menu} onClick={() => setMenu((x) => !x)} className="ml-auto rounded-full px-2 text-xl leading-none text-slate hover:bg-field">⋮</button>
        {menu && (
          <div className="absolute right-4 top-14 z-10 w-56 overflow-hidden rounded-xl border border-rule bg-card text-sm shadow-lg lg:right-6" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onHide?.(); }} className="block w-full px-4 py-2.5 text-left hover:bg-field">Not interested<small className="block text-[11px] text-slate">Hidden for {HIDE_DAYS} days</small></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setWhy(true); }} className="block w-full px-4 py-2.5 text-left hover:bg-field">Why am I seeing this?</button>
          </div>
        )}
      </div>
      <p className="px-4 pb-3 text-[15px] leading-snug text-ink lg:px-6">{line.lead}<b>{line.strong}</b>{line.tail}</p>
      <Link href={card.href} onClick={onTap} className="block text-white" data-job-card-link>
        <div className={`relative flex h-52 flex-col justify-center overflow-hidden px-6 ${b.cls}`}>
          <span className="mb-2 font-ui text-[13px] font-extrabold opacity-85">{b.brand}</span>
          {card.kind === "near" ? (
            <><span aria-hidden="true" className="absolute -bottom-6 -right-4 text-[130px] opacity-15">📍</span>
              <span className="font-ui text-[38px] font-extrabold leading-[1.05]">See jobs<br /><span className="text-[#ffe08a]">near you</span></span></>
          ) : card.kind === "match" ? (
            <span className="font-ui text-[38px] font-extrabold leading-[1.05]">You&apos;re a <span className="text-amber-300">match</span><br />for {card.count} role{card.count === 1 ? "" : "s"}</span>
          ) : (
            <span className="font-ui text-[38px] font-extrabold leading-[1.05]">See new <span className="text-[#ffc94d]">✦</span><br /><span className="text-[#7fb6ff]">job</span> 💼 openings</span>
          )}
          {!!card.chips?.length && (
            <span className="mt-3 flex flex-wrap gap-1.5">
              {card.chips.map((c) => <span key={c} className="rounded-full border border-white/30 bg-white/15 px-2.5 py-1 text-xs font-semibold">{card.kind === "match" ? `✓ ${c}` : c}</span>)}
              {card.kind === "near" && <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-1 text-xs font-semibold">+ remote</span>}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 bg-[#f6eef0] px-4 py-3 text-ink lg:px-6">
          <span className="min-w-0"><b className="block text-[15px]">{foot[0]}</b><span className="text-xs text-slate">{foot[1]}</span></span>
          <span className="shrink-0 rounded-full border-2 border-crimson px-4 py-1.5 font-ui text-sm font-bold text-crimson">{foot[2]}</span>
        </div>
      </Link>
      {why && <p className="border-t border-rule px-4 py-2.5 text-[11.5px] text-slate lg:px-6" data-job-card-why>Why you see this: {whyText} Only you see your name and details here.</p>}
    </article>
  );
}

export default function JobFeedCard({ className = "", onEmpty }: { className?: string; onEmpty?: () => void }) {
  const user = useAuthUser();
  const [card, setCard] = useState<JobCard | null>(null);
  const [hidden, setHidden] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (user === undefined || asked.current) return;
    if (!user || !mayShow(store())) { onEmpty?.(); return; }
    asked.current = true;
    jobsApi<{ card: JobCard | null }>(user, "/api/job-card").then((r) => {
      if (!r.card) return onEmpty?.();
      setCard(r.card);
      try { localStorage.setItem(SEEN_KEY, lagosDay()); } catch {}
    }).catch(() => onEmpty?.());
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!card || hidden) return null;
  const tap = () => { if (user) void jobsApi(user, "/api/job-card", { action: "tap", kind: card.kind }).catch(() => {}); };
  const hide = () => { try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 86_400_000)); } catch {} setHidden(true); };
  return <div className={className}><JobCardView card={card} onTap={tap} onHide={hide} /></div>;
}
