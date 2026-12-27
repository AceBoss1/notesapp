import type { Firestore } from "firebase-admin/firestore";
import { setting } from "@/lib/config";
import { canReviewHiring, type Access } from "./admin-access";
import { notifyBell } from "./email";
import { gemModel, realDeps, runAi, type NanaDeps } from "./nana-server";
import { memberTier, type Meter } from "./nana-meter";
import { hiringTeamFor } from "./jobs-server";
import { parseNanaScore, scoreCriteria, type NanaScore } from "./jobs";
import { SCREEN_SYSTEM } from "./careers-server";
import { TEST_PREFIX } from "./careers";
import { PEOPLE_ONLY } from "./shortlist";
import {
  INTENT_MAX, REPLIES_MAX, REPLY_DRAFT_SYSTEM, cleanReplyText, draftPrompt, messagesCopyText, sendAsAllowed, senderLabel,
  type AppKind, type Reply, type ReplyFrom,
} from "./app-replies";
import type { Interview } from "./interviews";

// Replies on job applications (lib/app-replies.ts has the rules). appReplies/{id} (server only; TTL on expireAt, 12 months): one message
// in an application's thread. Reviewers: for #NotesApp's own roles, whoever reviews hiring (lib/admin-access.ts canReviewHiring: super
// admins, the Chief of Staff and People & HR); for a Notes Jobs application, the organisation's hiring team: the organisation account and
// the team members its owner put in HR (jobs-server hiringTeamFor). Owner, 26 Nov 2026: "applications to other firms' jobs stay with
// those firms". The applicant is the person who applied.

export class RepliesError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const COLL = "appReplies";
const KEEP_DAYS = 365;
// side "applicant": the person is reading their own application as its applicant (Your job search), which matters only when they
// also review hiring: on a test application (lib/careers.ts test) the person testing plays both sides, the applicant's there and the
// hiring team's in the team hub. It never gives anyone more than they had.
export type Viewer = { uid: string; access?: Access | null; side?: "applicant" };
export type Ctx = {
  kind: AppKind; appId: string; applicantUid: string; applicantName: string; org: string; orgUid: string | null; title: string; status: string;
  reviewer: boolean; bellType: "team" | "job"; decidedBy: string | null; test: boolean;
};
const safeId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(v);
const isKind = (v: unknown): v is AppKind => v === "career" || v === "job";
const standInAllowed = () => !!setting("NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST");

export async function context(db: Firestore, v: Viewer, kind: unknown, appId: unknown): Promise<Ctx> {
  if (!isKind(kind) || !safeId(appId)) throw new RepliesError("Which application?");
  if (kind === "career") {
    const a = (await db.doc(`careerApplications/${appId}`).get()).data();
    if (!a) throw new RepliesError("That application isn't there any more.", 404);
    const reviewer = canReviewHiring(v.access) && !(v.side === "applicant" && a.uid === v.uid);
    if (!reviewer && a.uid !== v.uid) throw new RepliesError("Only the applicant and the hiring team can see this.", 403);
    return { kind, appId, applicantUid: String(a.uid), applicantName: String(a.name ?? ""), org: "#NotesApp", orgUid: null, title: String(a.roleTitle ?? "the role"), status: String(a.status ?? ""), reviewer, bellType: "team", decidedBy: a.decidedBy ? String(a.decidedBy) : null, test: a.test === true };
  }
  const a = (await db.doc(`jobApplications/${appId}`).get()).data();
  if (!a) throw new RepliesError("That application isn't there any more.", 404);
  let reviewer = false;
  if (a.uid !== v.uid) {
    await hiringTeamFor(db, { uid: v.uid }, a.orgUid).catch(() => { throw new RepliesError("Only the applicant and the organisation's hiring team can see this.", 403); });
    reviewer = true;
  }
  const org = (await db.doc(`users/${a.orgUid}`).get()).data() ?? {};
  return { kind, appId, applicantUid: String(a.uid), applicantName: String(a.name ?? ""), org: String(org.displayName || org.username || "The organisation"), orgUid: String(a.orgUid), title: String(a.jobTitle ?? "the job"), status: String(a.status ?? ""), reviewer, bellType: "job", decidedBy: null, test: false };
}

const toReply = (id: string, d: FirebaseFirestore.DocumentData, forReviewer: boolean): Reply => ({
  id, kind: d.kind, applicationId: String(d.applicationId), from: d.from as ReplyFrom, text: String(d.text ?? ""), createdAt: String(d.createdAt ?? ""),
  label: String(d.label ?? ""),
  // The applicant sees @username only on a reply sent as a person; who pressed send on an HR or Nana-HR reply stays with the reviewers.
  ...(d.byUsername && (forReviewer || d.from === "me") ? { byUsername: String(d.byUsername) } : {}),
  ...(forReviewer && d.messagesCid ? { inMessages: true } : {}),
});

