import type { AppNotification } from "./notifications";
import { clockitHref, isPostId } from "./clockit";

// 👌 ClockIt-Na's notifications (Adams, 24 Dec 2026: "ClockIt-Na need a notifications system", with TikTok's Activity and New followers
// screens; sample approved the same day). The pure parts, shared by the page (components/clockit/ClockitNotices.tsx), the bell on
// ClockIt-Na's top bar (ClockitBell.tsx) and the server (lib/clockit-notices-server.ts). tests/clockit/notices.test.ts.
//
// One store, never a second one: each is a notifications/{id} like every other bell on #NotesApp, with `app: "clockit"` and the few
// fields below, so the main bell and ClockIt-Na's show the same records and reading one in either place clears it in both.
// - Likes, saves and new followers are one record per video (or per member, for followers) per day, which counts up and comes back to the
//   top: a video that takes off fills one row, not the whole bell.
// - Saves carry a count and never a name: Saved tells members that only they see what they saved.

export const CLOCKIT_NOTICES_PATH = "/clockit/notifications";
export const clockitNoticesHref = (tab?: "followers") => (tab ? `${CLOCKIT_NOTICES_PATH}?tab=${tab}` : CLOCKIT_NOTICES_PATH);

export const NOTICE_KINDS = ["like", "save", "comment", "reply", "comment_like", "mention", "remix", "gift", "follow"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
const isKind = (v: unknown): v is NoticeKind => NOTICE_KINDS.includes(v as NoticeKind);

export type NoticePerson = { username: string; name: string; avatar: string };
// What a ClockIt-Na record has beyond an ordinary notification.
export type NoticeFields = {
  app: "clockit";
  kind: NoticeKind;
  postId?: string;
  commentId?: string;
  thumb?: string; // the video's poster
  text?: string; // the comment's words
  who?: NoticePerson[]; // the newest first, at most WHO_MAX
  n?: number; // how many people (likes, saves, followers)
  fresh?: number; // how many of them since it was last read
  seen?: string[]; // usernames already counted today, newest first, so liking on and off doesn't count twice
  liked?: boolean; // the reader liked the comment from the notification
};
export type ClockitNotification = AppNotification & Partial<NoticeFields>;

export const WHO_MAX = 3;
export const SEEN_MAX = 200;
export const TEXT_MAX = 140;

// ClockIt-Na's own: tagged ones, and the comments, replies and remixes written before the tag (their links open ClockIt-Na).
export const isClockitNotice = (x: Pick<ClockitNotification, "app" | "linkHref">) => x.app === "clockit" || /^\/clockit(?=[/?]|$)/.test(String(x.linkHref ?? ""));

// ── What a record says ──
export type Notice = {
  id: string; kind: NoticeKind; who: NoticePerson[]; n: number; fresh: number; text: string; at: string; read: boolean; href: string;
  postId?: string; commentId?: string; thumb?: string; liked: boolean; giftAnim?: string; giftQty?: number; seen: string[];
  plain?: string; // an older record: its whole sentence, as the bell has it
};
const KIND_OF_TYPE: Partial<Record<string, NoticeKind>> = { like: "like", comment: "comment", reply: "reply", mention: "mention", gift: "gift", follow: "follow" };

export function noticeOf(x: ClockitNotification): Notice {
  const tagged = x.app === "clockit" && isKind(x.kind);
  const kind: NoticeKind = tagged ? x.kind! : / remixed your post/.test(x.message) ? "remix" : KIND_OF_TYPE[x.type] ?? "mention";
  const who = Array.isArray(x.who) && x.who.length ? x.who.slice(0, WHO_MAX) : x.actorUsername ? [{ username: x.actorUsername, name: x.actorDisplayName || x.actorUsername, avatar: x.actorAvatar ?? "" }] : [];
  const n = Math.max(1, Math.floor(Number(x.n) || 0), who.length);
  const qty = Number((x as { giftQty?: unknown }).giftQty);
  return {
    id: x.id, kind, who, n, fresh: x.read ? 0 : Math.max(1, Math.floor(Number(x.fresh) || 0)), text: String(x.text ?? ""), at: x.createdAt, read: x.read, href: String(x.linkHref ?? ""),
    ...(isPostId(x.postId) ? { postId: x.postId } : {}), ...(x.commentId ? { commentId: x.commentId } : {}), ...(x.thumb ? { thumb: x.thumb } : {}),
    liked: x.liked === true, ...(x.giftAnim ? { giftAnim: x.giftAnim } : {}), ...(qty > 1 ? { giftQty: qty } : {}), seen: Array.isArray(x.seen) ? x.seen : [],
    ...(tagged ? {} : { plain: x.message }),
  };
}

// "Ada", "Ada and Tobi", "Ada, Tobi and 10 others".
export function peopleLabel(who: { name: string }[], n: number): string {
  const [a, b] = who;
  if (!a) return n === 1 ? "Someone" : `${n.toLocaleString("en-NG")} people`;
  const rest = Math.max(0, n - Math.min(2, who.length));
  const others = rest ? ` and ${rest.toLocaleString("en-NG")} other${rest === 1 ? "" : "s"}` : "";
  return b ? (rest ? `${a.name}, ${b.name}${others}` : `${a.name} and ${b.name}`) : `${a.name}${others}`;
}
export const SAID: Record<Exclude<NoticeKind, "gift">, string> = {
  like: "liked your ClockIt.", save: "saved your ClockIt.", comment: "commented:", reply: "replied to your comment:", comment_like: "liked your comment.",
  mention: "mentioned you:", remix: "remixed your ClockIt.", follow: "started following you.",
};
// The sentence the main bell shows for a grouped record.
export const groupMessage = (kind: "like" | "save" | "follow", who: NoticePerson[], n: number) =>
  kind === "save" ? `${n === 1 ? "1 person" : `${n.toLocaleString("en-NG")} people`} saved your ClockIt.` : `${peopleLabel(who, n)} ${SAID[kind]}`;

// ── Counting up a day's record ──
export type GroupState = { who: NoticePerson[]; n: number; fresh: number; seen: string[]; read: boolean };
// The record once one more person did it; null when they are already in it (nothing to write). A save has no person.
export function joinGroup(prev: Partial<GroupState> | null | undefined, person: NoticePerson | null): Omit<GroupState, "read"> | null {
  const seen = Array.isArray(prev?.seen) ? prev!.seen : [];
  if (person && seen.includes(person.username)) return null;
  const n = Math.max(0, Math.floor(Number(prev?.n) || 0)) + 1;
  const fresh = (prev && prev.read !== true ? Math.max(0, Math.floor(Number(prev.fresh) || 0)) : 0) + 1;
  if (!person) return { who: [], n, fresh, seen: [] };
  const who = [person, ...(Array.isArray(prev?.who) ? prev!.who : [])].slice(0, WHO_MAX);
  return { who, n, fresh, seen: [person.username, ...seen].slice(0, SEEN_MAX) };
}
// The day a record belongs to, in Lagos (UTC+1 all year).
export const noticeDay = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);

