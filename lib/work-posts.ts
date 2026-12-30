// New-job posts (Adams, 30 Dec 2026: "When users add/edit work update, give them the opportunity to make a post like this... with our cover
// background changing between dark and light theme"; "Build it" on the samples). After a member saves a new role or workplace, they are
// offered a post: a card on the profile cover pattern with their picture, "started a new job", the role and the workplace. Nothing is
// posted unless they tap Post it. docs/WORK_POSTS.md has the decisions. Pure and client-safe (tests/work-posts/work-posts.test.ts).
//
// Stored: workPosts/{id}, workPosts/{id}/workLikes/{uid} and workPosts/{id}/workComments/{commentId}, written and read only by the server
// (firestore.rules). The subcollection is "workComments", never "comments": the rules open every collection named comments to anyone.
import { cleanExperience, cleanWork, headline, type Experience } from "./profile-work";

export const WORK_POST_KINDS = ["new_job", "promotion", "work"] as const;
export type WorkPostKind = (typeof WORK_POST_KINDS)[number];
export const isWorkPostKind = (v: unknown): v is WorkPostKind => WORK_POST_KINDS.includes(v as WorkPostKind);
// The choices in the offer, the words after the name on the card, and the label on the post.
export const WORK_CHOICE: Record<WorkPostKind, string> = { new_job: "New job", promotion: "Promotion", work: "Where I work" };
export const WORK_LINE: Record<WorkPostKind, string> = { new_job: "started a new job", promotion: "was promoted", work: "has a work update" };
export const WORK_LABEL: Record<WorkPostKind, string> = { new_job: "New job", promotion: "Promotion", work: "Work" };

export const WORK_WORDS_MAX = 280;
export const WORK_COMMENT_MAX = 500;
export const WORK_COMMENTS_PAGE = 30;
export const WORK_POSTS_PER_DAY = 3;
export const WORK_REPEAT_DAYS = 7; // the same news can't be posted twice inside this many days

// One tap sends one of these as a comment.
export const QUICK_WORDS: { text: string; emoji: string }[] = [
  { text: "Congratulations!", emoji: "🎉" }, { text: "So proud of you", emoji: "👏" }, { text: "Well deserved", emoji: "🙌" },
];

export class WorkPostError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type WorkRole = { title: string; org: string };
// The card: everything it shows. orgHref and orgLogo only when the workplace has the member on its team on #NotesApp.
export type WorkCardData = WorkRole & { kind: WorkPostKind; name: string; avatar: string; orgHref?: string; orgLogo?: string };
export type WorkPostView = {
  id: string; at: string; words: string; likes: number; commentsCount: number; card: WorkCardData;
  owner: { uid: string; username: string; name: string; avatar: string };
};
export type WorkComment = { id: string; uid: string; username: string; name: string; avatar: string; text: string; createdAt: string; parentId?: string; byOwner?: boolean; removed?: boolean };
// How one viewer stands with one post.
export type WorkPostMine = { likes: number; liked: boolean; commentsCount: number; refusal: string | null; commentRefusal: string | null; mine: boolean };
export type WorkPostThread = WorkPostMine & { post: WorkPostView; comments: WorkComment[]; next?: string };

export const workPostHref = (id: string) => `/work/${encodeURIComponent(id)}`;
export const roleText = (r: WorkRole) => headline({ jobTitle: r.title, workplace: r.org });

// ── Is it news? ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Lower case, no accents or punctuation, no company endings: "ACME Ltd." and "Acme" are the same place.
const ENDINGS = new Set(["ltd", "limited", "plc", "inc", "llc", "the", "co", "company"]);
const wordsOf = (s: string) => {
  const all = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  const kept = all.filter((w) => !ENDINGS.has(w));
  return kept.length ? kept : all;
};
export const sameWords = (a: string, b: string) => wordsOf(a).join("") === wordsOf(b).join("");

// Letters added, missing, changed or swapped, counted; stops counting past `max`.
function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
// A typing mistake put right, not news: the same words, each long word at most a slip away. Short words and numbers must match, so CEO to
// CTO, Lecturer I to Lecturer II, and Senior to Junior are real changes.
export function onlyATypo(a: string, b: string): boolean {
  if (sameWords(a, b)) return true;
  const x = wordsOf(a), y = wordsOf(b);
  if (x.length !== y.length || !x.length) return false;
  return x.every((w, i) => w === y[i] || (Math.min(w.length, y[i].length) >= 5 && !/\d/.test(w + y[i]) && slips(w, y[i], 2) <= (Math.min(w.length, y[i].length) >= 10 ? 2 : 1)));
}
const sameRole = (a: WorkRole, b: WorkRole) => onlyATypo(a.title, b.title) && onlyATypo(a.org, b.org);

