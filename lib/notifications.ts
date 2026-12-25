import {
  addDoc,
  collection,
  doc,
  updateDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  getDocs,
  startAfter,
  Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { api } from "./moments-client";

const NOTIFICATIONS = "notifications";

export type NotificationType =
  | "like"
  | "comment"
  | "reply"
  | "new_post"
  | "suspended"
  | "unsuspended"
  | "appeal_rejected"
  | "role_changed"
  | "gift"
  | "coauthor"
  | "stock"
  | "badge"
  | "order" // store order updates (buyer and seller)
  | "merch" // official merch pre-orders
  | "booking"
  | "ad" // advertiser campaigns
  | "plan" // Pro/Business plans and trials
  | "org" // organisation verification and invitations
  | "message" // a new direct message
  | "moment" // a reply or reshare of a moment
  | "review" // a review or a seller reply on a store item
  | "recommendation" // someone wrote you a recommendation
  | "mention" // someone @mentioned you in public: a comment, a journal, a moment, a review (never a chat)
  | "course" // Notes Academy: a co-tutor invitation, a course sale
  | "team" // the team hub: a comment on your work, the morning summary
  | "community" // communities: join requests, approvals, announcements in General, comments on your posts
  | "ventures" // NotesApp Ventures (Rewrite the Playbook): a pitch received, read, shortlisted, picked or not
  | "partners" // NotesApp Partner Network: applications, tiers, requests to experts, member verification
  | "job" // Notes Jobs: an application moved on, an invitation to apply, a job that matches you (with "I need a job" on)
  | "event" // events: reminders 24 hours and 1 hour before, and changes to an event you said you'd go to
  | "coupon" // a saved coupon (My coupons) ending soon
  | "announcement" // news from #NotesApp to every member (Admin → Announcements)
  | "volunteer" // a Naija Exam Prep reviewer sign-up: received, approved
  | "books" // Business books: a shop's receipt, a reminder of money owed, or the waitlist (lib/books-server.ts)
  | "devices" // Notes Smart Devices (NotesPhone, Anya): a reservation was saved (lib/leads-server.ts submitDeviceReservation)
  | "hotel" // the Hotel kit: a booking, an order, late money, a request (lib/hotel-server.ts)
  | "referral" // the monthly referrals and affiliate report
  | "challenge" // the #1MillionNairaNotesAppChallenge: unlocked, a win, a prize, a pick (lib/challenge-server.ts)
  | "reminder" // a private reminder that never says what it's about (My Cycle, lib/cycle-server.ts)
  | "arcade" // Notes Arcade: you placed in a tournament (lib/arcade/tournaments-server.ts tellWinners; owner, 24 Nov 2026)
  | "content_check" // AI content checks: a post held or blocked, a review decided (lib/content-checks-server.ts)
  | "subscribe" // NotesCube: someone subscribed to your channel (lib/cube/channels-server.ts)
  | "follow" // someone followed you: one a day that counts up (lib/clockit-notices-server.ts tellFollows)
  | "nana"; // Nana's inbox: something needs the member, or Nana did something for them (lib/agents)

export type AppNotification = {
  id: string;
  recipientUid: string;
  type: NotificationType;
  message: string;
  read: boolean;
  createdAt: string;
  actorUsername?: string;
  actorDisplayName?: string;
  actorAvatar?: string;
  // An animated gift (lib/gift-catalogue.ts): its drawing shows in the bell and plays when tapped.
  giftAnim?: string;
  giftQty?: number;
  // Where clicking the notification goes. For like/comment/reply/
  // new_post this is a journal entry; for moderation types it's the
  // recipient's own profile.
  linkHref?: string;
  // ClockIt-Na's own notifications carry `app: "clockit"` and the fields in lib/clockit-notices.ts (NoticeFields).
  app?: "clockit";
  // One a member must not miss: it sits in "Needs you" on every tab until it's opened (lib/notice-groups.ts, set by the server).
  pin?: boolean;
  pinKey?: string;
  pinTitle?: string;
  pinText?: string;
  pinAct?: string;
};

// Notifications are written by the server only (firestore.rules lets browsers read their own and mark them read, never create):
// comments, replies and likes in lib/comments-server.ts, @mentions in lib/mentions-server.ts, moderation in /api/admin/notify,
// everything else through notifyBell in lib/email.ts. These two ask the server after the browser did its part.
export async function notifyLiked(noteId: string): Promise<void> {
  await api("/api/notify/like", { body: { noteId } });
}
export type ModerationNotice = "suspended" | "unsuspended" | "appeal_rejected" | "role_changed" | "tier_decision";
export async function notifyModeration(uid: string, kind: ModerationNotice): Promise<void> {
  await api("/api/admin/notify", { body: { uid, kind } });
}

// The bell listens to the newest BELL_LIVE; older ones are read a page at a time, only when someone asks (olderNotifications).
export const BELL_LIVE = 20;
// Live subscription — the bell needs real-time updates, not a one-shot fetch. Everyone on the page who asks for the same list shares one
// listener (the main bell and ClockIt-Na's, components/clockit/ClockitBell.tsx), so a second bell reads nothing more from Firestore. It
// stays open for a moment after the last one leaves, so moving between pages doesn't read the list again.
type Shared = { to: Set<(n: AppNotification[]) => void>; last: AppNotification[] | null; stop: Unsubscribe; closing?: ReturnType<typeof setTimeout> };
const shared = new Map<string, Shared>();
const LINGER_MS = 5_000;

export function subscribeToNotifications(
  uid: string,
  callback: (notifications: AppNotification[]) => void,
  max = BELL_LIVE
): Unsubscribe {
  const key = `${uid}|${max}`;
  let s = shared.get(key);
  if (s?.closing) { clearTimeout(s.closing); s.closing = undefined; }
  if (!s) {
    const mine: Shared = { to: new Set(), last: null, stop: () => {} };
    shared.set(key, mine);
    s = mine;
    const q = query(
      collection(db, NOTIFICATIONS),
      where("recipientUid", "==", uid),
      orderBy("createdAt", "desc"),
      limit(max)
    );
    mine.stop = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification);
      mine.last = list;
      mine.to.forEach((f) => f(list));
    }, () => { if (shared.get(key) === mine) shared.delete(key); }); // signed out, or refused: the next one to ask starts again
  }
  const entry = s;
  entry.to.add(callback);
  if (entry.last) callback(entry.last);
  return () => {
    entry.to.delete(callback);
    if (entry.to.size) return;
    entry.closing = setTimeout(() => {
      if (entry.to.size) return;
      entry.stop();
      if (shared.get(key) === entry) shared.delete(key);
    }, LINGER_MS);
  };
}

