import { FieldValue, type DocumentReference, type Firestore, type Transaction } from "firebase-admin/firestore";
import { getAdminDb } from "./firebase-admin";
import { ensureMany } from "./subtopics-server";
import { isReportingCourse, recordingsOf } from "./course-media";
import { ttlCache } from "./ttl-cache";
import { sellerCurrency } from "./global-sales-server";
import type { Subtopic } from "./subtopics";
import { weeklyViews } from "./discovery-server";
import { canPublish, effectiveTier, type AccountTier, type UserProfile } from "./users";
import { canHaveTeam, isOrganisation } from "./org";
import { capOf, type LimitOverrides } from "./limits";
import { getLimitOverrides } from "./limits-server";
import { ownerVisitData, ownerVisitRef } from "./visits-server";
import type { Source } from "./analytics";
import { accessLabel, accessOf, accessRank, invitePath, isInviteAccess, type InviteAccess } from "./invite-terms";
import { InviteTermsError, checkAgreement, recordAgreement, tellMember, termsOnOffer, type InviteAnswer } from "./invite-agreements-server";
import { CommunityError, communitiesIRun, createCommunity, memberOf, readCommunity } from "./community-server";
import { SPACES_MAX, cleanSlug, cleanSpaceName, type Community, type Space } from "./community";
import {
  MAX_CO_TUTORS, MAX_LESSONS, MIN_LEAD_TUTOR_PERCENT, canMakeCourses, canSellCourses, canTeachFreeCourses, canUploadVideo, courseCap, onPlans, uploadRoomProblem, cleanCourseFields, cleanLesson, cleanLink, cleanPrice, cleanPriceIn,
  cleanVideoCredit, communityKindOf, courseRating, gradeQuiz, isPaid, leadTutorPercent, orderedLessons, publishProblems, quizAttemptId, quizForLearner, quizKeyId, slugify, tutorInviteId,
  QUIZ_PASS_DEFAULT,
  type UploadUse, type Course, type CourseListing, type CourseModule, type Enrolment, type Lesson, type LessonInput, type OutlineItem, type VideoCredit, type Quiz, type QuizGrade, type QuizKey, type Tutor, type TutorInvite, type CourseGroup, type CourseGroupRef,
} from "./courses";

// Server-only. Notes Academy courses (docs/COURSES.md): every write to courses/{id}, courses/{id}/lessons/{lessonId},
// enrolments/{courseId}_{uid}, the slug reservations (courseSlugs/{slug}), the private links (courseLinks/{id}) and co-tutor
// invitations (courseTutorInvites/{courseId}_{uid}) happens here, called by the /api/academy routes. Quiz lessons keep their answers
// apart, in quizKeys/{courseId}_{lessonId}, and each learner's attempts in quizAttempts/{courseId}_{lessonId}_{uid} (both server-only). Paid courses' sales,
// lesson access and refunds are in lib/course-sales-server.ts.
export class CourseError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const safeId = (id: unknown) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const iso = (now: Date) => now.toISOString();
const dayKey = (now: Date) => now.toISOString().slice(0, 10);
const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

export function courseOf(id: string, d: FirebaseFirestore.DocumentData): Course {
  const priceKobo = Number(d.priceKobo) || 0;
  return {
    id, ownerUid: String(d.ownerUid ?? ""), ownerUsername: String(d.ownerUsername ?? ""), ownerName: String(d.ownerName ?? ""), ownerAvatar: String(d.ownerAvatar ?? ""),
    title: String(d.title ?? ""), slug: String(d.slug ?? ""), summary: String(d.summary ?? ""), topics: strings(d.topics), cover: String(d.cover ?? ""),
    free: priceKobo === 0, status: d.status === "published" ? "published" : "draft", lessonIds: strings(d.lessonIds),
    lessonCount: Number(d.lessonCount) || 0, minutes: Number(d.minutes) || 0, enrolCount: Number(d.enrolCount) || 0, viewCount: Number(d.viewCount) || 0,
    createdAt: String(d.createdAt ?? ""), updatedAt: String(d.updatedAt ?? ""), publishedAt: d.publishedAt ? String(d.publishedAt) : null,
    likeCount: Number(d.likeCount) || 0, ratingSum: Number(d.ratingSum) || 0, ratingCount: Number(d.ratingCount) || 0,
    subtopics: Array.isArray(d.subtopics) ? (d.subtopics as Subtopic[]).map((x) => ({ parent: String(x.parent), slug: String(x.slug), label: String(x.label) })) : [],
    priceKobo, certificateIncluded: d.certificateIncluded === true, ...(typeof d.currency === "string" && d.currency !== "NGN" ? { currency: d.currency } : {}),
    level: typeof d.level === "string" ? (d.level as Course["level"]) : "", language: String(d.language || "English"), format: d.format === "live" ? "live" : "self",
    outcomes: strings(d.outcomes), requirements: strings(d.requirements), runsFor: String(d.runsFor ?? ""), schedule: String(d.schedule ?? ""),
    modules: Array.isArray(d.modules) ? (d.modules as CourseModule[]).map((m) => ({ id: String(m.id), title: String(m.title) })) : [],
    outline: Array.isArray(d.outline) ? (d.outline as OutlineItem[]) : undefined,
    hasClassLink: d.hasClassLink === true, hasCommunityLink: d.hasCommunityLink === true, communityKind: String(d.communityKind ?? ""), hasGroup: d.hasGroup === true,
    tutors: Array.isArray(d.tutors) ? (d.tutors as Tutor[]) : [], tutorUids: strings(d.tutorUids),
    isOrg: d.isOrg === true, createdByUid: String(d.createdByUid ?? d.ownerUid ?? ""),
    ...(d.tutorOn === true ? { tutorOn: true } : {}),
    ...(typeof d.seedKey === "string" ? { seedKey: d.seedKey } : {}), ...(d.recordings ? { recordings: recordingsOf(d.recordings) } : {}),
    ...(d.isOrg === true && d.madeByName ? { madeByName: String(d.madeByName), madeByUsername: String(d.madeByUsername ?? "") } : {}),
  };
}
export function lessonOf(id: string, d: FirebaseFirestore.DocumentData): Lesson {
  const kind = d.kind === "text" || d.kind === "video" || d.kind === "pdf" || d.kind === "quiz" ? d.kind : "youtube";
  return {
    id, order: Number(d.order) || 0, title: String(d.title ?? ""), kind,
    ...(d.youtubeId ? { youtubeId: String(d.youtubeId) } : {}), ...(Number(d.minutes) > 0 ? { minutes: Number(d.minutes) } : {}), ...(typeof d.body === "string" ? { body: d.body } : {}),
    ...(d.preview === true ? { preview: true } : {}), ...(d.moduleId ? { moduleId: String(d.moduleId) } : {}),
    ...(kind === "youtube" && cleanVideoCredit(d.videoCredit) ? { videoCredit: cleanVideoCredit(d.videoCredit)! } : {}),
    ...(d.streamUid ? { streamUid: String(d.streamUid) } : {}), ...(d.fileKey ? { fileKey: String(d.fileKey), fileName: String(d.fileName ?? "") } : {}),
    ...(Number(d.fileBytes) > 0 ? { fileBytes: Number(d.fileBytes) } : {}), ...(Number(d.videoSeconds) > 0 ? { videoSeconds: Number(d.videoSeconds) } : {}),
    ...(kind === "quiz" ? { quiz: quizOf(d.quiz) } : {}),
  };
}
// A quiz lesson's questions as stored (never with answers).
function quizOf(q: unknown): Quiz {
  const o = (q && typeof q === "object" ? q : {}) as { passPercent?: unknown; questions?: unknown };
  const questions = Array.isArray(o.questions) ? (o.questions as Record<string, unknown>[]) : [];
  return quizForLearner({
    passPercent: Number(o.passPercent) || QUIZ_PASS_DEFAULT,
    questions: questions.map((x) => ({ id: String(x?.id ?? ""), prompt: String(x?.prompt ?? ""), options: strings(x?.options) })),
  });
}
const keyOf = (d: FirebaseFirestore.DocumentData | undefined): QuizKey | null =>
  d && Array.isArray(d.answers) ? { answers: d.answers.map(Number), explain: strings(d.explain), ...(Number(d.passPercent) > 0 ? { passPercent: Number(d.passPercent) } : {}) } : null;
// The quiz with its answers and explanations, for the course's tutors (the editor) only.
function withKey(l: Lesson, key: QuizKey | null): Lesson {
  if (l.kind !== "quiz" || !l.quiz || !key) return l;
  return { ...l, quiz: { ...l.quiz, questions: l.quiz.questions.map((q, i) => ({ ...q, ...(key.answers[i] !== undefined ? { answer: key.answers[i] } : {}), ...(key.explain[i] ? { explain: key.explain[i] } : {}) })) } };
}
export const enrolmentOf = (d: FirebaseFirestore.DocumentData): Enrolment => ({
  courseId: String(d.courseId), uid: String(d.uid), enrolledAt: String(d.enrolledAt ?? ""), done: d.done && typeof d.done === "object" ? d.done : {},
  lastLessonId: d.lastLessonId ? String(d.lastLessonId) : null, completedAt: d.completedAt ? String(d.completedAt) : null,
  ...(d.certificateId ? { certificateId: String(d.certificateId) } : {}), ...(d.purchaseRef ? { purchaseRef: String(d.purchaseRef) } : {}), ...(d.volunteer === true ? { volunteer: true } : {}),
});
export const outlineOf = (l: Lesson): OutlineItem => ({
  id: l.id, title: l.title, kind: l.kind, ...(l.minutes ? { minutes: l.minutes } : {}), ...(l.preview ? { preview: true } : {}), ...(l.moduleId ? { moduleId: l.moduleId } : {}),
});

