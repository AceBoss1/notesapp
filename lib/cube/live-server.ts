import type { Firestore } from "firebase-admin/firestore";
import { rankedCard, type LiveCard } from "../profile-lives-server";
import { rankedLives, resetRankedLives } from "../live-popularity-server";

// NotesCube "Live now" (owner, 3 Dec 2026: "build the Live features on that branch"): the profile lives a host sent out to NotesCube
// (Go live → "Where it goes out" → NotesCube; room.profile.cube), on right now, most popular first, then (since v0.255.0, owner 18 Dec 2026:
// "it would be viewed from those places") every other public live on #NotesApp, most popular first (lib/live-popularity.ts), so NotesCube shows whoever is live. Only
// lives open to everyone are listed, and only cube ones save their replay to NotesCube. Hosts kept off lists (teen mode) or suspended
// are left out, as in Notes Live's own list. Read at most every 15 seconds.
export const resetCubeLiveCache = resetRankedLives;

export async function cubeLiveNow(db: Firestore, limit = 24, now = Date.now()): Promise<LiveCard[]> {
  const all = await rankedLives(db, now);
  return [...all.filter((l) => l.r.profile?.cube === true), ...all.filter((l) => l.r.profile?.cube !== true)].slice(0, limit).map(rankedCard);
}
