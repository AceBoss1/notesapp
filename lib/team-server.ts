import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { getUserEmail } from "./firebase-admin";
import { listStaff } from "./admin-access-server";
import { notifyBell, sendEmail } from "./email";
import { reportCounts } from "./reports-server";
import { storedTraction } from "./traction-server";
import type { Traction } from "./traction";
import { createGroup, sendGroupMessage, syncMembers, syncTeamRoom, type GroupDeps } from "./groups-server";
import {
  TeamError, canSeeMeeting, cleanItem, cleanMeeting, cleanComment, cleanReview, focusLines, buildMorningSummary, bucketWeeks, weekStart, weekEnd, lagosDay, lagosParts, type Review, type TeamComment, type WeekNumbers, MEETING_STATUSES, type Meeting, type MeetingStatus, cleanMilestone, metricValue, statusEffects, lagosDate, addDays,
  milestoneProgress, type Milestone, type TeamItem, type Status, workReminders, workReminderLine, ownersOf, nextMonthly,
} from "./team";
import { SITE_URL } from "@/lib/host";
import { relayConfigured } from "./rooms-relay-server";
import { getRoomSettings } from "./rooms-server";

// Server side of the team hub. Everything lives in two server-only collections (teamItems, teamMilestones); only signed-in admins reach
// them, through /api/admin/team.
const ITEMS = "teamItems", MILESTONES = "teamMilestones", MEETINGS = "teamMeetings";

export type Person = { uid: string; name: string; email: string; depts?: string[] };
export type Signal = { id: string; label: string; count: number; href: string; urgent?: boolean };

// Everyone with staff access (any role), with a readable name. Read from the accounts and cached for a minute (lib/admin-access-server.ts).
export async function listTeamPeople(db: Firestore): Promise<Person[]> {
  return (await listStaff(db)).map((p) => ({ uid: p.uid, name: p.name, email: p.email, depts: p.depts }));
}

// The platform numbers, from the stored snapshot that /admin/traction also uses (counted at most once an hour).
export async function cachedTraction(db: Firestore): Promise<Traction> {
  return storedTraction(db);
}

// What is waiting for the team in the queues that already exist. Each count is read on its own, so one failing never hides the rest.
export async function teamSignals(db: Firestore): Promise<Signal[]> {
  const count = async (q: { count(): { get(): Promise<{ data(): { count: number } }> } }) => (await q.count().get()).data().count;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const jobs: Promise<Signal | null>[] = [
    reportCounts(db).then((c) => (c.open > 0 ? { id: "reports", label: c.overdue > 0 ? `Reports (${c.overdue} overdue, ${c.urgent} urgent)` : c.urgent > 0 ? `Reports (${c.urgent} urgent)` : "Reports to review", count: c.open, href: "/admin/reports", urgent: c.urgent > 0 } : null)),
    count(db.collection("badgeRequests").where("status", "==", "pending")).then((n) => (n > 0 ? { id: "badges", label: "Gold badge applications", count: n, href: "/admin/users" } : null)),
    count(db.collection("users").where("org.rcStatus", "==", "unverified")).then((n) => (n > 0 ? { id: "orgs", label: "Organisations to verify", count: n, href: "/admin/organisations" } : null)),
    count(db.collection("leads").where("status", "==", "new")).then((n) => (n > 0 ? { id: "leads", label: "New contact messages and leads", count: n, href: "/admin/leads" } : null)),
    count(db.collection("ledger").where("status", "==", "disputed")).then((n) => (n > 0 ? { id: "disputes", label: "Disputed payouts", count: n, href: "/admin/payments", urgent: true } : null)),
    count(db.collection("errorLogs").where("lastSeenAt", ">=", since)).then((n) => (n > 0 ? { id: "errors", label: "Errors in the last 24 hours", count: n, href: "/admin/errors" } : null)),
    // A standing reminder (owner, 22 Oct 2026): the Cloudflare relay for audio rooms is built (v0.124.0) and stays off until its keys are
    // set (lib/rooms.ts, docs/ENVIRONMENT.md, HANDOVER item 96). It goes away by itself once they are; after that, relay trouble shows on
    // /status ("Audio rooms relay"), never here, and switching the relay off in Admin → Limits doesn't nag either.
    relayConfigured() ? Promise.resolve(null) : getRoomSettings(db).then((s) => ({
      id: "rooms-relay", label: `Audio rooms run phone to phone (up to ${s.p2pListeners} listeners): the Cloudflare relay is built and switches on when CLOUDFLARE_REALTIME_APP_ID and _TOKEN are set in Vercel (up to ${s.relayListeners.toLocaleString("en-GB")})`,
      count: 1, href: "/admin/limits",
    })),
  ];
  const settled = await Promise.allSettled(jobs);
  return settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
}

