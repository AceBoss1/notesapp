// Notes Academy (docs/COURSES.md): free and paid courses, their lessons (YouTube, text, uploaded video and PDFs), enrolment and progress. Pure and
// client-safe: the shapes, the limits, and the checks both the course editor and the server run. Everything is written by the
// server (lib/courses-server.ts); browsers only read published courses, their lessons and their own enrolments.
import { currencyInfo, formatMoney } from "./currency";
import { setting } from "@/lib/config";
import { MAX_NOTE_TOPICS, cleanTopics } from "./topics";
import { heldPercent, type InviteAccess, type InviteAgreementFields } from "./invite-terms";
import { ROOM_LISTENERS_MAX_P2P, ROOM_SPEAKERS_MAX } from "./rooms";
import { DEFAULT_COURSES_PER_MEMBER, capOf, planHas, plansWith, type CourseFlag, type LimitOverrides } from "./limits";
import type { AccountTier } from "./users";

// On unless NEXT_PUBLIC_ACADEMY_LIVE=false: then /academy shows the opening-soon page, /academy/teach is closed and courses are
// hidden everywhere else (profiles, Trending, member sites, the digest).
export const ACADEMY_LIVE = setting("NEXT_PUBLIC_ACADEMY_LIVE") !== "false";

// The built-in number; the one that applies is set per plan in Admin → Limits (courseCap below).
export const MAX_COURSES_PER_MEMBER = DEFAULT_COURSES_PER_MEMBER;
export const MAX_LESSONS = 100;
export const COURSE_TITLE_MAX = 120;
export const COURSE_SUMMARY_MAX = 1_000;
export const LESSON_TITLE_MAX = 120;
export const LESSON_BODY_MAX = 50_000;
export const LESSON_MINUTES_MAX = 600;
export const MAX_COURSE_TOPICS = MAX_NOTE_TOPICS;
// Addresses under /academy that aren't courses.
const RESERVED_SLUGS = new Set(["teach", "new", "courses", "learn"]);

export type CourseStatus = "draft" | "published";
// What a course page says about itself (borrowed from the best course sites: level, language, format, what you'll learn,
// requirements, how it runs). Every course can have them, free or paid.
export type CourseLevel = "beginner" | "intermediate" | "advanced";
export const COURSE_LEVELS: { id: CourseLevel; label: string }[] = [{ id: "beginner", label: "Beginner" }, { id: "intermediate", label: "Intermediate" }, { id: "advanced", label: "Advanced" }];
export const levelLabel = (l?: string) => COURSE_LEVELS.find((x) => x.id === l)?.label ?? "";
export type CourseFormat = "self" | "live";
export const formatLabel = (f?: string, short = false) => (f === "live" ? (short ? "Live + recorded" : "Live classes + recordings") : "Self-paced");
export const COURSE_LANGUAGES = ["English", "Nigerian Pidgin", "Yoruba", "Igbo", "Hausa", "French"];
export const MAX_OUTCOMES = 12;
export const MAX_REQUIREMENTS = 8;
export const OUTCOME_MAX = 120;
export const MAX_MODULES = 20;
export const MODULE_TITLE_MAX = 80;
// A module groups lessons on the Curriculum tab ("1 · Getting started"); lessons carry its id.
export type CourseModule = { id: string; title: string };
// Each lesson as anyone may see it (title, kind, length, free preview): kept on the course, so a paid course can list its lessons
// without showing what's in them.
export type OutlineItem = { id: string; title: string; kind: LessonKind; minutes?: number; preview?: boolean; moduleId?: string };
// Who teaches it. The lead is the course's owner (a member, or an organisation's account); co-tutors accepted an invitation.
// access: what an accepted co-tutor may do (lib/invite-terms.ts): "view" sees the course and its lessons, "edit" also edits them.
// Missing on co-tutors who accepted before access levels: they could already edit, so it reads as "edit".
export type Tutor = { uid: string; username: string; name: string; avatar: string; role: "lead" | "co"; access?: InviteAccess };

