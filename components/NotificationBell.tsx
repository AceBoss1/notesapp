"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { BellIcon } from "@/components/shell/icons";
import NoticeTabs from "@/components/notifications/NoticeTabs";
import { useNotices } from "@/lib/use-notices";

// The bell in the header (Adams, 24 Dec 2026: three tabs; lib/notice-groups.ts sorts them). On a computer it opens a panel with the tabs;
// on a phone (`page`) it goes to /notifications. The number is unread rows in the three tabs plus what needs the member.
// `buttonClassName` restyles the round button for the header it sits in.
export default function NotificationBell({ user, buttonClassName, page = false }: { user: User; buttonClassName?: string; page?: boolean }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const notices = useNotices(user.uid);
  const n = notices.counts.total;

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const look = buttonClassName ?? "relative flex h-9 w-9 items-center justify-center rounded-full text-ink hover:text-crimson-bright";
  const label = n > 0 ? `Notifications, ${n > 9 ? "more than 9" : n} new` : "Notifications";
  const face = (
    <>
      <BellIcon className="h-[22px] w-[22px]" />
      {n > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 font-ui text-[10px] font-bold leading-none" style={{ background: "#e5122f", color: "#fff" }}>{n > 9 ? "9+" : n}</span>}
    </>
  );
  // On its own page the bell has nowhere to go, on either size of screen.
  if (page || pathname === "/notifications") return <Link href="/notifications" aria-label={label} className={look} data-bell>{face}</Link>;

  return (
    <div ref={boxRef} className="relative">
      <button ref={buttonRef} type="button" onClick={() => setOpen((v) => !v)} aria-label={label} aria-haspopup="dialog" aria-expanded={open} className={look} data-bell>{face}</button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-full z-50 mt-2 flex max-h-[min(80vh,46rem)] w-[27rem] flex-col overflow-hidden rounded-xl2 border border-rule bg-card text-left text-ink shadow-2xl">
          <NoticeTabs notices={notices} scroll onLeave={() => setOpen(false)} />
          <Link href="/notifications" onClick={() => setOpen(false)} className="block shrink-0 border-t border-rule py-3 text-center font-ui text-sm font-bold text-crimson-bright hover:bg-field">See all notifications</Link>
        </div>
      )}
    </div>
  );
}
