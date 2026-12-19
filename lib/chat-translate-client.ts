"use client";

import { useCallback, useEffect, useState } from "react";
import { isTranslateLang, type TranslateLang } from "./translate";

// The Translate messages switch, per chat, kept on this device (lib/chat-translate.ts): { [conversation id]: language }.
const KEY = (uid: string) => `notesapp:chatTranslate:${uid}`;
const EVENT = "notesapp:chat-translate";

function readAll(uid: string): Record<string, TranslateLang> {
  try {
    const o = JSON.parse(localStorage.getItem(KEY(uid)) || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).filter(([, v]) => isTranslateLang(v))) as Record<string, TranslateLang>;
  } catch { return {}; }
}

export function useChatTranslate(uid: string | null | undefined, cid: string | undefined): { lang: TranslateLang | null; set: (lang: TranslateLang | null) => void } {
  const [lang, setLang] = useState<TranslateLang | null>(null);
  useEffect(() => {
    if (!uid || !cid) { setLang(null); return; }
    const sync = () => setLang(readAll(uid)[cid] ?? null);
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, [uid, cid]);
  const set = useCallback((l: TranslateLang | null) => {
    if (!uid || !cid) return;
    const all = readAll(uid);
    if (l) all[cid] = l; else delete all[cid];
    try { localStorage.setItem(KEY(uid), JSON.stringify(all)); } catch { /* private mode */ }
    window.dispatchEvent(new Event(EVENT));
  }, [uid, cid]);
  return { lang, set };
}