// Paid courses (docs/COURSES.md step 3). Prices in kobo; 0 is a free course.
export const COURSE_PRICE_MIN_KOBO = 50_000; // ₦500
export const COURSE_PRICE_MAX_KOBO = 500_000_000; // ₦5,000,000
export const COURSE_REFUND_DAYS = 7; // a refund within 7 days of buying, if the learner hasn't started
export const PDF_MAX_BYTES = 50 * 1024 * 1024;
// Which plans may do what (the owner's plan: the member's own, or the organisation's). The defaults are in lib/tiers.ts (free
// courses: every publishing plan; paid courses with text, PDFs or YouTube lessons: Pro and up; uploaded video: Business and
// Enterprise) and an admin changes them in Admin → Limits: pass the saved overrides (lib/limits-server.ts) on the server.
const tierIs = (tier?: string): AccountTier => (tier === "basic" || tier === "pro" || tier === "business" || tier === "enterprise" ? tier : "standard");
export const canTeachFreeCourses = (tier?: string, o: LimitOverrides = {}) => planHas("freeCourses", tierIs(tier), o);
export const canSellCourses = (tier?: string, o: LimitOverrides = {}) => planHas("paidCourses", tierIs(tier), o);
export const canUploadVideo = (tier?: string, o: LimitOverrides = {}) => canSellCourses(tier, o) && planHas("courseVideoUploads", tierIs(tier), o);
// Making a course at all: a course starts free, so either kind of course will do.
export const canMakeCourses = (tier?: string, o: LimitOverrides = {}) => canTeachFreeCourses(tier, o) || canSellCourses(tier, o);
// How many courses an account may have: a member's, or an organisation's (a bigger number), by the owner's plan.
export const courseCap = (tier: string | undefined, isOrg: boolean, o: LimitOverrides = {}) => capOf(isOrg ? "coursesPerOrganisation" : "coursesPerMember", tierIs(tier), o);
// "on Pro, Business and Enterprise plans", from the saved settings, for messages and the editor; never a hard-coded list.
export const onPlans = (key: CourseFlag, o: LimitOverrides = {}) => { const p = plansWith(key, o); return !p ? "not open on any plan right now" : p.includes(" and ") ? `on ${p} plans` : `on the ${p} plan`; };

// Room for one more upload under the owner's plan: storage for PDFs (GB) and hours of uploaded video, across all their courses.
// used/add: bytes of PDFs and minutes of video. Returns "" when it fits, or the message to show.
export const GB = 1024 * 1024 * 1024;
export type UploadUse = { pdfBytes: number; videoMinutes: number };
export function uploadRoomProblem(kind: "video" | "pdf", used: UploadUse, add: Partial<UploadUse>, cap: { storageGB: number; videoHours: number }): string {
  if (kind === "pdf") {
    const max = cap.storageGB * GB;
    if (!Number.isFinite(max) || used.pdfBytes + (add.pdfBytes ?? 0) <= max) return "";
    return `PDFs on this account's courses can take up to ${cap.storageGB} GB on its plan, and ${gbLabel(used.pdfBytes)} is used. Remove a PDF you no longer need, or upgrade for more room.`;
  }
  const max = cap.videoHours * 60;
  if (!Number.isFinite(max) || used.videoMinutes + (add.videoMinutes ?? 0) <= max) return "";
  return `Courses on this account can have up to ${cap.videoHours} hour${cap.videoHours === 1 ? "" : "s"} of uploaded video on its plan, and ${durationLabel(used.videoMinutes) || "none"} is used. Remove a video you no longer need, use a YouTube link, or upgrade for more.`;
}
const gbLabel = (bytes: number) => `${+(bytes / GB).toFixed(bytes < GB ? 2 : 1)} GB`;

export type Course = {
  id: string; ownerUid: string; ownerUsername: string; ownerName: string; ownerAvatar: string;
  title: string; slug: string; summary: string; topics: string[]; cover: string; free: boolean; status: CourseStatus;
  lessonIds: string[]; // the lessons in order, so progress and completion need no extra reads
  lessonCount: number; minutes: number; enrolCount: number; viewCount: number;
  createdAt: string; updatedAt: string; publishedAt: string | null;
  likeCount?: number; ratingSum?: number; ratingCount?: number; // kept by lib/course-social-server.ts
  subtopics?: { parent: string; slug: string; label: string }[]; // under its topics (lib/subtopics.ts), shown as #Topic › #Subtopic
  priceKobo?: number; certificateIncluded?: boolean;
  currency?: string; // the lead tutor's currency when it isn't naira (lib/global-sales.ts): priceKobo is its minor units
  level?: CourseLevel | ""; language?: string; format?: CourseFormat; outcomes?: string[]; requirements?: string[]; runsFor?: string; schedule?: string;
  modules?: CourseModule[]; outline?: OutlineItem[];
  hasClassLink?: boolean; hasCommunityLink?: boolean; communityKind?: string; // the links themselves are private (courseLinks/{id})
  hasGroup?: boolean; // linked to a #NotesApp course group (a community Space): which one is private too (courseLinks/{id})
  tutors?: Tutor[]; tutorUids?: string[]; // accepted co-tutors (the lead is the owner)
  isOrg?: boolean; createdByUid?: string; // published by an organisation; who on its team made it
  madeByName?: string; madeByUsername?: string; // an organisation's course: that team member, credited as its teacher
  seedKey?: string; // one of our own seeded courses (lib/course-seeds.ts), and the teacher's recordings on the reporting one (lib/course-media.ts)
  recordings?: Record<string, string>;
  tutorOn?: boolean; // the Nana tutor is switched on for its learners (lib/tutor-server.ts; the teacher's notes are in courseTutor/)
};
export type LessonKind = "youtube" | "text" | "video" | "pdf" | "quiz";
export const lessonKindLabel = (k: LessonKind) => (k === "text" ? "Reading" : k === "pdf" ? "PDF" : k === "quiz" ? "Quiz" : "Video");
// A quiz lesson: multiple-choice questions. The lesson document holds the questions WITHOUT answers; the answers and explanations
// live in quizKeys/{courseId}_{lessonId} (server-only). answer and explain are filled in only for the course's tutors (the editor).
export type QuizQuestion = { id: string; prompt: string; options: string[]; answer?: number; explain?: string };
export type Quiz = { passPercent: number; questions: QuizQuestion[] };
// Who made a YouTube lesson's video, as YouTube's oEmbed gives it (title, author_name, author_url), filled in by the server when the
// lesson is saved. The player credits them under the video.
export type VideoCredit = { title: string; name: string; url: string };
export type Lesson = {
  id: string; order: number; title: string; kind: LessonKind; youtubeId?: string; minutes?: number; body?: string; // body: a text lesson, or a YouTube lesson's notes
  videoCredit?: VideoCredit; // kind "youtube"
  preview?: boolean; moduleId?: string;
  streamUid?: string; fileKey?: string; fileName?: string; // uploads (paid courses): never public
  // An upload's size as the server measured it, counted against the owner's plan (Admin → Limits): a PDF's bytes, a video's length.
  // Uploads from before v0.122.0 don't have them: a PDF then counts as nothing and a video by its minutes.
  fileBytes?: number; videoSeconds?: number;
  quiz?: Quiz; // kind "quiz"
};
export type Enrolment = {
  courseId: string; uid: string; enrolledAt: string; done: Record<string, string>; lastLessonId: string | null; completedAt: string | null; certificateId?: string;
  volunteer?: boolean; // our reporting course: they finished it as someone the team had selected, so the certificate stays free (lib/field-reporting-server.ts)
  purchaseRef?: string; // a paid course: the payment that bought it
};