// A page of ClockIt-Na's own (lib/clockit-notices.ts), older than `before`: read straight from Firestore, so opening the page costs no
// function call. Needs the (recipientUid, app, createdAt) index; until it's deployed this throws and the page shows the live list alone.
export const CLOCKIT_PAGE = 25;
export async function clockitNotifications(uid: string, before?: string): Promise<{ list: AppNotification[]; more: boolean }> {
  const snap = await getDocs(query(
    collection(db, NOTIFICATIONS), where("recipientUid", "==", uid), where("app", "==", "clockit"), orderBy("createdAt", "desc"),
    ...(before ? [startAfter(before)] : []), limit(CLOCKIT_PAGE),
  ));
  return { list: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification), more: snap.size === CLOCKIT_PAGE };
}

// The unopened "Needs you" ones, however old: at most PINS_MAX, and with BELL_LIVE never more reads than the 30 the bell used to take.
// Equality filters only, so it needs no composite index.
export const PINS_MAX = 5;
export function subscribeToPins(uid: string, callback: (notifications: AppNotification[]) => void): Unsubscribe {
  const q = query(collection(db, NOTIFICATIONS), where("recipientUid", "==", uid), where("pin", "==", true), where("read", "==", false), limit(PINS_MAX));
  return onSnapshot(q, (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification)), (err) => {
    console.warn("[bell] pinned notifications", err.code);
    callback([]);
  });
}

// The page before `before` (a createdAt), newest first, straight from Firestore: no function call.
export const OLDER_PAGE = 30;
export async function olderNotifications(uid: string, before: string): Promise<{ list: AppNotification[]; more: boolean }> {
  const snap = await getDocs(query(collection(db, NOTIFICATIONS), where("recipientUid", "==", uid), orderBy("createdAt", "desc"), startAfter(before), limit(OLDER_PAGE)));
  return { list: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification), more: snap.size === OLDER_PAGE };
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, NOTIFICATIONS, id), { read: true });
}

export async function markAllRead(notifications: AppNotification[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.forEach((n) => batch.update(doc(db, NOTIFICATIONS, n.id), { read: true }));
  await batch.commit();
}
