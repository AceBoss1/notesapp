// The observers' portal on the server (rules and shapes: lib/election-observers.ts; docs/ELECTION_OBSERVERS.md). Only through
// /api/election/observers and /api/admin/observers; firestore.rules keeps browsers out of all of it:
//   electionObservers/{uid}            one enrolled observer
//   serverConfig/electionObservers     the switch, the closing time, practice call times, how many we want where, and the team's links
//   serverConfig/electionObserverTags  the last tag number given in each state
//   electionObserversLog/{id}          what our team decided, about whom and when
//   enrolments/{courseId}_{uid}        read only: whether they finished the course the team set as the training (lib/courses-server.ts)
// All of it but the settings is deleted by sweepObservers 30 days after the last vote.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { ID_STARTS_MAX, type ElectionReporter } from "./election-badge";
import { idPassed } from "./election-badge-server";
import { notifyBell } from "./email";
import { dojahWidgetUrl } from "./gold";
import { DEVICE_MAX } from "./studio-crew";
import { joinCrew, readInvite } from "./studio-crew-server";
import { LESSONS, QUIZ } from "./election-training";
import { addCheck, board, checkView, isOwnCheck, watchOn, type CheckKind } from "./election-checkins";
import {
  ASKS, NO_TRAINING, OBSERVERS_DELETE_AT, OBSERVERS_PATH, OBSERVER_DEFAULTS, QUIZ_PASS, WATCHERS_MAX, chooseProblem, cleanDevices, cleanEnrolment, cleanEquipment, cleanPlannedStops, cleanSettings,
  deviceTag, enrolmentOpen, isPhone, makeTag, missingToJoin, nextVote, stopsText, trained,
  type CourseLink, type Observer, type ObserverAccess, type ObserverSettings, type ObserverView, type SlotView,
} from "./election-observers";

export type ObserverDeps = { bell: typeof notifyBell; join: typeof joinCrew; invite: typeof readInvite; passed: typeof idPassed; startId: typeof startCheck };
const defaultDeps: ObserverDeps = { bell: notifyBell, join: joinCrew, invite: readInvite, passed: idPassed, startId: startCheck };
const people = (db: Firestore) => db.collection("electionObservers");
const SETTINGS = "serverConfig/electionObservers", TAGS = "serverConfig/electionObserverTags";
const OBSERVERS_MAX = 5000;
// The quiz's answers, kept off the page (lib/election-training.ts has the questions).
const ANSWERS: Record<string, number> = { q1: 1, q2: 1, q3: 1, q4: 2, q5: 1, q6: 0, q7: 1, q8: 0, q9: 2, q10: 1 };

export async function observerSettings(db: Firestore): Promise<ObserverSettings> {
  return { ...OBSERVER_DEFAULTS, ...((await db.doc(SETTINGS).get()).data() as Partial<ObserverSettings> | undefined ?? {}) };
}
const recordOf = async (db: Firestore, uid: string) => (await people(db).doc(uid).get()).data() as Observer | undefined;
async function mine(db: Firestore, uid: string): Promise<Observer> {
  const o = await recordOf(db, uid);
  if (!o) throw new CommunityError(404, "Enrol first.");
  return o;
}
async function chosen(db: Firestore, uid: string): Promise<Observer> {
  const o = await mine(db, uid);
  if (o.status !== "chosen") throw new CommunityError(403, "This opens once the team has chosen you.");
  return o;
}

