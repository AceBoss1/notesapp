import type { Firestore, Transaction, WriteBatch } from "firebase-admin/firestore";
import { goldNow, maroonNow, newestFirst, olderEntries, type ApplicationRecord, type BadgeLogEntry, type BadgeProfile, type HistoryLine } from "./badge-log";

// The badge log on the server (rules and words: lib/badge-log.ts). badgeGrants/{auto} is written only here, never from a browser,
// and read only through admin routes.
export const BADGE_LOG = "badgeGrants";

export type NewBadgeLine = Omit<BadgeLogEntry, "id" | "at" | "older"> & { at?: string };

function clean(e: NewBadgeLine, now: Date) {
  const line: Record<string, unknown> = { uid: e.uid, badge: e.badge, action: e.action, how: e.how, byUid: e.byUid, byName: String(e.byName ?? "").slice(0, 120), at: e.at ?? now.toISOString() };
  if (e.goldKind) line.goldKind = e.goldKind;
  if (e.note) line.note = String(e.note).slice(0, 300);
  if (e.ref) line.ref = String(e.ref).slice(0, 120);
  if (e.dojah) line.dojah = { passed: !!e.dojah.passed, status: String(e.dojah.status ?? "").slice(0, 60), at: e.dojah.at };
  return line;
}

// Write one line now. A failed log write never undoes the badge change it records, so callers that can't write both in one batch
// catch this and carry on.
export async function logBadge(db: Firestore, e: NewBadgeLine, now = new Date()): Promise<void> {
  await db.collection(BADGE_LOG).add(clean(e, now));
}

// The same line inside a batch or transaction, so the badge and its log line are saved together.
export function logBadgeIn(db: Firestore, w: WriteBatch | Transaction, e: NewBadgeLine, now = new Date()): void {
  const ref = db.collection(BADGE_LOG).doc();
  (w as WriteBatch).set(ref, clean(e, now));
}

// A staff member's display name, for lines written by routes that only know the uid.
export async function staffName(db: Firestore, uid: string, fallback = ""): Promise<string> {
  const d = (await db.doc(`users/${uid}`).get().catch(() => null))?.data();
  return String(d?.displayName ?? "") || fallback;
}

export async function listBadgeLog(db: Firestore, uid: string): Promise<BadgeLogEntry[]> {
  const snap = await db.collection(BADGE_LOG).where("uid", "==", uid).limit(300).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BadgeLogEntry, "id">) })).sort(newestFirst);
}

// The most recent lines across everyone, for the log page (newest first; one index: badgeGrants by `at`, single field, automatic).
export async function recentBadgeLog(db: Firestore, limit = 200): Promise<BadgeLogEntry[]> {
  const snap = await db.collection(BADGE_LOG).orderBy("at", "desc").limit(Math.min(Math.max(1, limit), 500)).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BadgeLogEntry, "id">) }));
}

// The Badges part of one member's details: the badges they hold now with who gave each, and the full log underneath (the real log
// plus what the older records show, marked as such).
export async function badgePicture(db: Firestore, uid: string, profile: BadgeProfile, history: HistoryLine[], now = Date.now()) {
  const [logged, appDoc] = await Promise.all([listBadgeLog(db, uid), db.doc(`badgeRequests/${uid}`).get()]);
  const raw = appDoc.data() as ApplicationRecord | undefined;
  const resolver = raw?.resolvedByUid && raw.resolvedByUid !== "dojah" ? await staffName(db, raw.resolvedByUid) : "";
  const app: ApplicationRecord | null = raw ? { ...raw, ...(resolver ? { resolvedByName: resolver } : {}) } : null;
  const logStart = logged.length ? logged[logged.length - 1].at : null;
  const log = [...logged, ...olderEntries(uid, history, app, logStart)].sort(newestFirst);
  return { gold: goldNow(profile, log, app), maroon: maroonNow(profile, log, history, now), log };
}
