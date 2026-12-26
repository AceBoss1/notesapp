"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BELL_LIVE, markAllRead, markNotificationRead, olderNotifications, subscribeToNotifications, subscribeToPins, type AppNotification } from "@/lib/notifications";
import { countsOf, mergeNotices, needsYou } from "@/lib/notice-groups";

// What the bell and /notifications show, live. Both ask for the same two lists, so having both on screen reads nothing twice (Firestore
// shares one listener between identical queries). Older pages are read only when `older()` is called.
export function useNotices(uid: string) {
  const [live, setLive] = useState<AppNotification[] | null>(null);
  const [pins, setPins] = useState<AppNotification[]>([]);
  const [past, setPast] = useState<AppNotification[]>([]);
  const [end, setEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLive(null); setPins([]); setPast([]); setEnd(false);
    const stops = [subscribeToNotifications(uid, setLive), subscribeToPins(uid, setPins)];
    return () => stops.forEach((stop) => stop());
  }, [uid]);

  const list = useMemo(() => mergeNotices(live ?? [], pins, past), [live, pins, past]);
  const needs = useMemo(() => needsYou(list), [list]);
  const counts = useMemo(() => countsOf(list), [list]);

  // `past` isn't live, so what's read here is changed here too.
  const seen = useCallback((ids: Set<string>) => setPast((p) => (p.some((n) => ids.has(n.id) && !n.read) ? p.map((n) => (ids.has(n.id) ? { ...n, read: true } : n)) : p)), []);
  const read = useCallback((items: AppNotification[]) => {
    const unread = items.filter((n) => !n.read);
    if (!unread.length) return;
    seen(new Set(unread.map((n) => n.id)));
    (unread.length === 1 ? markNotificationRead(unread[0].id) : markAllRead(unread)).catch(() => {});
  }, [seen]);
  // Opening one from "Needs you" also settles older ones about the same thing.
  const readPin = useCallback((n: AppNotification) => read(n.pinKey ? list.filter((x) => x.pinKey === n.pinKey) : [n]), [read, list]);

  // Reads back until `enough` says there's something new to show, at most three pages at a time.
  const older = useCallback(async (enough: (added: AppNotification[]) => boolean) => {
    if (busy || end || !live?.length) return;
    setBusy(true); setFailed(false);
    try {
      let before = (past.length ? past[past.length - 1] : live[live.length - 1]).createdAt;
      const added: AppNotification[] = [];
      for (let i = 0; i < 3; i++) {
        const p = await olderNotifications(uid, before);
        added.push(...p.list);
        if (!p.more) { setEnd(true); break; }
        before = p.list[p.list.length - 1].createdAt;
        if (enough(added)) break;
      }
      setPast((cur) => [...cur, ...added]);
    } catch { setFailed(true); } finally { setBusy(false); }
  }, [busy, end, live, past, uid]);

  return { ready: live !== null, list, needs, counts, read, readPin, older, more: !end && (live?.length ?? 0) >= BELL_LIVE, busy, failed };
}
export type Notices = ReturnType<typeof useNotices>;