// ---- who may do what ----
async function profileOf(db: Firestore, uid: string): Promise<UserProfile> {
  const p = (await db.doc(`users/${uid}`).get()).data() as UserProfile | undefined;
  if (!p) throw new CourseError("Profile not found.", 404);
  return p;
}
// The member as a teacher: a publishing account (free Basic and up) that isn't suspended.
async function teacher(db: Firestore, uid: string): Promise<UserProfile> {
  const p = await profileOf(db, uid);
  if (p.suspended === true) throw new CourseError("Teaching is paused while your account is suspended.", 403);
  if (!canPublish(p)) throw new CourseError("Teaching is for publishing accounts. Start publishing (it's free on Basic), then come back.", 403);
  return p;
}
// An organisation's course credits the team member who made it as its teacher.
export const madeByFields = (p: UserProfile) => ({ madeByName: p.displayName || p.username, madeByUsername: p.username });
export const ownerFields = (p: UserProfile) => ({ ownerUsername: p.username, ownerName: p.displayName || p.username, ownerAvatar: p.avatar || "" });
export const tierOf = (p: Pick<UserProfile, "username" | "role" | "accountTier"> | undefined): AccountTier =>
  p ? effectiveTier({ username: p.username ?? "", role: p.role ?? "reader", accountTier: p.accountTier ?? "standard" }) : "standard";

// An organisation a member may teach for: they're its admin or writer, and it's on a plan with a team (Business, Enterprise).
async function orgForMember(db: Firestore, uid: string, orgUid: string): Promise<{ org: UserProfile; role: "admin" | "writer" }> {
  if (!safeId(orgUid)) throw new CourseError("Which organisation?");
  const [m, o] = await Promise.all([db.doc(`orgMembers/${orgUid}_${uid}`).get(), db.doc(`users/${orgUid}`).get()]);
  const role = m.data()?.role;
  const org = o.data() as UserProfile | undefined;
  if (!org || (role !== "admin" && role !== "writer")) throw new CourseError("You're not on that organisation's team.", 403);
  if (!isOrganisation(org) || org.suspended === true || !canHaveTeam(tierOf(org)) || !canPublish(org)) throw new CourseError("That organisation can't publish courses right now.", 403);
  return { org, role };
}

// "lead": the course's owner, or for an organisation's course its admins and the team member who made it. "tutor": an accepted
// co-tutor who can view and edit. "viewer": an accepted co-tutor who can view (the course and every lesson, read-only).
export type CourseAccess = "lead" | "tutor" | "viewer";
const RANK: Record<CourseAccess, number> = { viewer: 1, tutor: 2, lead: 3 };
// What an accepted co-tutor's entry on the course allows (no access field: they accepted before access levels, and could edit).
export const tutorAccess = (t: Pick<Tutor, "access"> | undefined): CourseAccess => (t?.access === "view" ? "viewer" : "tutor");
export async function accessTo(db: Firestore, uid: string, c: Pick<Course, "ownerUid" | "isOrg" | "createdByUid" | "tutorUids" | "tutors">): Promise<CourseAccess | null> {
  if (!uid) return null;
  if (c.ownerUid === uid) return "lead";
  if (c.isOrg) {
    const role = (await db.doc(`orgMembers/${c.ownerUid}_${uid}`).get()).data()?.role;
    if (role === "admin" || (role === "writer" && c.createdByUid === uid)) return "lead";
  }
  return c.tutorUids?.includes(uid) ? tutorAccess(c.tutors?.find((x) => x.uid === uid)) : null;
}

async function editable(db: Firestore, uid: string, id: string, need: CourseAccess, t?: Transaction): Promise<{ ref: DocumentReference; c: Course; access: CourseAccess }> {
  if (!safeId(id)) throw new CourseError("Which course?");
  const ref = db.doc(`courses/${id}`);
  const snap = t ? await t.get(ref) : await ref.get();
  if (!snap.exists) throw new CourseError("That course doesn't exist (any more).", 404);
  const c = courseOf(snap.id, snap.data()!);
  const access = await accessTo(db, uid, c);
  if (!access) throw new CourseError("Only the course's tutors can change it.", 403);
  if (RANK[access] < RANK[need]) {
    if (need === "lead") throw new CourseError(c.isOrg ? "Only the organisation's admins and the course's maker can do that." : "Only the course's lead tutor can do that.", 403);
    throw new CourseError("You can view this course, but not edit it. Ask the lead tutor for edit access.", 403);
  }
  return { ref, c, access };
}
// The member making a change: not suspended; a personal lead or co-tutor needs a publishing account (an organisation's team member
// teaches under the organisation's).
async function actor(db: Firestore, uid: string, c: Course, access: CourseAccess): Promise<UserProfile> {
  const p = await profileOf(db, uid);
  if (p.suspended === true) throw new CourseError("Teaching is paused while your account is suspended.", 403);
  if (!(access === "lead" && c.isOrg) && !canPublish(p)) throw new CourseError("Teaching is for publishing accounts. Start publishing (it's free on Basic), then come back.", 403);
  return p;
}

// A free address under /academy: the title's slug, then -2, -3 … Reserved atomically (create fails when it's taken).
export async function reserveSlug(db: Firestore, title: string, courseId: string): Promise<string> {
  const base = slugify(title);
  for (let i = 1; i <= 30; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const ok = await db.doc(`courseSlugs/${slug}`).create({ courseId }).then(() => true, (e) => (String(e?.code) === "6" || /ALREADY_EXISTS/i.test(String(e)) ? false : Promise.reject(e)));
    if (ok) return slug;
  }
  const slug = `${base}-${courseId.slice(0, 6).toLowerCase()}`;
  await db.doc(`courseSlugs/${slug}`).set({ courseId });
  return slug;
}

// ---- the teacher's own courses ----
// body.orgUid: teach as that organisation (its admins and writers may).
export async function createCourse(db: Firestore, uid: string, body: Record<string, unknown>, now = new Date()): Promise<Course> {
  const f = cleanCourseFields(body);
  if (typeof f === "string") throw new CourseError(f);
  if (!f.title) throw new CourseError("Give the course a title.");
  let owner: UserProfile, ownerUid = uid, maker: UserProfile | null = null;
  if (typeof body.orgUid === "string" && body.orgUid && body.orgUid !== uid) {
    const me = maker = await profileOf(db, uid);
    if (me.suspended === true) throw new CourseError("Teaching is paused while your account is suspended.", 403);
    owner = (await orgForMember(db, uid, body.orgUid)).org;
    ownerUid = body.orgUid;
  } else owner = await teacher(db, uid);
  const isOrg = ownerUid !== uid;
  // The owner's plan, as set in Admin → Limits: may it make courses, and how many.
  const o = await getLimitOverrides(db), tier = tierOf(owner);
  if (!canMakeCourses(tier, o)) throw new CourseError(`Courses are ${onPlans("freeCourses", o)}. Upgrade to teach${isOrg ? " as this organisation" : ""}.`, 403);
  const max = courseCap(tier, isOrg, o);
  const mine = await db.collection("courses").where("ownerUid", "==", ownerUid).count().get();
  if (mine.data().count >= max) throw new CourseError(`${isOrg ? "An organisation" : "You"} can have up to ${max} course${max === 1 ? "" : "s"} on ${isOrg ? "its" : "your"} plan. Delete one you no longer need first.`, 409);
  const ref = db.collection("courses").doc();
  const slug = await reserveSlug(db, f.title, ref.id);
  const data = {
    ownerUid, ...ownerFields(owner), title: f.title, slug, summary: f.summary ?? "", topics: f.topics ?? [], cover: f.cover ?? "", free: true, priceKobo: 0, status: "draft",
    lessonIds: [], outline: [], lessonCount: 0, minutes: 0, enrolCount: 0, viewCount: 0, createdAt: iso(now), updatedAt: iso(now), publishedAt: null,
    level: "", language: "English", format: "self", outcomes: [], requirements: [], modules: [], tutors: [], tutorUids: [],
    isOrg, createdByUid: uid, ...(isOrg && maker ? madeByFields(maker) : {}),
  };
  await ref.set(data);
  return courseOf(ref.id, data);
}