// ── The identity check ── It's the election reporter's badge's own check (lib/election-badge-server.ts): the same record, the same limit on tries
// and the same signed webhook, which keeps passed or not passed and never the NIN or the face scan. There it starts for someone a host has
// approved; here it starts for someone our team has chosen, before they join. Passing once counts in both.
const reporterRef = (db: Firestore, uid: string) => db.doc(`electionReporters/${uid}`);
export async function startCheck(db: Firestore, uid: string, now = new Date()): Promise<string | null> {
  const e = (await reporterRef(db, uid).get()).data() as ElectionReporter | undefined;
  if ((e?.starts ?? 0) >= ID_STARTS_MAX) throw new CommunityError(429, "You've started the check as many times as we allow. Message us and we'll sort it out.");
  const url = dojahWidgetUrl("personal", `na_${uid}`);
  if (!url) return null;
  await reporterRef(db, uid).set({ uid, startedAt: now.toISOString(), starts: FieldValue.increment(1) }, { merge: true });
  return url;
}
// Whether the check has passed or failed since we last looked, written on the record so lists don't ask for everyone each time.
async function refreshId(db: Firestore, o: Observer, now: Date, deps: ObserverDeps): Promise<Observer> {
  if (o.status !== "chosen" || o.idPassedAt) return o;
  const e = (await reporterRef(db, o.uid).get()).data() as ElectionReporter | undefined;
  if (await deps.passed(db, o.uid, e)) {
    const patch = { idPassedAt: now.toISOString() };
    await people(db).doc(o.uid).update({ ...patch, idFailedAt: FieldValue.delete() });
    const { idFailedAt: _f, ...rest } = o; void _f;
    return { ...rest, ...patch };
  }
  // Only a result that came after they last started: an older one says nothing about this try.
  const got = String(e?.dojah?.receivedAt ?? "");
  const failedAt = o.idStartedAt && e?.dojah?.terminal === true && e.dojah.passed !== true && got >= o.idStartedAt ? got : "";
  if (!failedAt || failedAt === o.idFailedAt) return o;
  await people(db).doc(o.uid).update({ idFailedAt: failedAt });
  return { ...o, idFailedAt: failedAt };
}
// ── The training as a course ── When the team sets a course, finishing it there is the training: Notes Academy marks a course complete only once
// every lesson is done and its quiz is passed, and only the server writes that. Finishing it before enrolling here counts too.
const needsCourse = (o: Observer, s: ObserverSettings) => !!s.course && o.status === "chosen" && !trained(o.training);
const enrolmentRef = (db: Firestore, s: ObserverSettings, uid: string) => db.doc(`enrolments/${s.course!.id}_${uid}`);
async function courseDone(db: Firestore, o: Observer, s: ObserverSettings, completedAt: unknown): Promise<Observer> {
  if (typeof completedAt !== "string" || !completedAt) return o;
  const training = { ...NO_TRAINING, ...o.training, passedAt: completedAt, course: s.course!.id };
  await people(db).doc(o.uid).update({ training });
  return { ...o, training };
}
const refreshCourse = async (db: Firestore, o: Observer, s: ObserverSettings) => (needsCourse(o, s) ? courseDone(db, o, s, (await enrolmentRef(db, s, o.uid).get()).data()?.completedAt) : o);
async function refreshJoined(db: Firestore, o: Observer, s: ObserverSettings, deps: ObserverDeps): Promise<Observer> {
  const code = o.access && s.links[o.access];
  if (o.joined?.status !== "asked" || !code) return o;
  const v = await deps.invite(db, o.uid, code).catch(() => null);
  if (v?.me?.status !== "in") return o;
  const joined = { ...o.joined, status: "in" as const };
  await people(db).doc(o.uid).update({ joined });
  return { ...o, joined };
}

// ── The observer's side ──
async function slotsLeft(db: Firestore, s: ObserverSettings, now: Date): Promise<SlotView[]> {
  const ahead = s.slots.filter((x) => Date.parse(x.at) > now.getTime());
  if (!ahead.length) return [];
  const taken = await Promise.all(ahead.map((x) => people(db).where("practice.at", "==", x.at).count().get()));
  return ahead.map((x, i) => ({ ...x, left: Math.max(0, x.most - taken[i].data().count) }));
}
export async function observerView(db: Firestore, uid: string | null, now = new Date(), deps = defaultDeps): Promise<ObserverView> {
  const [s, o] = await Promise.all([observerSettings(db), uid ? recordOf(db, uid) : undefined]);
  const me = o ? await refreshJoined(db, await refreshCourse(db, await refreshId(db, o, now, deps), s), s, deps) : null;
  const picked = me?.status === "chosen";
  const code = picked && me.access ? s.links[me.access] : undefined;
  return {
    open: enrolmentOpen(s, now.getTime()), opened: s.open, closesAt: s.closesAt, idCheck: s.idCheck, added: s.added, me,
    slots: picked && !me.practice?.doneAt ? await slotsLeft(db, s, now) : [],
    canJoin: picked && !!code && !missingToJoin(me).length, ...(me?.joined && code ? { crewCode: code } : {}),
    plan: { arriveBy: s.arriveBy, drills: s.drills }, course: s.course,
  };
}

