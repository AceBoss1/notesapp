import type { Firestore } from "firebase-admin/firestore";
import { notifyBell } from "./email";
import { clearPins } from "./notice-pins-server";
import { JobsError } from "./jobs";
import { addHireToTeam, hiringTeamFor, type HireTeamResult } from "./jobs-server";
import { cleanAcceptName, cleanOfferTerms, offerDocument, offerExpired, type JobOffer } from "./job-offers";

// Offer letters and contracts on Notes Jobs, on the server (lib/job-offers.ts has the rules and the document). One offer per
// application, in the server-only jobOffers/{applicationId}. The hiring team (the organisation and its HR members) drafts, sends and
// withdraws it; only the applicant accepts or declines it. Offers follow their application's 6-month clock (lib/jobs-server.ts
// startPurge), except an accepted one, which is the record of the hire.

const OFFERS = "jobOffers", APPS = "jobApplications";
type Me = { uid: string };
const lagosDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
const toOffer = (id: string, d: FirebaseFirestore.DocumentData) => { const { purgeAt: _p, ...rest } = d; return { ...(rest as Omit<JobOffer, "id">), id } as JobOffer; };
const OPEN_APP = ["new", "reviewing", "shortlisted", "interview", "offer"];

async function appFor(db: Firestore, appId: unknown) {
  const id = String(appId ?? "");
  if (!/^[A-Za-z0-9_-]{1,260}$/.test(id)) throw new JobsError("That application isn't there any more.", 404);
  const ref = db.doc(`${APPS}/${id}`);
  const a = (await ref.get()).data();
  if (!a) throw new JobsError("That application isn't there any more.", 404);
  return { id, ref, a };
}

// Write or rewrite the draft. A sent offer can't be changed: withdraw it first, so the applicant never sees terms move under them.
export async function saveOffer(db: Firestore, me: Me, appId: unknown, body: Record<string, unknown>, now = new Date()): Promise<JobOffer> {
  const { id, a } = await appFor(db, appId);
  const { org } = await hiringTeamFor(db, me, a.orgUid);
  if (!OPEN_APP.includes(String(a.status))) throw new JobsError("This application is closed, so it can't get an offer.", 409);
  const ref = db.doc(`${OFFERS}/${id}`);
  const cur = (await ref.get()).data();
  if (cur && (cur.status === "sent" || cur.status === "accepted")) throw new JobsError(cur.status === "sent" ? "Withdraw the offer you sent before changing it." : "This offer was accepted.", 409);
  const terms = cleanOfferTerms(body, lagosDay(now));
  const offer: Omit<JobOffer, "id"> = {
    applicationId: id, jobId: String(a.jobId), jobTitle: String(a.jobTitle), orgUid: String(a.orgUid),
    orgName: String(org.displayName || org.username || ""), uid: String(a.uid), candidateName: String(a.name || a.username || ""),
    status: "draft", terms, createdAt: cur?.createdAt ?? now.toISOString(), updatedAt: now.toISOString(), updatedBy: me.uid,
  };
  await ref.set({ ...offer, ...(a.purgeAt ? { purgeAt: a.purgeAt } : {}) });
  return { ...offer, id };
}