export type MyCourse = Course & { access: CourseAccess };
// Every course the member can edit: their own, ones they made for an organisation, their organisations' (as admin), and ones they co-teach.
export async function myCourses(db: Firestore, uid: string): Promise<MyCourse[]> {
  const adminOf = (await db.collection("orgMembers").where("memberUid", "==", uid).where("role", "==", "admin").get()).docs.map((d) => String(d.data().orgUid)).slice(0, 10);
  const snaps = await Promise.all([
    db.collection("courses").where("ownerUid", "==", uid).get(),
    db.collection("courses").where("createdByUid", "==", uid).get(),
    db.collection("courses").where("tutorUids", "array-contains", uid).get(),
    ...(adminOf.length ? [db.collection("courses").where("ownerUid", "in", adminOf).get()] : []),
  ]);
  const seen = new Map<string, MyCourse>();
  for (const [i, s] of snaps.entries()) for (const d of s.docs) {
    if (seen.has(d.id)) continue;
    const c = courseOf(d.id, d.data());
    const access: CourseAccess = i === 2 && c.ownerUid !== uid && c.createdByUid !== uid && !adminOf.includes(c.ownerUid) ? tutorAccess(c.tutors?.find((x) => x.uid === uid)) : "lead";
    // A writer who left the organisation no longer edits its courses.
    if (i === 1 && c.isOrg && !(await accessTo(db, uid, c))) continue;
    seen.set(d.id, { ...c, access });
  }
  return Array.from(seen.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// courseLinks/{id}: the live class link, the course group (communityId, spaceId) and, on older courses, an outside group link
// (communityUrl: WhatsApp, Telegram…) saved before the course group existed. Kept and shown to learners as before; never added anew.
export type CourseLinks = { classUrl: string; communityUrl: string; group: CourseGroup | null };
async function rawLinks(db: Firestore, courseId: string) {
  const d = (await db.doc(`courseLinks/${courseId}`).get()).data();
  return { classUrl: String(d?.classUrl ?? ""), communityUrl: String(d?.communityUrl ?? ""), communityId: String(d?.communityId ?? ""), spaceId: String(d?.spaceId ?? "") };
}
// The course group as it is now (null when it was never set, or its community or Space has gone).
async function groupOf(db: Firestore, ref: CourseGroupRef): Promise<CourseGroup | null> {
  if (!ref.communityId) return null;
  const c = await readCommunity(db, ref.communityId).catch(() => null);
  if (!c) return null;
  const space = ref.spaceId ? c.spaces.find((x) => x.id === ref.spaceId) : null;
  if (ref.spaceId && !space) return null;
  return { communityId: c.id, spaceId: space?.id ?? "", name: c.name, avatar: c.avatar ?? "", spaceName: space?.name ?? "", joinMode: c.joinMode, inviteCode: c.inviteCode ?? "" };
}
export async function linksOf(db: Firestore, courseId: string): Promise<CourseLinks> {
  const r = await rawLinks(db, courseId);
  return { classUrl: r.classUrl, communityUrl: r.communityUrl, group: await groupOf(db, r) };
}
// The communities the editor runs (owner or admin), with their Spaces, to link one to the course.
export type GroupChoice = { id: string; name: string; joinMode: string; spaces: Pick<Space, "id" | "name" | "visibility">[] };
async function groupChoices(db: Firestore, uid: string): Promise<GroupChoice[]> {
  const run = await communitiesIRun(db, uid).catch(() => []);
  const all = await Promise.all(run.map((r) => readCommunity(db, r.id).catch(() => null)));
  return all.filter((c): c is Community => !!c).map((c) => ({ id: c.id, name: c.name, joinMode: c.joinMode, spaces: c.spaces.map((x) => ({ id: x.id, name: x.name, visibility: x.visibility })) }));
}
export type EditorView = {
  course: Course; lessons: Lesson[]; access: CourseAccess; links: CourseLinks; invites: TutorInvite[];
  // What the owner's plan allows (Admin → Limits), and which plans have it, for the editor's copy ("on Pro, Business and Enterprise plans").
  plan: { tier: AccountTier; canSell: boolean; canUploadVideo: boolean; payoutsReady: boolean; paidPlans: string; videoPlans: string };
  communities: GroupChoice[];
};
// One of the member's courses with its lessons in order (the editor, and the preview of a draft), by id or by address. Co-tutors who
// can only view get it too (the preview); `need: "tutor"` is for the editor and uploads, which they can't use.
export async function courseForOwner(db: Firestore, uid: string, by: { id?: string; slug?: string }, need: CourseAccess = "viewer"): Promise<EditorView> {
  let id = by.id;
  if (!id && by.slug) id = (await db.doc(`courseSlugs/${by.slug}`).get()).data()?.courseId;
  if (!id) throw new CourseError("That course doesn't exist (any more).", 404);
  const { ref, c, access } = await editable(db, uid, id, need);
  const [ls, links, inv, owner, payout, communities, o] = await Promise.all([
    ref.collection("lessons").orderBy("order").get(), linksOf(db, id), db.collection("courseTutorInvites").where("courseId", "==", id).get(),
    db.doc(`users/${c.ownerUid}`).get(), db.doc(`payoutAccounts/${c.ownerUid}`).get(), groupChoices(db, uid), getLimitOverrides(db),
  ]);
  const plain = orderedLessons(ls.docs.map((d) => lessonOf(d.id, d.data())), c.modules);
  const quizzes = plain.filter((l) => l.kind === "quiz");
  const keys = quizzes.length ? await db.getAll(...quizzes.map((l) => db.doc(`quizKeys/${quizKeyId(id!, l.id)}`))) : [];
  const keyFor = new Map(keys.map((k, i) => [quizzes[i].id, keyOf(k.data())]));
  const lessons = plain.map((l) => withKey(l, keyFor.get(l.id) ?? null));
  const tier = tierOf(owner.data() as UserProfile | undefined);
  return {
    course: c, lessons, access, links,
    invites: inv.docs.map((d) => d.data() as TutorInvite).filter((i) => i.status === "pending" || i.status === "accepted").sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    plan: {
      tier, canSell: canSellCourses(tier, o), canUploadVideo: canUploadVideo(tier, o), payoutsReady: !!payout.data()?.recipientCode,
      paidPlans: onPlans("paidCourses", o), videoPlans: onPlans("courseVideoUploads", o),
    },
    communities,
  };
}

// The lessons in their course order, with the fields the course document keeps in step with them.
export function lessonSummary(list: Lesson[], modules: CourseModule[] = []) {
  const ordered = orderedLessons(list, modules);
  return { lessonIds: ordered.map((l) => l.id), outline: ordered.map(outlineOf), lessonCount: ordered.length, minutes: ordered.reduce((n, l) => n + (l.minutes ?? 0), 0) };
}

export async function updateCourse(db: Firestore, uid: string, id: string, body: Record<string, unknown>, now = new Date()): Promise<Course> {
  const { ref, c, access } = await editable(db, uid, id, "tutor");
  await actor(db, uid, c, access);
  const owner = await profileOf(db, c.ownerUid);
  const f = cleanCourseFields(body);
  if (typeof f === "string") throw new CourseError(f);
  if (f.title === "") throw new CourseError("Give the course a title.");
  if (c.status === "published" && f.summary === "") throw new CourseError("A published course needs a summary.");
  const patch: Record<string, unknown> = { ...f, ...ownerFields(owner), updatedAt: iso(now) };
  // The price and whether the certificate is included are the lead's to set, within what the owner's plan allows.
  if (body.priceKobo !== undefined || body.priceNaira !== undefined || f.certificateIncluded !== undefined) {
    if (access !== "lead") throw new CourseError("Only the lead tutor sets the price.", 403);
  }
  if (body.priceKobo !== undefined || body.priceNaira !== undefined) {
    // In the lead tutor's own currency (Rates & payouts → the currency you earn in; lib/global-sales.ts), naira until they choose.
    const cur = await sellerCurrency(db, c.ownerUid);
    const price = cur === "NGN" ? cleanPrice(body as { priceKobo?: unknown; priceNaira?: unknown }) : cleanPriceIn(body as { priceKobo?: unknown; priceNaira?: unknown }, cur);
    if (typeof price === "string") throw new CourseError(price);
    patch.currency = cur === "NGN" ? FieldValue.delete() : cur;
    const o = await getLimitOverrides(db);
    if (price > 0 && !canSellCourses(tierOf(owner), o)) throw new CourseError(`Paid courses are ${onPlans("paidCourses", o)}. Upgrade to sell this course, or keep it free.`, 403);
    if (price === 0 && isPaid(c)) {
      const uploads = (await ref.collection("lessons").where("kind", "in", ["video", "pdf"]).limit(1).get()).size;
      if (uploads) throw new CourseError("Uploaded videos and PDFs are for paid courses. Remove them (or use YouTube links) before making the course free.", 409);
    }
    patch.priceKobo = price;
    patch.free = price === 0;
    if (price > 0 && !isPaid(c) && f.certificateIncluded === undefined) patch.certificateIncluded = true; // the usual choice for a paid course
  }
  // The live class link and the course group: private, shown only to people who enrolled or bought (and the tutors).
  if (body.classUrl !== undefined || body.communityUrl !== undefined || body.group !== undefined) {
    Object.assign(patch, await saveLinks(db, uid, id, body, now));
  }
  // Subtopics under the course's topics (Nana's suggestions): any new one is created now (lib/subtopics-server.ts).
  if (body.subtopics !== undefined) {
    const topics = (f.topics ?? c.topics) as string[];
    const wanted = Array.isArray(body.subtopics) ? (body.subtopics as { parent?: unknown }[]).filter((x) => topics.includes(String(x?.parent))) : [];
    try { patch.subtopics = await ensureMany(db, uid, "topic", wanted, now); } catch (e) { throw new CourseError(e instanceof Error ? e.message : "Couldn't save the subtopics."); }
  } else if (f.topics) patch.subtopics = (c.subtopics ?? []).filter((x) => f.topics!.includes(x.parent));
  // The address follows the title until the course is first published; after that, links people shared keep working.
  if (f.title && !c.publishedAt && slugify(f.title) !== slugify(c.title)) {
    patch.slug = await reserveSlug(db, f.title, id);
    await db.doc(`courseSlugs/${c.slug}`).delete().catch(() => {});
  }
  // New modules (or a new module order) change the lessons' order: kept in step with the lessons in one transaction.
  if (f.modules) {
    await db.runTransaction(async (t) => {
      const lessons = (await t.get(ref.collection("lessons"))).docs.map((d) => lessonOf(d.id, d.data()));
      t.update(ref, { ...patch, ...lessonSummary(lessons, f.modules) });
    });
  } else await ref.update(patch);
  return courseOf(id, { ...c, ...patch });
}

// The class link, the course group, and an outside group link saved before (which can only be kept or removed, never added or changed:
// the owner's rule, 1 Nov 2026). Linking a course group replaces the outside link. Returns the course's public flags.
async function saveLinks(db: Firestore, uid: string, id: string, body: Record<string, unknown>, now: Date) {
  const cur = await rawLinks(db, id);
  const classUrl = body.classUrl !== undefined ? cleanLink(body.classUrl) : cur.classUrl;
  if (classUrl === null) throw new CourseError("The class link must be a full https:// address.");
  let communityUrl = cur.communityUrl;
  if (body.communityUrl !== undefined) {
    const next = String(body.communityUrl ?? "").trim();
    if (next && next !== cur.communityUrl) throw new CourseError("Outside group links (WhatsApp, Telegram…) can't be added any more. Link a course group on #NotesApp instead: one of your community's Spaces.");
    communityUrl = next;
  }
  let group: CourseGroupRef = { communityId: cur.communityId, spaceId: cur.spaceId };
  if (body.group !== undefined) {
    const g = (body.group && typeof body.group === "object" ? body.group : null) as { communityId?: unknown; spaceId?: unknown } | null;
    group = g && g.communityId ? await checkGroup(db, uid, { communityId: String(g.communityId), spaceId: String(g.spaceId ?? "") }) : { communityId: "", spaceId: "" };
    if (group.communityId) communityUrl = ""; // switched to #NotesApp: the old outside link stops showing
  }
  await db.doc(`courseLinks/${id}`).set({ courseId: id, classUrl, communityUrl, communityId: group.communityId, spaceId: group.spaceId, updatedAt: iso(now) });
  return { hasClassLink: !!classUrl, hasCommunityLink: !!communityUrl, communityKind: communityUrl ? communityKindOf(communityUrl) : "", hasGroup: !!group.communityId };
}
// A course group must be a community the member runs (owner or admin), and a Space in it (or "" for the whole community).
async function checkGroup(db: Firestore, uid: string, g: CourseGroupRef): Promise<CourseGroupRef> {
  const c = cleanSlug(g.communityId) === g.communityId ? await readCommunity(db, g.communityId).catch(() => null) : null;
  if (!c) throw new CourseError("That community wasn't found.", 404);
  const me = await memberOf(db, c.id, uid);
  if (!me || me.status !== "active" || (me.role !== "owner" && me.role !== "admin")) throw new CourseError("Link a community you run (as its owner or an admin).", 403);
  if (g.spaceId && !c.spaces.some((x) => x.id === g.spaceId)) throw new CourseError("That Space isn't in the community any more.", 404);
  return { communityId: c.id, spaceId: g.spaceId };
}

// "Start a course group" in one tap. With a community the member runs: a members-only Space named after the course is added to it
// (or the one already there is reused). With none: a community for the course is started, joined only by invite link (so only the
// course's learners, who get the link, and whoever its admins invite), with a members-only Space for the learners. Either way it's linked.
export async function createCourseGroup(db: Firestore, uid: string, id: string, body: { communityId?: unknown } = {}, now = new Date()): Promise<{ course: Course; links: CourseLinks }> {
  const { c, access } = await editable(db, uid, id, "tutor");
  await actor(db, uid, c, access);
  const spaceName = cleanSpaceName(c.title) || "Learners";
  let ref: CourseGroupRef;
  try {
    if (body.communityId) {
      const g = await checkGroup(db, uid, { communityId: String(body.communityId), spaceId: "" });
      const com = await readCommunity(db, g.communityId);
      const sid = cleanSlug(spaceName) || `course-${id.slice(0, 8).toLowerCase()}`;
      const have = com.spaces.find((x) => x.id === sid);
      if (!have) {
        if (com.spaces.length >= SPACES_MAX) throw new CourseError(`${com.name} has ${SPACES_MAX} Spaces already. Remove one, or link one of its Spaces.`, 409);
        await db.doc(`communities/${com.id}`).update({ spaces: [...com.spaces, { id: sid, name: spaceName, visibility: "members", whoPosts: "members" }], updatedAt: iso(now) });
      }
      ref = { communityId: com.id, spaceId: sid };
    } else {
      let made: Community | null = null;
      const name = c.title.length >= 3 ? c.title.slice(0, 60) : `${c.title} learners`.slice(0, 60);
      const base = cleanSlug(c.title) || `course-${id.slice(0, 8).toLowerCase()}`;
      for (let i = 1; i <= 5 && !made; i++) {
        const cid = (i === 1 ? base : `${base.slice(0, 36)}-${i}`).replace(/-+$/, "");
        made = await createCommunity(db, uid, { name, id: cid, tagline: `The group for learners of ${c.title} on Notes Academy.` }, now)
          .catch((e) => { if (e instanceof CommunityError && e.status === 409 && /address/i.test(e.message)) return null; throw e; });
      }
      if (!made) throw new CourseError("Couldn't find a free address for the community. Start one on Community, then link it here.", 409);
      const spaces: Space[] = [{ id: "learners", name: "Learners' corner", visibility: "members", whoPosts: "members" }, { id: "updates", name: "Updates", visibility: "members", whoPosts: "admins" }];
      await db.doc(`communities/${made.id}`).update({ joinMode: "invite", spaces, publicView: { ...made.publicView, general: false, members: false, join: false }, updatedAt: iso(now) });
      ref = { communityId: made.id, spaceId: "learners" };
    }
  } catch (e) {
    if (e instanceof CommunityError) throw new CourseError(e.message, e.status);
    throw e;
  }
  const flags = await saveLinks(db, uid, id, { group: ref }, now);
  await db.doc(`courses/${id}`).update({ ...flags, updatedAt: iso(now) });
  return { course: courseOf(id, { ...c, ...flags }), links: await linksOf(db, id) };
}

export async function deleteCourse(db: Firestore, uid: string, id: string, deps: { dropUpload?: (l: Lesson) => Promise<void> } = {}): Promise<void> {
  const { ref, c, access } = await editable(db, uid, id, "lead");
  await actor(db, uid, c, access);
  const bought = await db.collection("coursePurchases").where("courseId", "==", id).where("status", "==", "active").limit(1).get();
  if (!bought.empty) throw new CourseError("People have bought this course, so it can't be deleted. Unpublish it instead: they keep their access.", 409);
  const lessons = (await ref.collection("lessons").get()).docs.map((d) => lessonOf(d.id, d.data()));
  const enrolled = await db.collection("enrolments").where("courseId", "==", id).get();
  for (let i = 0; i < enrolled.docs.length; i += 400) {
    const b = db.batch();
    enrolled.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  const invites = await db.collection("courseTutorInvites").where("courseId", "==", id).get();
  await Promise.all(invites.docs.map((d) => d.ref.delete()));
  const attempts = await db.collection("quizAttempts").where("courseId", "==", id).get();
  await Promise.all([...lessons.filter((l) => l.kind === "quiz").map((l) => db.doc(`quizKeys/${quizKeyId(id, l.id)}`).delete()), ...attempts.docs.map((d) => d.ref.delete())]);
  await db.recursiveDelete(ref); // the course and its lessons
  await Promise.all([db.doc(`courseSlugs/${c.slug}`).delete().catch(() => {}), db.doc(`courseLinks/${id}`).delete().catch(() => {}), db.doc(`courseTutor/${id}`).delete().catch(() => {})]);
  if (deps.dropUpload) for (const l of lessons) if (l.streamUid || l.fileKey) await deps.dropUpload(l).catch(() => {});
}

export async function setPublished(db: Firestore, uid: string, id: string, publish: boolean, now = new Date()): Promise<Course> {
  const { ref, c, access } = await editable(db, uid, id, "lead");
  await actor(db, uid, c, access);
  const owner = await profileOf(db, c.ownerUid);
  if (publish) {
    const missing = publishProblems(c, c.lessonIds.length);
    if (missing.length) throw new CourseError(`Before publishing, add ${missing.join(", ").replace(/, ([^,]*)$/, " and $1")}.`);
    const o = await getLimitOverrides(db);
    if (!isPaid(c) && !canTeachFreeCourses(tierOf(owner), o)) throw new CourseError(`Publishing free courses is ${onPlans("freeCourses", o)}. Upgrade to publish this course.`, 403);
    if (isPaid(c)) {
      if (!canSellCourses(tierOf(owner), o)) throw new CourseError(`Paid courses are ${onPlans("paidCourses", o)}. Upgrade, or make the course free.`, 403);
      const payout = (await db.doc(`payoutAccounts/${c.ownerUid}`).get()).data();
      if (!payout?.recipientCode) throw new CourseError("Add the bank account your earnings are paid to first (Rates & payouts), then publish.", 409);
    }
  }
  const patch = { status: publish ? "published" : "draft", ...ownerFields(owner), updatedAt: iso(now), ...(publish && !c.publishedAt ? { publishedAt: iso(now) } : {}) };
  await ref.update(patch);
  return courseOf(id, { ...c, ...patch });
}

// ---- lessons: each change runs in one transaction with the course, so the order, the outline, the count and the minutes agree ----
export type UploadChecks = {
  // The uploaded video, as Stream knows it (null when there's no such video), and the PDF in the private bucket.
  video: (uid: string) => Promise<{ creator?: string; duration?: number } | null>;
  file: (key: string) => Promise<{ size: number } | null>;
};
// The PDFs and uploaded video already on the owner's courses (all of them, drafts too), for the plan's storage and video hours.
// except: a lesson ("courseId/lessonId") being replaced, so it isn't counted twice.
export async function uploadUse(db: Firestore, ownerUid: string, except = ""): Promise<UploadUse> {
  const courses = await db.collection("courses").where("ownerUid", "==", ownerUid).select().get();
  const lists = await Promise.all(courses.docs.map((c) => c.ref.collection("lessons").where("kind", "in", ["video", "pdf"]).get()));
  const use: UploadUse = { pdfBytes: 0, videoMinutes: 0 };
  lists.forEach((ls, i) => ls.docs.forEach((d) => {
    if (`${courses.docs[i].id}/${d.id}` === except) return;
    const l = lessonOf(d.id, d.data());
    if (l.kind === "pdf") use.pdfBytes += l.fileBytes ?? 0;
    else use.videoMinutes += l.videoSeconds ? l.videoSeconds / 60 : l.minutes ?? 0;
  }));
  return use;
}
// Throws when one more upload wouldn't fit the owner's plan (Admin → Limits: course storage and video hours). Nothing is read when the
// plan has no limit (the default).
export async function checkUploadRoom(db: Firestore, ownerUid: string, tier: AccountTier, kind: "video" | "pdf", add: Partial<UploadUse>, except = "", o?: LimitOverrides): Promise<void> {
  const ov = o ?? await getLimitOverrides(db);
  const cap = { storageGB: capOf("courseStorageGB", tier, ov), videoHours: capOf("courseVideoHours", tier, ov) };
  if (!Number.isFinite(kind === "pdf" ? cap.storageGB : cap.videoHours)) return;
  const problem = uploadRoomProblem(kind, await uploadUse(db, ownerUid, except), add, cap);
  if (problem) throw new CourseError(problem, 409);
}
// The upload route's checks before handing out an upload address: the plan allows it, and there's room for it (a video's length isn't
// known yet, so it needs room for at least a minute).
export async function checkUploadStart(db: Firestore, c: Course, kind: unknown, bytes: number): Promise<void> {
  if (kind !== "video" && kind !== "pdf") return;
  const [owner, o] = await Promise.all([profileOf(db, c.ownerUid), getLimitOverrides(db)]);
  const tier = tierOf(owner);
  if (kind === "video" && !canUploadVideo(tier, o)) throw new CourseError(`Uploading videos is ${onPlans("courseVideoUploads", o)}. Add a YouTube link, a text lesson or a PDF instead.`, 403);
  if (kind === "pdf" && !canSellCourses(tier, o)) throw new CourseError(`Uploading PDFs is ${onPlans("paidCourses", o)}.`, 403);
  await checkUploadRoom(db, c.ownerUid, tier, kind, kind === "pdf" ? { pdfBytes: Math.max(0, bytes) || 0 } : { videoMinutes: 1 }, "", o);
}
async function checkUpload(db: Firestore, c: Course, l: LessonInput, checks?: UploadChecks, before?: Lesson | null): Promise<LessonInput> {
  if (l.kind !== "video" && l.kind !== "pdf") return l;
  if (!isPaid(c)) throw new CourseError("Uploaded videos and PDFs are for paid courses. Set a price first, or use a YouTube link.", 409);
  const [owner, o] = await Promise.all([profileOf(db, c.ownerUid), getLimitOverrides(db)]);
  const tier = tierOf(owner);
  if (l.kind === "video" && !canUploadVideo(tier, o)) throw new CourseError(`Uploading videos is ${onPlans("courseVideoUploads", o)}. Add text lessons, PDFs or YouTube links instead.`, 403);
  if (l.kind === "pdf" && !canSellCourses(tier, o)) throw new CourseError(`Uploading PDFs is ${onPlans("paidCourses", o)}.`, 403);
  if (!checks) throw new CourseError("Uploads aren't available right now.", 503);
  // The same upload kept on an edited lesson (a new title, say) adds nothing, so it's never stopped by a limit lowered since.
  const same = !!before && (l.kind === "video" ? before.streamUid === l.streamUid : before.fileKey === l.fileKey);
  const except = before ? `${c.id}/${before.id}` : "";
  if (l.kind === "video") {
    const v = await checks.video(l.streamUid!);
    if (!v || (v.creator && v.creator !== c.ownerUid)) throw new CourseError("That video wasn't found. Upload it again.", 404);
    const seconds = v.duration && v.duration > 0 ? Math.round(v.duration) : 0;
    if (!same) await checkUploadRoom(db, c.ownerUid, tier, "video", { videoMinutes: seconds ? seconds / 60 : l.minutes ?? 1 }, except, o);
    return { ...l, minutes: l.minutes ?? (seconds ? Math.max(1, Math.round(seconds / 60)) : null), ...(seconds ? { videoSeconds: seconds } : {}) };
  }
  if (!l.fileKey!.startsWith(`courses/${c.id}/`)) throw new CourseError("That PDF wasn't found. Upload it again.", 404);
  const f = await checks.file(l.fileKey!);
  if (!f) throw new CourseError("That PDF wasn't found. Upload it again.", 404);
  if (!same) await checkUploadRoom(db, c.ownerUid, tier, "pdf", { pdfBytes: f.size || 0 }, except, o);
  return { ...l, ...(f.size > 0 ? { fileBytes: f.size } : {}) };
}

async function editLessons<T>(db: Firestore, uid: string, courseId: string, now: Date,
  fn: (t: Transaction, ctx: { ref: DocumentReference; course: Course; lessons: Lesson[] }) => { lessons: Lesson[]; result: T }): Promise<T> {
  const first = await editable(db, uid, courseId, "tutor");
  await actor(db, uid, first.c, first.access);
  return db.runTransaction(async (t) => {
    const { ref, c } = await editable(db, uid, courseId, "tutor", t);
    const lessons = (await t.get(ref.collection("lessons").orderBy("order"))).docs.map((d) => lessonOf(d.id, d.data()));
    const out = fn(t, { ref, course: c, lessons });
    const list = out.lessons;
    if (c.status === "published" && list.length === 0) throw new CourseError("A published course needs at least one lesson. Unpublish it first, or add another lesson before deleting this one.");
    t.update(ref, { ...lessonSummary(list, c.modules), updatedAt: iso(now) });
    return out.result;
  });
}
export const lessonFields = (l: LessonInput, order: number): Omit<Lesson, "id"> => ({
  order, title: l.title, kind: l.kind, ...(l.youtubeId ? { youtubeId: l.youtubeId } : {}), ...(l.minutes ? { minutes: l.minutes } : {}), ...(l.body ? { body: l.body } : {}),
  ...(l.kind === "youtube" && l.videoCredit ? { videoCredit: l.videoCredit } : {}),
  ...(l.preview ? { preview: true } : {}), ...(l.moduleId ? { moduleId: l.moduleId } : {}),
  ...(l.streamUid ? { streamUid: l.streamUid } : {}), ...(l.fileKey ? { fileKey: l.fileKey, fileName: l.fileName ?? "" } : {}),
  ...(l.kind === "pdf" && l.fileBytes ? { fileBytes: l.fileBytes } : {}), ...(l.kind === "video" && l.videoSeconds ? { videoSeconds: l.videoSeconds } : {}),
  ...(l.quiz ? { quiz: quizForLearner(l.quiz) } : {}), // the questions only: the answers go to quizKeys
});
// A quiz's answers and explanations, kept apart from the lesson (written in the same transaction).
export const quizKeyFields = (l: LessonInput, courseId: string, lessonId: string, now: Date) => ({
  courseId, lessonId, answers: l.quiz!.questions.map((q) => q.answer), explain: l.quiz!.questions.map((q) => q.explain ?? ""), passPercent: l.quiz!.passPercent, updatedAt: iso(now),
});
// A YouTube lesson's credit: what YouTube's oEmbed says now (the route passes the lookup; a credit typed by the editor is never
// trusted then), or, when YouTube doesn't answer, the credit the lesson already had for the same video, or none.
export type CreditLookup = (youtubeId: string) => Promise<VideoCredit | null>;
async function withCredit(l: LessonInput, old: Lesson | null, lookup?: CreditLookup): Promise<LessonInput> {
  if (l.kind !== "youtube" || !l.youtubeId) return { ...l, videoCredit: undefined };
  if (!lookup) return l;
  const found = await lookup(l.youtubeId).catch(() => null);
  const kept = old?.kind === "youtube" && old.youtubeId === l.youtubeId ? old.videoCredit : undefined;
  return { ...l, videoCredit: found ?? kept ?? undefined };
}
const moduleOk = (c: Course, l: LessonInput): LessonInput => (l.moduleId && !(c.modules ?? []).some((m) => m.id === l.moduleId) ? { ...l, moduleId: undefined } : l);

export async function addLesson(db: Firestore, uid: string, courseId: string, body: Record<string, unknown>, now = new Date(), checks?: UploadChecks, credit?: CreditLookup): Promise<Lesson> {
  const raw = cleanLesson(body);
  if (typeof raw === "string") throw new CourseError(raw);
  const { c } = await editable(db, uid, courseId, "tutor");
  const l = await withCredit(moduleOk(c, await checkUpload(db, c, raw, checks)), null, credit);
  return editLessons(db, uid, courseId, now, (t, { ref, lessons }) => {
    if (lessons.length >= MAX_LESSONS) throw new CourseError(`A course can have up to ${MAX_LESSONS} lessons.`, 409);
    if (l.streamUid && lessons.some((x) => x.streamUid === l.streamUid)) throw new CourseError("That video is already a lesson.", 409);
    const lr = ref.collection("lessons").doc();
    const fields = lessonFields(l, (lessons.reduce((m, x) => Math.max(m, x.order), -1)) + 1);
    t.set(lr, fields);
    const lesson: Lesson = { id: lr.id, ...fields };
    if (l.quiz) { const k = quizKeyFields(l, courseId, lr.id, now); t.set(db.doc(`quizKeys/${quizKeyId(courseId, lr.id)}`), k); return { lessons: [...lessons, lesson], result: withKey(lesson, k) }; }
    return { lessons: [...lessons, lesson], result: lesson };
  });
}

// Returns the lesson and, when an upload was replaced, the old one (for the route to delete from Stream or the bucket).
export async function updateLesson(db: Firestore, uid: string, courseId: string, lessonId: string, body: Record<string, unknown>, now = new Date(), checks?: UploadChecks, credit?: CreditLookup): Promise<{ lesson: Lesson; replaced: Lesson | null }> {
  const raw = cleanLesson(body);
  if (typeof raw === "string") throw new CourseError(raw);
  const { c } = await editable(db, uid, courseId, "tutor");
  const before = safeId(lessonId) ? await db.doc(`courses/${courseId}/lessons/${lessonId}`).get() : null;
  const was = before?.exists ? lessonOf(before.id, before.data()!) : null;
  const l = await withCredit(moduleOk(c, await checkUpload(db, c, raw, checks, was)), was, credit);
  return editLessons(db, uid, courseId, now, (t, { ref, lessons }) => {
    const old = lessons.find((x) => x.id === lessonId);
    if (!old) throw new CourseError("That lesson doesn't exist (any more).", 404);
    const fields = lessonFields(l, old.order);
    // set (not merge): a lesson switched from text to video loses its text, and the other way round.
    t.set(ref.collection("lessons").doc(lessonId), fields);
    const lesson: Lesson = { id: lessonId, ...fields };
    const replaced = (old.streamUid && old.streamUid !== lesson.streamUid) || (old.fileKey && old.fileKey !== lesson.fileKey) ? old : null;
    const keyRef = db.doc(`quizKeys/${quizKeyId(courseId, lessonId)}`);
    let k: QuizKey | null = null;
    if (l.quiz) { k = quizKeyFields(l, courseId, lessonId, now); t.set(keyRef, k); } else if (old.kind === "quiz") t.delete(keyRef);
    return { lessons: lessons.map((x) => (x.id === lessonId ? lesson : x)), result: { lesson: withKey(lesson, k), replaced } };
  });
}

export async function deleteLesson(db: Firestore, uid: string, courseId: string, lessonId: string, now = new Date()): Promise<Lesson> {
  return editLessons(db, uid, courseId, now, (t, { ref, lessons }) => {
    const old = lessons.find((x) => x.id === lessonId);
    if (!old) throw new CourseError("That lesson doesn't exist (any more).", 404);
    t.delete(ref.collection("lessons").doc(lessonId));
    if (old.kind === "quiz") t.delete(db.doc(`quizKeys/${quizKeyId(courseId, lessonId)}`));
    return { lessons: lessons.filter((x) => x.id !== lessonId), result: old };
  });
}

// ids: every lesson of the course, in the new order (within their modules).
export async function reorderLessons(db: Firestore, uid: string, courseId: string, ids: unknown, now = new Date()): Promise<string[]> {
  if (!Array.isArray(ids) || !ids.every(safeId)) throw new CourseError("Send the lessons in their new order.");
  return editLessons(db, uid, courseId, now, (t, { ref, course, lessons }) => {
    const byId = new Map(lessons.map((l) => [l.id, l]));
    if (ids.length !== lessons.length || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id as string))) throw new CourseError("The lessons changed in the meantime. Reload the page and try again.", 409);
    const list = (ids as string[]).map((id, i) => ({ ...byId.get(id)!, order: i }));
    list.forEach((l) => { if (byId.get(l.id)!.order !== l.order) t.update(ref.collection("lessons").doc(l.id), { order: l.order }); });
    return { lessons: list, result: orderedLessons(list, course.modules).map((l) => l.id) };
  });
}

// ---- co-tutors ----
// body.access: "view" or "edit" (an older client sends none: co-tutors could always edit, so that's what it means).
export async function inviteTutor(db: Firestore, uid: string, courseId: string, body: { username?: unknown; percent?: unknown; access?: unknown }, now = new Date()): Promise<TutorInvite> {
  const { c, access: mine } = await editable(db, uid, courseId, "lead");
  const me = await actor(db, uid, c, mine);
  const username = String(body.username ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_.-]{2,40}$/.test(username)) throw new CourseError("Type their @username.");
  const percent = Number(body.percent ?? 0);
  if (!Number.isInteger(percent) || percent < 0 || percent > 100 - MIN_LEAD_TUTOR_PERCENT) throw new CourseError(`Their share: a whole percent from 0 to ${100 - MIN_LEAD_TUTOR_PERCENT}.`);
  const access: InviteAccess = isInviteAccess(body.access) ? body.access : "edit";
  const found = await db.collection("users").where("username", "==", username).limit(1).get();
  const who = found.docs[0];
  if (!who) throw new CourseError("No member has that username.", 404);
  const p = who.data() as UserProfile;
  if (who.id === c.ownerUid || who.id === uid) throw new CourseError("You already teach this course.", 409);
  if (p.suspended === true) throw new CourseError("That member can't teach right now.", 409);
  if (isOrganisation(p)) throw new CourseError("Invite a person, not an organisation.", 409);
  const all = (await db.collection("courseTutorInvites").where("courseId", "==", courseId).get()).docs.map((d) => d.data() as TutorInvite);
  const live = all.filter((i) => (i.status === "pending" || i.status === "accepted") && i.uid !== who.id);
  if (all.some((i) => i.uid === who.id && (i.status === "pending" || i.status === "accepted"))) throw new CourseError("They're already invited.", 409);
  if (live.length >= MAX_CO_TUTORS) throw new CourseError(`A course can have up to ${MAX_CO_TUTORS} co-tutors.`, 409);
  if (leadTutorPercent([...live, { percent, status: "pending" }]) < MIN_LEAD_TUTOR_PERCENT) throw new CourseError(`The lead keeps at least ${MIN_LEAD_TUTOR_PERCENT}% of each sale. Lower the shares.`);
  const inv: TutorInvite = {
    courseId, courseTitle: c.title, courseSlug: c.slug, ownerUid: c.ownerUid, ownerName: c.ownerName,
    uid: who.id, username: p.username, name: p.displayName || p.username, avatar: p.avatar || "", percent, access, status: "pending", invitedByUid: uid, createdAt: iso(now),
  };
  const iid = tutorInviteId(courseId, who.id);
  await db.doc(`courseTutorInvites/${iid}`).set(inv);
  await tellMember(db, {
    uid: who.id, kind: "course", linkHref: invitePath("course", iid), actor: { username: me.username, displayName: me.displayName || me.username, avatar: me.avatar },
    subject: `${me.displayName || me.username} invited you to co-teach "${c.title}"`,
    message: `${me.displayName || me.username} invited you to co-teach "${c.title}" (${accessLabel(access).toLowerCase()}${percent ? `, ${percent}% of each sale` : ", no share of the sales"}). Read the terms, then accept or decline.`,
  });
  return inv;
}