export async function listTeam(db: Firestore) {
  const [itemsSnap, msSnap] = await Promise.all([
    db.collection(ITEMS).orderBy("createdAt", "desc").limit(500).get(),
    db.collection(MILESTONES).orderBy("endsOn", "desc").limit(100).get(),
  ]);
  const cutoff = addDays(lagosDate(), -30);
  const items = itemsSnap.docs.map((d) => ({ ...(d.data() as Omit<TeamItem, "id">), id: d.id })).filter((i) => i.status !== "done" || (i.doneAt || "").slice(0, 10) >= cutoff);
  const milestones = msSnap.docs.map((d) => ({ ...(d.data() as Omit<Milestone, "id">), id: d.id }));
  return { items, milestones };
}

const DEFAULTS = { detail: "", ownerUid: "", ownerUids: [] as string[], repeat: "", status: "todo", horizon: "week", due: "", blockedReason: "", decisionQuestion: "", decidedNote: "" } as const;

// Tells each person they have been given a work item (never the person who did it).
async function tellAssignees(db: Firestore, actorUid: string, uids: string[], title: string, due: string, only = uids) {
  const to = only.filter((u) => u && u !== actorUid);
  if (!to.length) return;
  const people = await listTeamPeople(db).catch(() => [] as Person[]);
  const others = (n: number) => (n > 0 ? ` with ${n} other${n === 1 ? "" : "s"}` : "");
  await Promise.all(to.map((uid) => notifyBell({ uid, type: "team", linkHref: "/admin/team", message: `${nameIn(people, actorUid)} assigned you “${title}”${others(uids.length - 1)}${due ? ` (due ${due})` : ""}.` }).catch(() => {})));
}

export async function createItem(db: Firestore, adminUid: string, body: Record<string, unknown>) {
  const now = new Date().toISOString();
  const c = cleanItem(body, false);
  const status = (c.status ?? "todo") as Status;
  if (status === "blocked" && !c.blockedReason) throw new TeamError("Say what it is blocked on.");
  const item = { ...DEFAULTS, ...c, status, createdByUid: adminUid, createdAt: now, updatedAt: now, doneAt: status === "done" ? now : "" };
  if (status === "decision" && !item.decisionQuestion) item.decisionQuestion = item.title ?? "";
  const ref = await db.collection(ITEMS).add(item);
  await tellAssignees(db, adminUid, item.ownerUids ?? [], String(item.title ?? ""), String(item.due ?? ""));
  return { id: ref.id };
}

// `at` is the time of the change (a parameter so tests can pin the clock; the route passes nothing).
export async function updateItem(db: Firestore, id: string, body: Record<string, unknown>, actorUid = "", at = new Date()) {
  const ref = db.doc(`${ITEMS}/${id}`);
  const snap = await ref.get();
  if (!snap.exists) throw new TeamError("That item no longer exists.", 404);
  const prev = snap.data() as TeamItem;
  const now = at.toISOString();
  const c = cleanItem(body, true);
  const next = { ...prev, ...c } as TeamItem;
  if (next.status === "blocked" && !next.blockedReason) throw new TeamError("Say what it is blocked on.");
  if (next.status === "decision" && !next.decisionQuestion) next.decisionQuestion = next.title;
  if (c.status && c.status !== "blocked" && !("blockedReason" in body)) next.blockedReason = c.status === "done" ? next.blockedReason : "";
  // A monthly item marked done stays open: the due date moves on a month and its reminders start again.
  const rolls = next.repeat === "monthly" && c.status === "done" && prev.status !== "done";
  if (rolls) Object.assign(c, { status: "todo", due: nextMonthly(next.due, lagosDate(at)), lastDoneAt: now });
  // A new date or new people start the deadline reminders afresh.
  const before = ownersOf(prev), after = c.ownerUids ?? before;
  const added = after.filter((u) => !before.includes(u));
  const fresh = ("due" in c && c.due !== prev.due) || added.length > 0;
  const patch = { ...c, ...(next.decisionQuestion !== prev.decisionQuestion ? { decisionQuestion: next.decisionQuestion } : {}), blockedReason: rolls ? "" : next.blockedReason, ...(rolls ? {} : statusEffects(next.status, prev.status, now)), ...(fresh ? { remindedDays: [] } : {}), updatedAt: now };
  await ref.update(patch);
  if (added.length) await tellAssignees(db, actorUid, after, next.title, String(c.due ?? next.due), added); // only the people just added
  return rolls ? { rolledTo: String(c.due) } : {};
}

