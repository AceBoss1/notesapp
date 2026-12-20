"use client";

import { useCallback, useEffect, useState } from "react";
import { isKidUid } from "./kids";
import { OPEN_FOR_MS, fromHex, isCodeShape, parseState, toHex, waitAfter, waitLeft, withChat, type ChatLockState } from "./chat-lock";

// Chat lock in the browser (lib/chat-lock.ts): the state is kept on this device, per account, in localStorage; whether the locked chats
// are open right now is kept for this tab only (sessionStorage), so closing the tab locks them again. The code itself is never kept,
// only a PBKDF2 hash of it with a random salt.

const KEY = (uid: string) => `notesapp:chatLock:${uid}`;
const OPEN = (uid: string) => `notesapp:chatLockOpen:${uid}`;
const EVENT = "notesapp:chat-lock";
const ITERATIONS = 210_000;
// The service worker (public/sw.js) reads the locked chats here, so a notification for one doesn't name the sender.
const SW_CACHE = "notesapp-chat-lock";
const SW_PATH = "/__chat-lock.json";

function read(uid: string): ChatLockState | null {
  try { return parseState(localStorage.getItem(KEY(uid))); } catch { return null; }
}
function write(uid: string, s: ChatLockState | null) {
  try { if (s) localStorage.setItem(KEY(uid), JSON.stringify(s)); else localStorage.removeItem(KEY(uid)); } catch { /* private mode */ }
  void mirrorForWorker();
  window.dispatchEvent(new Event(EVENT));
}
function openUntil(uid: string): number {
  try { return Number(sessionStorage.getItem(OPEN(uid))) || 0; } catch { return 0; }
}
function setOpenUntil(uid: string, t: number) {
  try { if (t) sessionStorage.setItem(OPEN(uid), String(t)); else sessionStorage.removeItem(OPEN(uid)); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

// Every account's locked chats on this device, for the service worker (a chat id says nothing to anyone without the account).
async function mirrorForWorker() {
  try {
    if (typeof caches === "undefined") return;
    const cids: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith("notesapp:chatLock:")) cids.push(...(parseState(localStorage.getItem(k))?.cids ?? []));
    }
    const c = await caches.open(SW_CACHE);
    await c.put(SW_PATH, new Response(JSON.stringify({ cids }), { headers: { "Content-Type": "application/json" } }));
  } catch { /* no Cache Storage here */ }
}

async function hashOf(code: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: ITERATIONS }, key, 256);
  return toHex(bits);
}
async function matches(s: ChatLockState, code: string): Promise<boolean> {
  if (!isCodeShape(code)) return false;
  const h = await hashOf(code, fromHex(s.salt));
  // the same length always; compare every character
  let diff = h.length ^ s.hash.length;
  for (let i = 0; i < Math.max(h.length, s.hash.length); i++) diff |= (h.charCodeAt(i) || 0) ^ (s.hash.charCodeAt(i) || 0);
  return diff === 0;
}

export type ChatLock = {
  allowed: boolean; // not for a child profile
  state: ChatLockState | null;
  hasCode: boolean;
  isOpen: boolean; // the locked chats are open in this tab
  locked: (cid: string | undefined) => boolean;
  setCode: (code: string, lockCid?: string) => Promise<void>; // a new code (first lock, or after Forgot the code)
  lockChat: (cid: string, lock: boolean) => void;
  tryCode: (code: string) => Promise<{ ok: boolean; waitMs: number }>;
  touch: () => void; // using a locked chat keeps it open
  close: () => void;
  setHideRow: (hide: boolean) => void;
  forget: () => void; // removes the lock from this device (every chat back in the inbox)
};

export function useChatLock(uid: string | null | undefined): ChatLock {
  const allowed = !!uid && !isKidUid(uid);
  const [state, setState] = useState<ChatLockState | null>(null);
  const [until, setUntil] = useState(0);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!allowed || !uid) { setState(null); setUntil(0); return; }
    const sync = () => { setState(read(uid)); setUntil(openUntil(uid)); };
    sync();
    void mirrorForWorker();
    const onStorage = (e: StorageEvent) => { if (!e.key || e.key === KEY(uid)) sync(); };
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", onStorage);
    const t = window.setInterval(() => setTick((n) => n + 1), 30_000); // it locks again by itself
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", onStorage); window.clearInterval(t); };
  }, [uid, allowed]);

  const isOpen = !!state && until > Date.now();
  const locked = useCallback((cid: string | undefined) => !!state && !!cid && state.cids.includes(cid), [state]);
  const setCode = useCallback(async (code: string, lockCid?: string) => {
    if (!allowed || !uid) return;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const prev = read(uid);
    const next: ChatLockState = { v: 1, salt: toHex(salt), hash: await hashOf(code, salt), setAt: new Date().toISOString(), cids: prev?.cids ?? [], ...(prev?.hideRow ? { hideRow: true } : {}) };
    write(uid, lockCid ? withChat(next, lockCid, true) : next);
    setOpenUntil(uid, Date.now() + OPEN_FOR_MS); // you just typed it
  }, [uid, allowed]);
  const lockChat = useCallback((cid: string, lock: boolean) => {
    if (!allowed || !uid) return;
    const s = read(uid);
    if (s) write(uid, withChat(s, cid, lock));
  }, [uid, allowed]);
  const tryCode = useCallback(async (code: string) => {
    const s = uid ? read(uid) : null;
    if (!allowed || !uid || !s) return { ok: false, waitMs: 0 };
    const left = waitLeft(s, Date.now());
    if (left) return { ok: false, waitMs: left };
    if (await matches(s, code)) {
      write(uid, { ...s, wrong: undefined, waitUntil: undefined });
      setOpenUntil(uid, Date.now() + OPEN_FOR_MS);
      return { ok: true, waitMs: 0 };
    }
    const wrong = (s.wrong ?? 0) + 1;
    const wait = waitAfter(wrong);
    write(uid, { ...s, wrong, ...(wait ? { waitUntil: new Date(Date.now() + wait).toISOString() } : {}) });
    return { ok: false, waitMs: wait };
  }, [uid, allowed]);
  const touch = useCallback(() => { const t = uid ? openUntil(uid) : 0; if (uid && t > Date.now() && t - Date.now() < OPEN_FOR_MS - 60_000) setOpenUntil(uid, Date.now() + OPEN_FOR_MS); }, [uid]); // at most once a minute
  const close = useCallback(() => { if (uid) setOpenUntil(uid, 0); }, [uid]);
  const setHideRow = useCallback((hide: boolean) => { const s = uid ? read(uid) : null; if (uid && s) write(uid, { ...s, hideRow: hide || undefined }); }, [uid]);
  const forget = useCallback(() => { if (uid) { write(uid, null); setOpenUntil(uid, 0); } }, [uid]);
  return { allowed, state, hasCode: !!state, isOpen, locked, setCode, lockChat, tryCode, touch, close, setHideRow, forget };
}

export const minutesSeconds = (ms: number) => { const s = Math.ceil(ms / 1000); return s >= 60 ? `${Math.ceil(s / 60)} minute${Math.ceil(s / 60) === 1 ? "" : "s"}` : `${s} seconds`; };
