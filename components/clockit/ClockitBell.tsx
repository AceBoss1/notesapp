"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useMember } from "@/lib/member-client";
import { subscribeToNotifications, type AppNotification } from "@/lib/notifications";
import { clockitNoticesHref, unreadCounts } from "@/lib/clockit-notices";

// ClockIt-Na's bell, on the feed's top bar and your own profile (Adams, 24 Dec 2026: "ClockIt-Na need a notifications system"). It opens
// Activity and New followers (/clockit/notifications); Inbox on the bar stays Messages. The number comes from the list the main bell
// already listens to (lib/notifications.ts shares it), so it costs no extra reads and both agree. Signed out, there's no bell.
export default function ClockitBell({ className = "" }: { className?: string }) {
  const { user } = useMember();
  const uid = user?.uid;
  const [list, setList] = useState<AppNotification[]>([]);
  useEffect(() => {
    if (!uid) { setList([]); return; }
    return subscribeToNotifications(uid, setList);
  }, [uid]);
  if (!uid) return null;
  const n = unreadCounts(list).all;
  return (
    <Link href={clockitNoticesHref()} aria-label={n ? `Notifications, ${n > 9 ? "9 or more" : n} new` : "Notifications"} data-clockit-bell
      className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25 ${className}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" />
      </svg>
      {n > 0 && <span aria-hidden className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#e5122f] px-1 font-ui text-[10px] font-extrabold leading-none">{n > 9 ? "9+" : n}</span>}
    </Link>
  );
}
