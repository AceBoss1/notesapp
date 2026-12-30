import { sized } from "@/lib/media-image";
import { DEFAULT_AVATAR } from "@/lib/admin";
import Link from "@/components/IntentLink";
import { WORK_LINE, type WorkCardData } from "@/lib/work-posts";

// The card of a new-job post (lib/work-posts.ts): the member's picture in a gold ring, "started a new job", the role and the workplace,
// on the profile cover pattern (.na-pattern in app/globals.css), which is ivory by Day and maroon by Night. The workplace's logo and
// link show only when it has them on its team; otherwise a small briefcase. `links` off in the preview.
const VEIL = { background: "radial-gradient(closest-side, rgb(var(--c-paper, 251 246 242) / .92) 55%, rgb(var(--c-paper, 251 246 242) / 0))" };
const RING = { boxShadow: "0 0 0 3px rgb(var(--c-paper, 251 246 242)), 0 0 0 6px #E2B659" };

export default function WorkCard({ card, small = false, links = true }: { card: WorkCardData; small?: boolean; links?: boolean }) {
  const place = "break-words font-bold";
  return (
    <div data-work-card={card.kind} className={`na-pattern na-pattern-cover relative overflow-hidden rounded-xl2 border border-rule px-5 text-center ${small ? "py-5" : "py-7"}`}>
      <span className={`relative mx-auto mt-1 block ${small ? "h-[84px] w-[84px]" : "h-[108px] w-[108px]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={card.avatar ? sized(card.avatar, 108) : DEFAULT_AVATAR} alt="" style={RING} className="block h-full w-full rounded-full bg-card object-cover" />
        <span className={`absolute -bottom-1 -right-2 flex ${small ? "h-9 w-9" : "h-11 w-11"} items-center justify-center overflow-hidden rounded-xl border-2 border-paper bg-card text-crimson shadow`}>
          {card.orgLogo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={sized(card.orgLogo, 44)} alt={`${card.org} logo`} className="h-full w-full bg-white object-contain" />
            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true"><rect x="3.5" y="7.5" width="17" height="12" rx="2" /><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12.5h17" /></svg>}
        </span>
      </span>
      <div className="mx-auto mt-4 max-w-[320px] px-2 py-1" style={VEIL}>
        <p className={`break-words font-display font-semibold leading-[1.15] text-ink [text-wrap:balance] ${small ? "text-[1.3rem]" : "text-[1.55rem]"}`}>{card.name} {WORK_LINE[card.kind]}</p>
        <p className="mt-2 break-words font-ui text-[15px] font-medium leading-snug text-ink [text-wrap:balance]">
          {card.title}{card.title && card.org ? " at " : ""}
          {card.org && (card.orgHref && links ? <Link href={card.orgHref} className={`${place} text-crimson hover:underline`}>{card.org}</Link> : <span className={`${place} ${card.orgHref ? "text-crimson" : ""}`}>{card.org}</span>)}
        </p>
      </div>
    </div>
  );
}