export async function deleteItem(db: Firestore, id: string) {
  await db.doc(`${ITEMS}/${id}`).delete();
}

export async function createMilestone(db: Firestore, adminUid: string, body: Record<string, unknown>) {
  const c = cleanMilestone(body);
  const baseline = c.mode === "gain" ? metricValue(await cachedTraction(db), c.metric) : 0;
  const ref = await db.collection(MILESTONES).add({ ...c, baseline, createdByUid: adminUid, createdAt: new Date().toISOString() });
  return { id: ref.id };
}

export async function deleteMilestone(db: Firestore, id: string) {
  await db.doc(`${MILESTONES}/${id}`).delete();
}

// ---- Meetings ----------------------------------------------------------------------------------------------------------------------
export async function listMeetings(db: Firestore): Promise<Meeting[]> {
  const snap = await db.collection(MEETINGS).orderBy("startsAt", "desc").limit(40).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Meeting, "id">), id: d.id }));
}

export async function getMeeting(db: Firestore, id: string): Promise<Meeting> {
  const d = await db.doc(`${MEETINGS}/${id}`).get();
  if (!d.exists) throw new TeamError("That meeting wasn't found.", 404);
  return { ...(d.data() as Omit<Meeting, "id">), id: d.id };
}

export async function meetingActions(db: Firestore, meetingId: string): Promise<TeamItem[]> {
  const snap = await db.collection(ITEMS).where("meetingId", "==", meetingId).limit(100).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TeamItem, "id">), id: d.id })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// Schedules a meeting: its own room in the group chat (every team member in it, the agenda as the first message, which also rings their bell).
