// Server side of the digital card's records (lib/card-contacts.ts).
//
// cardContacts/{ownerUid}/met/{otherUid}: { uid, at, where: "card" | "qr" | "nfc", note? }: the people a member has met through a card.
// cardStats/{uid}_{yyyymmdd}: { uid, day, open: { qr, nfc, link }, save, exchange }: a member's card, counted per day. Never an IP or who
// it was: the one-a-day check per visitor is done in passing (lib/rate-limit.ts), as the other view counters do.
// Both are server only (firestore.rules: no client access); members read theirs through /api/cc/contacts.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { MessageError, sendMessage, type Alerts, type Notify } from "./messages-server";
import { notifyBell } from "./email";
import { contactCardFor, findContactCard } from "./contact-card-server";
import {
  MET_LIST_MAX, STATS_DAYS, cardTotals, cleanMetNote, lastDays, metWhere,
  type CardEvent, type CardSource, type CardStatsDay, type CardTotals, type MetDoc, type MetPerson,
} from "./card-contacts";

const metRef = (db: Firestore, owner: string, other: string) => db.doc(`cardContacts/${owner}/met/${other}`);
export const statsRef = (db: Firestore, uid: string, day: string) => db.doc(`cardStats/${uid}_${day}`);
const UID = /^[A-Za-z0-9_-]{1,128}$/;

export async function uidForUsername(db: Firestore, raw: unknown): Promise<string> {
  const username = String(raw ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(username)) return "";
  return String((await db.doc(`usernames/${username}`).get()).data()?.uid ?? "");
}

// ---- scan counts ----

// Adds one to the owner's day. `once(key)` answers whether this visitor already counted this today (the route passes a rate-limit check
// keyed by the visitor: their uid, or the address the request came from, held only for the day and never stored here). The owner's own
// visits aren't counted.
export async function countCardEvent(
  db: Firestore, ownerUid: string, event: CardEvent, source: CardSource,
  opts: { visitor?: string; viewerUid?: string; once?: (key: string) => Promise<boolean>; now?: Date } = {},
): Promise<boolean> {
  if (!ownerUid || !UID.test(ownerUid)) return false;
  if (opts.viewerUid && opts.viewerUid === ownerUid) return false;
  if (opts.once && opts.visitor && !(await opts.once(`${opts.visitor}:${ownerUid}:${event}`))) return false;
  const now = opts.now ?? new Date();
  const day = now.toISOString().slice(0, 10).replace(/-/g, "");
  const inc = FieldValue.increment(1);
  const data = event === "open" ? { open: { [source]: inc } } : { [event]: inc };
  await statsRef(db, ownerUid, day).set({ uid: ownerUid, day, ...data }, { merge: true });
  return true;
}

export async function cardStatsFor(db: Firestore, uid: string, now = new Date(), span = STATS_DAYS): Promise<CardTotals> {
  const snaps = await db.getAll(...lastDays(now, span).map((d) => statsRef(db, uid, d)));
  return cardTotals(snaps.map((s) => s.data() as CardStatsDay | undefined), span);
}

// ---- Exchange contacts ----

export type ExchangeResult = { sent: boolean; already: boolean; conversationId?: string };

// The visitor sends the card's owner their own contact card (a chat message through sendMessage, so blocks, teen mode, suspensions and
// #NotesApp's account are all checked there), and each goes on the other's list. Doing it again doesn't send a second card while both are
// still on each other's lists. The route adds the per-minute message limit and its own.
export async function exchangeContacts(
  db: Firestore, visitorUid: string, ownerUsername: unknown, source: CardSource, now = new Date(),
  notify: Notify = notifyBell, alerts?: Alerts,
): Promise<ExchangeResult> {
  const ownerUid = await uidForUsername(db, ownerUsername);
  if (!ownerUid || !(await contactCardFor(db, ownerUid, ""))) throw new MessageError(404, "That card wasn't found.");
  if (ownerUid === visitorUid) throw new MessageError(400, "This is your own card.");
  if ((await db.doc(`users/${visitorUid}`).get()).data()?.suspended === true) throw new MessageError(403, "Your account can't do that right now.");
  if (!(await findContactCard(db, { uid: visitorUid }))) throw new MessageError(400, "Finish your profile first (a username and a name), so there's a card to send.");
  const [mine, theirs] = await Promise.all([metRef(db, visitorUid, ownerUid).get(), metRef(db, ownerUid, visitorUid).get()]);
  if (mine.exists && theirs.exists) return { sent: false, already: true };

  const sent = await sendMessage(db, visitorUid, ownerUid, { text: "", contactCard: { uid: visitorUid } }, now, notify, alerts);
  const where = metWhere(source), at = now.toISOString();
  const batch = db.batch();
  if (!theirs.exists) batch.set(metRef(db, ownerUid, visitorUid), { uid: visitorUid, at, where } satisfies MetDoc);
  if (!mine.exists) batch.set(metRef(db, visitorUid, ownerUid), { uid: ownerUid, at, where } satisfies MetDoc);
  await batch.commit();
  await countCardEvent(db, ownerUid, "exchange", source, { now }).catch(() => false);
  return { sent: true, already: false, conversationId: sent.conversationId };
}

// Whether the viewer already has the card's owner on their list (the card page says "Contacts exchanged").
export async function haveMet(db: Firestore, viewerUid: string, ownerUsername: unknown): Promise<boolean> {
  const ownerUid = await uidForUsername(db, ownerUsername);
  return !!ownerUid && (await metRef(db, viewerUid, ownerUid).get()).exists;
}

// ---- People I've met ----

export async function peopleMet(db: Firestore, uid: string, origin = ""): Promise<MetPerson[]> {
  const snap = await db.collection(`cardContacts/${uid}/met`).orderBy("at", "desc").limit(MET_LIST_MAX).get();
  return Promise.all(snap.docs.map(async (d) => {
    const m = d.data() as MetDoc;
    return { uid: d.id, at: String(m.at ?? ""), where: m.where ?? "card", ...(m.note ? { note: m.note } : {}), card: await contactCardFor(db, d.id, origin).catch(() => null) };
  }));
}

// Takes someone off your own list only; you stay on theirs.
export async function forgetPerson(db: Firestore, uid: string, other: unknown): Promise<void> {
  const o = String(other ?? "");
  if (!UID.test(o)) throw new MessageError(400, "Pick someone on your list.");
  await metRef(db, uid, o).delete();
}

export async function noteOn(db: Firestore, uid: string, other: unknown, note: unknown): Promise<string> {
  const o = String(other ?? "");
  if (!UID.test(o)) throw new MessageError(400, "Pick someone on your list.");
  const ref = metRef(db, uid, o);
  if (!(await ref.get()).exists) throw new MessageError(404, "They aren't on your list.");
  const clean = cleanMetNote(note);
  await ref.update({ note: clean || FieldValue.delete() });
  return clean;
}

// A deleted account (lib/account-server.ts): its own list and counters, and its place on the lists of the people it met.
export async function eraseCardContacts(db: Firestore, uid: string): Promise<number> {
  const mine = await db.collection(`cardContacts/${uid}/met`).get();
  const stats = await db.collection("cardStats").where("uid", "==", uid).get();
  const refs = [...mine.docs.map((d) => d.ref), ...mine.docs.map((d) => metRef(db, d.id, uid)), ...stats.docs.map((d) => d.ref)];
  for (let i = 0; i < refs.length; i += 400) {
    const b = db.batch();
    for (const r of refs.slice(i, i + 400)) b.delete(r);
    await b.commit();
  }
  return mine.size + stats.size;
}