type WorkFields = { jobTitle?: string; workplace?: string; experience?: unknown };
const mainRole = (w: WorkFields): WorkRole | null => {
  const c = cleanWork({ jobTitle: w.jobTitle, workplace: w.workplace });
  return c.jobTitle || c.workplace ? { title: c.jobTitle, org: c.workplace } : null;
};
const roleOf = (e: Experience): WorkRole => ({ title: e.title, org: e.org });
// Every role the member holds now: the line under their name, then the current ones in More roles.
export function currentRoles(w: WorkFields): WorkRole[] {
  const main = mainRole(w);
  return [...(main ? [main] : []), ...cleanExperience(w.experience).filter((e) => e.current).map(roleOf)];
}

// What a save changed that's worth a post, or null: a new role or workplace on the line under their name, else a role they hold now that
// they just added. Not news: other fields, a typo put right, a past role, a role that was already on the profile (moved up or down), or
// work taken off. `suggest` is the choice picked first in the offer; the member can change it.
export function workNews(before: WorkFields, after: WorkFields): { role: WorkRole; suggest: WorkPostKind } | null {
  const known = [mainRole(before), ...cleanExperience(before.experience).map(roleOf)].filter((r): r is WorkRole => !!r);
  const isKnown = (r: WorkRole) => known.some((k) => sameRole(k, r));
  const was = mainRole(before), now = mainRole(after);
  if (now && !isKnown(now)) {
    // Only taking something off ("CEO at Acme" to "CEO") isn't news.
    const less = !!was && ((!now.title && !!was.title && onlyATypo(was.org, now.org)) || (!now.org && !!was.org && onlyATypo(was.title, now.title)));
    if (!less) {
      if (!was) return { role: now, suggest: "work" };
      if (now.org && was.org && !onlyATypo(was.org, now.org)) return { role: now, suggest: "new_job" };
      if (now.title && was.title && !onlyATypo(was.title, now.title)) return { role: now, suggest: now.org && was.org ? "promotion" : "new_job" };
      return { role: now, suggest: "work" };
    }
  }
  const added = cleanExperience(after.experience).filter((e) => e.current).map(roleOf).find((r) => !isKnown(r) && !(now && sameRole(now, r)));
  return added ? { role: added, suggest: "new_job" } : null;
}

// ── Cleaning ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const tidy = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "");
export function cleanWorkWords(v: unknown): string {
  const t = tidy(v);
  if (t.length > WORK_WORDS_MAX) throw new WorkPostError(400, `Keep it under ${WORK_WORDS_MAX} characters.`);
  return t;
}
export function cleanWorkComment(v: unknown): string {
  const t = tidy(v);
  if (!t) throw new WorkPostError(400, "Write something first.");
  if (t.length > WORK_COMMENT_MAX) throw new WorkPostError(400, `Keep it under ${WORK_COMMENT_MAX} characters.`);
  return t;
}
export const isWorkPostId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(v);
// "t:<createdAt>|<id>": where the next page of comments starts.
export function workCursor(v: unknown): { at: string; id: string } | null {
  if (typeof v !== "string" || !v.startsWith("t:")) return null;
  const [at, id] = v.slice(2).split("|");
  return at && id && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !Number.isNaN(Date.parse(at)) ? { at, id } : null;
}

// ── Who may post, and who may answer ─────────────────────────────────────────────────────────────────────────────────────────────
// A post goes to everyone, so it isn't for members in teen mode, child profiles or anyone who keeps themselves off lists
// (docs/YOUNG_MEMBERS.md), nor for organisations, which have no job title.
export function postRefusal(u: { username?: unknown; suspended?: unknown; kid?: unknown; teen?: unknown; keepHidden?: unknown; accountKind?: unknown } | undefined | null, emailVerified: boolean): string | null {
  if (!u?.username) return "Finish setting up your profile first.";
  if (u.suspended === true) return "Your account can't post right now.";
  if (u.kid === true || u.teen === true || u.keepHidden === true) return "This post isn't part of your account.";
  if (u.accountKind === "organisation") return "Only people can post a new job.";
  if (!emailVerified) return "Verify your email first, then you can post it.";
  return null;
}
export function reactRefusal(o: {
  viewer: { uid: string; kid: boolean; suspended: boolean; emailVerified: boolean } | null;
  ownerUid: string; blocked: boolean; ownerHearsOnlyFollowed: boolean; ownerFollowsViewer: boolean; comment?: boolean;
}): string | null {
  if (!o.viewer) return "Sign in to like or comment.";
  if (o.viewer.kid) return "Likes and comments aren't part of a child profile.";
  if (o.viewer.suspended) return "Your account can't do that right now.";
  if (o.viewer.uid === o.ownerUid) return null;
  if (o.blocked) return "You can't react to this post.";
  if (o.ownerHearsOnlyFollowed && !o.ownerFollowsViewer) return "Only people this member follows can like or comment on their posts.";
  if (o.comment && !o.viewer.emailVerified) return "Verify your email first, then you can comment.";
  return null;
}