// Invitations waiting for the member: new ones, and changes a lead proposed to a course they already teach.
export async function myTutorInvites(db: Firestore, uid: string): Promise<TutorInvite[]> {
  const [pending, accepted] = await Promise.all([
    db.collection("courseTutorInvites").where("uid", "==", uid).where("status", "==", "pending").get(),
    db.collection("courseTutorInvites").where("uid", "==", uid).where("status", "==", "accepted").get(),
  ]);
  return [...pending.docs, ...accepted.docs.filter((d) => !!d.data().change)].map((d) => d.data() as TutorInvite);
}

// The invited member answers on /invites/course/<id>: accepting needs the agreement (lib/invite-agreements-server.ts). The same answer
// covers a change the lead proposed to an accepted co-tutor: accepting applies it, declining keeps the terms already agreed.
// `answer: true` (an accept with no agreement) is refused: there is no way to accept without seeing the terms.
export async function respondTutor(db: Firestore, uid: string, courseId: string, answer: boolean | InviteAnswer, now = new Date()): Promise<void> {
  if (!safeId(courseId)) throw new CourseError("Which course?");
  const a: InviteAnswer = typeof answer === "boolean" ? { accept: answer } : answer;
  if (a.accept) await teacher(db, uid); // a share of the sales is paid out to a publishing account
  const iid = tutorInviteId(courseId, uid);
  const iref = db.doc(`courseTutorInvites/${iid}`), cref = db.doc(`courses/${courseId}`);
  const p = await profileOf(db, uid);
  const { inv, offer, isChange } = await db.runTransaction(async (t) => {
    const [is, cs] = await Promise.all([t.get(iref), t.get(cref)]);
    const i = is.data() as TutorInvite | undefined;
    const offer = i ? termsOnOffer("course", i) : null;
    if (!i || !offer) throw new CourseError("That invitation isn't open any more.", 404);
    if (!cs.exists) throw new CourseError("That course doesn't exist (any more).", 404);
    const isChange = i.status === "accepted";
    try { checkAgreement(a, offer); } catch (e) { if (e instanceof InviteTermsError) throw new CourseError(e.message, e.status); throw e; }
    if (!a.accept) {
      t.update(iref, isChange ? { change: FieldValue.delete() } : { status: "declined", respondedAt: iso(now) });
      return { inv: i, offer, isChange };
    }
    const access: InviteAccess = offer.access === "view" ? "view" : "edit";
    const course = cs.data()!;
    const agreed = recordAgreement(db, t, "course", iid, uid, { title: String(course.title ?? i.courseTitle), leadName: String(course.ownerName ?? i.ownerName), access, percent: offer.percent }, a.userAgent, now);
    t.update(iref, { status: "accepted", respondedAt: iso(now), access, percent: offer.percent, change: FieldValue.delete(), ...agreed });
    const tutor: Tutor = { uid, username: p.username, name: p.displayName || p.username, avatar: p.avatar || "", role: "co", access };
    const tutors = ((course.tutors as Tutor[] | undefined) ?? []).filter((x) => x.uid !== uid);
    t.update(cref, { tutors: [...tutors, tutor], tutorUids: FieldValue.arrayUnion(uid) });
    return { inv: i, offer, isChange };
  });
  const what = isChange ? `the new terms for "${inv.courseTitle}"` : `your invitation to co-teach "${inv.courseTitle}"`;
  await tellMember(db, {
    uid: inv.invitedByUid, kind: "course", linkHref: `/academy/teach/${courseId}`, actor: { username: p.username, displayName: p.displayName || p.username, avatar: p.avatar },
    message: a.accept
      ? `${p.displayName || p.username} accepted and agreed to ${what} (${accessLabel(offer.access).toLowerCase()}, ${offer.percent}% of each sale).`
      : `${p.displayName || p.username} declined ${what}.${isChange ? " Their earlier terms still apply." : ""}`,
  });
}

