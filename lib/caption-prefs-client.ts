"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { api } from "@/lib/moments-client";
import { CAPTION_DEFAULTS, cleanCaptionPrefs, type CaptionPrefs } from "@/lib/caption-prefs";

// The member's caption choice (lib/caption-prefs.ts), the same in every player on the page: a copy on this device so captions look
// right straight away, the account's copy (/api/captions/prefs) once signed in, which wins. Signed out, the device's copy is all there is.
// Changing it shows at once everywhere and saves in the background (put back if the save fails).
const KEY = "notesapp:captions";
let current: CaptionPrefs | null = null;
let loadedFor: string | null = null;
const listeners = new Set<(p: CaptionPrefs) => void>();
const publish = (p: CaptionPrefs) => {
  current = p;
  listeners.forEach((f) => f(p));
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
};
function fromDevice(): CaptionPrefs {
  if (current) return current;
  try { const raw = localStorage.getItem(KEY); if (raw) current = cleanCaptionPrefs(JSON.parse(raw)); } catch { /* none kept */ }
  return current ?? CAPTION_DEFAULTS;
}
// The choice as this device has it now (for a player that reads it once, like NotesCube's).
export const readCaptionPrefs = (): CaptionPrefs => fromDevice();
let watching = false;
function watchAccount() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  onAuthStateChanged(auth, (u) => {
    if (!u || loadedFor === u.uid) return;
    loadedFor = u.uid;
    api<{ captions: CaptionPrefs | null }>("/api/captions/prefs").then((r) => {
      if (r.captions) publish(cleanCaptionPrefs(r.captions));
      // Chosen on this device before signing in, never on the account: keep it there too.
      else if (current?.chosen) void api("/api/captions/prefs", { body: { captions: current } }).catch(() => undefined);
    }).catch(() => { loadedFor = null; });
  });
}

export function useCaptionPrefs(): [CaptionPrefs, (change: Partial<CaptionPrefs>) => void] {
  const [prefs, setPrefs] = useState<CaptionPrefs>(CAPTION_DEFAULTS);
  useEffect(() => {
    setPrefs(fromDevice());
    listeners.add(setPrefs);
    watchAccount();
    return () => { listeners.delete(setPrefs); };
  }, []);
  const change = (c: Partial<CaptionPrefs>) => {
    const before = fromDevice();
    const next = cleanCaptionPrefs({ ...before, ...c, chosen: true });
    publish(next);
    if (auth.currentUser) void api("/api/captions/prefs", { body: { captions: next } }).catch(() => publish(before));
  };
  return [prefs, change];
}
