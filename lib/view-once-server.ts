import type { Firestore } from "firebase-admin/firestore";
import { VIEW_ONCE_DAYS, lagosDayKey, viewOnceId, type ViewScope } from "./guest-viewers";

// Counting a view once a day per visitor (lib/guest-viewers.ts): viewOnce/{scope}_{id}_{visitor}_{YYYYMMDD}, server only, cleared by a
// Firestore TTL on expireAt. No request here, so the Media and NotesDrama servers (and their tests) can use it.

// The first view today from this visitor (true), or one already counted (false). One small write; the mark goes after VIEW_ONCE_DAYS.
export async function firstViewToday(db: Firestore, scope: ViewScope, id: string, visitor: string, now = new Date()): Promise<boolean> {
  try {
    await db.doc(`viewOnce/${viewOnceId(scope, id, visitor, lagosDayKey(now))}`).create({ scope, id, at: now.toISOString(), expireAt: new Date(now.getTime() + VIEW_ONCE_DAYS * 86_400_000) });
    return true;
  } catch {
    return false;
  }
}
