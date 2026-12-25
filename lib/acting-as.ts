"use client";

import { useEffect, useState } from "react";
import { ACTING_COOKIE, isActingUid } from "./acting-as-shared";

export { ACTING_COOKIE, isActingUid };

// Switching to a business you help run (see lib/acting-as-server.ts for the rules). The browser keeps who you've switched to in
// localStorage (for the bar and the composers) and in the `na_as` cookie (sent with every request, read only by the routes that
// create things). Switching back clears both. Each tab follows a switch made in another (the storage event).

const KEY = "notesapp:actingAs";
const EVENT = "notesapp:acting";

export type ActingAs = { uid: string; username: string; name: string; avatar: string; role: "admin" | "writer"; by: string }; // by: the signed-in member who switched

export function readActing(): ActingAs | null {
  if (typeof window === "undefined") return null;
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || "null");
    const cookie = document.cookie.split("; ").find((c) => c.startsWith(`${ACTING_COOKIE}=`))?.slice(ACTING_COOKIE.length + 1);
    // The two must agree: a cookie cleared elsewhere (signing out) ends the switch.
    return a && isActingUid(a.uid) && cookie === a.uid ? a : null;
  } catch { return null; }
}

// `reload`: pages that already loaded your own studio, drafts or inbox load again in the new name.
export function switchTo(a: ActingAs | null, reload = true) {
  try {
    if (a) {
      localStorage.setItem(KEY, JSON.stringify(a));
      document.cookie = `${ACTING_COOKIE}=${a.uid}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    } else {
      localStorage.removeItem(KEY);
      document.cookie = `${ACTING_COOKIE}=; path=/; max-age=0; samesite=lax`;
    }
  } catch {}
  window.dispatchEvent(new Event(EVENT));
  if (reload) window.location.reload();
}

// Who you're acting as right now (null = yourself), kept in step across components and tabs.
export function useActing(): ActingAs | null {
  const [a, setA] = useState<ActingAs | null>(null);
  useEffect(() => {
    const read = () => setA(readActing());
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EVENT, read); window.removeEventListener("storage", read); };
  }, []);
  return a;
}
