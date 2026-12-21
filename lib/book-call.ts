// "Book a call with me" links (Adams, 19 Dec 2026: "creators … share their booking link on LinkedIn and it will appear like this in
// notesapp theme … book me for a short call"). A member sets up one link: its title and a line about it, how long a call is, voice or
// video, and the weekly times they take calls (Lagos time). Anyone with the link sees their open times at /book/<username>; the
// preview on LinkedIn, WhatsApp, X and Facebook is a card in #NotesApp's colours with their photo, name and the title they wrote
// (app/(main)/book/[username]/card.png/route.ts).
//
// A booking is a scheduled call in Messages (lib/scheduled-calls.ts) from the visitor to the member, with `booked` on the card: the
// member is down as going (they published the times), can still decline, and the visitor (the organiser) can cancel. Reminders, Add to
// calendar and Join are the scheduled call's own. The two may call each other around the booked time without following each other
// (lib/calls-server.ts bookedCallNow), like a booked 1:1 session.
//
// Free on every plan. Paid 1:1 time stays with Sessions (Rates & payouts), which this doesn't replace.
//
// Pure and client-safe. The writes are in lib/book-call-server.ts.
import { formatSlot, sessionStart, weekdayOf, WEEKDAYS, type Availability } from "./booking-time";
import type { CallKind } from "./calls";

export const BOOK_PATH = "/book";
// Goes up when the card is drawn differently, so LinkedIn and others fetch it again instead of keeping the old picture.
// 3 (owner, 21 Dec 2026): LinkedIn still showed "EA" from a card made before the photo was converted from WebP (#498).
export const CARD_REV = 3;
export const BOOK_MINUTES = [15, 20, 30, 45, 60] as const;
export const BOOK_TITLE_MAX = 70;
export const BOOK_ABOUT_MAX = 240;
export const BOOK_NOTE_MAX = 500; // what the visitor may add when they book
export const BOOK_NOTICE_HOURS = [1, 2, 4, 12, 24, 48] as const; // how soon before a call it can still be booked
export const BOOK_AHEAD_DAYS = [7, 14, 30, 60] as const; // how far ahead
export const BOOK_SLOTS_PER_DAY = 30;
export const BOOK_UPCOMING_MAX = 2; // one visitor can hold this many upcoming calls with the same member
export const CONSENT_KEY = "na_book_consent"; // the tick, kept across the LinkedIn / Google redirect (sessionStorage)
export const CONSENT_TTL_MS = 15 * 60_000;

export const DEFAULT_TITLE = "Book a short call with me";

// bookingLinks/{uid} (server only; read through /api/book-call and the page).
export type BookingLink = {
  uid: string;
  username: string;
  enabled: boolean;
  title: string;
  about: string;
  minutes: number;
  kind: CallKind; // "audio" | "video"
  availability: Availability; // "0".."6" (Sunday first) → ["09:00", …], Lagos time
  noticeHours: number;
  aheadDays: number;
  updatedAt: string;
};

export const defaultLink = (uid: string, username: string): BookingLink => ({
  uid, username, enabled: false, title: DEFAULT_TITLE, about: "", minutes: 30, kind: "video",
  availability: { "1": ["10:00", "14:00"], "2": ["10:00", "14:00"], "3": ["10:00", "14:00"], "4": ["10:00", "14:00"], "5": ["10:00"] },
  noticeHours: 4, aheadDays: 30, updatedAt: "",
});

const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const oneLine = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

export type LinkInput = Pick<BookingLink, "enabled" | "title" | "about" | "minutes" | "kind" | "availability" | "noticeHours" | "aheadDays">;

