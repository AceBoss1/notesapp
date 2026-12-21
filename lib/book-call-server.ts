// Server side of "Book a call with me" links (lib/book-call.ts has the rules). bookingLinks/{uid} holds a member's link and
// bookLocks/{lockId} one booked start time each; both are server only (no client rules, so the default deny keeps browsers out).
// A booking is a scheduled call (lib/scheduled-calls-server.ts): a card message from the visitor to the member, through sendMessage, so
// every check of a message applies (blocks, suspensions, teen mode), and scheduledCalls/{id} for the reminder and Join.
import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MessageError, sendMessage, type Alerts, type Notify } from "./messages-server";
import { notifyBell } from "./email";
import { conversationId } from "./messages-rules";
import { cardText, lagosWhen, kindWord, type ScheduledCallCard } from "./scheduled-calls";
import type { ScheduledCallDoc } from "./scheduled-calls-server";
import { isKidUid } from "./kids";
import { BOOK_UPCOMING_MAX, cleanLink, cleanNote, defaultLink, lagosDate, lockId, offered, openDates, slotsOn, type BookingLink } from "./book-call";

export type BookDeps = { bell: Notify; alerts?: Alerts };
const defaultDeps = (): BookDeps => ({ bell: notifyBell });

// What anyone may see of a link: never the member's uid, email or anything private.
export type PublicLink = Pick<BookingLink, "username" | "title" | "about" | "minutes" | "kind" | "noticeHours" | "aheadDays"> & {
  displayName: string; avatar: string; headline: string; dates: string[];
  version: string; // when the link last changed: in the share card's address, so LinkedIn and others fetch a new card after a change
};

async function userByUsername(db: Firestore, username: string) {
  const u = String(username ?? "").toLowerCase();
  if (!/^[a-z0-9_]{2,30}$/.test(u)) return null;
  const uid = (await db.doc(`usernames/${u}`).get()).data()?.uid as string | undefined;
  if (!uid) return null;
  const user = (await db.doc(`users/${uid}`).get()).data();
  if (!user || user.suspended === true || user.deleted === true) return null;
  return { uid, user };
}

// The member's own link for the settings page (a fresh one, switched off, if they haven't made one).
export async function myLink(db: Firestore, uid: string): Promise<BookingLink> {
  const user = (await db.doc(`users/${uid}`).get()).data();
  if (!user?.username) throw new MessageError(404, "Finish your profile first.");
  const saved = (await db.doc(`bookingLinks/${uid}`).get()).data() as BookingLink | undefined;
  return saved ? { ...saved, username: String(user.username) } : defaultLink(uid, String(user.username));
}

export async function saveLink(db: Firestore, uid: string, raw: unknown, now = new Date()): Promise<BookingLink> {
  if (isKidUid(uid)) throw new MessageError(403, "A child profile can't take bookings.");
  const user = (await db.doc(`users/${uid}`).get()).data();
  if (!user?.username) throw new MessageError(404, "Finish your profile first.");
  if (user.suspended === true) throw new MessageError(403, "Your account can't take bookings right now.");
  const c = cleanLink(raw);
  if (!c.ok) throw new MessageError(400, c.error);
  // Strangers book through it, so it's for adults (teen mode only takes messages from people they follow).
  if (c.value.enabled && (user.teen === true || user.keepDmFollowers === true)) throw new MessageError(403, "Booking links are for members 18 and over whose messages are open to everyone.");
  const link: BookingLink = { uid, username: String(user.username), ...c.value, updatedAt: now.toISOString() };
  await db.doc(`bookingLinks/${uid}`).set(link);
  return link;
}

// The public page and its share card. null when there's no such member or the link is off.
export async function publicLink(db: Firestore, username: string, now = Date.now()): Promise<PublicLink | null> {
  const found = await userByUsername(db, username);
  if (!found) return null;
  const link = (await db.doc(`bookingLinks/${found.uid}`).get()).data() as BookingLink | undefined;
  if (!link?.enabled) return null;
  const u = found.user;
  const headline = [u.jobTitle, u.workplace].filter(Boolean).join(" · ") || String(u.bio ?? "").replace(/\s+/g, " ").slice(0, 120);
  return {
    username: String(u.username), displayName: String(u.displayName || u.username), avatar: String(u.avatar || ""), headline,
    title: link.title, about: link.about, minutes: link.minutes, kind: link.kind, noticeHours: link.noticeHours, aheadDays: link.aheadDays,
    dates: openDates(link, now),
    version: (link.updatedAt || "").replace(/[^0-9]/g, "").slice(0, 14),
  };
}

// A booked start is taken while its call is still on: not cancelled by the visitor, not declined by the member.
async function takenAmong(db: Firestore, uid: string, starts: string[]): Promise<Set<string>> {
  if (!starts.length) return new Set();
  const locks = await db.getAll(...starts.map((s) => db.doc(`bookLocks/${lockId(uid, s)}`)));
  const held = locks.map((l, i) => ({ start: starts[i], call: l.data()?.callId as string | undefined })).filter((x) => x.call);
  if (!held.length) return new Set();
  const calls = await db.getAll(...held.map((h) => db.doc(`scheduledCalls/${h.call}`)));
  return new Set(held.filter((_, i) => stillOn(calls[i].data() as ScheduledCallDoc | undefined, uid)).map((h) => h.start));
}
const stillOn = (d: ScheduledCallDoc | undefined, host: string) => !!d && d.status === "scheduled" && d.rsvp?.[host] !== "no";

