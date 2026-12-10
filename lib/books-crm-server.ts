import { randomBytes } from "node:crypto";
import type { DocumentData } from "firebase-admin/firestore";
import { BooksError, saveParty, type Ctx } from "./books-server";
import { invoicesView } from "./books-invoices-server";
import {
  CrmInputError, NOTES_KEPT, activityFor, buildCustomers, cleanNote, cleanTags, crmDocId, dayOf, isCrmKey,
  type CrmBooking, type CrmExtra, type CrmInvoice, type CrmKey, type CrmMember, type CrmNote, type CrmOrder, type CrmParty, type CrmSale,
} from "./books-crm";

// Customers in Business books (lib/books-crm.ts): the list, one customer's page, and the seller's tags and notes (bookCrm/{owner}_{key},
// server-only). Reads the seller's own records only: their books customers and sales, invoices, the store orders placed with them and
// the sessions booked with them. Nothing here writes to a sale, an order or a booking. Owners, admins and managers (act "crm").
const CRM = "bookCrm";
const iso = (d: Date) => d.toISOString();
const MEMBERS_MAX = 400;

async function records(c: Ctx) {
  const { db, owner } = c;
  const [parties, sales, orders, bookings, inv, extras] = await Promise.all([
    db.collection("bookParties").where("ownerUid", "==", owner).where("kind", "==", "customer").get(),
    db.collection("bookEntries").where("ownerUid", "==", owner).where("kind", "in", ["sale", "refund"]).get(),
    db.collection("storeOrders").where("sellerUid", "==", owner).get(),
    db.collection("bookings").where("publisherUid", "==", owner).get(),
    invoicesView(c),
    db.collection(CRM).where("ownerUid", "==", owner).get(),
  ]);
  const P: CrmParty[] = parties.docs.map((d) => {
    const p = d.data();
    return { id: d.id, name: String(p.name ?? ""), phone: p.phone || undefined, memberUid: p.memberUid || undefined, memberUsername: p.memberUsername || undefined, email: p.email || undefined, balanceKobo: Number(p.balanceKobo ?? 0), createdAt: String(p.createdAt ?? "") };
  });
  const S: CrmSale[] = sales.docs.filter((d) => !d.data().voidedAt).map((d) => {
    const e = d.data();
    return {
      id: d.id, partyId: e.partyId || undefined, on: String(e.on ?? ""), totalKobo: Number(e.totalKobo ?? 0), owesKobo: Number(e.owesKobo ?? 0), settledKobo: Number(e.settledKobo ?? 0),
      titles: ((e.lines ?? []) as DocumentData[]).map((l) => String(l.title ?? "")).filter(Boolean).slice(0, 4), source: String(e.source ?? ""), receiptCode: e.receiptCode || undefined, ...(e.kind === "refund" ? { refund: true } : {}),
    };
  });
  const O: CrmOrder[] = orders.docs.map((d) => d.data()).filter((o) => o.buyerUid).map((o) => ({
    reference: String(o.reference ?? ""), buyerUid: String(o.buyerUid), buyerEmail: o.buyerEmail || undefined, buyerName: String(o.address?.fullName ?? ""), buyerPhone: o.address?.phone || undefined,
    on: dayOf(String(o.paidAt ?? iso(c.now))), amountKobo: Number(o.amountKobo ?? 0), itemTitle: String(o.itemTitle ?? "An item"), quantity: Number(o.quantity ?? 1), status: String(o.status ?? ""),
  }));
  const B: CrmBooking[] = bookings.docs.map((d) => ({ ...d.data(), _id: d.id })).filter((b: DocumentData) => b.clientUid).map((b: DocumentData) => ({
    reference: String(b.reference ?? b._id), clientUid: String(b.clientUid), clientEmail: b.clientEmail || undefined, on: String(b.date ?? dayOf(String(b.startsAt ?? iso(c.now)))),
    amountKobo: Number(b.amountKobo ?? 0), minutes: Number(b.minutes ?? 0), slot: String(b.slot ?? ""), status: String(b.status ?? ""),
  }));
  const I: CrmInvoice[] = inv.invoices.map((r) => ({ id: r.id, partyId: r.partyId, number: r.number, kind: r.kind, state: r.state, totalKobo: r.totalKobo, on: r.issuedOn ?? dayOf(r.createdAt) }));
  const X: CrmExtra[] = extras.docs.map((d) => d.data()).filter((e) => isCrmKey(e.key)).map((e) => ({ key: e.key as CrmKey, tags: (e.tags ?? []) as string[], notes: (e.notes ?? []) as CrmNote[] }));
  // Names for members who bought or booked: their public name and username, never their email.
  const uids = [...new Set([...O.map((o) => o.buyerUid), ...B.map((b) => b.clientUid)])].filter((u) => !P.some((p) => p.memberUid === u)).slice(0, MEMBERS_MAX);
  const users = uids.length ? await db.getAll(...uids.map((u) => db.doc(`users/${u}`))) : [];
  const M: CrmMember[] = users.filter((u) => u.exists).map((u) => ({ uid: u.id, name: String(u.data()?.displayName ?? ""), username: String(u.data()?.username ?? "") }));
  return { parties: P, sales: S, orders: O, bookings: B, invoices: I, members: M, extras: X };
}

export async function customersView(c: Ctx) {
  const r = await records(c);
  return { customers: buildCustomers(r), today: c.today };
}

