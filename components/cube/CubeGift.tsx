"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Avatar from "@/components/Avatar";
import GiftButton from "@/components/GiftButton";
import { useMember } from "@/lib/member-client";
import { useMainSiteUrl } from "@/lib/use-family-url";
import { compactCount, cubeHref } from "@/lib/cube/format";
import { giftsLabel, notesAppProfilePath } from "@/lib/cube/gifts";
import type { CubeVideoView } from "@/lib/cube/types";
import type { GiftContext, GiftToKind } from "@/lib/gift-catalogue";

// Gifts on NotesCube (owner, 2 Dec 2026: "profile should have gift and notesapp profile, lastly viewers should be able to gift videos or
// commenters"). A NotesCube-styled button that opens the site's own gift sheet (components/GiftButton.tsx, sheetOnly): the same
// catalogue, wallet or Paystack, giftGate, commission and 7-day review as every gift on #NotesApp, with what it was sent on (a channel,
// a video, or a comment) carried to the checkout. Hidden for yourself; signed out, it asks you to sign in.
type To = { uid: string; username: string; name: string };

// Whether this viewer may gift them (GET /api/gifts/can, giftGate): hidden when gifts are off, it's yourself or they weren't found. When
// they can't take gifts from this viewer yet (no payouts, teen mode, a block), the button stays and the sheet says why.
function useGiftable(to: To, check: boolean): boolean {
  const { user } = useMember();
  const [ok, setOk] = useState(!check);
  useEffect(() => {
    if (!check || user === undefined) return;
    let gone = false;
    (async () => {
      const headers: Record<string, string> = user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {};
      const r = await fetch(`/api/gifts/can?uid=${encodeURIComponent(to.uid)}`, { headers }).then((x) => x.json()).catch(() => null);
      if (!gone) setOk(!!r && (r.ok || !["off", "self", "missing"].includes(String(r.reason))));
    })();
    return () => { gone = true; };
  }, [check, user, to.uid]);
  return ok;
}

export function CubeGiftButton({ to, context, toKind = "creator", cubeVideoId, cubeCommentId, forTitle, label = "Gift", variant = "pill", check = true, onSent }: {
  to: To; context: GiftContext; toKind?: GiftToKind; cubeVideoId?: string; cubeCommentId?: string; forTitle?: string;
  label?: string; variant?: "pill" | "small"; check?: boolean; onSent?: (g: { quantity: number; kobo: number; anonymous: boolean }) => void;
}) {
  const { user } = useMember();
  const [open, setOpen] = useState(false);
  const giftable = useGiftable(to, check);
  if (user === undefined || user?.uid === to.uid || !giftable) return null;
  const first = to.name.split(" ")[0] || to.username;
  const click = () => {
    if (!user) { location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; return; }
    setOpen(true);
  };
  return (
    <>
      {variant === "small" ? (
        <button type="button" onClick={click} data-cube-gift={cubeCommentId ?? cubeVideoId ?? to.uid} aria-label={`Gift ${first} for this comment`}
          className="cube-focus inline-flex items-center gap-1 rounded-full px-2 py-1 font-semibold text-[#e8c77d] hover:bg-[#d4a64a]/10">
          <span aria-hidden="true">🎁</span> {label}
        </button>
      ) : (
        <button type="button" onClick={click} data-cube-gift={cubeVideoId ?? to.uid} aria-label={`Send ${first} a gift`} className="cube-btn cube-btn-gold shrink-0">
          <span aria-hidden="true">🎁</span> {label}
        </button>
      )}
      {open && createPortal(
        <GiftButton sheetOnly onClose={() => setOpen(false)} publisherUid={to.uid} username={to.username} toName={to.name} toKind={toKind} context={context}
          cubeVideoId={cubeVideoId} cubeCommentId={cubeCommentId} forTitle={forTitle} onSent={onSent} />,
        document.body,
      )}
    </>
  );
}

// The member's #NotesApp profile on the main site, in the visitor's own family (cube.naapp.tech → www.naapp.tech/u/…).
export function NotesAppProfileLink({ username, className = "cube-btn cube-btn-ghost" }: { username: string; className?: string }) {
  const href = useMainSiteUrl(notesAppProfilePath(username));
  return (
    <a href={href} className={className} data-notesapp-profile={username}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/brand/notesapp-icon.webp" alt="" width={18} height={18} className="h-[18px] w-[18px] rounded" />
      #NotesApp profile
    </a>
  );
}

// Under the watch page's action row: how many gifts the video has had and who sent the most (anonymous gifts count, never named).
export function VideoGifts({ video }: { video: CubeVideoView }) {
  const n = video.gifts ?? 0;
  if (n <= 0) return null;
  const top = video.topGifters ?? [];
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-[#d6d6d6]" data-video-gifts={n}>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#d4a64a]/15 px-3 py-1 font-semibold text-[#e8c77d]"><span aria-hidden="true">🎁</span> {giftsLabel(n, compactCount)}</span>
      {top.length > 0 && (
        <span className="flex min-w-0 items-center gap-2">
          <span className="text-[#a3a3a3]">Top gifters</span>
          <span className="flex -space-x-2">
            {top.map((g) => (
              <Link key={g.uid} href={cubeHref.channel(g.username)} title={g.name} className="cube-focus rounded-full ring-2 ring-[#0f0f0f]">
                <Avatar src={g.avatar} alt={g.name} size={24} className="!border-[#2a2a2a]" />
              </Link>
            ))}
          </span>
          <span className="truncate text-[#bdbdbd]">{top.map((g) => g.name.split(" ")[0]).join(", ")}</span>
        </span>
      )}
    </div>
  );
}