export async function createMeeting(db: Firestore, adminUid: string, body: Record<string, unknown>, teamUids: string[], now = new Date(), deps?: GroupDeps) {
  const c = cleanMeeting(body);
  // Only the people ticked are invited (and only staff). Without a list the whole team is invited, as before.
  const chosen = Array.isArray(body.memberUids) ? (body.memberUids as unknown[]).map(String).filter((u) => teamUids.includes(u)) : teamUids;
  const memberUids = Array.from(new Set([adminUid, ...chosen]));
  if (memberUids.length < 2) throw new TeamError("Choose at least one other person to invite.");
  const ref = db.collection(MEETINGS).doc();
  const room = await createGroup(db, adminUid, { title: c.title, memberUids: memberUids.filter((u) => u !== adminUid), scope: "team", id: `meeting_${ref.id}`, meetingId: ref.id }, now, deps);
  const meeting: Omit<Meeting, "id"> = { ...c, memberUids, conversationId: room.id, status: "scheduled", notes: "", decisions: [], createdByUid: adminUid, createdAt: now.toISOString(), endedAt: "" };
  await ref.set(meeting);
  const when = new Date(c.startsAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", hour12: true, minute: "2-digit" });
  await sendGroupMessage(db, adminUid, room.id, { text: `Meeting: ${c.title}\n${when} (Lagos time)${c.agenda ? `\n\nAgenda:\n${c.agenda}` : ""}` }, now, undefined, deps).catch(() => {});
  return { id: ref.id, conversationId: room.id };
}

export async function updateMeeting(db: Firestore, id: string, body: Record<string, unknown>, now = new Date()) {
  const m = await getMeeting(db, id);
  const patch: Record<string, unknown> = {};
  if ("agenda" in body) patch.agenda = String(body.agenda ?? "").trim().slice(0, 2000);
  if ("notes" in body) patch.notes = String(body.notes ?? "").trim().slice(0, 2000);
  if (typeof body.status === "string") {
    if (!MEETING_STATUSES.includes(body.status as MeetingStatus)) throw new TeamError("Unknown meeting status.");
    patch.status = body.status;
    patch.endedAt = body.status === "done" ? now.toISOString() : "";
  }
  if (Object.keys(patch).length) await db.doc(`${MEETINGS}/${m.id}`).update(patch);
}

export async function addDecision(db: Firestore, id: string, adminUid: string, text: unknown, now = new Date()) {
  const t = String(text ?? "").trim().slice(0, 500);
  if (!t) throw new TeamError("Write down what was decided.");
  const m = await getMeeting(db, id);
  await db.doc(`${MEETINGS}/${m.id}`).update({ decisions: FieldValue.arrayUnion({ text: t, at: now.toISOString(), byUid: adminUid }) });
}

export async function removeDecision(db: Firestore, id: string, at: unknown) {
  const m = await getMeeting(db, id);
  await db.doc(`${MEETINGS}/${m.id}`).update({ decisions: m.decisions.filter((d) => d.at !== at) });
}

// An action agreed in a meeting becomes a work item with the meeting's id on it (due date and owner as given).
export async function addMeetingAction(db: Firestore, adminUid: string, meetingId: string, body: Record<string, unknown>) {
  const m = await getMeeting(db, meetingId);
  return createItem(db, adminUid, { title: body.title, ownerUid: body.ownerUid, due: body.due, horizon: "week", status: "todo", detail: `From the meeting "${m.title}".`, meetingId: m.id });
}

// Keeps the standing Team room and the room of each upcoming meeting in step with who is on the team now.
export async function syncTeamRooms(db: Firestore, me: string, teamUids: string[], deps?: GroupDeps) {
  await syncTeamRoom(db, me, teamUids, new Date(), deps);
  const open = (await listMeetings(db)).filter((m) => m.status !== "done");
  // A meeting keeps its own invited people (those who are still on the team); older meetings follow the whole team.
  await Promise.all(open.map((m) => syncMembers(db, m.conversationId, m.memberUids ? m.memberUids.filter((u) => teamUids.includes(u)) : teamUids)));
}

// ---- Comments on items (stored under `discussion`: a subcollection named `comments` would be world-readable through the collection-group rule for journal comments) ---------------------------------------------------------------------------------------------------------------
const nameIn = (people: Person[], uid: string) => people.find((p) => p.uid === uid)?.name ?? "A teammate";
const siteUrl = () => SITE_URL;

export async function listComments(db: Firestore, itemId: string): Promise<TeamComment[]> {
  const snap = await db.collection(`${ITEMS}/${itemId}/discussion`).orderBy("createdAt").limit(200).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TeamComment, "id">), id: d.id }));
}

// A comment goes under the item; the owner and whoever created it (unless they wrote it) get a bell.
export async function addComment(db: Firestore, adminUid: string, itemId: string, text: unknown, people: Person[], now = new Date(), notify = notifyBell) {
  const t = cleanComment(text);
  const ref = db.doc(`${ITEMS}/${itemId}`);
  const item = (await ref.get()).data() as TeamItem | undefined;
  if (!item) throw new TeamError("That item no longer exists.", 404);
  const c = await ref.collection("discussion").add({ byUid: adminUid, text: t, createdAt: now.toISOString() });
  await ref.update({ commentCount: FieldValue.increment(1) });
  const who = Array.from(new Set([...ownersOf(item), item.createdByUid].filter((u) => u && u !== adminUid)));
  await Promise.all(who.map((uid) => notify({ uid, type: "team", linkHref: "/admin/team", message: `${nameIn(people, adminUid)} commented on “${item.title}”: ${t.slice(0, 100)}` }).catch(() => {})));
  return { id: c.id };
}

export async function deleteComment(db: Firestore, adminUid: string, itemId: string, commentId: string) {
  const ref = db.doc(`${ITEMS}/${itemId}/discussion/${commentId}`);
  const c = (await ref.get()).data();
  if (!c) return;
  if (c.byUid !== adminUid) throw new TeamError("You can only delete your own comments.", 403);
  await ref.delete();
  await db.doc(`${ITEMS}/${itemId}`).update({ commentCount: FieldValue.increment(-1) }).catch(() => {});
}

