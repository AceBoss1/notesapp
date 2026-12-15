"use client";

import { useCallback, useEffect, useState } from "react";
import { useMember } from "@/lib/member-client";
import { isKidUid } from "@/lib/kids";
import { CUBE_INCOGNITO_EVENT, readIncognito, setIncognito, touchIncognito } from "@/lib/cube/incognito";

// Whether NotesCube Incognito is on for the signed-in member (lib/cube/incognito.ts), and a switch for it. Never for a child profile:
// a parent can see what their child watched.
export function useIncognito(): { on: boolean; allowed: boolean; set: (on: boolean) => void } {
  const { user } = useMember();
  const uid = user?.uid ?? null;
  const allowed = !!uid && !isKidUid(uid);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!allowed) { setOn(false); return; }
    const sync = () => setOn(readIncognito(uid));
    sync();
    touchIncognito(uid);
    window.addEventListener(CUBE_INCOGNITO_EVENT, sync);
    // It ends by itself after an hour unused; look again now and then so the mark goes away.
    const t = window.setInterval(sync, 60_000);
    return () => { window.removeEventListener(CUBE_INCOGNITO_EVENT, sync); window.clearInterval(t); };
  }, [uid, allowed]);
  const set = useCallback((v: boolean) => { if (allowed) setIncognito(uid, v); }, [uid, allowed]);
  return { on: allowed && on, allowed, set };
}