export const isPaid = (c: { priceKobo?: number } | null | undefined) => (Number(c?.priceKobo) || 0) > 0;
export const nairaLabel = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-GB")}`;
export const priceLabel = (c: { priceKobo?: number; currency?: string }) => (isPaid(c) ? (c.currency && c.currency !== "NGN" ? formatMoney(c.priceKobo!, c.currency) : nairaLabel(c.priceKobo!)) : "Free");
// The lessons in the order the Curriculum tab shows them: by module (in the course's module order; lessons in no module first),
// then by their own order. Progress and "next lesson" follow the same order.
export function orderedLessons<T extends { order?: number; moduleId?: string }>(lessons: T[], modules: CourseModule[] = []): T[] {
  const at = new Map(modules.map((m, i) => [m.id, i + 1]));
  return lessons.map((l, i) => ({ l, i })).sort((a, b) => (at.get(a.l.moduleId ?? "") ?? 0) - (at.get(b.l.moduleId ?? "") ?? 0) || (a.l.order ?? a.i) - (b.l.order ?? b.i)).map((x) => x.l);
}
// The Curriculum tab's groups: [{ module | null, items }], empty modules left out.
export function groupByModule<T extends { moduleId?: string }>(items: T[], modules: CourseModule[] = []): { module: CourseModule | null; items: T[] }[] {
  const known = new Set(modules.map((m) => m.id));
  const loose = items.filter((l) => !l.moduleId || !known.has(l.moduleId));
  const out: { module: CourseModule | null; items: T[] }[] = loose.length ? [{ module: null, items: loose }] : [];
  for (const m of modules) { const its = items.filter((l) => l.moduleId === m.id); if (its.length) out.push({ module: m, items: its }); }
  return out;
}
// "This course includes": worked out from the lessons, never typed.
export function includesOf(c: Pick<Course, "format" | "schedule" | "certificateIncluded" | "priceKobo">, items: { kind: LessonKind; minutes?: number }[]): string[] {
  const sum = (k: LessonKind[]) => items.filter((l) => k.includes(l.kind)).reduce((n, l) => n + (l.minutes ?? 0), 0);
  const count = (k: LessonKind) => items.filter((l) => l.kind === k).length;
  const video = sum(["youtube", "video"]), reading = sum(["text"]), pdfs = count("pdf"), texts = count("text"), quizzes = count("quiz");
  const out: string[] = [];
  if (video) out.push(`${durationLabel(video)} on-demand video`);
  else if (count("youtube") + count("video")) out.push(plural(count("youtube") + count("video"), "video lesson"));
  if (texts || pdfs) out.push([reading ? `${durationLabel(reading)} of text lessons` : texts ? plural(texts, "text lesson") : "", pdfs ? plural(pdfs, "PDF") : ""].filter(Boolean).join(" and "));
  if (quizzes) out.push(plural(quizzes, "quiz", "quizzes"));
  if (c.format === "live") out.push(c.schedule ? `Live classes: ${c.schedule}, recorded` : "Live classes, recorded");
  out.push("Lifetime access", "Phone and computer");
  out.push(isPaid(c) ? (c.certificateIncluded ? "Verifiable certificate, included" : "Verifiable certificate") : "Verifiable certificate, when you finish");
  return out;
}
// The course group (owner, 1 Nov 2026: "we should never suggest users to setup or add what we have to external platforms"). A course links
// to a place on #NotesApp for its learners: one of the publisher's communities, usually a members-only Space in it. Only people who
// enrolled (or bought) and the tutors are told which, and get the community's invite code, so an invite-only community (the kind
// "Start one for this course" creates) is joined only by the course's learners and whoever its admins invite.
// Old courses may still carry a WhatsApp or Telegram link saved before (courseLinks/{id}.communityUrl): it keeps showing to their
// learners, labelled as before, until the publisher switches to a course group or removes it. New outside links aren't accepted.
export type CourseGroupRef = { communityId: string; spaceId: string };
export type CourseGroup = CourseGroupRef & { name: string; avatar: string; spaceName: string; joinMode: string; inviteCode: string };
// Where "Join the course group" goes: the community with its invite, opened on the course's Space.
export const courseGroupHref = (g: Pick<CourseGroup, "communityId" | "spaceId" | "inviteCode">) =>
  `/c/${g.communityId}?${[g.inviteCode ? `invite=${encodeURIComponent(g.inviteCode)}` : "", g.spaceId ? `tab=spaces&space=${encodeURIComponent(g.spaceId)}` : "tab=home"].filter(Boolean).join("&")}`;