// ── The page ──
export const NOTICE_FILTERS = ["all", "likes", "comments", "mentions"] as const;
export type NoticeFilter = (typeof NOTICE_FILTERS)[number];
export const FILTER_LABEL: Record<NoticeFilter, string> = { all: "Activity", likes: "Likes and saves", comments: "Comments", mentions: "Mentions" };
const IN_FILTER: Record<Exclude<NoticeFilter, "all">, NoticeKind[]> = { likes: ["like", "save", "comment_like"], comments: ["comment", "reply"], mentions: ["mention", "remix"] };
// Followers have their own tab, so Activity leaves them out.
export const inFilter = (k: NoticeKind, f: NoticeFilter) => k !== "follow" && (f === "all" || IN_FILTER[f].includes(k));
export const EMPTY_TEXT: Record<NoticeFilter, string> = {
  all: "Nothing yet. Likes, comments, mentions, remixes and gifts on your ClockIts show here.",
  likes: "No likes or saves yet.", comments: "No comments yet.", mentions: "No mentions or remixes yet.",
};

// New (unread when the page opened), This week and Earlier, newest first in each.
export function sections(list: Notice[], unread: Set<string>, now: Date): { label: string; rows: Notice[] }[] {
  const week = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const rows = [...list].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const isNew = (x: Notice) => unread.has(x.id);
  return [
    { label: "New", rows: rows.filter(isNew) },
    { label: "This week", rows: rows.filter((x) => !isNew(x) && x.at >= week) },
    { label: "Earlier", rows: rows.filter((x) => !isNew(x) && x.at < week) },
  ].filter((s) => s.rows.length);
}
// "now", "4m", "2h", "3d", then the day ("13 Dec", with the year once it's another one), in Lagos time.
export function noticeWhen(iso: string, now: Date): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (now.getTime() - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}d`;
  const d = new Date(t + 3_600_000), y = new Date(now.getTime() + 3_600_000).getUTCFullYear();
  return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}${d.getUTCFullYear() === y ? "" : ` ${d.getUTCFullYear()}`}`;
}
// Unread ones for the bell: Activity's and New followers' (the number on that tab: people since it was last opened).
export function unreadCounts(list: ClockitNotification[]): { all: number; followers: number } {
  const un = list.filter((x) => !x.read && isClockitNotice(x)).map(noticeOf);
  return { all: un.length, followers: un.filter((x) => x.kind === "follow").reduce((t, x) => t + x.fresh, 0) };
}
// Usernames that followed since New followers was last opened.
export const freshFollowers = (list: Notice[]) => new Set(list.filter((x) => x.kind === "follow" && !x.read).flatMap((x) => x.seen.slice(0, x.fresh)));

// The video with its comments open: where a comment, a reply, a mention in a comment and a liked comment go.
export const commentsHref = (postId: string) => `${clockitHref({ start: postId })}&comments=1`;