// The lead changes a co-tutor's access or share. A pending invitation simply takes the new terms. For an accepted co-tutor, less access
// applies at once (and they're told); more access, or a different share, is proposed and waits for them to agree, with the terms they
// agreed to still in force until then.
export async function changeTutor(db: Firestore, uid: string, courseId: string, body: { uid?: unknown; access?: unknown; percent?: unknown }, now = new Date()): Promise<{ applied: boolean; proposed: boolean }> {
  const { c, access: mine } = await editable(db, uid, courseId, "lead");
  const me = await actor(db, uid, c, mine);
  const tutorUid = String(body.uid ?? "");
  if (!safeId(tutorUid)) throw new CourseError("Which tutor?");
  if (!isInviteAccess(body.access)) throw new CourseError("Choose Can view or Can view and edit.");
  const access = body.access, percent = Number(body.percent ?? 0);
  if (!Number.isInteger(percent) || percent < 0 || percent > 100 - MIN_LEAD_TUTOR_PERCENT) throw new CourseError(`Their share: a whole percent from 0 to ${100 - MIN_LEAD_TUTOR_PERCENT}.`);
  const iid = tutorInviteId(courseId, tutorUid);
  const iref = db.doc(`courseTutorInvites/${iid}`), cref = db.doc(`courses/${courseId}`);
  const all = (await db.collection("courseTutorInvites").where("courseId", "==", courseId).get()).docs.map((d) => d.data() as TutorInvite);
  const others = all.filter((i) => (i.status === "pending" || i.status === "accepted") && i.uid !== tutorUid);
  if (leadTutorPercent([...others, { percent, status: "pending" }]) < MIN_LEAD_TUTOR_PERCENT) throw new CourseError(`The lead keeps at least ${MIN_LEAD_TUTOR_PERCENT}% of each sale. Lower the shares.`);
  const result = await db.runTransaction(async (t) => {
    const [is, cs] = await Promise.all([t.get(iref), t.get(cref)]);
    const i = is.data() as TutorInvite | undefined;
    if (!i || (i.status !== "pending" && i.status !== "accepted")) throw new CourseError("They aren't a tutor on this course.", 404);
    const was = accessOf("course", i);
    if (i.status === "pending") {
      if (access === was && percent === i.percent) return { applied: false, proposed: false, lower: false, i };
      t.update(iref, { access, percent, change: FieldValue.delete() });
      return { applied: true, proposed: false, lower: false, pendingChanged: true, i };
    }
    const lower = accessRank(access) < accessRank(was);
    const needsYes = accessRank(access) > accessRank(was) || percent !== i.percent;
    if (!lower && !needsYes) { if (i.change) t.update(iref, { change: FieldValue.delete() }); return { applied: false, proposed: false, lower: false, i }; }
    t.update(iref, { ...(lower ? { access } : {}), change: needsYes ? { access, percent, proposedAt: iso(now) } : FieldValue.delete() });
    if (lower && cs.exists) t.update(cref, { tutors: ((cs.data()!.tutors as Tutor[] | undefined) ?? []).map((x) => (x.uid === tutorUid ? { ...x, access } : x)) });
    return { applied: lower, proposed: needsYes, lower, i };
  });
  const who = { username: me.username, displayName: me.displayName || me.username, avatar: me.avatar };
  if ("pendingChanged" in result) {
    await tellMember(db, { uid: tutorUid, kind: "course", linkHref: invitePath("course", iid), actor: who, message: `${who.displayName} changed your invitation to co-teach "${c.title}": ${accessLabel(access).toLowerCase()}${percent ? `, ${percent}% of each sale` : ", no share"}. Read the new terms before you answer.` });
  }
  if (result.lower) {
    await tellMember(db, { uid: tutorUid, kind: "course", linkHref: courseHrefOf(c.slug), actor: who, message: `${who.displayName} changed your access to "${c.title}" to ${accessLabel(access).toLowerCase()}. This applies now; your share is unchanged.` });
  }
  if (result.proposed) {
    await tellMember(db, { uid: tutorUid, kind: "course", linkHref: invitePath("course", iid), actor: who, subject: `${who.displayName} asks you to agree to new terms for "${c.title}"`, message: `${who.displayName} proposes new terms for "${c.title}": ${accessLabel(access).toLowerCase()}, ${percent ? `${percent}% of each sale` : "no share of the sales"}. Your current terms stay until you agree.` });
  }
  return { applied: result.applied, proposed: result.proposed };
}
const courseHrefOf = (slug: string) => `/academy/${slug}`;

