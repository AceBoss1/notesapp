"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "@/components/IntentLink";
import { useMember } from "@/lib/member-client";
import { SOURCE_LABEL, rowsOf, sectionsOf, type NoticeSource, type NoticeTab } from "@/lib/notice-groups";
import { useNotices, type Notices } from "@/lib/use-notices";
import { NoticeSections } from "./NoticeRows";
import NoticeTabs, { useOpenNotice } from "./NoticeTabs";

// /notifications: the bell's three tabs as a page, with older ones a tap away. /notifications?from=clockit (or cube) is one product's own.
export default function NotificationsClient() {
  const { user } = useMember();
  const from = useSearchParams().get("from");
  return (
    <div className="mx-auto min-h-screen max-w-[680px] bg-card sm:min-h-[70vh] sm:my-6 sm:rounded-xl2 sm:border sm:border-rule lg:my-0">
      {user === undefined ? <p className="px-4 py-16 text-center text-sm text-slate">Loading…</p>
        : user === null ? (
          <div className="px-6 py-16 text-center">
            <h1 className="font-ui text-lg font-extrabold text-ink">Notifications</h1>
            <p className="mt-2 text-sm text-slate">Sign in to see what&apos;s new for you.</p>
            <Link href="/login?next=%2Fnotifications" className="btn-primary mt-5">Sign in</Link>
          </div>
        ) : <Mine key={user.uid} uid={user.uid} from={from === "clockit" || from === "cube" ? from : null} />}
    </div>
  );
}

function Mine({ uid, from }: { uid: string; from: Exclude<NoticeSource, "messages"> | null }) {
  const notices = useNotices(uid);
  if (from) return <FromSource key={from} notices={notices} from={from} />;
  return <NoticeTabs notices={notices}>{(tab) => <Older notices={notices} tab={tab} />}</NoticeTabs>;
}

function Older({ notices, tab, from = null }: { notices: Notices; tab: NoticeTab; from?: NoticeSource | null }) {
  if (!notices.ready || !notices.more) return null;
  return (
    <div className="px-4 pt-4 text-center">
      <button type="button" disabled={notices.busy} onClick={() => notices.older((added) => rowsOf(added, tab, from).length > 0)} className="btn-ghost !px-5 !py-2.5 disabled:opacity-60">{notices.busy ? "Loading…" : "Show older"}</button>
      {notices.failed && <p role="alert" className="mt-2 text-sm text-crimson-bright">Couldn&apos;t load older ones. Try again.</p>}
    </div>
  );
}

// One product's notifications, each on its own row. Opening the page reads them; the ones that were new stay marked until you leave.
function FromSource({ notices, from }: { notices: Notices; from: Exclude<NoticeSource, "messages"> }) {
  const open = useOpenNotice(notices);
  const { list, read, ready } = notices;
  const mine = useMemo(() => rowsOf(list, "people", from), [list, from]);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    // Not the pinned ones: those wait in "Needs you" until each is opened.
    const unread = mine.flatMap((r) => r.items).filter((n) => !n.read && n.pin !== true);
    if (!unread.length) return;
    setFresh((cur) => new Set([...Array.from(cur), ...unread.map((n) => n.id)]));
    read(unread);
  }, [mine, read]);
  const now = Date.now();
  const sections = sectionsOf(mine.map((r) => ({ ...r, unread: r.unread || fresh.has(r.items[0].id) })), now);
  return (
    <div className="pb-8">
      <div className="flex items-center gap-3 border-b border-rule px-3 py-3">
        <Link href="/notifications" aria-label="All notifications" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-field text-xl leading-none text-ink">‹</Link>
        <h1 className="font-ui text-lg font-extrabold text-ink">{SOURCE_LABEL[from]}</h1>
        <Link href={from === "cube" ? "/cube" : "/clockit"} className="ml-auto pr-1 font-ui text-[13px] font-bold text-crimson-bright">Open {SOURCE_LABEL[from]}</Link>
      </div>
      {!ready ? <p className="px-4 py-10 text-center text-sm text-slate">Loading…</p>
        : sections.length ? <NoticeSections sections={sections} onOpen={open.row} now={now} />
        : <p className="px-6 py-10 text-center text-sm text-slate">Nothing from {SOURCE_LABEL[from]} here yet.</p>}
      <Older notices={notices} tab="people" from={from} />
    </div>
  );
}