// ---- Each person's choice for the morning summary (both on until switched off) --------------------------------------------------------------
export type TeamPrefs = { morningEmail: boolean; morningBell: boolean };
export async function getTeamPrefs(db: Firestore, uid: string): Promise<TeamPrefs> {
  const p = (await db.doc(`userPrefs/${uid}`).get()).data();
  return { morningEmail: p?.teamMorningEmail !== false, morningBell: p?.teamMorningBell !== false };
}
export async function setTeamPrefs(db: Firestore, uid: string, body: Record<string, unknown>) {
  const patch: Record<string, boolean> = {};
  if (typeof body.morningEmail === "boolean") patch.teamMorningEmail = body.morningEmail;
  if (typeof body.morningBell === "boolean") patch.teamMorningBell = body.morningBell;
  if (Object.keys(patch).length) await db.doc(`userPrefs/${uid}`).set({ uid, ...patch }, { merge: true });
}

// ---- The morning summary ----------------------------------------------------------------------------------------------------------------------
export type DigestDeps = {
  email: (to: string, mail: { subject: string; text: string; label: string; url: string }) => Promise<void>;
  bell: (uid: string, message: string) => Promise<void>;
  emailOf: (uid: string) => Promise<string | null>;
  people: () => Promise<Person[]>;
};
const defaultDigestDeps = (db: Firestore): DigestDeps => ({
  email: async (to, m) => { await sendEmail({ to, subject: m.subject, text: m.text, action: { label: m.label, url: m.url } }); },
  bell: async (uid, message) => notifyBell({ uid, type: "team", linkHref: "/admin/team", message }),
  emailOf: getUserEmail,
  people: () => listTeamPeople(db),
});

// Cron: deadline reminders for work items. Each owner gets one bell (and, for due tomorrow, today or overdue, one email) listing the items that
// reached a threshold this run: 3 days and 1 day before, on the day, then once when overdue. Unassigned items are left to the morning summary.
export async function sendWorkReminders(db: Firestore, now = new Date(), deps: DigestDeps = defaultDigestDeps(db)): Promise<number> {
  const today = lagosDate(now);
  const snap = await db.collection(ITEMS).where("due", ">=", addDays(today, -60)).get();
  const byOwner = new Map<string, { lines: string[]; urgent: boolean }>();
  for (const d of snap.docs) {
    const item = { ...(d.data() as Omit<TeamItem, "id">), id: d.id };
    const due = workReminders(item, today);
    if (!due.length) continue;
    await d.ref.update({ remindedDays: [...(item.remindedDays ?? []), ...due] }); // marked first, so a failed send can't repeat every run
    for (const uid of ownersOf(item)) { // everyone it's assigned to gets the reminder
      const o = byOwner.get(uid) ?? { lines: [], urgent: false };
      o.lines.push(`- ${workReminderLine(item, today)}`);
      o.urgent ||= due.some((n) => n <= 1);
      byOwner.set(uid, o);
    }
  }
  let sent = 0;
  for (const [uid, o] of Array.from(byOwner.entries())) {
    const head = o.lines.length === 1 ? "A deadline on your work:" : `${o.lines.length} deadlines on your work:`;
    await deps.bell(uid, `${head} ${o.lines.map((l) => l.slice(2)).join("; ")}`.slice(0, 280)).catch(() => {});
    if (o.urgent) {
      const to = await deps.emailOf(uid).catch(() => null);
      if (to) await deps.email(to, { subject: o.lines.length === 1 ? `Deadline: ${o.lines[0].slice(2)}` : `${o.lines.length} work deadlines`, text: `${head}\n\n${o.lines.join("\n")}\n\nOpen the team hub to update them.`, label: "Open the team hub", url: `${siteUrl()}/admin/team` }).catch(() => {});
    }
    sent++;
  }
  return sent;
}