// A reply on #NotesApp's own roles sent as yourself also goes to your Messages chat with the applicant (lib/app-replies.ts
// messagesCopyText). It's an ordinary message from your account (lib/messages-server.ts sendMessage), so every member rule holds: an
// under-18 applicant gets it only if they follow you, and a block stops it. When it can't go, the reply is still on their application
// and the note says why. Never on a test application (the person testing is the applicant) or a firm's job (firms don't answer as people).
async function copyToMessages(db: Firestore, v: Viewer, c: Ctx, text: string, now: Date): Promise<{ copied: boolean; note: string; href?: string; cid?: string }> {
  try {
    const { sendMessage } = await import("./messages-server"); // loaded here, like the other heavy modules
    const r = await sendMessage(db, v.uid, c.applicantUid, { text: messagesCopyText(c.title, text) }, now);
    return { copied: true, note: "Also in your Messages chat with them.", href: `/messages/${r.conversationId}`, cid: r.conversationId };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const why = /only gets messages from people they follow/i.test(msg)
      ? "they only take messages from people they follow (under-18 members always do)"
      : msg.replace(/\.$/, "").toLowerCase() || "Messages couldn't take it";
    return { copied: false, note: `Sent on their application, but not to Messages: ${why}.` };
  }
}

const appPath = (kind: AppKind, appId: string) => `${kind === "career" ? "careerApplications" : "jobApplications"}/${appId}`;

// The hiring team has read an application's conversation (the #Nana-HR inboxes, lib/hr-inbox-server.ts): hrReadAt/hrReadBy on the
// application itself, careerApplications or jobApplications, both server-only (firestore.rules) and left out of the applicant's own
// lists (careers-server myCareerApplications, jobs-server myApplications) and data export, so read state stays with the team. One stamp
// for the whole team, like a shared inbox: whoever reads it reads it for everyone.
export async function markHrRead(db: Firestore, kind: AppKind, appId: string, uid: string, now = new Date()): Promise<void> {
  await db.doc(appPath(kind, appId)).update({ hrReadAt: now.toISOString(), hrReadBy: uid }).catch(() => {});
}

// Who hears that an applicant replied: the people with the hiring privilege for that role, each with a link to their inbox. On
// #NotesApp's roles, everyone canReviewHiring (not only whoever last moved it on), into Admin → #Nana-HR inbox; read from the staff
// accounts, falling back to whoever decided on it if they can't be listed. On a firm's job, its hiring team (hiringTeamFor: the
// organisation account and its HR members) into the firm's inbox; never a kid's or teen's account (they can't be on a hiring team).
async function hiringBells(db: Firestore, c: Ctx): Promise<{ uids: string[]; href: string }> {
  if (c.kind === "career") {
    const href = `/admin/hr-inbox?id=${encodeURIComponent(c.appId)}`;
    if (c.test) return { uids: [c.applicantUid], href }; // a test application's bells stay with the person testing
    try {
      const { staffAccounts } = await import("./admin-access-server"); // loaded here: it pulls in firebase-admin/auth
      return { uids: (await staffAccounts()).filter((s) => canReviewHiring(s.access)).map((s) => s.uid), href };
    } catch {
      return { uids: c.decidedBy ? [c.decidedBy] : [], href };
    }
  }
  const org = String(c.orgUid);
  const href = `/profile/jobs/hr-inbox?org=${encodeURIComponent(org)}&id=${encodeURIComponent(c.appId)}`;
  const members = (await db.collection("orgMembers").where("orgUid", "==", org).where("hr", "==", true).get()).docs.map((d) => String(d.data().memberUid ?? "")).filter(Boolean);
  const { isKidUid } = await import("./kids");
  const ids = Array.from(new Set([org, ...members])).filter((u) => !isKidUid(u));
  const users = ids.length ? await db.getAll(...ids.map((u) => db.doc(`users/${u}`))) : [];
  return { uids: users.filter((u) => u.id === org || (u.exists && u.data()?.kid !== true && u.data()?.teen !== true)).map((u) => u.id), href };
}