export async function openSlots(db: Firestore, username: string, date: string, now = Date.now()): Promise<{ slots: string[] }> {
  const found = await userByUsername(db, username);
  const link = found ? (await db.doc(`bookingLinks/${found.uid}`).get()).data() as BookingLink | undefined : undefined;
  if (!found || !link?.enabled) throw new MessageError(404, "This booking link isn't open.");
  const all = slotsOn(link, date, new Set(), now);
  const taken = await takenAmong(db, found.uid, all);
  return { slots: all.filter((s) => !taken.has(s)) };
}

const newCallId = (now: Date) => `sc_${now.getTime().toString(36)}${randomBytes(4).toString("hex")}`;

// POST { username, startsAt, note? } as the signed-in visitor. The time must be one the link offers and free; the start is held in a
// transaction first, so two people can't take the same time. Returns the chat it went to.
export async function bookCall(db: Firestore, visitorUid: string, raw: Record<string, unknown>, now = new Date(), deps: BookDeps = defaultDeps()): Promise<{ id: string; conversationId: string; messageId: string; startsAt: string }> {
  if (isKidUid(visitorUid)) throw new MessageError(403, "A child profile can't book calls.");
  const found = await userByUsername(db, String(raw.username ?? ""));
  const link = found ? (await db.doc(`bookingLinks/${found.uid}`).get()).data() as BookingLink | undefined : undefined;
  if (!found || !link?.enabled) throw new MessageError(404, "This booking link isn't open.");
  const host = found.uid;
  if (host === visitorUid) throw new MessageError(400, "This is your own booking link. Share it, and people can book you.");
  const t = Date.parse(String(raw.startsAt ?? ""));
  const startsAt = Number.isFinite(t) ? new Date(t).toISOString() : "";
  if (!startsAt || !offered(link, startsAt, now.getTime())) throw new MessageError(409, "That time isn't open any more. Pick another.");
  const me = (await db.doc(`users/${visitorUid}`).get()).data();
  if (!me?.username) throw new MessageError(403, "Finish your #NotesApp account first.");
  if (me.suspended === true) throw new MessageError(403, "Your account can't book calls right now.");

  // At most BOOK_UPCOMING_MAX upcoming calls with the same member from one visitor (one equality on cid: no composite index).
  const cid = conversationId(visitorUid, host);
  const mine = await db.collection("scheduledCalls").where("cid", "==", cid).limit(200).get();
  const upcoming = mine.docs.map((d) => d.data() as ScheduledCallDoc & { booked?: boolean }).filter((d) => d.booked && d.by === visitorUid && stillOn(d, host) && Date.parse(d.startsAt) > now.getTime());
  if (upcoming.length >= BOOK_UPCOMING_MAX) throw new MessageError(429, `You already have ${upcoming.length} calls booked with ${found.user.displayName ?? "this member"}. Have those first, or cancel one in your chat.`);

  const id = newCallId(now);
  const lockRef = db.doc(`bookLocks/${lockId(host, startsAt)}`);
  await db.runTransaction(async (tx) => {
    const lock = (await tx.get(lockRef)).data();
    if (lock?.callId) {
      const prev = (await tx.get(db.doc(`scheduledCalls/${lock.callId}`))).data() as ScheduledCallDoc | undefined;
      if (stillOn(prev, host)) throw new MessageError(409, "Someone has just booked that time. Pick another.");
    }
    tx.set(lockRef, { hostUid: host, visitorUid, startsAt, callId: id, at: now.toISOString() });
  });

  const card: ScheduledCallCard & { booked: true } = {
    id, kind: link.kind, startsAt, minutes: link.minutes, topic: link.title.slice(0, 80),
    by: visitorUid, byName: String(me.displayName ?? "A member"), group: false, status: "scheduled", rsvp: { [host]: "yes" }, booked: true,
  };
  let sent: { conversationId: string; messageId: string };
  try {
    sent = await sendMessage(db, visitorUid, host, { text: cardText(card), scheduledCall: card }, now, deps.bell, deps.alerts);
  } catch (e) {
    await lockRef.delete().catch(() => {});
    throw e;
  }
  const doc: ScheduledCallDoc & { booked: true; hostUid: string } = { ...card, cid: sent.conversationId, messageId: sent.messageId, memberUids: [visitorUid, host], createdAt: now.toISOString(), hostUid: host };
  await db.doc(`scheduledCalls/${id}`).set(doc);
  const note = cleanNote(raw.note);
  if (note) await sendMessage(db, visitorUid, host, { text: note }, new Date(now.getTime() + 1), async () => {}, deps.alerts).catch(() => {});
  // The member hears about it as a booking, not only as a message.
  await deps.bell({ uid: host, type: "message", linkHref: `/messages/${sent.conversationId}`, message: `${card.byName} booked a ${kindWord(card.kind).toLowerCase()} with you: ${lagosWhen(startsAt)}${link.title ? ` · ${link.title}` : ""}` }).catch(() => {});
  return { id, ...sent, startsAt };
}

// For tests and the page: today in Lagos.
export const todayInLagos = (now = Date.now()) => lagosDate(now);