// Enrolling, or changing what was sent in. Once chosen, the group, state and votes stay as the team chose them; the rest can change.
export async function enrol(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ ok: true }> {
  const [s, u, cur] = await Promise.all([observerSettings(db), db.doc(`users/${uid}`).get(), recordOf(db, uid)]);
  const user = u.data();
  if (!user || user.suspended === true) throw new CommunityError(403, "Your account can't do that right now.");
  if (user.teen === true || user.kid === true) throw new CommunityError(403, "Reporting on the election is for people aged 18 and over.");
  if (!cur && !enrolmentOpen(s, now.getTime())) throw new CommunityError(409, s.open ? "Enrolment has closed." : "Enrolment isn't open yet.");
  if (cur?.status === "declined") throw new CommunityError(409, "The team has answered your enrolment. Message us if something has changed.");
  const out = cleanEnrolment(b, s.added);
  if (!out.ok) throw new CommunityError(400, out.error);
  const who = { name: String(user.displayName ?? "A member"), username: String(user.username ?? ""), avatar: String(user.avatar ?? "") };
  if (!cur) {
    await people(db).doc(uid).create({ ...out.value, ...who, uid, at: now.toISOString(), status: "enrolled" } satisfies Observer);
    return { ok: true };
  }
  const v = out.value;
  if (cur.status === "chosen") {
    await people(db).doc(uid).update({ ...who, phone: v.phone, lga: v.lga, languages: v.languages, moving: v.moving, night: v.night });
    return { ok: true };
  }
  // Another group, or another contact in it, needs that group's own yes again.
  const again = v.groupId !== cur.groupId || v.groupName !== cur.groupName;
  await people(db).doc(uid).update({ ...v, ...who, ...(again ? { groupYes: FieldValue.delete() } : {}) });
  return { ok: true };
}
export async function saveEquipment(db: Firestore, uid: string, b: Record<string, unknown>, now = new Date()): Promise<{ ok: true }> {
  await mine(db, uid);
  await people(db).doc(uid).update({ equipment: cleanEquipment(b, now) });
  return { ok: true };
}
export async function startId(db: Firestore, uid: string, now = new Date(), deps = defaultDeps): Promise<{ url?: string; passed?: true }> {
  const [o, s] = await Promise.all([chosen(db, uid), observerSettings(db)]);
  if (o.idPassedAt || (await deps.passed(db, uid))) { if (!o.idPassedAt) await people(db).doc(uid).update({ idPassedAt: now.toISOString() }); return { passed: true }; }
  // Each check costs #NotesApp money, so it runs only for people the team chose, and only while a super admin has it on.
  if (!s.idCheck) throw new CommunityError(409, "Identity checks haven't started yet. Look here again soon.");
  const url = await deps.startId(db, uid, now);
  if (!url) throw new CommunityError(503, "Identity checks aren't set up yet. Try again later.");
  await people(db).doc(uid).update({ idStartedAt: now.toISOString() });
  return { url };
}
const COURSE_NOW = "The training is a course now. Open it from your Training step.";
export async function lessonDone(db: Firestore, uid: string, lesson: unknown): Promise<{ ok: true }> {
  await chosen(db, uid);
  if ((await observerSettings(db)).course) throw new CommunityError(409, COURSE_NOW);
  if (!LESSONS.some((l) => l.id === lesson)) throw new CommunityError(400, "Choose a lesson.");
  await people(db).doc(uid).update({ "training.done": FieldValue.arrayUnion(String(lesson)) });
  return { ok: true };
}
export async function takeQuiz(db: Firestore, uid: string, answers: unknown, now = new Date()): Promise<{ right: number; of: number; passed: boolean; wrong: string[] }> {
  const o = await chosen(db, uid);
  if ((await observerSettings(db)).course) throw new CommunityError(409, COURSE_NOW);
  const t = { ...NO_TRAINING, ...o.training };
  if (!LESSONS.every((l) => t.done.includes(l.id))) throw new CommunityError(409, "Read the five lessons first.");
  const a = (answers && typeof answers === "object" ? answers : {}) as Record<string, unknown>;
  if (!QUIZ.every((q) => Number.isInteger(a[q.id]))) throw new CommunityError(400, "Answer every question.");
  const wrong = QUIZ.filter((q) => a[q.id] !== ANSWERS[q.id]).map((q) => q.id);
  const right = QUIZ.length - wrong.length, passed = right >= QUIZ_PASS;
  await people(db).doc(uid).update({ "training.tries": FieldValue.increment(1), "training.best": Math.max(right, t.best ?? 0), ...(passed && !t.passedAt ? { "training.passedAt": now.toISOString() } : {}) });
  return { right, of: QUIZ.length, passed, wrong };
}
export async function pickPractice(db: Firestore, uid: string, at: unknown, now = new Date()): Promise<{ ok: true }> {
  const [o0, s] = await Promise.all([chosen(db, uid), observerSettings(db)]);
  const o = await refreshCourse(db, o0, s);
  if (o.practice?.doneAt) throw new CommunityError(409, "You've had your practice call.");
  if (!trained(o.training)) throw new CommunityError(409, "Finish the training first.");
  const slot = s.slots.find((x) => x.at === at);
  if (!slot || Date.parse(slot.at) <= now.getTime()) throw new CommunityError(409, "That time has gone. Choose another.");
  await db.runTransaction(async (t) => {
    const taken = await t.get(people(db).where("practice.at", "==", slot.at).limit(slot.most + 1));
    if (taken.docs.filter((d) => d.id !== uid).length >= slot.most) throw new CommunityError(409, "That time is full. Choose another.");
    t.update(people(db).doc(uid), { practice: { at: slot.at } });
  });
  return { ok: true };
}
export async function saveKit(db: Firestore, uid: string, b: Record<string, unknown>): Promise<{ ok: true }> {
  await chosen(db, uid);
  const devices = cleanDevices(b.devices), stops = cleanPlannedStops(b.stops);
  if (!devices.length) throw new CommunityError(400, "Add at least one device.");
  if (!stops.ok) throw new CommunityError(400, stops.error);
  const e = (b.emergency && typeof b.emergency === "object" ? b.emergency : {}) as Record<string, unknown>;
  const name = String(e.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80), phone = String(e.phone ?? "").trim().slice(0, 30);
  if ((name || phone) && (!name || !isPhone(phone))) throw new CommunityError(400, "For your emergency contact, give a name and a phone number, or leave both empty.");
  await people(db).doc(uid).update({ devices, stops: stops.stops, emergency: name ? { name, phone } : FieldValue.delete() });
  return { ok: true };
}
// The last step: into the show's team through its volunteer link, with their place, tags and stops filled in. The host still approves them
// there if the link says so.
export async function joinTeam(db: Firestore, uid: string, now = new Date(), deps = defaultDeps): Promise<{ status: "asked" | "in" }> {
  const [o0, s] = await Promise.all([chosen(db, uid), observerSettings(db)]);
  const o = await refreshCourse(db, await refreshId(db, o0, now, deps), s);
  const missing = missingToJoin(o);
  if (missing.length) throw new CommunityError(409, `First, ${missing.join(", ")}.`);
  const code = o.access && s.links[o.access];
  if (!code) throw new CommunityError(409, "The team's link isn't ready yet. Look here again soon.");
  // The team page holds 40 characters for a device: the tags always fit, and the phones' names join them when there's room.
  const tags = (o.devices ?? []).map((d) => deviceTag(o.tag!, d)), named = (o.devices ?? []).map((d, i) => `${tags[i]} ${d.name}`).join(", ");
  const vote = o.votes.includes(nextVote(now.getTime())) ? nextVote(now.getTime()) : o.votes[0];
  const r = await deps.join(db, uid, {
    code, state: o.state, place: o.lga, device: named.length <= DEVICE_MAX ? named : tags.join(", "), stops: stopsText(o.stops, vote),
  }, now);
  const status = r.status === "in" ? "in" : "asked";
  await people(db).doc(uid).update({ joined: { at: now.toISOString(), status } });
  return { status };
}
// ── Checking in on the day (lib/election-checkins.ts) ──
async function putCheck(db: Firestore, uid: string, kind: CheckKind, s: ObserverSettings, now: Date): Promise<void> {
  await db.runTransaction(async (t) => {
    const o = (await t.get(people(db).doc(uid))).data() as Observer | undefined;
    const c = o && checkView(o, s, now.getTime());
    if (!c) throw new CommunityError(409, "Nobody needs to check in today.");
    // A second press in a hurry isn't a second check-in.
    if (c.last?.kind === kind && now.getTime() - Date.parse(c.last.at) < 30_000) return;
    t.update(people(db).doc(uid), { watch: addCheck(o.watch, c.day, kind, now) });
  });
}
export async function checkIn(db: Firestore, uid: string, kind: unknown, now = new Date()): Promise<{ ok: true }> {
  if (!isOwnCheck(kind)) throw new CommunityError(400, "Choose what to tell us.");
  await chosen(db, uid);
  await putCheck(db, uid, kind, await observerSettings(db), now);
  return { ok: true };
}
// The people being followed on the day, for the team's own list: only those chosen, so it can be read every minute.
export async function watchList(db: Firestore): Promise<Observer[]> {
  const snap = await people(db).where("status", "==", "chosen").limit(OBSERVERS_MAX).get();
  return snap.docs.map((d) => d.data() as Observer).filter((o) => o.joined);
}
// Who hears that someone is late: the people named in the settings, or the show's host.
async function watchersOf(db: Firestore, s: ObserverSettings): Promise<string[]> {
  if (s.watchers.length) return s.watchers.map((w) => w.uid);
  const codes = Object.values(s.links).filter(Boolean) as string[];
  const docs = await Promise.all(codes.map((c) => db.doc(`studioCrewLinks/${c}`).get()));
  return Array.from(new Set(docs.map((d) => String(d.data()?.hostUid ?? "")).filter(Boolean)));
}
// Every ~15 minutes, in the reminders cron, and only on the days people report: someone due is asked to check in, and once they're 20 and then
// 40 minutes late the team is told. A warning carries tags and states, never a name or a place, since it can show on a locked phone. The team's
// page works the times out itself, so it shows someone late the minute they are.
export async function warnLate(db: Firestore, now = new Date(), deps = defaultDeps): Promise<number> {
  const s = await observerSettings(db);
  if (!watchOn(s, now.getTime())) return 0;
  const fresh = board(await watchList(db), s, now.getTime()).filter(({ o, c }) => c.level > 0 && !(o.watch?.told?.due === c.due && o.watch!.told!.level >= c.level));
  const sent: typeof fresh = [];
  for (let i = 0; i < fresh.length; i += 20) await Promise.all(fresh.slice(i, i + 20).map(async (r) => {
    const ref = people(db).doc(r.o.uid);
    // Read again: they may have checked in, or been warned, since the list was read.
    const ok = await db.runTransaction(async (t) => {
      const o = (await t.get(ref)).data() as Observer | undefined, c = o && checkView(o, s, now.getTime());
      if (!c || c.due !== r.c.due || (o.watch?.told?.due === c.due && o.watch!.told!.level >= c.level)) return false;
      t.update(ref, { watch: { day: c.day, checks: c.checks, told: { due: c.due!, level: c.level } } });
      return true;
    });
    if (ok) sent.push(r);
  }));
  const bell = (uid: string, message: string, linkHref: string) => deps.bell({ uid, type: "message", linkHref, message }).catch(() => {});
  await Promise.all(sent.filter((r) => r.c.level < 3).map((r) => bell(r.o.uid, r.c.level === 1 ? "It's time to check in. Open your observer page and tell us you're fine." : "We haven't heard from you. Please check in now, or call your producer if the page won't open.", OBSERVERS_PATH)));
  const late = sent.filter((r) => r.c.level >= 2).sort((a, b) => b.c.level - a.c.level);
  if (late.length) {
    const who = (l: typeof late) => { const x = l.slice(0, 6).map((r) => `${r.o.tag ?? "No tag"} (${r.o.state})`).join(", "); return l.length > 6 ? `${x} and ${l.length - 6} more` : x; };
    const urgent = late.filter((r) => r.c.level === 3), first = late.filter((r) => r.c.level === 2);
    const said = [urgent.length ? `Over 40 minutes late to check in: ${who(urgent)}. Call their group and emergency contact.` : "", first.length ? `Over 20 minutes late: ${who(first)}. Please call them.` : ""].filter(Boolean).join(" ");
    await Promise.all((await watchersOf(db, s)).map((uid) => bell(uid, said, "/admin/observers?tab=checks")));
  }
  return sent.length;
}