export async function listReplies(db: Firestore, v: Viewer, kind: unknown, appId: unknown, o: { markRead?: boolean; now?: Date } = {}): Promise<{ replies: Reply[]; reviewer: boolean; org: string; username: string; interviews: Interview[] }> {
  const c = await context(db, v, kind, appId);
  // A reviewer opening the conversation (in an inbox, the team hub or the firm's job page) has read it, so it leaves the unread count.
  if (c.reviewer && o.markRead !== false) await markHrRead(db, c.kind, c.appId, v.uid, o.now);
  const snap = await db.collection(COLL).where("kind", "==", c.kind).where("applicationId", "==", c.appId).get();
  const replies = snap.docs.map((d) => toReply(d.id, d.data(), c.reviewer)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  const me = c.reviewer ? (await db.doc(`users/${v.uid}`).get()).data() : null;
  const interviews = await (await import("./interviews-server")).interviewsFor(db, c.kind, c.appId); // loaded here: it imports this file
  return { replies, reviewer: c.reviewer, org: c.org, username: String(me?.username ?? ""), interviews };
}

export async function sendReply(db: Firestore, v: Viewer, input: { kind?: unknown; id?: unknown; as?: unknown; text?: unknown }, now = new Date()): Promise<Reply> {
  const c = await context(db, v, input.kind, input.id);
  const text = cleanReplyText(input.text);
  if (!text) throw new RepliesError("Write your message first.");
  const count = (await db.collection(COLL).where("kind", "==", c.kind).where("applicationId", "==", c.appId).count().get()).data().count;
  if (count >= REPLIES_MAX) throw new RepliesError("This conversation is full. Carry on by message or email.", 409);
  let from: ReplyFrom, byUsername = "";
  if (c.reviewer) {
    // A firm answers as HR, as itself or with a Nana-HR draft, never as a team member's @username; "owner" is only for a firm.
    if (!sendAsAllowed(c.kind, input.as)) throw new RepliesError(c.kind === "job" ? `Choose who it's from: HR, ${c.org} or a Nana-HR draft.` : "Choose who it's from: HR, Nana-HR or you.");
    from = input.as;
    byUsername = String((await db.doc(`users/${v.uid}`).get()).data()?.username ?? "");
    if (from === "me" && !byUsername) throw new RepliesError("Set a username on your profile to reply as yourself, or reply as HR.");
  } else {
    from = "applicant";
  }
  const label = senderLabel(from, c.org, byUsername, c.applicantName);
  const ref = db.collection(COLL).doc();
  const doc = {
    kind: c.kind, applicationId: c.appId, applicantUid: c.applicantUid, orgUid: c.orgUid, from, text, label, byUid: v.uid,
    ...(byUsername ? { byUsername } : {}), createdAt: now.toISOString(), expireAt: new Date(now.getTime() + KEEP_DAYS * 86_400_000),
  };
  await ref.set(doc);
  await db.doc(appPath(c.kind, c.appId)).update({
    lastReplyAt: now.toISOString(), lastReplyFrom: from === "applicant" ? "applicant" : "team",
    ...(c.reviewer ? { hrReadAt: now.toISOString(), hrReadBy: v.uid } : {}), // answering means it's been read
  }).catch(() => {});
  let messages: Reply["messages"];
  if (c.reviewer) {
    await notifyBell({ uid: c.applicantUid, type: c.bellType, linkHref: "/profile/applications", message: `${c.test ? TEST_PREFIX : ""}${label} replied about your application for ${c.title}.` }).catch(() => {});
    if (from === "me" && c.kind === "career" && !c.test && c.applicantUid !== v.uid) {
      const copy = await copyToMessages(db, v, c, text, now);
      if (copy.cid) await ref.update({ messagesCid: copy.cid }).catch(() => {});
      messages = { copied: copy.copied, note: copy.note, ...(copy.href ? { href: copy.href } : {}) };
    }
  } else {
    const { uids, href } = await hiringBells(db, c).catch(() => ({ uids: [] as string[], href: "" }));
    const message = `${c.test ? TEST_PREFIX : ""}${c.applicantName || "An applicant"} replied about ${c.title}${c.kind === "job" ? ` at ${c.org}` : ""}.`;
    // On a test application the person testing is both sides, so they hear it too.
    for (const uid of uids) if (uid !== v.uid || c.test) await notifyBell({ uid, type: c.bellType, linkHref: href, message }).catch(() => {});
  }
  const reply = toReply(ref.id, { ...doc, ...(messages?.href ? { messagesCid: true } : {}) }, c.reviewer);
  return messages ? { ...reply, messages } : reply;
}

// A reply drafted by Nana-HR from the reviewer's instruction, for them to read, edit and send. Nothing is sent or saved here.
export async function draftReply(db: Firestore, v: Viewer, input: { kind?: unknown; id?: unknown; intent?: unknown }, deps: NanaDeps = realDeps()): Promise<{ draft: string }> {
  const c = await context(db, v, input.kind, input.id);
  if (!c.reviewer) throw new RepliesError("Only the hiring team can ask Nana-HR for a draft.", 403);
  const intent = cleanReplyText(input.intent, INTENT_MAX);
  if (!intent) throw new RepliesError("Tell Nana-HR what to say, like \"invite them to a 30-minute call on Tuesday at 10am\".");
  const snap = await db.collection(COLL).where("kind", "==", c.kind).where("applicationId", "==", c.appId).get();
  const thread = snap.docs.map((d) => d.data()).sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? -1 : 1)).map((d) => ({ from: String(d.label), text: String(d.text) }));
  const I = await import("./interviews-server");
  const { interviewWhen } = await import("./interviews");
  const interviews = (await I.interviewsFor(db, c.kind, c.appId)).filter((i) => i.status === "scheduled" && i.endAt > new Date().toISOString())
    .map((i) => ({ when: interviewWhen(i), link: I.roomLink(i.roomId) }));
  const content = draftPrompt({ org: c.org, title: c.title, applicantName: c.applicantName, status: c.status, intent, thread, interviews });
  const now = deps.now();
  // Our own roles: the team's allowance (like Nana-HR's summaries). A firm: the reviewer's own Nana allowance.
  const meter: Meter | undefined = c.kind === "job" ? { uid: v.uid, tier: await memberTier(db, v.uid), gem: "pearl", effort: "low" } : undefined;
  const ran = await runAi(db, deps, now, v.uid, { system: [{ type: "text", text: REPLY_DRAFT_SYSTEM }], messages: [{ role: "user", content }], maxTokens: 400, model: gemModel("pearl"), effort: "low" }, 200, meter);
  if (!ran.completion) {
    if (standInAllowed() && !ran.notice) return { draft: `Hello ${c.applicantName.split(" ")[0] || "there"}, thank you for applying for ${c.title}. (Stand-in draft: no AI key here.) ${intent}` };
    throw new RepliesError(ran.notice ?? "Nana-HR couldn't draft that just now. Write it yourself, or try again later.", 503);
  }
  if (ran.completion.refused || !ran.completion.text.trim()) throw new RepliesError("Nana-HR couldn't draft that one. Please write it yourself.", 422);
  return { draft: ran.completion.text.trim().slice(0, 2_000) };
}

