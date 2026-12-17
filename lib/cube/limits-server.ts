import type { Firestore } from "firebase-admin/firestore";
import { limit } from "../limits-server";
import { effectiveTier } from "../effective-tier";
import type { AccountTier } from "../users";
import { CUBE_CEILING_SECONDS, type CubeUploadLimits } from "./types";

// A member's NotesCube upload limits (Adams, 17 Dec 2026: "The 4 hours limits seems okay but we can add a limit setting in admin dashboard
// so it can be reset after we monitor usage"). Admins change them on Admin → Content → NotesCube (the "NotesCube" rows of lib/limits.ts,
// saved in serverConfig/limits and live within about 30 seconds). Never over Stream's own 10 hours and 30 GB.
export async function cubeLimitsFor(db: Firestore, tier: AccountTier): Promise<CubeUploadLimits> {
  const [hours, gb, waiting] = await Promise.all([limit(db, "cubeMaxHours", tier), limit(db, "cubeVideoFileGB", tier), limit(db, "cubeUploadsWaiting", tier)]);
  return {
    maxSeconds: Math.min(CUBE_CEILING_SECONDS, Math.max(3600, Math.round(hours * 3600))),
    maxBytes: Math.min(30, Math.max(1, gb)) * 1024 ** 3,
    waiting: Math.max(1, Math.round(waiting)),
  };
}

// The same, for the member as users/{uid} says (their plan, or Business for admins and the founders).
export async function cubeLimitsOf(db: Firestore, uid: string): Promise<CubeUploadLimits> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  const tier = effectiveTier({ username: String(u?.username ?? ""), role: u?.role ?? "reader", accountTier: u?.accountTier ?? "standard" });
  return cubeLimitsFor(db, tier);
}
