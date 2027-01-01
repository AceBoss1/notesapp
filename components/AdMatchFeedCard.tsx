"use client";
// The Ad match card in the journal feed and on Explore (lib/ad-match-card.ts): "Spend on ads, get it back", "₦60,000 still to match" or
// "₦25,000 back, boost again", each opening Boost. Signed-in members only, at most once a day, not for 30 days after "Not interested" (both kept
// on this device). The name and amounts are the member's own.
import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { lagosDay, mayShow } from "@/lib/job-card";
import { HIDE_DAYS, HIDE_KEY, SEEN_KEY, adMatchLine, longDay, naira, shortDay, type AdMatchCard } from "@/lib/ad-match-card";

const store = () => {
  try { return { seenDay: localStorage.getItem(SEEN_KEY), hideUntil: Number(localStorage.getItem(HIDE_KEY)) || 0 }; } catch { return { seenDay: null, hideUntil: 0 }; }
};

const Chip = ({ children }: { children: React.ReactNode }) => <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-1 text-xs font-semibold">{children}</span>;

export function AdMatchCardView({ card, onTap, onHide }: { card: AdMatchCard; onTap?: () => void; onHide?: () => void }) {
  const [menu, setMenu] = useState(false);
  const [why, setWhy] = useState(false);
  const line = adMatchLine(card);
  const d = card.daysToSpend ?? 0;
  const foot = card.kind === "claim" ? [`Claim by ${longDay(card.claimBy ?? "")}`, `Then spend within ${card.spendDays} days`, "Claim ad match"]
    : card.kind === "room" ? [`${d} day${d === 1 ? "" : "s"} left to spend`, "Every boost or advert counts", "Boost a post"]
    : ["In your wallet", "Boosts and adverts only", "Boost again"];
  const whyText = card.kind === "claim" ? `You can claim Ad match and haven't yet: what you spend on boosts and adverts comes back as Bonus Credits, up to ${naira(card.capKobo)}.`
    : card.kind === "room" ? "You claimed Ad match and there's still some to match before your spending window closes."
    : "You have matched Bonus Credits from Ad match. They're for boosts and adverts, and they end on the date shown.";
  return (
    <article className="relative overflow-hidden bg-card" data-ad-match-card={card.kind}>
      <div className="flex items-center gap-3 px-4 pb-1.5 pt-4 lg:px-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-crimson-deep to-crimson font-ui text-base font-black text-white">na</span>
        <span className="min-w-0"><b className="block font-ui text-[15px] text-ink">#NotesApp Ads</b><span className="text-xs text-slate">#NotesApp · Promoted</span></span>
        <button type="button" aria-label="More" aria-expanded={menu} onClick={() => setMenu((x) => !x)} className="ml-auto rounded-full px-2 text-xl leading-none text-slate hover:bg-field">⋮</button>
        {menu && (
          <div className="absolute right-4 top-14 z-10 w-56 overflow-hidden rounded-xl border border-rule bg-card text-sm shadow-lg lg:right-6" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onHide?.(); }} className="block w-full px-4 py-2.5 text-left hover:bg-field">Not interested<small className="block text-[11px] text-slate">Hidden for {HIDE_DAYS} days</small></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setWhy(true); }} className="block w-full px-4 py-2.5 text-left hover:bg-field">Why am I seeing this?</button>
          </div>
        )}
      </div>
      <p className="px-4 pb-3 text-[15px] leading-snug text-ink lg:px-6">{line.lead}<b>{line.strong}</b>{line.tail}</p>
      <Link href={card.href} onClick={onTap} className="block text-white" data-ad-match-card-link>
        <div className={`relative flex h-52 flex-col justify-center overflow-hidden px-6 ${card.kind === "claim" ? "bg-gradient-to-br from-[#2a0a3d] via-[#6b1250] to-[#b3123f]" : card.kind === "room" ? "bg-gradient-to-br from-[#102a43] to-[#1f4e79]" : "bg-gradient-to-br from-[#0f3d2e] to-[#137a46]"}`}>
          <span aria-hidden="true" className="absolute -bottom-6 -right-3 text-[120px] opacity-20">{card.kind === "claim" ? "🎯" : card.kind === "room" ? "🚀" : "💚"}</span>
          <span className="relative mb-2 font-ui text-[13px] font-extrabold opacity-85">{card.kind === "claim" ? "Ad match" : card.kind === "room" ? "Ad match · Yours" : "Ad match · In your wallet"}</span>
          {card.kind === "claim" ? (
            <span className="relative font-ui text-[36px] font-extrabold leading-[1.05]">Spend on ads,<br /><span className="text-[#ffd166]">get it back</span></span>
          ) : card.kind === "room" ? (
            <span className="relative font-ui text-[36px] font-extrabold leading-[1.05]">{naira(card.leftKobo ?? 0)}<br /><span className="text-[#ffd166]">still to match</span></span>
          ) : (
            <span className="relative font-ui text-[36px] font-extrabold leading-[1.05]">{naira(card.bonusKobo ?? 0)} back,<br /><span className="text-[#9ff0c9]">boost again</span></span>
          )}
          {card.kind === "room" ? (
            <span className="relative mt-3 block">
              <span className="block h-2.5 overflow-hidden rounded-full bg-white/20"><i className="block h-full rounded-full bg-[#ffd166]" style={{ width: `${Math.max(3, Math.round(((card.matchedKobo ?? 0) / card.capKobo) * 100))}%` }} /></span>
              <span className="mt-1.5 block text-xs opacity-90">{naira(card.matchedKobo ?? 0)} matched of {naira(card.capKobo)}</span>
            </span>
          ) : (
            <span className="relative mt-3 flex flex-wrap gap-1.5">
              {card.kind === "claim" ? <><Chip>Up to {naira(card.capKobo)}</Chip><Chip>Boosts and adverts</Chip></> : <><Chip>⏳ Use by {shortDay(card.useBy ?? "")}</Chip><Chip>Free to spend on boosts</Chip></>}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 bg-[#f6eef0] px-4 py-3 text-ink lg:px-6">
          <span className="min-w-0"><b className="block text-[15px]">{foot[0]}</b><span className="text-xs text-slate">{foot[1]}</span></span>
          <span className="shrink-0 rounded-full border-2 border-crimson px-4 py-1.5 font-ui text-sm font-bold text-crimson">{foot[2]}</span>
        </div>
      </Link>
      {why && <p className="border-t border-rule px-4 py-2.5 text-[11.5px] text-slate lg:px-6" data-ad-match-card-why>Why you see this: {whyText} Only you see your name and figures here.</p>}
    </article>
  );
}

export default function AdMatchFeedCard({ className = "", onEmpty }: { className?: string; onEmpty?: () => void }) {
  const user = useAuthUser();
  const [card, setCard] = useState<AdMatchCard | null>(null);
  const [hidden, setHidden] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (user === undefined || asked.current) return;
    if (!user || !mayShow(store())) { onEmpty?.(); return; }
    asked.current = true;
    jobsApi<{ card: AdMatchCard | null }>(user, "/api/ad-match/card").then((r) => {
      if (!r.card) return onEmpty?.();
      setCard(r.card);
      try { localStorage.setItem(SEEN_KEY, lagosDay()); } catch {}
    }).catch(() => onEmpty?.());
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!card || hidden) return null;
  const tap = () => { if (user) void jobsApi(user, "/api/ad-match/card", { action: "tap", kind: card.kind }).catch(() => {}); };
  const hide = () => { try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 86_400_000)); } catch {} setHidden(true); };
  return <div className={className}><AdMatchCardView card={card} onTap={tap} onHide={hide} /></div>;
}