// When an application goes (its role or job deleted, the account erased), its conversation goes with it.
export async function deleteRepliesFor(db: Firestore, kind: AppKind, appIds: string[]): Promise<number> {
  let n = 0;
  for (const id of appIds) {
    const snap = await db.collection(COLL).where("kind", "==", kind).where("applicationId", "==", id).get();
    for (const d of snap.docs) { await d.ref.delete(); n++; }
    const ivs = await db.collection("interviews").where("applicationId", "==", id).get(); // its interview bookings too (the rooms stay in Messages)
    for (const d of ivs.docs) if (d.data().kind === kind) await d.ref.delete();
  }
  return n;
}

// Nana-HR's scores on a Notes Jobs application (lib/jobs.ts parseNanaScore): 1 to 5 on each requirement with the words they rest on, and
// overall, from the written application only. For the firm's hiring team, beside its own scorecards; never shown to the applicant.
export const NANA_SCORE_SYSTEM = `You are Nana-HR, the hiring helper on #NotesApp. You score ONE written job application against the job's requirements, as a starting point for the people who decide. Rules you never break:
- Score each requirement listed from 1 (nothing in the application shows it) to 5 (the application shows it clearly and strongly). Use only what the applicant wrote. Where the application says nothing about a requirement, score it 1 and say "nothing in the application".
- For each score, give the evidence: the applicant's own words in quotation marks, at most 25 words.
- Give an overall score from 1 to 5 for how well the written application shows the requirements as a whole.
- Never recommend hiring or rejecting, never compare with other applicants, never guess beyond the text.
- Never mention, use or infer ethnic group, state of origin, religion, sex, age, disability, marital status, family or appearance.
- Answer with JSON only, no other text: {"ratings":[{"criterion":"<the requirement, exactly as listed>","score":<1-5>,"evidence":"<quote>"}],"overall":<1-5>}`;

