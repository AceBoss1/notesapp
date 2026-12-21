import type { Firestore } from "firebase-admin/firestore";
import { contactCardFrom, contactCardTarget, type ContactCard } from "./contact-card";
import { BOOK_PATH } from "./book-call";
import { applyStaffCard } from "./staff-cards-server";

// Server side of a contact card in a chat (lib/contact-card.ts). The card is read from the public profile each time it's drawn.
export async function contactCardFor(db: Firestore, uid: string, origin: string): Promise<ContactCard | null> {
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return null;
  const [u, link] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`bookingLinks/${uid}`).get()]);
  const card = contactCardFrom(uid, u.data(), origin);
  if (!card) return null;
  // Book a call on the card (owner, 21 Dec 2026): when they have a Book a call link that's on (lib/book-call-server.ts publicLink), the
  // card leads to it.
  if (link.data()?.enabled === true) card.bookPath = `${BOOK_PATH}/${encodeURIComponent(card.username)}`;
  // A member who turned on their organisation's staff card shows it (lib/staff-cards-server.ts).
  return applyStaffCard(db, card);
}

// Whose card a message will carry, checked when it's sent: any profile whose card can be shown, as with sharing a profile link.
// Their uid and name (the name only goes into the chat list's preview line), or null.
export async function findContactCard(db: Firestore, raw: unknown): Promise<{ uid: string; name: string } | null> {
  const t = contactCardTarget(raw);
  if (!t) return null;
  const uid = "uid" in t ? t.uid : String((await db.doc(`usernames/${t.username}`).get()).data()?.uid ?? "");
  const card = uid ? await contactCardFor(db, uid, "") : null;
  return card ? { uid, name: card.name } : null;
}
