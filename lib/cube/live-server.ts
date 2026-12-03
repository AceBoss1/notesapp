import type { Firestore } from "firebase-admin/firestore";
import type { RoomDoc } from "../rooms";
import { avatars, cardOf, type LiveCard } from "../profile-lives-server";

// NotesCube "Live now" (owner, 3 Dec 2026: "build the Live features on that branch"): the profile lives a host sent out to NotesCube
// (Go live → "Where it goes out" → NotesCube; room.profile.cube), on right now, busiest first. Only lives open to everyone can go to
// NotesCube (lib/profile-lives-server.ts refuses the others), and this checks it again. Hosts kept off lists (teen mode) or suspended
// are left out, as in Notes Live's own list. Read at most every 15 seconds.
let cache: { at: number; data: LiveCard[] } | null = null;
export const resetCubeLiveCache = () => { cache = null; };

export async function cubeLiveNow(db: Firestore, limit = 24, now = Date.now()): Promise<LiveCard[]> {
  if (cache && now - cache.at < 15_000) return cache.data.slice(0, limit);
  const snap = await db.collection("communityRooms").where("status", "==", "live").limit(200).get();
  const rooms = snap.docs.map((d) => ({ id: d.id, r: d.data() as RoomDoc })).filter((x) => x.r.profile?.cube === true && x.r.profile.audience === "everyone");
  const av = await avatars(db, [...new Set(rooms.map((x) => x.r.hostUid))]);
  const data = rooms.filter((x) => !av[x.r.hostUid]?.hidden).map((x) => cardOf(x.id, x.r, av[x.r.hostUid]?.avatar ?? "")).sort((a, b) => b.watching - a.watching).slice(0, 50);
  cache = { at: now, data };
  return data.slice(0, limit);
}
