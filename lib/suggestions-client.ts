"use client";

import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "./firebase";
import { WATCHED_MAX, type SuggestAnswer, type SuggestKind, type Suggested } from "./suggestions";

// Suggested accounts in the browser (lib/suggestions.ts). One answer per kind is kept on the device for an hour and shared by every list
// on the page, so going between the feed and ClockIt-Na asks the server once.
const TTL_MS = 60 * 60_000;
const key = (kind: SuggestKind, who: string) => `suggest:${kind}:${who}`;
type Kept = { at: number; answer: SuggestAnswer };
const memory = new Map<string, Kept>();
const flying = new Map<string, Promise<SuggestAnswer>>();
const listeners = new Set<() => void>();
const NOBODY: string[] = []; // the same list every time, so a page's useMemo doesn't run again
const tell = () => listeners.forEach((f) => f());

function read(k: string): Kept | null {
  const m = memory.get(k);
  if (m) return Date.now() - m.at < TTL_MS ? m : null;
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? "null") as Kept | null;
    if (v && Date.now() - v.at < TTL_MS && Array.isArray(v.answer?.people)) { memory.set(k, v); return v; }
  } catch { /* private mode */ }
  return null;
}
function keep(k: string, v: Kept) {
  memory.set(k, v);
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ }
}
function load(kind: SuggestKind, user: User | null): Promise<SuggestAnswer> {
  const k = key(kind, user?.uid ?? "guest");
  const have = read(k);
  if (have) return Promise.resolve(have.answer);
  let p = flying.get(k);
  if (!p) {
    p = (async () => {
      const res = user
        ? await fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ for: kind, watched: watchedHere(user.uid) }) })
        : await fetch(`/api/suggestions?for=${kind}`);
      if (!res.ok) throw new Error("Couldn't load suggestions");
      const answer = (await res.json()) as SuggestAnswer;
      keep(k, { at: Date.now(), answer });
      return answer;
    })().finally(() => flying.delete(k));
    flying.set(k, p);
  }
  return p;
}

// Everything kept is thrown away: after blocking someone, so they don't linger in a list for the rest of the hour.
export function forgetSuggestions() {
  memory.clear();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("suggest:")) localStorage.removeItem(k); } catch { /* private mode */ }
}

// The list for whoever is signed in. `on`: false until it's worth asking (the card is near the screen). undefined while loading; an error
// is an empty list, since a suggestion that can't load isn't worth a message.
export function useSuggestions(kind: SuggestKind, on = true): { people: Suggested[] | undefined; skip: string[]; dismiss: (uid: string) => void } {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [answer, setAnswer] = useState<SuggestAnswer | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (!on || user === undefined) return;
    let live = true;
    const k = key(kind, user?.uid ?? "guest");
    load(kind, user).then((a) => { if (live) setAnswer(a); }, () => { if (live) setAnswer({ people: [], skip: [] }); });
    const changed = () => { const h = read(k); if (h) setAnswer(h.answer); };
    listeners.add(changed);
    return () => { live = false; listeners.delete(changed); };
  }, [kind, on, user]);
  const dismiss = useCallback((uid: string) => {
    if (user === undefined) return;
    // Out of every kept list at once, then remembered on the account (signed out: for this visit's hour only).
    for (const kd of ["people", "channels"] as const) {
      const k = key(kd, user?.uid ?? "guest"), h = read(k);
      if (h) keep(k, { ...h, answer: { people: h.answer.people.filter((p) => p.uid !== uid), skip: [...h.answer.skip, uid] } });
    }
    setAnswer((a) => a && { people: a.people.filter((p) => p.uid !== uid), skip: [...a.skip, uid] });
    tell();
    if (user) void user.getIdToken().then((t) => fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ action: "dismiss", uid }) })).catch(() => {});
  }, [user]);
  return { people: answer?.people, skip: answer?.skip ?? NOBODY, dismiss };
}

// Following someone from a list takes them out of the kept answer, so the next page doesn't suggest them again. The list on screen keeps
// them, marked Following.
export function followedFromSuggestions(kind: SuggestKind, uid: string) {
  const k = key(kind, auth.currentUser?.uid ?? "guest"), h = read(k);
  if (h) keep(k, { ...h, answer: { ...h.answer, people: h.answer.people.filter((p) => p.uid !== uid) } });
}

// The ClockIt-Na creators whose videos this member watched to the end, counted on the device only (a hint for "You watch their videos").
const watchedKey = (uid: string) => `clockit:watched:${uid}`;
function watchedHere(uid: string): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(watchedKey(uid)) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export function noteWatched(uid: string, username: string) {
  const { [username]: n = 0, ...rest } = watchedHere(uid);
  // The latest last; the oldest drop off.
  const next = Object.fromEntries([...Object.entries(rest), [username, Math.min(99, n + 1)]].slice(-WATCHED_MAX));
  try { localStorage.setItem(watchedKey(uid), JSON.stringify(next)); } catch { /* private mode */ }
}

// One slide of suggestions a day in ClockIt-Na's For you.
const SLIDE_KEY = "clockit:people-slide";
const today = () => new Date().toLocaleDateString("en-CA");
export function peopleSlideDue(): boolean { try { return localStorage.getItem(SLIDE_KEY) !== today(); } catch { return false; } }
export function peopleSlideSeen() { try { localStorage.setItem(SLIDE_KEY, today()); } catch { /* private mode */ } }

// True once the element is within `margin` of the screen, so a list far down the page asks for nothing until someone gets there.
export function useNear<T extends Element>(margin = "600px"): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [el, near, margin]);
  return [setEl, near];
}