// Live classes on #NotesApp: an audio room in the course group holds the host, this many speakers and this many listeners (lib/rooms.ts;
// the listeners are an admin setting, so the editor passes the live figure from /api/limits). A bigger class, or one on video, still needs
// a meeting link: the editor says so plainly.
export const courseRoomSeats = (listeners: number = ROOM_LISTENERS_MAX_P2P) => ({ speakers: ROOM_SPEAKERS_MAX, listeners, total: 1 + ROOM_SPEAKERS_MAX + listeners });
export const COURSE_ROOM_SEATS = courseRoomSeats();

// What kind of group a community link saved before is ("WhatsApp", "Telegram"…), to label it as before on the course page.
export function communityKindOf(url: string): string {
  const h = (() => { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } })();
  if (/whatsapp\.com$/.test(h)) return "WhatsApp";
  if (/(^|\.)t\.me$|telegram\./.test(h)) return "Telegram";
  if (/discord\.(gg|com)$/.test(h)) return "Discord";
  if (/slack\.com$/.test(h)) return "Slack";
  if (/facebook\.com$/.test(h)) return "Facebook";
  return "";
}

// Nana's line ideas for "What learners will learn" and "Requirements" (POST /api/nana/suggest, kind "course-lines"): from the reply's
// JSON, short plain lines, no bullets or numbering, no repeats, within the editor's limits.
export type CourseLineSuggestion = { outcomes: string[]; requirements: string[] };
export function parseCourseLines(text: string): CourseLineSuggestion {
  const m = String(text ?? "").match(/\{[\s\S]*\}/);
  let j: { outcomes?: unknown; requirements?: unknown } | null = null;
  try { j = m ? JSON.parse(m[0]) : null; } catch { j = null; }
  const tidy = (v: unknown, max: number) => {
    const out: string[] = [];
    for (const x of Array.isArray(v) ? v : []) {
      const line = String(x ?? "").replace(/^\s*(?:[-*•✓✔]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
      if (line.length < 3 || line.length > OUTCOME_MAX || out.some((y) => y.toLowerCase() === line.toLowerCase())) continue;
      out.push(line);
      if (out.length >= max) break;
    }
    return out;
  };
  return { outcomes: tidy(j?.outcomes, 6), requirements: tidy(j?.requirements, 4) };
}

// A published course on a shelf (GET /api/public/academy), with its teacher as they are now and this week's visits.
export type CourseListing = {
  id: string; slug: string; title: string; summary: string; cover: string; topics: string[];
  lessonIds: string[]; lessonCount: number; minutes: number; enrolCount: number; views: number; viewsWeek: number; publishedAt: string;
  ownerUid: string; ownerUsername: string; ownerName: string; ownerAvatar: string;
  likeCount: number; rating: { count: number; average: number };
  priceKobo: number; level: string; format: string; language: string; subtopics: { parent: string; slug: string; label: string }[];
  tutorCount: number; isOrg: boolean;
};

// Likes, saves and reviews (lib/course-social-server.ts). A course shows its stars from RATING_SHOWN_FROM reviews; a learner may review
// once they've done half its lessons (rounded up).
export const RATING_SHOWN_FROM = 2;
export const showsRating = (r: { count: number } | null | undefined) => !!r && r.count >= RATING_SHOWN_FROM;
export const courseRating = (c: { ratingSum?: number; ratingCount?: number }) => {
  const count = Number(c.ratingCount) || 0;
  return { count, average: count ? Math.round(((Number(c.ratingSum) || 0) / count) * 10) / 10 : 0 };
};
export function reviewProgress(lessonIds: string[], done: Record<string, string> | undefined): { done: number; total: number; needed: number; ok: boolean } {
  const total = lessonIds.length;
  const n = lessonIds.filter((id) => done?.[id]).length;
  const needed = Math.max(1, Math.ceil(total / 2));
  return { done: n, total, needed, ok: total > 0 && n >= needed };
}

export const courseHref = (slug: string) => `/academy/${slug}`;
export const lessonHref = (slug: string, lessonId: string) => `/academy/${slug}/${lessonId}`;

// ---- YouTube ----
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
// The 11-character video id from any form of YouTube link (watch?v=, youtu.be/, shorts/, embed/, live/, m. and music.), or a
// bare id. Null when it isn't one.
export function youtubeId(input: string): string | null {
  const s = String(input ?? "").trim();
  if (YT_ID.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] || null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else id = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname)?.[1] ?? null;
  }
  return id && YT_ID.test(id) ? id : null;
}
export const youtubeWatch = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeOembedUrl = (id: string) => `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeWatch(id))}&format=json`;
export const VIDEO_TITLE_MAX = 200;
export const VIDEO_CREATOR_MAX = 100;
// A creator's address: a page on YouTube itself (their channel), https only.
const youtubePage = (v: string) => { try { const u = new URL(v); return u.protocol === "https:" && /^(www\.|m\.)?youtube\.com$/i.test(u.hostname) ? u.toString() : null; } catch { return null; } };
// A video credit from YouTube's oEmbed answer, or one sent with a lesson ({ title, name, url }); null when it isn't a usable credit.
export function cleanVideoCredit(v: unknown): VideoCredit | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const title = oneLine(o.title, VIDEO_TITLE_MAX), name = oneLine(o.name ?? o.author_name, VIDEO_CREATOR_MAX), url = youtubePage(String(o.url ?? o.author_url ?? "").trim());
  return title && name && url ? { title, name, url } : null;
}
export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
// YouTube's privacy-enhanced player: no cookies until the learner plays the video.
export const youtubeEmbed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`;

// ---- addresses ----
export function slugify(title: string): string {
  const s = title.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  const base = s || "course";
  return RESERVED_SLUGS.has(base) ? `${base}-course` : base;
}

// ---- checks (the editor runs them before sending; the server runs them again) ----
type CourseFields = {
  title?: string; summary?: string; topics?: string[]; cover?: string;
  level?: CourseLevel | ""; language?: string; format?: CourseFormat; outcomes?: string[]; requirements?: string[]; runsFor?: string; schedule?: string;
  modules?: CourseModule[]; certificateIncluded?: boolean;
};
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : undefined);
const oneLine = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// A list typed one per line (or sent as an array): tidied, empty lines dropped.
function lines(v: unknown, maxItems: number, maxLen: number, what: string): string[] | string {
  const raw = Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split("\n") : null;
  if (!raw) return `${what}: one per line.`;
  const out = raw.map((x) => x.replace(/^\s*[-•*✓✔]\s*/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (out.length > maxItems) return `${what}: up to ${maxItems}.`;
  if (out.some((x) => x.length > maxLen)) return `${what}: keep each under ${maxLen} characters.`;
  return out;
}
const moduleIdOk = (id: unknown) => typeof id === "string" && /^[a-z0-9]{4,16}$/.test(id);
const newModuleId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
// The fields present in a request body, tidied, or an error to show.
export function cleanCourseFields(b: Record<string, unknown>): CourseFields | string {
  const out: CourseFields = {};
  if (b.title !== undefined) {
    const t = text(b.title)?.replace(/\s+/g, " ");
    if (t === undefined) return "The title must be text.";
    if (t.length > COURSE_TITLE_MAX) return `Keep the title under ${COURSE_TITLE_MAX} characters.`;
    out.title = t;
  }
  if (b.summary !== undefined) {
    const s = text(b.summary);
    if (s === undefined) return "The summary must be text.";
    if (s.length > COURSE_SUMMARY_MAX) return `Keep the summary under ${COURSE_SUMMARY_MAX.toLocaleString("en-GB")} characters.`;
    out.summary = s;
  }
  if (b.topics !== undefined) {
    if (!Array.isArray(b.topics)) return "Choose topics from the list.";
    if (b.topics.length > MAX_COURSE_TOPICS) return `Choose up to ${MAX_COURSE_TOPICS} topics.`;
    out.topics = cleanTopics(b.topics, MAX_COURSE_TOPICS);
  }
  if (b.cover !== undefined) {
    const c = text(b.cover) ?? "";
    if (c && (c.length > 500 || !(/^https:\/\/[^\s]+$/i.test(c) || /^\/(?!\/)[^\s]+$/.test(c)))) return "That cover picture address isn't valid. Upload the picture again.";
    out.cover = c;
  }
  if (b.level !== undefined) {
    if (b.level !== "" && !COURSE_LEVELS.some((l) => l.id === b.level)) return "Choose a level from the list.";
    out.level = b.level as CourseLevel | "";
  }
  if (b.language !== undefined) out.language = oneLine(b.language, 30) || "English";
  if (b.format !== undefined) {
    if (b.format !== "self" && b.format !== "live") return "Choose self-paced, or live classes with recordings.";
    out.format = b.format;
  }
  if (b.outcomes !== undefined) { const v = lines(b.outcomes, MAX_OUTCOMES, OUTCOME_MAX, "What learners will learn"); if (typeof v === "string") return v; out.outcomes = v; }
  if (b.requirements !== undefined) { const v = lines(b.requirements, MAX_REQUIREMENTS, OUTCOME_MAX, "Requirements"); if (typeof v === "string") return v; out.requirements = v; }
  if (b.runsFor !== undefined) out.runsFor = oneLine(b.runsFor, 40);
  if (b.schedule !== undefined) out.schedule = oneLine(b.schedule, 90);
  if (b.modules !== undefined) {
    if (!Array.isArray(b.modules)) return "Send the modules as a list.";
    if (b.modules.length > MAX_MODULES) return `A course can have up to ${MAX_MODULES} modules.`;
    const mods: CourseModule[] = [];
    for (const m of b.modules as { id?: unknown; title?: unknown }[]) {
      const title = oneLine(m?.title, MODULE_TITLE_MAX);
      if (!title) return "Give every module a title.";
      const id = moduleIdOk(m?.id) && !mods.some((x) => x.id === m.id) ? String(m.id) : newModuleId();
      mods.push({ id, title });
    }
    out.modules = mods;
  }
  if (b.certificateIncluded !== undefined) out.certificateIncluded = b.certificateIncluded === true;
  return out;
}

// A price in a tutor's own currency (not naira), sent as a number in that currency: its minor units, or an error. 0 makes it free.
export function cleanPriceIn(b: { priceKobo?: unknown; priceNaira?: unknown }, currency: string): number | string {
  const unit = 10 ** currencyInfo(currency).minor;
  const minor = b.priceNaira !== undefined ? Math.round(Number(String(b.priceNaira).replace(/[,\s]/g, "")) * unit) : Math.round(Number(b.priceKobo));
  if (!Number.isFinite(minor) || minor < 0) return `Type the price in ${currency}, or 0 for a free course.`;
  if (minor > COURSE_PRICE_MAX_KOBO) return "That price is too high.";
  return minor;
}
// The course's price as sent by the editor (naira or kobo), or an error. 0 makes it free.
export function cleanPrice(b: { priceKobo?: unknown; priceNaira?: unknown }): number | string {
  const kobo = b.priceNaira !== undefined ? Math.round(Number(String(b.priceNaira).replace(/[,\s₦]/g, "")) * 100) : Math.round(Number(b.priceKobo));
  if (!Number.isFinite(kobo) || kobo < 0) return "Type the price in naira, or 0 for a free course.";
  if (kobo === 0) return 0;
  if (kobo < COURSE_PRICE_MIN_KOBO) return `A paid course costs at least ${nairaLabel(COURSE_PRICE_MIN_KOBO)}.`;
  if (kobo > COURSE_PRICE_MAX_KOBO) return `A course can cost up to ${nairaLabel(COURSE_PRICE_MAX_KOBO)}.`;
  return Math.round(kobo / 100) * 100;
}
// The private links (the live class and the learners' group): https only.
export function cleanLink(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (s.length > 500 || !/^https:\/\/[^\s]+$/i.test(s)) return null;
  try { new URL(s); return s; } catch { return null; }
}

export type LessonInput = {
  title: string; kind: LessonKind; youtubeId?: string; minutes: number | null; body?: string; preview: boolean; moduleId?: string;
  videoCredit?: VideoCredit; // a YouTube lesson's credit (the server fills it from oEmbed; see cleanLesson)
  streamUid?: string; fileKey?: string; fileName?: string;
  fileBytes?: number; videoSeconds?: number; // filled in by the server from the upload itself (never from the editor)
  quiz?: { passPercent: number; questions: (QuizQuestion & { answer: number })[] }; // with the answers: the server splits them off
};

// ---- quizzes ----
export const QUIZ_MAX_QUESTIONS = 50;
export const QUIZ_MIN_OPTIONS = 2;
export const QUIZ_MAX_OPTIONS = 6;
export const QUIZ_PROMPT_MAX = 500;
export const QUIZ_OPTION_MAX = 200;
export const QUIZ_EXPLAIN_MAX = 500;
export const QUIZ_PASS_DEFAULT = 70;
// quizKeys/{courseId}_{lessonId}: the right option per question and its explanation ("" for none).
export type QuizKey = { answers: number[]; explain: string[]; passPercent?: number };
export const quizKeyId = (courseId: string, lessonId: string) => `${courseId}_${lessonId}`;
export const quizAttemptId = (courseId: string, lessonId: string, uid: string) => `${courseId}_${lessonId}_${uid}`;
export type QuizGrade = {
  correct: number; total: number; percent: number; passed: boolean; passPercent: number;
  results: { correct: boolean; answer: number; explain?: string }[];
};
// Marks a learner's answers (an option's index per question; anything else counts as wrong) against the key.
export function gradeQuiz(key: QuizKey, answers: unknown[], passPercent = key.passPercent ?? QUIZ_PASS_DEFAULT): QuizGrade {
  const total = key.answers.length;
  const results = key.answers.map((a, i) => ({ correct: answers[i] === a, answer: a, ...(key.explain[i] ? { explain: key.explain[i] } : {}) }));
  const correct = results.filter((r) => r.correct).length;
  const percent = total ? Math.round((correct / total) * 100) : 0;
  return { correct, total, percent, passed: total > 0 && percent >= passPercent, passPercent, results };
}
// The questions as a learner may see them: no answers, no explanations.
export const quizForLearner = (q: Quiz): Quiz => ({ passPercent: q.passPercent, questions: q.questions.map((x) => ({ id: x.id, prompt: x.prompt, options: [...x.options] })) });
const questionIdOk = (id: unknown) => typeof id === "string" && /^[a-z0-9]{4,16}$/.test(id);
// A quiz as sent by the editor: { passPercent?, questions: [{ id?, prompt, options[], answer, explain? }] }.
export function cleanQuiz(b: { passPercent?: unknown; questions?: unknown }): NonNullable<LessonInput["quiz"]> | string {
  let passPercent = QUIZ_PASS_DEFAULT;
  if (b.passPercent !== undefined && b.passPercent !== null && b.passPercent !== "") {
    const p = Number(b.passPercent);
    if (!Number.isFinite(p) || p < 1 || p > 100) return "Pass mark: a percentage from 1 to 100.";
    passPercent = Math.round(p);
  }
  if (!Array.isArray(b.questions) || b.questions.length === 0) return "Add at least one question.";
  if (b.questions.length > QUIZ_MAX_QUESTIONS) return `A quiz can have up to ${QUIZ_MAX_QUESTIONS} questions.`;
  const questions: (QuizQuestion & { answer: number })[] = [];
  for (const [i, raw] of (b.questions as Record<string, unknown>[]).entries()) {
    const n = i + 1;
    const q = raw && typeof raw === "object" ? raw : {};
    const prompt = text(q.prompt) ?? "";
    if (!prompt) return `Question ${n}: write the question.`;
    if (prompt.length > QUIZ_PROMPT_MAX) return `Question ${n}: keep it under ${QUIZ_PROMPT_MAX} characters.`;
    if (!Array.isArray(q.options)) return `Question ${n}: add the answers to choose from.`;
    const options = q.options.map((o) => oneLine(o, 10_000));
    if (options.some((o) => !o)) return `Question ${n}: fill in every answer, or remove the empty ones.`;
    if (options.length < QUIZ_MIN_OPTIONS || options.length > QUIZ_MAX_OPTIONS) return `Question ${n}: give ${QUIZ_MIN_OPTIONS} to ${QUIZ_MAX_OPTIONS} answers to choose from.`;
    if (options.some((o) => o.length > QUIZ_OPTION_MAX)) return `Question ${n}: keep each answer under ${QUIZ_OPTION_MAX} characters.`;
    const answer = Number(q.answer);
    if (q.answer === null || q.answer === undefined || q.answer === "" || !Number.isInteger(answer) || answer < 0 || answer >= options.length) return `Question ${n}: pick the right answer.`;
    const explain = text(q.explain) ?? "";
    if (explain.length > QUIZ_EXPLAIN_MAX) return `Question ${n}: keep the explanation under ${QUIZ_EXPLAIN_MAX} characters.`;
    const id = questionIdOk(q.id) && !questions.some((x) => x.id === q.id) ? String(q.id) : newModuleId();
    questions.push({ id, prompt, options, answer, ...(explain ? { explain } : {}) });
  }
  return { passPercent, questions };
}
// A lesson as sent by the editor ({ kind, title, url or youtubeId, minutes, body, preview, moduleId; uploads: streamUid or fileKey }),
// checked; an error to show otherwise. Whether an upload is really the course's is checked on the server.
export function cleanLesson(b: Record<string, unknown>): LessonInput | string {
  const kind = b.kind;
  if (kind !== "youtube" && kind !== "text" && kind !== "video" && kind !== "pdf" && kind !== "quiz") return "Choose a video, a text lesson, a PDF or a quiz.";
  const title = text(b.title)?.replace(/\s+/g, " ") ?? "";
  if (!title) return "Give the lesson a title.";
  if (title.length > LESSON_TITLE_MAX) return `Keep the lesson title under ${LESSON_TITLE_MAX} characters.`;
  let minutes: number | null = null;
  if (b.minutes !== undefined && b.minutes !== null && b.minutes !== "") {
    const m = Number(b.minutes);
    if (!Number.isFinite(m) || m < 1 || m > LESSON_MINUTES_MAX) return `Minutes: a number from 1 to ${LESSON_MINUTES_MAX}, or leave it empty.`;
    minutes = Math.round(m);
  }
  const extra = { preview: b.preview === true, ...(moduleIdOk(b.moduleId) ? { moduleId: String(b.moduleId) } : {}) };
  if (kind === "youtube") {
    const id = youtubeId(String(b.url ?? b.youtubeId ?? ""));
    if (!id) return "Paste a link to a YouTube video (for example https://www.youtube.com/watch?v=… or https://youtu.be/…).";
    // Optional notes under the video, in the same Markdown as a text lesson, and the creator's credit when one came with it.
    const notes = b.body === undefined || b.body === null ? "" : text(b.body);
    if (notes === undefined) return "The lesson notes must be text.";
    if (notes.length > LESSON_BODY_MAX) return `Keep the lesson notes under ${LESSON_BODY_MAX.toLocaleString("en-GB")} characters (they have ${notes.length.toLocaleString("en-GB")}).`;
    if (b.videoCredit !== undefined && b.videoCredit !== null && !cleanVideoCredit(b.videoCredit)) return "The video credit needs the video's title, its creator and their YouTube address.";
    const credit = cleanVideoCredit(b.videoCredit);
    return { title, kind, youtubeId: id, minutes, ...(notes ? { body: notes } : {}), ...(credit ? { videoCredit: credit } : {}), ...extra };
  }
  if (kind === "video") {
    const uid = String(b.streamUid ?? "");
    if (!/^[a-f0-9]{32}$/i.test(uid)) return "Upload the video first.";
    return { title, kind, streamUid: uid, minutes, ...extra };
  }
  if (kind === "quiz") {
    const quiz = cleanQuiz(b.quiz && typeof b.quiz === "object" ? (b.quiz as Record<string, unknown>) : { passPercent: b.passPercent, questions: b.questions });
    if (typeof quiz === "string") return quiz;
    return { title, kind, quiz, minutes, ...extra };
  }
  if (kind === "pdf") {
    const key = String(b.fileKey ?? "");
    if (!/^courses\/[A-Za-z0-9_-]{1,64}\/[^\s]{1,200}$/.test(key)) return "Upload the PDF first.";
    return { title, kind, fileKey: key, fileName: oneLine(b.fileName, 120) || "lesson.pdf", minutes, ...extra };
  }
  const body = text(b.body) ?? "";
  if (!body) return "Write the lesson first.";
  if (body.length > LESSON_BODY_MAX) return `Keep a text lesson under ${LESSON_BODY_MAX.toLocaleString("en-GB")} characters (it has ${body.length.toLocaleString("en-GB")}).`;
  return { title, kind, body, minutes, ...extra };
}

// What a course still needs before it can be published (empty when it's ready).
export function publishProblems(c: Pick<Course, "title" | "summary">, lessons: number): string[] {
  const out: string[] = [];
  if (!c.title.trim()) out.push("a title");
  if (!c.summary.trim()) out.push("a summary");
  if (lessons < 1) out.push("at least one lesson");
  return out;
}

// ---- showing ----
export function durationLabel(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (!m) return "";
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

// How far a learner is: lessons done (of the ones the course still has), the percentage, and the lesson to open next
// (the first one not done, or the first lesson once everything is done).
export function progressOf(lessonIds: string[], e: Pick<Enrolment, "done"> | null | undefined): { done: number; total: number; pct: number; next: string | null; complete: boolean } {
  const total = lessonIds.length;
  const done = e ? lessonIds.filter((id) => !!e.done?.[id]).length : 0;
  const complete = total > 0 && done === total;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, next: lessonIds.find((id) => !e?.done?.[id]) ?? lessonIds[0] ?? null, complete };
}

// ---- co-tutors ----
// The course's lead (its owner) invites other members with an access level and a share; each accepts (agreeing to the terms on
// /invites/course/<id>) before they're listed. "Can view" sees the course and every lesson, draft or published, read-only; "Can view
// and edit" also edits the course's details, About, modules and lessons. The price, the shares, the tutors, publishing and deleting
// stay with the lead. Sales are split like a co-authored post's gifts (lib/payments.ts): each co-tutor's agreed percent (0% credits
// them without a share), the lead keeps the rest, every share at its own plan's commission.
export const MAX_CO_TUTORS = 4;
export const MIN_LEAD_TUTOR_PERCENT = 10;
export type TutorInviteStatus = "pending" | "accepted" | "declined" | "removed";
export type TutorInvite = InviteAgreementFields & {
  courseId: string; courseTitle: string; courseSlug: string; ownerUid: string; ownerName: string;
  uid: string; username: string; name: string; avatar: string; percent: number; status: TutorInviteStatus;
  invitedByUid: string; createdAt: string; respondedAt?: string;
};
export const tutorInviteId = (courseId: string, uid: string) => `${courseId}_${uid}`;
export const leadTutorPercent = (invites: (Pick<TutorInvite, "percent" | "status"> & Pick<InviteAgreementFields, "change">)[]) =>
  100 - invites.filter((i) => i.status === "pending" || i.status === "accepted").reduce((n, i) => n + heldPercent(i), 0);