// From 07:00 Lagos time, once a day: every team member gets one summary (email and/or bell, as they chose) of their day, the decisions and blockers
// waiting on the team, the review queues, milestones and today's meetings. Nothing is sent to someone with nothing to read. Returns how many went.
export async function sendMorningSummaries(db: Firestore, now = new Date(), deps: DigestDeps = defaultDigestDeps(db)): Promise<number> {
  const today = lagosDate(now);
  if (new Date(now.getTime() + 3_600_000).getUTCHours() < 7) return 0;
  const mark = db.doc(`teamDigests/${today}`);
  try { await mark.create({ startedAt: now.toISOString() }); } catch { return 0; } // already sent (or being sent) today
  const [people, { items, milestones }, signals, meetings, t] = await Promise.all([deps.people(), listTeam(db), teamSignals(db), listMeetings(db), cachedTraction(db)]);
  const progress = milestones.filter((m) => m.startsOn <= today && m.endsOn >= today).map((m) => ({ title: m.title, ...(({ pct, state }) => ({ pct, state }))(milestoneProgress(m, metricValue(t, m.metric), today)) }));
  const meetingsOf = (uid: string) => meetings.filter((m) => m.status !== "done" && lagosParts(m.startsAt).date === today && canSeeMeeting(m, uid)).map((m) => ({ title: m.title, time: lagosParts(m.startsAt).time }));
  let sent = 0;
  for (const p of people) {
    const prefs = await getTeamPrefs(db, p.uid);
    if (!prefs.morningEmail && !prefs.morningBell) continue;
    const d = buildMorningSummary({ name: p.name, uid: p.uid, today, items, signals, milestones: progress, meetingsToday: meetingsOf(p.uid), nameOf: (u) => nameIn(people, u), link: `${siteUrl()}/admin/team` });
    if (d.empty) continue;
    if (prefs.morningBell) await deps.bell(p.uid, d.bell).catch(() => {});
    if (prefs.morningEmail) {
      const to = await deps.emailOf(p.uid).catch(() => null);
      if (to) await deps.email(to, { subject: d.subject, text: d.text, label: "Open the team hub", url: `${siteUrl()}/admin/team` }).catch(() => {});
    }
    sent++;
  }
  await mark.update({ sentAt: new Date().toISOString(), sent });
  return sent;
}

// ---- The weekly review -----------------------------------------------------------------------------------------------------------------------------
// Sign-ups and payments for the last few weeks, counted from the dates people joined and paid.
export async function weeklyNumbers(db: Firestore, currentWeekStart: string, weeks = 6): Promise<WeekNumbers[]> {
  const from = new Date(`${currentWeekStart}T00:00:00+01:00`).getTime() - 7 * (weeks - 1) * 86_400_000;
  const iso = new Date(from).toISOString();
  const [users, pays] = await Promise.all([
    db.collection("users").where("createdAt", ">=", iso).select("createdAt").get(),
    db.collection("payments").where("paidAt", ">=", iso).select("paidAt", "status", "amountKobo", "kind").get(),
  ]);
  return bucketWeeks(
    users.docs.map((d) => lagosDay(String(d.data().createdAt))),
    pays.docs.filter((d) => d.data().status === "paid" && d.data().kind !== "store_cart").map((d) => ({ date: lagosDay(String(d.data().paidAt)), kobo: Number(d.data().amountKobo) || 0 })),
    currentWeekStart, weeks,
  );
}

export async function getReview(db: Firestore, start: string): Promise<(Review & { updatedAt: string; updatedByUid: string }) | null> {
  const d = (await db.doc(`teamReviews/${start}`).get()).data();
  return d ? ({ wins: d.wins ?? "", lessons: d.lessons ?? "", nextFocus: d.nextFocus ?? "", updatedAt: d.updatedAt ?? "", updatedByUid: d.updatedByUid ?? "" }) : null;
}
export async function saveReview(db: Firestore, adminUid: string, start: string, body: Record<string, unknown>, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || weekStart(start) !== start) throw new TeamError("That isn't the start of a week.");
  await db.doc(`teamReviews/${start}`).set({ ...cleanReview(body), updatedAt: now.toISOString(), updatedByUid: adminUid });
}

// "Next week's focus", one line each, becomes work items for the week ahead (owned by whoever pressed the button).
export async function focusToItems(db: Firestore, adminUid: string, text: unknown) {
  const lines = focusLines(String(text ?? ""));
  if (!lines.length) throw new TeamError("Write at least one line of focus first.");
  for (const title of lines) await createItem(db, adminUid, { title, ownerUid: adminUid, horizon: "week", detail: "From the weekly review." });
  return { created: lines.length };
}

export { weekEnd };