// The lead removes a co-tutor, or a co-tutor leaves (tutorUid = themselves). A pending invitation is withdrawn the same way.
export async function removeTutor(db: Firestore, uid: string, courseId: string, tutorUid: string, now = new Date()): Promise<void> {
  if (!safeId(courseId) || !safeId(tutorUid)) throw new CourseError("Which tutor?");
  if (tutorUid !== uid) await editable(db, uid, courseId, "lead");
  const iref = db.doc(`courseTutorInvites/${tutorInviteId(courseId, tutorUid)}`), cref = db.doc(`courses/${courseId}`);
  const i = await db.runTransaction(async (t) => {
    const [is, cs] = await Promise.all([t.get(iref), t.get(cref)]);
    const i = is.data() as TutorInvite | undefined;
    if (!i || (i.status !== "pending" && i.status !== "accepted")) throw new CourseError("They aren't a tutor on this course.", 404);
    t.update(iref, { status: "removed", respondedAt: iso(now), change: FieldValue.delete(), ...(tutorUid === uid ? { leftAt: iso(now) } : {}) });
    if (cs.exists) t.update(cref, { tutors: ((cs.data()!.tutors as Tutor[] | undefined) ?? []).filter((x) => x.uid !== tutorUid), tutorUids: FieldValue.arrayRemove(tutorUid) });
    return i;
  });
  const by = await profileOf(db, uid).catch(() => null);
  const name = by?.displayName || by?.username || "Someone";
  if (tutorUid === uid) {
    await tellMember(db, { uid: i.invitedByUid, kind: "course", linkHref: `/academy/teach/${courseId}`, message: `${name} left as a co-tutor of "${i.courseTitle}". Their share of later sales is yours again.` });
  } else {
    await tellMember(db, { uid: tutorUid, kind: "course", linkHref: "/academy/teach", message: i.status === "accepted"
      ? `${name} removed you as a co-tutor of "${i.courseTitle}". You no longer see or edit it, and your share of later sales ends.`
      : `${name} withdrew the invitation to co-teach "${i.courseTitle}".` });
  }
}