// Checks what the settings page sent. Times are whole start times in Lagos time; a call must fit before midnight.
export function cleanLink(raw: unknown): { ok: true; value: LinkInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title = oneLine(r.title) || DEFAULT_TITLE;
  if (title.length > BOOK_TITLE_MAX) return { ok: false, error: `Keep the title to ${BOOK_TITLE_MAX} characters.` };
  const about = oneLine(r.about);
  if (about.length > BOOK_ABOUT_MAX) return { ok: false, error: `Keep the line about it to ${BOOK_ABOUT_MAX} characters.` };
  const minutes = Number(r.minutes);
  if (!(BOOK_MINUTES as readonly number[]).includes(minutes)) return { ok: false, error: "Choose how long a call is." };
  const kind = r.kind;
  if (kind !== "audio" && kind !== "video") return { ok: false, error: "Choose voice or video." };
  const noticeHours = Number(r.noticeHours);
  if (!(BOOK_NOTICE_HOURS as readonly number[]).includes(noticeHours)) return { ok: false, error: "Choose how soon before a call people can book it." };
  const aheadDays = Number(r.aheadDays);
  if (!(BOOK_AHEAD_DAYS as readonly number[]).includes(aheadDays)) return { ok: false, error: "Choose how far ahead people can book." };
  const availability: Availability = {};
  const a = (r.availability ?? {}) as Record<string, unknown>;
  for (let d = 0; d < 7; d++) {
    const v = a[String(d)] ?? [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string" && SLOT_RE.test(x))) return { ok: false, error: "Those times couldn't be read. Pick them again." };
    if (v.length > BOOK_SLOTS_PER_DAY) return { ok: false, error: `Up to ${BOOK_SLOTS_PER_DAY} start times a day.` };
    const fits = (v as string[]).filter((t) => toMin(t) + minutes <= 24 * 60);
    if (fits.length) availability[String(d)] = Array.from(new Set(fits)).sort();
  }
  const enabled = r.enabled === true;
  if (enabled && !Object.keys(availability).length) return { ok: false, error: "Pick at least one time you take calls, then switch the link on." };
  return { ok: true, value: { enabled, title, about, minutes, kind, availability, noticeHours, aheadDays } };
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// "2026-12-21" for a moment, in Lagos (UTC+1, no daylight saving).
export const lagosDate = (t: number) => new Date(t + 3_600_000).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The Lagos dates someone can book on: from today up to aheadDays ahead, only weekdays that have times.
export function openDates(link: Pick<BookingLink, "availability" | "aheadDays" | "noticeHours">, now = Date.now()): string[] {
  const out: string[] = [];
  const first = lagosDate(now);
  for (let i = 0; i <= link.aheadDays; i++) {
    const d = addDays(first, i);
    const times = link.availability[String(weekdayOf(d))] ?? [];
    if (times.some((t) => sessionStart(d, t).getTime() >= now + link.noticeHours * 3_600_000)) out.push(d);
  }
  return out;
}

// The start times (UTC ISO) on one Lagos date that can still be booked: inside the window, not too soon, and not taken.
export function slotsOn(link: Pick<BookingLink, "availability" | "aheadDays" | "noticeHours">, date: string, taken: Set<string> = new Set(), now = Date.now()): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const last = addDays(lagosDate(now), link.aheadDays);
  if (date < lagosDate(now) || date > last) return [];
  return (link.availability[String(weekdayOf(date))] ?? [])
    .map((t) => sessionStart(date, t).toISOString())
    .filter((iso) => Date.parse(iso) >= now + link.noticeHours * 3_600_000 && !taken.has(iso));
}

// Is this start one the link offers right now (before checking whether it's taken)?
export function offered(link: Pick<BookingLink, "availability" | "aheadDays" | "noticeHours">, startsAt: string, now = Date.now()): boolean {
  const t = Date.parse(startsAt);
  if (!Number.isFinite(t)) return false;
  return slotsOn(link, lagosDate(t), new Set(), now).includes(new Date(t).toISOString());
}

// slotLocks for bookings: one per member and start time. The id never has a "/" in it.
export const lockId = (uid: string, startsAt: string) => `${uid}_${startsAt.replace(/[:.]/g, "-")}`;

// What the visitor typed when booking, cleaned. Line breaks are kept (it goes in as a message).
export const cleanNote = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, BOOK_NOTE_MAX);

// Words used on the settings page and the public page.
export const minutesWords = (m: number) => `${m} minutes`;
export const kindWords = (k: CallKind) => (k === "video" ? "Video call" : "Voice call");
export function weekSummary(a: Availability): string {
  const days = WEEKDAYS.map((name, d) => ({ name: name.slice(0, 3), n: (a[String(d)] ?? []).length })).filter((x) => x.n);
  return days.length ? days.map((x) => x.name).join(", ") : "No times yet";
}
export const lagosTime = (t: string) => formatSlot(t);

// The share card's kicker, like the sample on LinkedIn: "Book a 30 minutes" over the title.
export const cardKicker = (minutes: number, kind: CallKind) => `Book a ${minutes}-minute ${kind === "video" ? "video" : "voice"} call`;

// The public address of a member's link on a site (no trailing slash on the origin).
export const bookUrl = (origin: string, username: string) => `${origin.replace(/\/+$/, "")}${BOOK_PATH}/${encodeURIComponent(username)}`;
// Share buttons on the settings page: LinkedIn's own share page takes just the address and reads the preview from it.
export const shareLinks = (url: string, title: string) => ({
  linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
  whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`,
  x: `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
});

// A @username for an account the booking page makes (the visitor ticked the box): from their name, else their email, letters, numbers
// and _ only, 3 to 24 long, never "notesapp". `n` > 0 adds digits for the next try when it's taken.
export function quickUsername(name: string | null | undefined, email: string | null | undefined, n = 0, rand: () => number = Math.random): string {
  const clean = (v: string) => {
    let c = v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
    while (c.includes("notesapp")) c = c.replace(/notesapp/g, "");
    return c.replace(/_+/g, "_").replace(/^_|_$/g, "");
  };
  let base = clean(name || "");
  if (base.length < 3) { const e = clean((email || "").split("@")[0] || ""); if (e.length > base.length) base = e; }
  if (base.length < 3) base = `member${base}`;
  base = base.slice(0, 18).replace(/_$/, "");
  if (n === 0) return base;
  const digits = String(Math.floor(rand() * 10 ** Math.min(2 + n, 6))).padStart(Math.min(2 + n, 6), "0");
  return `${base.slice(0, 24 - digits.length - 1)}_${digits}`;
}
