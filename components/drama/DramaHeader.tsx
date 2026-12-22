"use client";
import Link from "@/components/IntentLink";
import { usePathname } from "next/navigation";
import { useAuthUser } from "@/components/jobs/useAuthUser";
import { useDramaHref } from "./links";
import { dramaPath } from "./DramaNav";
import { nairaShort, useBalance } from "./dramaData";
import SeasonalHat from "@/components/SeasonalHat";
import { HeaderSnow, SantaSky } from "@/components/ChristmasHeader";

// NotesDrama's own header (no #NotesApp site chrome): the icon on phones, the icon and wordmark on computers, Create and sign-in.
// Hidden in the player, which is full screen, on Discover, which fills the screen too, and on a creator's profile and the analytics,
// which have their own bar. Signed in, the member's NotesApp Credit (Bonus Credits counted) shows beside Create and opens their wallet,
// where it's topped up (the sample's coin balance, in NotesApp's own money: Adams, 17 Dec 2026).
export default function DramaHeader() {
  const user = useAuthUser();
  const href = useDramaHref();
  const p = dramaPath(usePathname() || "/");
  const kobo = useBalance(user);
  // The profile (/u/<username>) and analytics have their own top bar, like the player.
  if (p === "/discover" || p.startsWith("/u/") || /^\/(?!studio(\/|$)|library$|me$)[^/]+$/.test(p)) return null;
  return (
    <>
    <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0b0505]/90 backdrop-blur">
      <HeaderSnow />
      <div className="relative mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
        <Link href={href("/drama")} className="flex items-center gap-2" aria-label="NotesDrama home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className="relative shrink-0"><img src="/drama/icon-64.png" alt="" width={36} height={36} className="h-9 w-9" /><SeasonalHat /></span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/drama/wordmark.png" alt="NotesDrama" className="hidden h-7 w-auto sm:block" />
          <span className="text-lg font-bold sm:hidden">Notes<span className="text-[#e2463f]">Drama</span></span>
        </Link>
        <span className="flex-1" />
        {kobo !== null && <a href="/profile/wallet" data-balance className="rounded-full border border-[#d8b45a]/50 px-3 py-1 text-sm font-semibold text-[#e8cf8a]" aria-label={`NotesApp Credit ${nairaShort(kobo)}: open your wallet`}>{nairaShort(kobo)}</a>}
        <Link href={href("/drama/studio")} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">Create</Link>
        {user === null && <Link href={`/login?next=${encodeURIComponent(href("/drama/studio"))}`} className="text-sm text-white/80">Sign in</Link>}
      </div>
    </header>
    <SantaSky look="drama" />
    </>
  );
}
