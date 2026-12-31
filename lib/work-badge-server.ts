// The "Open to work" badge on a member's profile (owner, 31 Dec 2026). Shown only when they switched on "I need a job" and chose to
// show it, as users/{uid}.openToWork: "Remote · Hybrid in Lagos State". It uses the place they show on their profile, cut to the state
// at most, so the badge never shows more than their profile already does. Called when they save their job search or their place.
import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { WORK_MODE_LABEL, cleanModes, isReach, workText, type SeekReach } from "./jobs";

export function badgeText(modes: string[], reach: SeekReach, shown: { country?: string; state?: string } | null | undefined): string {
  const m = cleanModes(modes);
  if (!m.length) return "";
  if (reach !== "world" && !shown?.country) return m.map((x) => WORK_MODE_LABEL[x]).join(" · "); // they show no place: the ways only
  const place = shown?.country ? { country: shown.country, ...(shown.state ? { state: shown.state } : {}) } : null;
  return workText(m, reach === "city" ? "state" : reach, place);
}

export async function refreshWorkBadge(db: Firestore, uid: string): Promise<void> {
  const [k, u] = await Promise.all([db.doc(`jobSeekers/${uid}`).get(), db.doc(`users/${uid}`).get()]);
  const s = k.data(), p = u.data();
  if (!p) return;
  const text = s?.openToWork === true && s?.showOnProfile === true && p.teen !== true && p.accountKind !== "organisation"
    ? badgeText(Array.isArray(s.modes) ? s.modes : [], isReach(s.reach) ? s.reach : "state", p.place) : "";
  if (text) { if (p.openToWork !== text) await u.ref.update({ openToWork: text }); }
  else if (p.openToWork !== undefined) await u.ref.update({ openToWork: FieldValue.delete() });
}
