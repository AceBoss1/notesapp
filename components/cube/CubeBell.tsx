"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Avatar from "@/components/Avatar";
import { markAllRead, markNotificationRead, subscribeToNotifications, type AppNotification } from "@/lib/notifications";
import { useFamilyUrl } from "@/lib/use-family-url";
import { timeAgo } from "@/lib/cube/format";
import { CubeIcon } from "./icons";
import { CubeLayer } from "./ui";

// NotesCube's own bell in the top bar (Adams, 17 Dec 2026: "no notifications"). The bells were written (comments, replies, gifts, new
// uploads from channels with the bell on) but only the main site showed them, so on NotesCube nobody saw them. It reads the member's own
// notifications/{id} the way the main site's bell does (lib/notifications.ts), newest first: NotesCube's first, and the rest of
// #NotesApp a tap away. A tap marks one read and opens it: NotesCube's here, anything else on the main site.
export const isCubeNotification = (n: Pick<AppNotification, "linkHref" | "type">) => n.type === "subscribe" || String(n.linkHref ?? "").startsWith("/cube");

export default function CubeBell({ uid }: { uid: string }) {
  const [list, setList] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const router = useRouter();
  const mainSite = useFamilyUrl("main");
  useEffect(() => {
    try {
      return subscribeToNotifications(uid, setList, 50);
    } catch {
      return undefined;
    }
  }, [uid]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const cube = list.filter(isCubeNotification);
  const shown = all ? list : cube;
  const unread = cube.filter((n) => !n.read).length;

  function go(n: AppNotification) {
    if (!n.read) markNotificationRead(n.id).catch(() => {});
    setOpen(false);
    const href = String(n.linkHref ?? "");
    if (!href) return;
    if (href.startsWith("/cube")) router.push(href);
    else if (href.startsWith("/")) window.location.href = `${mainSite}${href}`;
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cube-iconbtn relative" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} aria-haspopup="dialog" data-cube-bell>
        <CubeIcon name="bell" />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-[#cc0f35] px-1 text-center text-[11px] font-bold leading-[18px] text-white" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {open && (
        <CubeLayer>
          <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-start sm:justify-end sm:p-4 sm:pt-16" role="dialog" aria-modal="true" aria-labelledby="cube-bell-title">
            <button type="button" className="absolute inset-0 bg-black/60" aria-label="Close" onClick={() => setOpen(false)} />
            <div className="relative flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#2a2a2a] bg-[#181818] shadow-2xl sm:rounded-2xl">
              <div className="flex items-center gap-2 border-b border-[#2a2a2a] px-4 py-3">
                <h2 id="cube-bell-title" className="text-[17px] font-semibold text-white">Notifications</h2>
                {list.some((n) => !n.read) && (
                  <button type="button" onClick={() => markAllRead(shown).catch(() => {})} className="cube-focus ml-auto rounded px-2 py-1 text-[13px] font-semibold text-[#e8c77d] hover:underline">Mark all read</button>
                )}
                <button type="button" onClick={() => setOpen(false)} className={`cube-iconbtn ${list.some((n) => !n.read) ? "" : "ml-auto"}`} aria-label="Close" autoFocus><CubeIcon name="close" size={20} /></button>
              </div>
              <div className="flex gap-2 px-4 py-2">
                <button type="button" className="cube-chip" aria-pressed={!all} onClick={() => setAll(false)}>NotesCube</button>
                <button type="button" className="cube-chip" aria-pressed={all} onClick={() => setAll(true)}>All of #NotesApp</button>
              </div>
              <ul className="flex-1 overflow-y-auto pb-2">
                {shown.length === 0 ? (
                  <li className="px-4 py-8 text-center text-[14px] text-[#a3a3a3]">
                    {all ? "No notifications yet." : "Nothing from NotesCube yet. Likes, comments, gifts and new subscribers show here."}
                  </li>
                ) : shown.map((n) => (
                  <li key={n.id}>
                    <button type="button" onClick={() => go(n)} className={`cube-focus flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-white/5 ${n.read ? "" : "bg-[#7A0328]/15"}`}>
                      {n.actorAvatar || n.actorUsername
                        ? <Avatar src={n.actorAvatar || ""} alt="" size={36} />
                        : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#222] text-[#d4a64a]"><CubeIcon name="bell" size={18} /></span>}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] leading-snug text-[#f1f1f1]">{n.message}</span>
                        <span className="mt-0.5 block text-[12px] text-[#8f8f8f]">{timeAgo(n.createdAt)}</span>
                      </span>
                      {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#d4a64a]" aria-label="New" />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </CubeLayer>
      )}
    </>
  );
}