// ---- learners ----
// Enrolling in a free course is free and idempotent. A paid course's enrolment is made when it's bought (lib/course-sales-server.ts);
// its tutors may enrol to try it, without counting as learners.
export async function enrol(db: Firestore, uid: string, courseId: string, now = new Date()): Promise<Enrolment> {
  if (!safeId(courseId)) throw new CourseError("Which course?");
  const ref = db.doc(`courses/${courseId}`), eref = db.doc(`enrolments/${courseId}_${uid}`);
  const cs = await ref.get();
  if (!cs.exists) throw new CourseError("That course isn't open.", 404);
  const c = courseOf(cs.id, cs.data()!);
  const access = await accessTo(db, uid, c);
  if (c.status !== "published" && !access) throw new CourseError("That course isn't open.", 404);
  if (isPaid(c) && !access) {
    const e = await eref.get();
    if (e.exists) return enrolmentOf(e.data()!);
    throw new CourseError("Buy the course to start it.", 402);
  }
  return db.runTransaction(async (t) => {
    const e = await t.get(eref);
    if (e.exists) return enrolmentOf(e.data()!);
    const data: Enrolment = { courseId, uid, enrolledAt: iso(now), done: {}, lastLessonId: null, completedAt: null };
    t.set(eref, data);
    if (!access) t.update(ref, { enrolCount: FieldValue.increment(1) });
    return data;
  });
}

