import type { Firestore } from "firebase-admin/firestore";
import type { RoomDoc } from "../rooms";
import { avatars, cardOf, type LiveCard } from "../profile-lives-server";

// NotesCube "Live now" (owner, 3 Dec 2026: "build the Live features on that branch"): the profile lives a host sent out to NotesCube
// (Go live → "Where it goes out" → NotesCube; room.profile.cube), on right now, busiest first, then (since v0.250.0, owner 18 Dec 2026:
// "it would be viewed from those places") every other public live on #NotesApp, busiest first, so NotesCube shows whoever is live. Only
// lives open to everyone are listed, and only cube ones save their replay to NotesCube. Hosts kept off lists (teen mode) or suspended
// are left out, as in Notes Live's own list. Read at most every 15 seconds.
let cache: { at: number; data: LiveCard[] } | null = null;
export const resetCubeLiveCache = () => { cache = null; };

export async function cubeLiveNow(db: Firestore, limit = 24, now = Date.now()): Promise<LiveCard[]> {
  if (cache && now - cache.at < 15_000) return cache.data.slice(0, limit);
  const snap = await db.collection("communityRooms").where("status", "==", "live").limit(200).get();
  const rooms = snap.docs.map((d) => ({ id: d.id, r: d.data() as RoomDoc })).filter((x) => x.r.profile?.audience === "everyone");
  const av = await avatars(db, [...new Set(rooms.map((x) => x.r.hostUid))]);
  const cards = rooms.filter((x) => !av[x.r.hostUid]?.hidden).map((x) => ({ cube: x.r.profile?.cube === true, c: cardOf(x.id, x.r, av[x.r.hostUid]?.avatar ?? "") }));
  const data = cards.sort((a, b) => Number(b.cube) - Number(a.cube) || b.c.watching - a.c.watching).map((x) => x.c).slice(0, 50);
  cache = { at: now, data };
  return data.slice(0, limit);
}
