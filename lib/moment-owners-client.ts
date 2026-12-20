"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "./firebase";
import { api } from "./moments-client";
import { MOMENTS_LIVE } from "./moments-rules";
import type { MomentGroup, MomentView } from "./moments-server";

// Who has moments up, for the crimson ring on avatars (Adams, 19 Dec 2026: "moments should still be viewable on the avatar with an external
// 3D crimson ring… square for organisations, circle for personal"). One page shares one fetch of your Moments feed (the people you follow,
// and you), kept for a minute, so a chat list or a feed of forty avatars costs one call. A picture of someone you don't follow (Contact
// info, a profile) asks for that member alone (`lookup`), which also checks you're in their audience.

const KEEP_MS = 60_000;
let feed: { at: number; p: Promise<Map<string, MomentGroup>> } | null = null;
const one = new Map<string, { at: number; p: Promise<MomentView[]> }>();
const listeners = new Set<() => void>();

const fresh = (at: number) => Date.now() - at < KEEP_MS;

export function momentFeed(): Promise<Map<string, MomentGroup>> {
  if (feed && fresh(feed.at)) return feed.p;
  const p = api<{ groups: MomentGroup[] }>("/api/moments")
    .then((r) => new Map(r.groups.filter((g) => g.moments.length).map((g) => [g.ownerUsername.toLowerCase(), g])))
    .catch(() => new Map<string, MomentGroup>());
  feed = { at: Date.now(), p };
  return p;
}

export function momentsOf(username: string): Promise<MomentView[]> {
  const key = username.toLowerCase();
  const had = one.get(key);
  if (had && fresh(had.at)) return had.p;
  const p = momentFeed().then((m) => m.get(key)?.moments ?? api<{ moments: MomentView[] }>(`/api/moments?username=${encodeURIComponent(username)}`).then((r) => r.moments).catch(() => []));
  one.set(key, { at: Date.now(), p });
  return p;
}

// After watching (a moment may have expired or been deleted) or posting one: fetch again, and every ring on the page redraws.
export function refreshMoments(): void {
  feed = null;
  one.clear();
  listeners.forEach((f) => f());
}

function useSignedIn(): User | null {
  const [user, setUser] = useState<User | null>(() => (MOMENTS_LIVE ? auth.currentUser : null));
  useEffect(() => (MOMENTS_LIVE ? onAuthStateChanged(auth, setUser) : undefined), []);
  return user;
}

// The moments shown on this member's ring: [] for none (or signed out, or Moments switched off). `lookup` also asks for someone you don't
// follow; without it only your feed is used (lists and feeds).
export function useMomentsOf(username: string | undefined, lookup = false): MomentView[] {
  const user = useSignedIn();
  const [moments, setMoments] = useState<MomentView[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  useEffect(() => {
    if (!MOMENTS_LIVE || !user || !username) { setMoments([]); return; }
    let live = true;
    (lookup ? momentsOf(username) : momentFeed().then((m) => m.get(username.toLowerCase())?.moments ?? [])).then((m) => { if (live) setMoments(m); });
    return () => { live = false; };
  }, [user, username, lookup, tick]);
  return moments;
}