// The course and the learner's enrolment, read in a transaction, with the checks every tick (and every quiz) needs.
async function learnerIn(db: Firestore, t: Transaction, uid: string, courseId: string, lessonId: string, access: CourseAccess | null) {
  const ref = db.doc(`courses/${courseId}`), eref = db.doc(`enrolments/${courseId}_${uid}`);
  const [cs, es] = await Promise.all([t.get(ref), t.get(eref)]);
  if (!cs.exists) throw new CourseError("That course doesn't exist (any more).", 404);
  const c = courseOf(cs.id, cs.data()!);
  if (c.status !== "published" && !access) throw new CourseError("That course isn't open.", 404);
  if (!es.exists) throw new CourseError(isPaid(c) ? "Buy the course to start it." : "Enrol first (it's free).", 403);
  if (!c.lessonIds.includes(lessonId)) throw new CourseError("That lesson isn't in this course any more.", 404);
  // Our reporting course: who the team selected as volunteers keeps the free certificate (lib/field-reporting-server.ts certificateFree).
  const e = enrolmentOf(es.data()!);
  const selected = !e.volunteer && isReportingCourse(c) && (await t.get(db.doc(`electionObservers/${uid}`))).data()?.status === "chosen";
  return { c, e: selected ? { ...e, volunteer: true } : e, eref };
}
// Writes the tick (after every read of the transaction). Completed when every lesson the course has now is done.
function tick(t: Transaction, c: Course, e: Enrolment, eref: DocumentReference, lessonId: string, done: boolean, now: Date): Enrolment {
  const map = { ...e.done };
  if (done) map[lessonId] = map[lessonId] || iso(now); else delete map[lessonId];
  const complete = c.lessonIds.length > 0 && c.lessonIds.every((id) => !!map[id]);
  const next: Enrolment = { ...e, done: map, lastLessonId: lessonId, completedAt: complete ? e.completedAt || iso(now) : null };
  t.set(eref, { done: map, lastLessonId: lessonId, completedAt: next.completedAt, ...(complete && e.volunteer ? { volunteer: true } : {}) }, { merge: true });
  return next;
}
async function kindIn(db: Firestore, t: Transaction, c: Course, lessonId: string): Promise<string> {
  const o = c.outline?.find((x) => x.id === lessonId);
  if (o) return o.kind;
  return String((await t.get(db.doc(`courses/${c.id}/lessons/${lessonId}`))).data()?.kind ?? "");
}

// Ticks a lesson off (or back on). Completed when every lesson the course has now is done. A quiz is ticked off only once the
// learner has passed it (submitQuiz does it then); un-ticking is always fine.
export async function markLesson(db: Firestore, uid: string, courseId: string, lessonId: string, done: boolean, now = new Date()): Promise<Enrolment> {
  if (!safeId(courseId) || !safeId(lessonId)) throw new CourseError("Which lesson?");
  const pre = await db.doc(`courses/${courseId}`).get();
  const access = pre.exists ? await accessTo(db, uid, courseOf(pre.id, pre.data()!)) : null;
  return db.runTransaction(async (t) => {
    const { c, e, eref } = await learnerIn(db, t, uid, courseId, lessonId, access);
    if (done && !e.done[lessonId] && (await kindIn(db, t, c, lessonId)) === "quiz") {
      const a = (await t.get(db.doc(`quizAttempts/${quizAttemptId(courseId, lessonId, uid)}`))).data();
      if (!a?.passedAt) throw new CourseError("Pass the quiz to tick this lesson off.", 409);
    }
    return tick(t, c, e, eref, lessonId, done, now);
  });
}

// ---- quizzes ----
export type QuizAttempt = { courseId: string; lessonId: string; uid: string; attempts: number; best: number; lastPercent: number; lastAt: string; passedAt?: string };
// A learner's answers to a quiz lesson (an option's index per question, in order): marked here, the attempt recorded, and on a pass
// the lesson ticked off. Returns the grade with each question's right answer and explanation. Retakes are unlimited.
export async function submitQuiz(db: Firestore, uid: string, courseId: string, lessonId: string, answers: unknown, now = new Date()): Promise<{ grade: QuizGrade; attempt: QuizAttempt; enrolment: Enrolment }> {
  if (!safeId(courseId) || !safeId(lessonId)) throw new CourseError("Which quiz?");
  if (!Array.isArray(answers) || answers.length > 100) throw new CourseError("Send your answers.");
  const pre = await db.doc(`courses/${courseId}`).get();
  const access = pre.exists ? await accessTo(db, uid, courseOf(pre.id, pre.data()!)) : null;
  return db.runTransaction(async (t) => {
    const { c, e, eref } = await learnerIn(db, t, uid, courseId, lessonId, access);
    const aref = db.doc(`quizAttempts/${quizAttemptId(courseId, lessonId, uid)}`);
    const [ls, ks, as] = await Promise.all([t.get(db.doc(`courses/${courseId}/lessons/${lessonId}`)), t.get(db.doc(`quizKeys/${quizKeyId(courseId, lessonId)}`)), t.get(aref)]);
    const lesson = ls.exists ? lessonOf(ls.id, ls.data()!) : null;
    const key = keyOf(ks.data());
    if (!lesson || lesson.kind !== "quiz" || !lesson.quiz || !key) throw new CourseError("That lesson isn't a quiz.", 404);
    if (answers.length !== key.answers.length || answers.some((a) => !Number.isInteger(a))) throw new CourseError("Answer every question first.");
    const grade = gradeQuiz(key, answers, lesson.quiz.passPercent);
    const old = as.data();
    const attempt: QuizAttempt = {
      courseId, lessonId, uid, attempts: (Number(old?.attempts) || 0) + 1, best: Math.max(Number(old?.best) || 0, grade.percent), lastPercent: grade.percent, lastAt: iso(now),
      ...(old?.passedAt ? { passedAt: String(old.passedAt) } : grade.passed ? { passedAt: iso(now) } : {}),
    };
    t.set(aref, attempt);
    const enrolment = grade.passed ? tick(t, c, e, eref, lessonId, true, now) : e;
    return { grade, attempt, enrolment };
  });
}

// The class and community links, for a learner who enrolled (or bought) and for the tutors. Null for anyone else.
export async function linksFor(db: Firestore, uid: string, courseId: string): Promise<CourseLinks | null> {
  if (!safeId(courseId)) throw new CourseError("Which course?");
  const cs = await db.doc(`courses/${courseId}`).get();
  if (!cs.exists) throw new CourseError("That course doesn't exist (any more).", 404);
  const c = courseOf(cs.id, cs.data()!);
  if (!(await accessTo(db, uid, c))) {
    const e = (await db.doc(`enrolments/${courseId}_${uid}`).get()).data();
    if (!e || (isPaid(c) && !e.purchaseRef)) return null;
  }
  return linksOf(db, courseId);
}

// One more look at a published course, and the day's bucket (pageViews/course_{id}_{yyyymmdd}) that Most viewed and Trending
// rank by. The tutors' own looks don't count; the route lets each visitor count once a day.
export async function recordCourseView(db: Firestore, courseId: string, viewerUid?: string, now = new Date(), source: Source = "direct"): Promise<boolean> {
  if (!safeId(courseId)) return false;
  const ref = db.doc(`courses/${courseId}`);
  return db.runTransaction(async (t) => {
    const c = await t.get(ref);
    if (!c.exists || c.data()!.status !== "published") return false;
    if (viewerUid && (viewerUid === c.data()!.ownerUid || strings(c.data()!.tutorUids).includes(viewerUid))) return false;
    t.update(ref, { viewCount: FieldValue.increment(1) });
    t.set(db.doc(`pageViews/course_${courseId}_${dayKey(now).replace(/-/g, "")}`), { kind: "course", id: courseId, day: dayKey(now), count: FieldValue.increment(1) }, { merge: true });
    const owner = String(c.data()!.ownerUid ?? "");
    if (owner) t.set(ownerVisitRef(db, owner, dayKey(now)), ownerVisitData(owner, dayKey(now), "course", courseId, source), { merge: true }); // the teacher's analytics
    return true;
  });
}

// ---- everyone: the published courses, with each teacher as they are now (suspended teachers' courses are left out) ----
async function buildListing(db: Firestore): Promise<CourseListing[]> {
  const snap = await db.collection("courses").where("status", "==", "published").get();
  const courses = snap.docs.map((d) => courseOf(d.id, d.data()));
  if (!courses.length) return [];
  const uids = Array.from(new Set(courses.map((c) => c.ownerUid)));
  const [owners, week] = await Promise.all([db.getAll(...uids.map((u) => db.doc(`users/${u}`))), weeklyViews()]);
  const who = new Map(owners.map((o) => [o.id, o.data()]));
  return courses.flatMap((c) => {
    const u = who.get(c.ownerUid);
    if (!u || u.suspended === true || !u.username) return [];
    return [{
      id: c.id, slug: c.slug, title: c.title, summary: c.summary, cover: c.cover, topics: c.topics, lessonIds: c.lessonIds, lessonCount: c.lessonCount, minutes: c.minutes,
      enrolCount: c.enrolCount, views: c.viewCount, viewsWeek: week.course[c.id] ?? 0, publishedAt: c.publishedAt || c.createdAt,
      ownerUid: c.ownerUid, ownerUsername: String(u.username), ownerName: String(u.displayName || u.username), ownerAvatar: String(u.avatar ?? ""),
      likeCount: c.likeCount ?? 0, rating: courseRating(c),
      priceKobo: c.priceKobo ?? 0, level: c.level ?? "", format: c.format ?? "self", language: c.language ?? "English", subtopics: c.subtopics ?? [],
      tutorCount: 1 + (c.tutors?.length ?? 0), isOrg: !!c.isOrg,
    }];
  });
}
const listing = ttlCache(60_000, () => buildListing(getAdminDb()));
// Notes Academy (/academy, GET /api/public/academy), profiles, member sites and Trending. Kept a minute.
export const getAcademy = (): Promise<CourseListing[]> => listing().catch(() => []);

// Whether the member may teach now, and if not, why (the Teach page shows it).
// maxCourses: how many courses the member's own plan allows (Admin → Limits), for the Teach page.
export async function teachingStatus(db: Firestore, uid: string): Promise<{ canTeach: boolean; reason?: string; maxCourses?: number }> {
  try {
    const p = await teacher(db, uid);
    const o = await getLimitOverrides(db), tier = tierOf(p);
    if (!canMakeCourses(tier, o)) return { canTeach: false, reason: `Courses are ${onPlans("freeCourses", o)}.` };
    return { canTeach: true, maxCourses: courseCap(tier, false, o) };
  } catch (e) { return { canTeach: false, reason: e instanceof Error ? e.message : undefined }; }
}
