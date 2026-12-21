import type { Firestore } from "firebase-admin/firestore";
import { contactCardFrom, contactCardTarget, type ContactCard } from "./contact-card";

// Server side of a contact card in a chat (lib/contact-card.ts). The card is read from the public profile each time it's drawn.
export async function contactCardFor(db: Firestore, uid: string, origin: string): Promise<ContactCard | null> {
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return null;
  return contactCardFrom(uid, (await db.doc(`users/${uid}`).get()).data(), origin);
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