export async function sendOffer(db: Firestore, me: Me, appId: unknown, now = new Date()): Promise<JobOffer> {
  const { id, ref: appRef, a } = await appFor(db, appId);
  const { org } = await hiringTeamFor(db, me, a.orgUid);
  if (!OPEN_APP.includes(String(a.status))) throw new JobsError("This application is closed, so it can't get an offer.", 409);
  const ref = db.doc(`${OFFERS}/${id}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new JobsError("Write the offer first.", 404);
  if (cur.status !== "draft") throw new JobsError(cur.status === "sent" ? "This offer was already sent." : "Save the offer again before sending it.", 409);
  if (String(cur.terms?.respondBy) < lagosDay(now)) throw new JobsError("The last day to accept has passed. Choose a new one and save.", 409);
  const orgName = String(org.displayName || org.username || "");
  const document = offerDocument(cur.terms, { orgName, rcNumber: org.org?.rcNumber, candidateName: String(cur.candidateName), date: lagosDay(now) });
  await ref.update({ status: "sent", document, orgName, sentAt: now.toISOString(), sentBy: me.uid, updatedAt: now.toISOString(), updatedBy: me.uid });
  if (a.status !== "offer") await appRef.update({ status: "offer", updatedAt: now.toISOString() });
  await notifyBell({ uid: String(a.uid), type: "job", linkHref: "/profile/applications", message: `${orgName} has sent you an offer for ${a.jobTitle}. Read it and accept or decline on Your job search.`, pin: { key: `offer_${id}`, title: "You have a job offer", text: `${a.jobTitle} at ${orgName}. Accept or decline it.`, act: "Read it" } }).catch(() => {});
  return toOffer(id, (await ref.get()).data()!);
}

export async function withdrawOffer(db: Firestore, me: Me, appId: unknown, now = new Date()): Promise<void> {
  const { id, a } = await appFor(db, appId);
  await hiringTeamFor(db, me, a.orgUid);
  const ref = db.doc(`${OFFERS}/${id}`);
  const cur = (await ref.get()).data();
  if (!cur) throw new JobsError("There's no offer to withdraw.", 404);
  if (cur.status === "accepted") throw new JobsError("This offer was accepted, so it can't be withdrawn here.", 409);
  if (cur.status === "draft") { await ref.delete(); return; }
  if (cur.status !== "sent") return;
  await ref.update({ status: "withdrawn", withdrawnAt: now.toISOString(), updatedAt: now.toISOString(), updatedBy: me.uid });
  await clearPins(db, String(a.uid), `offer_${id}`);
  await notifyBell({ uid: String(a.uid), type: "job", linkHref: "/profile/applications", message: `${cur.orgName} has withdrawn its offer for ${a.jobTitle}.` }).catch(() => {});
}

// The applicant's answer. Accepting needs their full name typed, records it with the time, marks the application Hired and invites them
// to the organisation's team as staff (the same path as marking Hired by hand).
export async function respondToOffer(db: Firestore, uid: string, appId: unknown, b: Record<string, unknown>, now = new Date()): Promise<{ status: "accepted" | "declined"; hire?: HireTeamResult }> {
  const { id, ref: appRef, a } = await appFor(db, appId);
  if (a.uid !== uid) throw new JobsError("That application isn't there any more.", 404);
  const ref = db.doc(`${OFFERS}/${id}`);
  const cur = (await ref.get()).data();
  if (!cur || cur.status === "draft") throw new JobsError("There's no offer to answer.", 404);
  if (cur.status !== "sent") throw new JobsError(cur.status === "withdrawn" ? "The organisation withdrew this offer." : "You've already answered this offer.", 409);
  if (offerExpired({ status: "sent", terms: cur.terms }, lagosDay(now))) throw new JobsError("This offer lapsed: the last day to accept has passed. Message the organisation if you still want it.", 409);
  const tellFirm = (message: string) => notifyBell({ uid: String(a.orgUid), type: "job", linkHref: "/profile/jobs", message }).catch(() => {});
  const who = String(a.name || a.username || "The applicant");
  if (b.accept === true) {
    const acceptedName = cleanAcceptName(b.name);
    await ref.update({ status: "accepted", acceptedName, respondedAt: now.toISOString(), updatedAt: now.toISOString() });
    await ref.update({ purgeAt: null }).catch(() => {});
    await clearPins(db, uid, `offer_${id}`);
    await appRef.update({ status: "hired", updatedAt: now.toISOString() });
    await tellFirm(`${who} accepted your offer for ${a.jobTitle}.`);
    const hire = await addHireToTeam(db, { uid: String(cur.sentBy || a.orgUid) }, id, a, now);
    return { status: "accepted", hire };
  }
  const declineReason = String(b.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  await ref.update({ status: "declined", respondedAt: now.toISOString(), updatedAt: now.toISOString(), ...(declineReason ? { declineReason } : {}) });
  await clearPins(db, uid, `offer_${id}`);
  await tellFirm(`${who} declined your offer for ${a.jobTitle}.${declineReason ? ` They said: "${declineReason}"` : ""}`);
  return { status: "declined" };
}
