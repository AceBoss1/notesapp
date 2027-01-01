import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { listJobs } from "./jobs-server";
import { stateLabel, countryName } from "./member-place";
import { NEW_DAYS, cleanJobCard, firstName, lagosDay, pickCard, samePlace, titleMatches, type JobCard, type JobCardKind, type JobCardSettings } from "./job-card";

// Server side of the NotesJob card (rules: lib/job-card.ts). Stored:
//   platformSettings/jobCard     Admin → Ads → NotesJob card: the switches (server only)
//   jobCardStats/{YYYY-MM-DD}    how many were shown and tapped that day, by card (server only)

const settingsDoc = (db: Firestore) => db.doc("platformSettings/jobCard");
export async function jobCardSettings(db: Firestore): Promise<JobCardSettings> {
  return cleanJobCard((await settingsDoc(db).get()).data());
}
export async function saveJobCardSettings(db: Firestore, input: unknown, byUid: string): Promise<JobCardSettings> {
  const s = cleanJobCard(input);
  await settingsDoc(db).set({ ...s, byUid, at: new Date().toISOString() });
  return s;
}

// The card for this member, or null (children's and teen profiles never get one; nor does anyone when nothing is new).
export async function jobCardFor(db: Firestore, uid: string, now = new Date()): Promise<JobCard | null> {
  const [settings, us, ps] = await Promise.all([jobCardSettings(db), db.doc(`users/${uid}`).get(), db.doc(`places/${uid}`).get()]);
  if (!settings.on) return null;
  const u = us.data() ?? {};
  if (u.kid === true || u.teen === true || u.suspended === true) return null;
  const { jobs, forYou } = await listJobs(db, uid, now);
  const since = new Date(now.getTime() - NEW_DAYS * 86_400_000).toISOString();
  const fresh = jobs.filter((j) => j.createdAt >= since && j.orgUid !== uid);
  const jobTitle = typeof u.jobTitle === "string" && u.jobTitle.trim() ? u.jobTitle.trim().slice(0, 60) : undefined;
  const pl = ps.data();
  const country = typeof pl?.country === "string" ? pl.country : "", state = typeof pl?.state === "string" ? pl.state : "";
  const near = country ? fresh.filter((j) => j.mode !== "remote" && (state ? samePlace(j.state, state) && (j.country || "NG") === country : (j.country || "NG") === country)) : [];
  const cities = Array.from(new Set(near.map((j) => j.city).filter(Boolean)));
  return pickCard({
    settings, firstName: firstName(u.displayName), jobTitle,
    matches: forYou, titleNew: jobTitle ? fresh.filter((j) => titleMatches(jobTitle, j.title)).length : 0,
    nearNew: near.length, placeLabel: country ? (state ? stateLabel(state, country) : countryName(country)) : undefined, nearCities: cities,
    newAll: fresh.length,
  });
}

// NotesJob with ?focus=title: the open roles like the member's job title, newest first (ids, for Explore → Jobs to show first).
export async function titleJobIds(db: Firestore, uid: string, now = new Date()): Promise<{ jobTitle: string; ids: string[] } | null> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const jobTitle = typeof u.jobTitle === "string" ? u.jobTitle.trim() : "";
  if (!jobTitle) return null;
  const { jobs } = await listJobs(db, null, now);
  return { jobTitle, ids: jobs.filter((j) => j.orgUid !== uid && titleMatches(jobTitle, j.title)).map((j) => j.id) };
}

export async function countJobCard(db: Firestore, kind: JobCardKind, what: "shown" | "tapped", now = new Date()) {
  await db.doc(`jobCardStats/${lagosDay(now)}`).set({ [`${kind}_${what}`]: FieldValue.increment(1), day: lagosDay(now) }, { merge: true });
}

// Admin: the last `days` days, added up by card.
export async function jobCardStats(db: Firestore, days = 30, now = new Date()) {
  const from = lagosDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const snap = await db.collection("jobCardStats").where("day", ">=", from).get();
  const out: Record<JobCardKind, { shown: number; tapped: number }> = { match: { shown: 0, tapped: 0 }, title: { shown: 0, tapped: 0 }, near: { shown: 0, tapped: 0 }, general: { shown: 0, tapped: 0 } };
  for (const d of snap.docs) {
    const x = d.data();
    for (const k of Object.keys(out) as JobCardKind[]) { out[k].shown += Number(x[`${k}_shown`]) || 0; out[k].tapped += Number(x[`${k}_tapped`]) || 0; }
  }
  return out;
}