export async function customerDetail(c: Ctx, key: unknown) {
  if (!isCrmKey(key)) throw new BooksError(400, "Which customer?");
  const r = await records(c);
  const row = buildCustomers(r).find((x) => x.key === key);
  if (!row) throw new BooksError(404, "Customer not found.");
  const notes = r.extras.find((e) => e.key === key)?.notes ?? [];
  return { customer: row, activity: activityFor(key, r).slice(0, 200), notes: [...notes].sort((a, b) => b.at.localeCompare(a.at)), today: c.today };
}

// The customer must be one of this seller's: a books customer of theirs, or a member who bought or booked with them.
async function ownKey(c: Ctx, key: unknown): Promise<CrmKey> {
  if (!isCrmKey(key)) throw new BooksError(400, "Which customer?");
  if (key.startsWith("p:")) {
    const s = await c.db.doc(`bookParties/${key.slice(2)}`).get();
    if (!s.exists || s.data()?.ownerUid !== c.owner || s.data()?.kind !== "customer") throw new BooksError(404, "Customer not found.");
    return key;
  }
  const uid = key.slice(2);
  const [o, b] = await Promise.all([
    c.db.collection("storeOrders").where("sellerUid", "==", c.owner).where("buyerUid", "==", uid).limit(1).get(),
    c.db.collection("bookings").where("publisherUid", "==", c.owner).where("clientUid", "==", uid).limit(1).get(),
  ]);
  if (o.empty && b.empty) throw new BooksError(404, "Customer not found.");
  return key;
}

const wrap = async <T>(f: () => Promise<T>): Promise<T> => {
  try { return await f(); } catch (e) { if (e instanceof CrmInputError) throw new BooksError(400, e.message); throw e; }
};

export async function setCustomerTags(c: Ctx, key: unknown, tags: unknown) {
  return wrap(async () => {
    const k = await ownKey(c, key);
    const clean = cleanTags(tags);
    await c.db.doc(`${CRM}/${crmDocId(c.owner, k)}`).set({ ownerUid: c.owner, key: k, tags: clean, updatedAt: iso(c.now) }, { merge: true });
    return { key: k, tags: clean };
  });
}

export async function addCustomerNote(c: Ctx, key: unknown, text: unknown) {
  return wrap(async () => {
    const k = await ownKey(c, key);
    const clean = cleanNote(text);
    const me = c.actor === c.owner ? c.profile : (await c.db.doc(`users/${c.actor}`).get()).data() ?? {};
    const byName = String(me.displayName || (me.username ? `@${me.username}` : "Staff")).slice(0, 80);
    const note: CrmNote = { id: randomBytes(6).toString("hex"), at: iso(c.now), by: c.actor, byName, text: clean };
    const ref = c.db.doc(`${CRM}/${crmDocId(c.owner, k)}`);
    await c.db.runTransaction(async (t) => {
      const cur = (await t.get(ref)).data();
      const notes = [...((cur?.notes ?? []) as CrmNote[]), note].slice(-NOTES_KEPT);
      t.set(ref, { ownerUid: c.owner, key: k, tags: cur?.tags ?? [], notes, updatedAt: iso(c.now) }, { merge: true });
    });
    return { note };
  });
}

// Anyone who can see the customers can remove a note: the owner, admins and managers keep the books together.
export async function deleteCustomerNote(c: Ctx, key: unknown, noteId: unknown) {
  const k = await ownKey(c, key);
  const ref = c.db.doc(`${CRM}/${crmDocId(c.owner, k)}`);
  const removed = await c.db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    const notes = (cur?.notes ?? []) as CrmNote[];
    const left = notes.filter((n) => n.id !== noteId);
    if (left.length === notes.length) return false;
    t.update(ref, { notes: left, updatedAt: iso(c.now) });
    return true;
  });
  if (!removed) throw new BooksError(404, "Note not found.");
  return { removed: true };
}

// A member who bought online or booked a session, added to the books' customers (so they can be invoiced, sold to on credit and
// reminded). Their tags and notes come with them.
export async function addMemberAsCustomer(c: Ctx, key: unknown) {
  const k = await ownKey(c, key);
  if (!k.startsWith("m:")) throw new BooksError(400, "That customer is already in your books.");
  const linked = await c.db.collection("bookParties").where("ownerUid", "==", c.owner).where("memberUid", "==", k.slice(2)).limit(1).get();
  if (!linked.empty) throw new BooksError(400, "That customer is already in your books.");
  const u = await c.db.doc(`users/${k.slice(2)}`).get();
  const username = String(u.data()?.username ?? "");
  if (!u.exists || !username) throw new BooksError(404, "That member's account isn't there any more.");
  const party = await saveParty(c, { kind: "customer", name: String(u.data()?.displayName || `@${username}`), username });
  const to: CrmKey = `p:${party.id}`;
  const from = c.db.doc(`${CRM}/${crmDocId(c.owner, k)}`);
  const dest = c.db.doc(`${CRM}/${crmDocId(c.owner, to)}`);
  await c.db.runTransaction(async (t) => {
    const [a, b] = await Promise.all([t.get(from), t.get(dest)]);
    if (!a.exists) return;
    const tags = [...new Set([...((b.data()?.tags ?? []) as string[]), ...((a.data()?.tags ?? []) as string[])])].slice(0, 10);
    const notes = [...((b.data()?.notes ?? []) as CrmNote[]), ...((a.data()?.notes ?? []) as CrmNote[])].sort((x, y) => x.at.localeCompare(y.at)).slice(-NOTES_KEPT);
    t.set(dest, { ownerUid: c.owner, key: to, tags, notes, updatedAt: iso(c.now) }, { merge: true });
    t.delete(from);
  });
  return { key: to, partyId: party.id };
}
