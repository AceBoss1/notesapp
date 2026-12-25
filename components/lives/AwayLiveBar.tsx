"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/IntentLink";
import { capi } from "@/components/community/api";
import { noteAway, useAwayLive } from "./useAwayLive";

// The bar at the bottom of every page while you've stepped away from your own live (owner, 25 Dec 2026): your live keeps going with your
// picture and your mic off, and Back takes you to it in one tap. End live ends it from here. Hidden on the live's own page.
export default function AwayLiveBar() {
  const { live, refresh } = useAwayLive();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  if (!live || path === live.href.split("?")[0] && live.href.startsWith("/live/")) return null;
  const mins = Math.max(1, Math.ceil(live.leftMs / 60_000));
  const end = async () => {
    if (!confirm("End your live for everyone?")) return;
    setBusy(true);
    await capi("/api/community/rooms", { action: "leave", id: live.id, end: true }).catch(() => {});
    setBusy(false); noteAway(false); refresh();
  };
  return (
    // On Notes Live (a live full screen) a computer has it in the empty column on the left, clear of the comment box.
    <div data-away-live className={`fixed inset-x-3 bottom-[calc(4.1rem+env(safe-area-inset-bottom))] z-[120] mx-auto max-w-xl lg:bottom-5 ${path?.startsWith("/live") ? "lg:inset-x-auto lg:left-6 lg:w-[23rem]" : ""}`} role="status" aria-label="Your live is still on">
      <div className="flex items-center gap-3 rounded-2xl bg-[#1A1113] p-2.5 pr-3 text-white shadow-2xl ring-1 ring-white/10">
        <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/10">
          {live.picture && <img src={live.picture} alt="" className="h-full w-full object-cover" />}
          <span className="absolute left-1 top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-[#E5122F] ring-2 ring-[#1A1113]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-ui text-sm font-bold">You&apos;re live: {live.title}</span>
          <span className="block truncate text-xs text-white/65">{live.watching} watching · your picture is showing · mic off</span>
          <span className="block text-[11px] text-white/45">Ends in {mins} min unless you come back</span>
        </span>
        <button type="button" disabled={busy} onClick={() => void end()} className="hidden shrink-0 rounded-full px-3 py-2 font-ui text-xs text-white/70 hover:bg-white/10 sm:block">End live</button>
        <Link href={live.href} className="shrink-0 rounded-full bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold hover:bg-[#c90f28]">Back</Link>
      </div>
    </div>
  );
}