// Their own details, gone at once. A place in the show's team is the host's to end (lib/studio-crew-server.ts).
export async function forget(db: Firestore, uid: string): Promise<{ ok: true }> {
  const logs = await db.collection("electionObserversLog").where("uid", "==", uid).limit(400).get();
  const batch = db.batch();
  batch.delete(people(db).doc(uid));
  logs.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return { ok: true };
}

// ── Our team's side ──
export type Staff = { uid: string; email: string; super: boolean };
export type ObserverLogRow = { id: string; at: string; byUid: string; byEmail: string; uid?: string; what: string };
const log = (db: Firestore, c: Staff, what: string, uid?: string, now = new Date()) => db.collection("electionObserversLog").add({ at: now.toISOString(), byUid: c.uid, byEmail: c.email, what, ...(uid ? { uid } : {}) });

export async function staffView(db: Firestore, now = new Date(), deps = defaultDeps): Promise<{ people: Observer[]; settings: ObserverSettings; log: ObserverLogRow[] }> {
  const [s, snap, lines] = await Promise.all([observerSettings(db), people(db).limit(OBSERVERS_MAX).get(), db.collection("electionObserversLog").orderBy("at", "desc").limit(40).get()]);
  const all = snap.docs.map((d) => d.data() as Observer);
  // Only people whose check is under way are asked about again.
  const fresh = await Promise.all(all.map((o) => (o.status === "chosen" && o.idStartedAt && !o.idPassedAt ? refreshId(db, o, now, deps).catch(() => o) : o)));
  // The same for a course finished since: one read for everyone still to train.
  const learning = fresh.filter((o) => needsCourse(o, s));
  if (learning.length) {
    const done = new Map((await db.getAll(...learning.map((o) => enrolmentRef(db, s, o.uid)))).map((d, i) => [learning[i].uid, d.data()?.completedAt]));
    for (let i = 0; i < fresh.length; i++) if (done.get(fresh[i].uid)) fresh[i] = await courseDone(db, fresh[i], s, done.get(fresh[i].uid));
  }
  return { people: fresh.sort((a, b) => a.at.localeCompare(b.at)), settings: s, log: lines.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ObserverLogRow, "id">) })) };
}
// The course's address as people copy it. It has to be open to everyone and free, since observers never pay.
async function courseFor(db: Firestore, v: unknown): Promise<CourseLink | null> {
  const typed = String(v ?? "").trim();
  if (!typed) return null;
  const slug = /^(?:https?:\/\/[^\s/]+)?(?:\/academy\/)?([a-z0-9-]{1,120})\/?(?:[?#]\S*)?$/i.exec(typed)?.[1];
  const id = slug && String((await db.doc(`courseSlugs/${slug}`).get()).data()?.courseId ?? "");
  const c = id ? (await db.doc(`courses/${id}`).get()).data() : undefined;
  if (!slug || !id || !c) throw new CommunityError(400, "That course wasn't found. Copy its address from its page in Notes Academy.");
  if (c.status !== "published") throw new CommunityError(400, "That course isn't published yet.");
  if (Number(c.priceKobo) > 0) throw new CommunityError(400, "That course isn't free. Observers never pay.");
  return { id, slug, title: String(c.title ?? "The course").slice(0, 160) };
}
const watcherNames = (v: unknown) => Array.from(new Set((Array.isArray(v) ? v : []).map((x) => String(x).trim().replace(/^@/, "").toLowerCase()).filter(Boolean)));
async function watchersFor(db: Firestore, names: string[]): Promise<ObserverSettings["watchers"]> {
  if (names.length > WATCHERS_MAX) throw new CommunityError(400, `Up to ${WATCHERS_MAX} people can get the late warnings.`);
  return Promise.all(names.map(async (username) => {
    const d = /^[a-z0-9_.-]{1,40}$/.test(username) ? (await db.collection("users").where("username", "==", username).limit(1).get()).docs[0] : undefined;
    if (!d) throw new CommunityError(400, `Nobody has the username ${username.slice(0, 40)}.`);
    return { uid: d.id, username };
  }));
}
export async function saveObserverSettings(db: Firestore, c: Staff, b: Record<string, unknown>, now = new Date()): Promise<ObserverSettings> {
  if (!c.super) throw new CommunityError(403, "Only super admins can change these settings.");
  const cur = await observerSettings(db), out = cleanSettings(cur, b);
  if (!out.ok) throw new CommunityError(400, out.error);
  const s = out.settings;
  for (const a of ["reporter", "updates"] as const) {
    const code = s.links[a];
    if (!code || code === cur.links[a]) continue;
    const v = await readInvite(db, null, code, now).catch(() => null);
    if (!v) throw new CommunityError(400, "That link wasn't found. Copy it again from your show's team page.");
    if (v.access !== a) throw new CommunityError(400, `That link gives "${v.label}", which isn't the access for this box.`);
  }
  // Looked up only when changed, so a course taken down or a username changed later never stops another setting being saved on the day.
  if ("course" in b && !(cur.course && String(b.course ?? "").trim() === `/academy/${cur.course.slug}`)) s.course = await courseFor(db, b.course);
  if ("watchers" in b) {
    const had = new Map(cur.watchers.map((w) => [w.username, w])), names = watcherNames(b.watchers);
    s.watchers = names.every((n) => had.has(n)) ? names.map((n) => had.get(n)!) : await watchersFor(db, names);
  }
  await db.doc(SETTINGS).set(s);
  const said = [s.open !== cur.open ? (s.open ? "opened enrolment" : "closed enrolment") : "", s.idCheck !== cur.idCheck ? `identity checks ${s.idCheck ? "on" : "off"}` : ""].filter(Boolean).join(", ") || "changed the settings";
  await log(db, c, said, undefined, now);
  return s;
}
export async function decide(db: Firestore, c: Staff, b: Record<string, unknown>, now = new Date(), deps = defaultDeps): Promise<{ ok: true }> {
  const uid = String(b.uid ?? "");
  const o = /^[A-Za-z0-9_-]{1,80}$/.test(uid) ? await recordOf(db, uid) : undefined;
  if (!o) throw new CommunityError(404, "They've taken their enrolment out.");
  const s = await observerSettings(db), ref = people(db).doc(uid);
  const tell = (message: string) => deps.bell({ uid, type: "message", linkHref: OBSERVERS_PATH, message }).catch(() => {});
  switch (b.do) {
    case "group": {
      if (b.yes !== true) {
        if (o.status === "chosen") throw new CommunityError(409, "They're chosen. Take them back first if their group has changed its mind.");
        await ref.update({ groupYes: FieldValue.delete() });
        await log(db, c, "took back the group's yes", uid, now);
        return { ok: true };
      }
      // Without the group's yes to speaking, someone can only send updates.
      if (b.onAir !== true && o.access === "reporter") throw new CommunityError(409, "They're a Reporter. Change their access to Updates only first.");
      await ref.update({ groupYes: { at: now.toISOString(), onAir: b.onAir === true } });
      await log(db, c, `group confirmed them${b.onAir === true ? ", and they may speak on air" : ", for updates only"}`, uid, now);
      return { ok: true };
    }
    case "choose": {
      const access: ObserverAccess = b.access === "updates" ? "updates" : "reporter";
      const why = chooseProblem(o, access, s.added);
      if (why) throw new CommunityError(409, why);
      if (o.status === "chosen") {
        if (o.access === access) return { ok: true };
        if (o.joined) throw new CommunityError(409, "They've joined the show's team, so change their access on your show's team page.");
        await ref.update({ access });
        await log(db, c, `access: ${access}`, uid, now);
        return { ok: true };
      }
      await db.runTransaction(async (t) => {
        const tags = (await t.get(db.doc(TAGS))).data() ?? {}, again = (await t.get(ref)).data() as Observer | undefined;
        if (!again) throw new CommunityError(404, "They've taken their enrolment out.");
        const n = Number(tags[o.state] ?? 0) + 1;
        t.update(ref, { status: "chosen", access, chosenAt: now.toISOString(), ...(again.tag ? {} : { tag: makeTag(o.state, n) }) });
        if (!again.tag) t.set(db.doc(TAGS), { [o.state]: n }, { merge: true });
      });
      await log(db, c, `chose them as ${access === "reporter" ? "a reporter" : "updates only"}`, uid, now);
      await tell("You've been chosen to report the election with #NotesApp. Open your steps to get ready.");
      return { ok: true };
    }
    case "decline": case "back": {
      if (o.joined) throw new CommunityError(409, "They've joined the show's team. Take them out there first.");
      await ref.update({ status: b.do === "back" ? "enrolled" : "declined", access: FieldValue.delete(), chosenAt: FieldValue.delete(), practice: FieldValue.delete() });
      await log(db, c, b.do === "back" ? "put them back to choose again" : "not this time", uid, now);
      if (b.do === "decline") await tell("Thank you for enrolling to report the election. We can't take you this time.");
      return { ok: true };
    }
    case "practised": {
      if (o.status !== "chosen" || !trained(o.training)) throw new CommunityError(409, "They need to be chosen and trained first.");
      // The producer saw their INEC tag on the call. No picture or number of it is kept.
      if (b.tagSeen !== true) throw new CommunityError(400, "Say that you saw their INEC tag on the call.");
      await ref.update({ practice: { at: o.practice?.at ?? now.toISOString(), doneAt: now.toISOString() } });
      await log(db, c, "practice call done, INEC tag seen", uid, now);
      return { ok: true };
    }
    case "spoke": case "off": {
      await putCheck(db, uid, b.do, s, now);
      await log(db, c, b.do === "spoke" ? "spoke to them: they're fine" : "not reporting today", uid, now);
      return { ok: true };
    }
    case "ask": {
      const a = ASKS.find((x) => x.id === b.what);
      if (!a) throw new CommunityError(400, "Choose what to ask for.");
      if (o.asked && o.asked.what === a.id && now.getTime() - Date.parse(o.asked.at) < 3_600_000) throw new CommunityError(429, "They were asked for that in the last hour.");
      await ref.update({ asked: { what: a.id, at: now.toISOString() } });
      await tell(a.say);
      return { ok: true };
    }
    default: throw new CommunityError(400, "Choose what to do.");
  }
}

// ── Deleted 30 days after the last vote ── (the reminders cron)
export async function sweepObservers(db: Firestore, now = new Date()): Promise<number> {
  if (now.getTime() < Date.parse(OBSERVERS_DELETE_AT)) return 0;
  let n = 0;
  for (const c of ["electionObservers", "electionObserversLog"]) {
    const snap = await db.collection(c).limit(400).get();
    if (snap.empty) continue;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
  }
  return n;
}