export async function nanaScoreJobApplication(db: Firestore, v: Viewer, appId: unknown, deps: NanaDeps = realDeps()): Promise<NanaScore> {
  if (!safeId(appId)) throw new RepliesError("Which application?");
  const ref = db.doc(`jobApplications/${appId}`);
  const a = (await ref.get()).data();
  if (!a) throw new RepliesError("That application isn't there any more.", 404);
  await hiringTeamFor(db, { uid: v.uid }, a.orgUid).catch(() => { throw new RepliesError("Only the organisation's hiring team can do that.", 403); });
  if (a.noNana === true) throw new RepliesError(PEOPLE_ONLY, 409);
  const job = (await db.doc(`jobs/${a.jobId}`).get()).data();
  if (!job) throw new RepliesError("That job isn't there any more.", 404);
  const criteria = scoreCriteria((job.requirements as string[]) ?? []);
  if (!criteria.length) throw new RepliesError("Add what you're looking for to the job first: Nana-HR scores against it.", 409);
  const user = `ROLE: ${job.title}\nREQUIREMENTS:\n${criteria.map((r) => `- ${r}`).join("\n")}\n\nAPPLICATION (from the applicant, as written):\nCity: ${a.city || "not given"}\nLinks: ${((a.links as string[]) ?? []).join(", ") || "none"}\nWhy this job and what they'd bring:\n${a.coverNote}`;
  const now = deps.now();
  const meter: Meter = { uid: v.uid, tier: await memberTier(db, v.uid), gem: "pearl", effort: "low" };
  const ran = await runAi(db, deps, now, v.uid, { system: [{ type: "text", text: NANA_SCORE_SYSTEM }], messages: [{ role: "user", content: user }], maxTokens: 900, model: gemModel("pearl"), effort: "low" }, 200, meter);
  let score: NanaScore | null = null;
  if (ran.completion && !ran.completion.refused && ran.completion.text.trim()) score = parseNanaScore(ran.completion.text, criteria, now.toISOString());
  else if (!ran.completion && standInAllowed() && !ran.notice) score = { ratings: criteria.map((c) => ({ criterion: c, score: 3, evidence: "stand-in score: no AI key here" })), overall: 3, at: now.toISOString() };
  else throw new RepliesError(ran.notice ?? "Nana-HR couldn't score this just now. Try again later.", 503);
  if (!score) throw new RepliesError("Nana-HR's answer couldn't be read as scores. Try again.", 503);
  await ref.update({ nanaScore: score });
  return score;
}

// Nana-HR's screening summary of a Notes Jobs application, for the firm's hiring team (the team hub has the same for #NotesApp's own
// roles): each stated requirement met, not met or unclear, with the applicant's own words. No ranking, scoring or recommendation
// (careers-server SCREEN_SYSTEM). Paid from the reviewer's Nana allowance; kept on the application, never shown to the applicant.
export async function summariseJobApplication(db: Firestore, v: Viewer, appId: unknown, deps: NanaDeps = realDeps()): Promise<{ text: string; at: string }> {
  if (!safeId(appId)) throw new RepliesError("Which application?");
  const ref = db.doc(`jobApplications/${appId}`);
  const a = (await ref.get()).data();
  if (!a) throw new RepliesError("That application isn't there any more.", 404);
  await hiringTeamFor(db, { uid: v.uid }, a.orgUid).catch(() => { throw new RepliesError("Only the organisation's hiring team can do that.", 403); });
  if (a.noNana === true) throw new RepliesError(PEOPLE_ONLY, 409);
  const job = (await db.doc(`jobs/${a.jobId}`).get()).data();
  if (!job) throw new RepliesError("That job isn't there any more.", 404);
  const user = `ROLE: ${job.title}\nREQUIREMENTS:\n${(job.requirements as string[]).map((r) => `- ${r}`).join("\n")}\n\nAPPLICATION (from the applicant, as written):\nCity: ${a.city || "not given"}\nLinks: ${((a.links as string[]) ?? []).join(", ") || "none"}\nWhy this job and what they'd bring:\n${a.coverNote}`;
  const now = deps.now();
  const meter: Meter = { uid: v.uid, tier: await memberTier(db, v.uid), gem: "pearl", effort: "low" };
  const ran = await runAi(db, deps, now, v.uid, { system: [{ type: "text", text: SCREEN_SYSTEM }], messages: [{ role: "user", content: user }], maxTokens: 900, model: gemModel("pearl"), effort: "low" }, 200, meter);
  let text = "";
  if (ran.completion && !ran.completion.refused && ran.completion.text.trim()) text = ran.completion.text.trim().slice(0, 4000);
  else if (!ran.completion && standInAllowed() && !ran.notice) text = (job.requirements as string[]).map((r) => `${r}: Unclear (stand-in summary: no AI key here)`).join("\n");
  else throw new RepliesError(ran.notice ?? "Nana-HR couldn't write a summary just now. Try again later.", 503);
  const summary = { text, at: now.toISOString() };
  await ref.update({ summary });
  return summary;
}

