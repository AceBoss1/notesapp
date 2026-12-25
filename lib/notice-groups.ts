import type { ClockitNotification } from "./clockit-notices";
import type { AppNotification, NotificationType } from "./notifications";

// How the bell sorts what it holds (Adams, 24 Dec 2026: "a cleaner notifications system... maybe 3-tab system"). Pure: no database and no
// React here, so the bell, the page, the server and tests/notifications share one answer.
//
// - Three tabs: People (what someone did), Orders & money (what was bought, booked, paid or is owed) and Updates (everything else).
// - "Needs you": the few a member must not miss. They sit above every tab until they're opened, whatever else arrives.
// - Likes of the same thing are one row, and ClockIt-Na, NotesCube and NotesChat take one row each.
export type NoticeTab = "people" | "money" | "updates";
export const NOTICE_TABS: { id: NoticeTab; label: string; empty: string }[] = [
  { id: "people", label: "People", empty: "Likes, comments, mentions, gifts and new followers show here." },
  { id: "money", label: "Orders & money", empty: "Orders, deliveries, bookings, payouts and wallet top-ups show here." },
  { id: "updates", label: "Updates", empty: "Events, communities, jobs and news from #NotesApp show here." },
];

const TAB: Partial<Record<NotificationType, NoticeTab>> = {
  like: "people", comment: "people", reply: "people", mention: "people", new_post: "people", gift: "people", coauthor: "people",
  message: "people", moment: "people", recommendation: "people", subscribe: "people", follow: "people",
  order: "money", merch: "money", stock: "money", booking: "money", ad: "money", plan: "money", coupon: "money", books: "money",
  hotel: "money", referral: "money", course: "money", review: "money",
};
// One type can carry two kinds of news (a "gift" bell is also how a gift withdrawal is told), so where it leads decides first.
const MONEY_PATH = /^\/(orders|track|shipments|wallet|tickets|receipt|statement|invoice|certificates|profile\/(wallet|publishing|boosts|inventory|books))(?=[/?#]|$)/;
export function tabOf(n: Pick<AppNotification, "type" | "linkHref" | "app">): NoticeTab {
  const href = String(n.linkHref ?? "");
  if (n.app === "clockit") return "people";
  if (MONEY_PATH.test(href) || (n.type === "gift" && /[?&]tab=gifts\b/.test(href))) return "money";
  return TAB[n.type] ?? "updates";
}

// ── Needs you ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Set by the server on the bell itself. `key` names what it's about, so the server can clear it once that is settled
// (lib/notice-pins-server.ts).
export type NoticePin = { key: string; title: string; text?: string; act: string };
export const pinFields = (p: NoticePin) => ({
  pin: true, pinKey: p.key.slice(0, 200), pinTitle: p.title.slice(0, 90), pinAct: p.act.slice(0, 20), ...(p.text ? { pinText: p.text.slice(0, 140) } : {}),
});
// Marked delivered, waiting for the buyer: cleared when they confirm it, report a problem, or it's confirmed or refunded for them.
export const arrivedPin = (reference: string, itemTitle: string): NoticePin => ({ key: `order_${reference}`, title: `Has your ${itemTitle.slice(0, 60)} arrived?`, text: "Confirm it, or report a problem.", act: "Confirm" });
export const SUSPENSION_PIN: NoticePin = { key: "suspension", title: "Your account is suspended", act: "See why" };
// After this long an unopened one is an ordinary notification again.
export const PIN_DAYS = 30;
const DAY = 86_400_000;

// `list` is newest first. Bells about a suspension written before pins existed count too, unless it was lifted since.
export function needsYou(list: AppNotification[], now = Date.now()): AppNotification[] {
  let lifted = false;
  const seen = new Set<string>();
  return list.filter((n) => {
    if (n.type === "unsuspended") lifted = true;
    if (n.read || now - Date.parse(n.createdAt) > PIN_DAYS * DAY) return false;
    const suspension = n.type === "suspended" || n.type === "appeal_rejected";
    if (suspension && lifted) return false;
    if (n.pin !== true && !suspension) return false;
    const key = n.pinKey ?? (suspension ? SUSPENSION_PIN.key : n.id);
    if (seen.has(key)) return false; // the newest about the same thing speaks for the rest
    seen.add(key);
    return true;
  });
}
export const pinTitle = (n: AppNotification) => n.pinTitle ?? (n.type === "appeal_rejected" ? "Your appeal wasn't upheld" : SUSPENSION_PIN.title);
export const pinText = (n: AppNotification) => (n.pinTitle ? n.pinText ?? n.message : n.message);
export const pinAct = (n: AppNotification) => n.pinAct ?? SUSPENSION_PIN.act;

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type NoticeSource = "clockit" | "cube" | "messages";
export function sourceOfNotice(n: Pick<AppNotification, "type" | "linkHref" | "app">): NoticeSource | null {
  const href = String(n.linkHref ?? "");
  if (n.type === "follow") return null; // a new follower follows all of you, so it keeps its own row
  if (n.app === "clockit" || /^\/clockit(?=[/?#]|$)/.test(href)) return "clockit";
  if (n.type === "subscribe" || /^\/cube(?=[/?#]|$)/.test(href)) return "cube";
  // A chat, a missed call or a request in a chat. Replies to a moment open the chat too, but they're about what you posted.
  if (n.type === "message") return "messages";
  return null;
}

export type NoticeRow = {
  key: string;
  kind: "one" | "group" | "source";
  source?: NoticeSource;
  items: AppNotification[]; // newest first, never empty
  unread: boolean;
};

// What the message says after the name of who did it: "Ada liked "Rain"" → ` liked "Rain"`. Empty when it doesn't start with a name.
export function afterName(n: Pick<AppNotification, "message" | "actorDisplayName">): string {
  const who = n.actorDisplayName ?? "";
  return who && n.message.startsWith(`${who} `) ? n.message.slice(who.length) : "";
}

// The rows of one tab. `inside`: only one source, each on its own row (the page a source's row opens).
export function rowsOf(list: AppNotification[], tab: NoticeTab, inside: NoticeSource | null = null): NoticeRow[] {
  const rows: NoticeRow[] = [];
  const open = new Map<string, NoticeRow>();
  for (const n of list) {
    const source = sourceOfNotice(n);
    if (inside ? source !== inside : tabOf(n) !== tab) continue;
    // Money that came through ClockIt-Na or NotesCube still shows by itself.
    const bundle = !inside && source && tab === "people" ? source : null;
    const said = n.type === "like" ? afterName(n) : "";
    const key = bundle ? `source:${bundle}` : said ? `like:${n.linkHref ?? ""}:${said}` : "";
    const at = key ? open.get(key) : undefined;
    if (at) {
      at.items.push(n);
      at.unread ||= !n.read;
      if (at.kind === "one") at.kind = "group";
      continue;
    }
    const row: NoticeRow = { key: key || n.id, kind: bundle ? "source" : "one", ...(bundle ? { source: bundle } : {}), items: [n], unread: !n.read };
    if (key) open.set(key, row);
    rows.push(row);
  }
  return rows;
}

// Who a grouped row is about, each person once, newest first.
export function peopleIn(items: AppNotification[]): { name: string; avatar: string }[] {
  const out = new Map<string, { name: string; avatar: string }>();
  for (const n of items) {
    // One of ClockIt-Na's records can stand for several people (lib/clockit-notices.ts): it carries the newest few.
    const who = (n as ClockitNotification).who;
    for (const p of Array.isArray(who) && who.length > 1 ? who : [{ username: n.actorUsername, name: n.actorDisplayName, avatar: n.actorAvatar }]) {
      const key = p.username || p.name;
      if (key && !out.has(key)) out.set(key, { name: p.name || `@${p.username}`, avatar: p.avatar ?? "" });
    }
  }
  return Array.from(out.values());
}
export function namesLine(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} ${names.length === 3 ? "other" : "others"}`;
}

// What a source's one row says: the news itself when there's one, else who and what they did ("Ada and Tobi commented and subscribed.").
export const SOURCE_LABEL: Record<NoticeSource, string> = { clockit: "ClockIt-Na", cube: "NotesCube", messages: "NotesChat" };
const DID: [NotificationType[], string][] = [
  [["like"], "liked"], [["comment"], "commented"], [["reply"], "replied"], [["mention"], "mentioned you"], [["gift"], "sent a gift"], [["subscribe"], "subscribed"], [["new_post"], "posted"],
];
export function sourceLine(source: NoticeSource, items: AppNotification[]): string {
  const fresh = items.some((n) => !n.read) ? items.filter((n) => !n.read) : items;
  if (fresh.length === 1) return fresh[0].message;
  if (source === "messages") {
    // "New message from Kemi" and "Ada in Lagos Writers" (lib/messages-server.ts, lib/groups-server.ts); anything else says itself.
    const from = fresh.map((n) => /^New message from (.+)$/.exec(n.message)?.[1] ?? /^.+? in (.+)$/.exec(n.message)?.[1]);
    return from.every(Boolean) ? `New messages from ${namesLine(Array.from(new Set(from as string[])))}` : fresh[0].message;
  }
  // Saves say how many, never who, so they stay out of a line of names (they're on the page the row opens).
  const told = fresh.filter((n) => (n as ClockitNotification).kind !== "save");
  if (!told.length) return fresh[0].message;
  const names = peopleIn(told).map((p) => p.name), crowd = told.some((n) => Number((n as ClockitNotification).n) > 1);
  const did = DID.filter(([types]) => told.some((n) => types.includes(n.type))).map(([, verb]) => verb);
  if (!names.length || !did.length || told.some((n) => !n.actorUsername && !n.actorDisplayName)) return told[0].message;
  return `${crowd ? `${names.slice(0, 2).join(", ")} and others` : namesLine(names)} ${did.length === 1 ? did[0] : `${did.slice(0, -1).join(", ")} and ${did[did.length - 1]}`}.`;
}

// The part of a message shown in bold when nobody's name leads it: up to a colon near the start, or else the first amount of money.
export function boldPart(message: string): [before: string, bold: string, after: string] {
  const follow = / started following you\.$/.exec(message);
  if (follow) return ["", message.slice(0, follow.index), follow[0]];
  const lead = /^[^:“"]{2,44}:(?=\s)/.exec(message);
  if (lead) return ["", lead[0], message.slice(lead[0].length)];
  const m = /₦[\d,]+(?:\.\d+)?/.exec(message);
  return m ? [message.slice(0, m.index), m[0], message.slice(m.index + m[0].length)] : ["", "", message];
}

export type NoticeSection = { label: "New" | "This week" | "Earlier"; rows: NoticeRow[] };
export function sectionsOf(rows: NoticeRow[], now = Date.now()): NoticeSection[] {
  const out: NoticeSection[] = [{ label: "New", rows: [] }, { label: "This week", rows: [] }, { label: "Earlier", rows: [] }];
  for (const r of rows) out[r.unread ? 0 : now - Date.parse(r.items[0].createdAt) < 7 * DAY ? 1 : 2].rows.push(r);
  return out.filter((s) => s.rows.length);
}

export type NoticeCounts = Record<NoticeTab, number> & { needs: number; total: number };
// A row counts once, however many are in it. What sits in "Needs you" is counted there, not again in its tab.
export function countsOf(list: AppNotification[], now = Date.now()): NoticeCounts {
  const needs = needsYou(list, now);
  const pinned = new Set(needs.map((n) => n.id));
  const rest = list.filter((n) => !pinned.has(n.id));
  const c = Object.fromEntries(NOTICE_TABS.map((t) => [t.id, rowsOf(rest, t.id).filter((r) => r.unread).length])) as Record<NoticeTab, number>;
  return { ...c, needs: needs.length, total: c.people + c.money + c.updates + needs.length };
}

// The small button on a row that wants an answer. The whole row opens the same place.
export function actionOf(n: Pick<AppNotification, "type" | "linkHref">): string {
  const href = String(n.linkHref ?? "");
  if (n.type === "follow") return "See who";
  if (n.type === "comment" || n.type === "reply") return "Reply";
  if (/^\/track\//.test(href)) return "Track";
  if (n.type === "order" && /^\/orders\b/.test(href)) return "See the order";
  if (/[?&]requests=1\b/.test(href) || (n.type === "community" && /[?&]tab=admin\b/.test(href))) return "Review";
  return "";
}

export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.floor((now - Date.parse(iso)) / 60000);
  if (!Number.isFinite(mins)) return "";
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  if (mins < 7 * 1440) return `${Math.floor(mins / 1440)}d`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(now - Date.parse(iso) > 300 * DAY ? { year: "numeric" } : {}) });
}

// The live lists put together: the newest ones and the pinned ones (which can be older), each once, newest first.
export function mergeNotices(...lists: AppNotification[][]): AppNotification[] {
  const by = new Map<string, AppNotification>();
  for (const l of lists) for (const n of l) if (!by.has(n.id)) by.set(n.id, n);
  return Array.from(by.values()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
