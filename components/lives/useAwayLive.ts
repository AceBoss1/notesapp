"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { capi } from "@/components/community/api";
import type { AwayLive } from "@/lib/rooms-server";

// Your own live while you've stepped away from it (lib/rooms-server.ts myAwayLive). Only asked when this phone knows you stepped away
// (the key below, set by the room when you leave it): nobody else's app calls the server for it. The room fires AWAY_EVENT when you
// leave your live and when you come back, so the bar and the stage invite know at once.
export const AWAY_KEY = "notes.awayLive";
export const AWAY_EVENT = "notes:away";
export function noteAway(on: boolean) {
  try { if (on) localStorage.setItem(AWAY_KEY, "1"); else localStorage.removeItem(AWAY_KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event(AWAY_EVENT));
}

export function useAwayLive(): { live: AwayLive | null; refresh: () => void } {
  const [live, setLive] = useState<AwayLive | null>(null);
  const refresh = useCallback(() => {
    let flagged = false;
    try { flagged = localStorage.getItem(AWAY_KEY) === "1"; } catch { /* private mode */ }
    if (!flagged || !auth.currentUser) { setLive(null); return; }
    capi<{ live: AwayLive | null; hosting: boolean }>("/api/community/rooms", { action: "away" })
      .then((r) => { setLive(r.live); if (!r.hosting) { try { localStorage.removeItem(AWAY_KEY); } catch { /* */ } } }) // asked until your live ends
      .catch(() => {});
  }, []);
  useEffect(() => {
    const off = onAuthStateChanged(auth, () => refresh());
    window.addEventListener(AWAY_EVENT, refresh);
    const t = setInterval(refresh, 30_000);
    return () => { off(); window.removeEventListener(AWAY_EVENT, refresh); clearInterval(t); };
  }, [refresh]);
  return { live, refresh };
}
