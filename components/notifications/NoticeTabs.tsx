"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { GiftArtStyles } from "@/components/GiftArt";
import { CLOCKIT_NOTICES_PATH } from "@/lib/clockit-notices";
import { findGift, isGiftMotif } from "@/lib/gift-catalogue";
import { playGift } from "@/lib/gift-play";
import { withReturn } from "@/lib/growth";
import { NOTICE_TABS, rowsOf, sectionsOf, type NoticeRow, type NoticeSource, type NoticeTab } from "@/lib/notice-groups";
import type { AppNotification } from "@/lib/notifications";
import type { Notices } from "@/lib/use-notices";
import { NeedsYou, NoticeSections } from "./NoticeRows";

// Where a source's one row goes: NotesChat and ClockIt-Na have their own pages; NotesCube's are shown on /notifications.
const SOURCE_HREF: Record<NoticeSource, string> = { messages: "/messages", clockit: CLOCKIT_NOTICES_PATH, cube: "/notifications?from=cube" };

// Opening a notification, from the bell or the page: it's read, a gift plays, and its page opens (?r=bell counts the return).
export function useOpenNotice(notices: Notices, onLeave?: () => void) {
  const router = useRouter();
  const go = (n: AppNotification) => {
    onLeave?.();
    if (isGiftMotif(n.giftAnim)) {
      const g = findGift(n.giftAnim), q = Number(n.giftQty), qty = q > 1 ? q : 1;
      playGift({ giftId: n.giftAnim, name: g?.name ?? "A gift", priceKobo: (g?.priceKobo ?? 0) * qty, key: `bell_${n.id}`, ...(qty > 1 ? { quantity: qty } : {}) });
    }
    if (n.linkHref) router.push(withReturn(n.linkHref, "bell"));
  };
  return {
    row: (r: NoticeRow) => {
      if (r.kind === "source") {
        // NotesChat keeps its own unread count, so its bells are done once it's opened. The others are read on their page.
        if (r.source === "messages") notices.read(r.items);
        onLeave?.();
        router.push(SOURCE_HREF[r.source!]);
        return;
      }
      notices.read(r.items);
      go(r.items[0]);
    },
    pin: (n: AppNotification) => { notices.readPin(n); go(n); },
  };
}

// The heading, the three tabs, "Needs you" and the rows. `scroll`: inside the bell's panel, where only the rows scroll.
export default function NoticeTabs({ notices, scroll = false, onLeave, children }: { notices: Notices; scroll?: boolean; onLeave?: () => void; children?: (tab: NoticeTab) => React.ReactNode }) {
  const [tab, setTab] = useState<NoticeTab>("people");
  const tabs = useRef<Partial<Record<NoticeTab, HTMLButtonElement | null>>>({});
  const open = useOpenNotice(notices, onLeave);
  const { list, needs, counts, ready } = notices;
  const pinned = new Set(needs.map((n) => n.id));
  const rest = list.filter((n) => !pinned.has(n.id));
  const now = Date.now();
  const sections = sectionsOf(rowsOf(rest, tab), now);
  const unread = rest.filter((n) => !n.read);

  function onKey(e: React.KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = NOTICE_TABS.findIndex((t) => t.id === tab), next = NOTICE_TABS[(at + step + NOTICE_TABS.length) % NOTICE_TABS.length].id;
    setTab(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className={scroll ? "flex min-h-0 flex-1 flex-col" : ""}>
      {list.some((n) => isGiftMotif(n.giftAnim)) && <GiftArtStyles />}
      <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
        <h1 className="font-ui text-lg font-extrabold text-ink">Notifications</h1>
        {unread.length > 0 && <button type="button" onClick={() => notices.read(unread)} className="font-ui text-[13px] font-bold text-crimson-bright hover:text-crimson">Mark all read</button>}
      </div>
      <div role="tablist" aria-label="Notifications" onKeyDown={onKey} className="flex shrink-0 border-b border-rule px-2">
        {NOTICE_TABS.map((t) => (
          <button key={t.id} ref={(el) => { tabs.current[t.id] = el; }} type="button" role="tab" id={`notice-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="notice-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}
            className={`relative flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap px-1 py-3 font-ui text-[14px] font-bold ${tab === t.id ? "text-ink after:absolute after:bottom-0 after:h-[3px] after:w-10 after:rounded after:bg-crimson-bright" : "text-slate hover:text-ink"}`}>
            {t.label}
            {counts[t.id] > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-crimson px-1 text-[10px] text-paper" aria-label={`${counts[t.id]} new`}>{counts[t.id] > 9 ? "9+" : counts[t.id]}</span>}
          </button>
        ))}
      </div>
      <div id="notice-panel" role="tabpanel" aria-labelledby={`notice-tab-${tab}`} className={scroll ? "min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2" : "pb-8"}>
        <NeedsYou list={needs} onOpen={open.pin} />
        {!ready ? <p className="px-4 py-10 text-center text-sm text-slate">Loading…</p>
          : sections.length ? <NoticeSections sections={sections} onOpen={open.row} now={now} />
          : <p className="px-6 py-10 text-center text-sm text-slate">Nothing new here. {NOTICE_TABS.find((t) => t.id === tab)!.empty}</p>}
        {children?.(tab)}
      </div>
    </div>
  );
}
