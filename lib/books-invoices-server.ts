import { randomBytes } from "crypto";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { SITE_URL, ROOT_DOMAIN } from "./host";
import { makeTicketCode } from "./tickets";
import { sendEmail } from "./email";
import { getUserEmail } from "./firebase-admin";
import { cleanName, cleanText, lagosDay, naira, waLink, waPhone, type Party } from "./books";
import { BooksError, recordSale, saveParty, statementUrl, voidEntry, type Ctx } from "./books-server";
import {
  InvoiceInputError, KIND_LABEL, cleanInvoice, invoiceNumber, invoiceState, invoiceText, paidOf,
  type BookInvoice, type InvoiceKind, type InvoiceState,
} from "./books-invoices";

// Invoices and proformas on the server (the rules are lib/books-invoices.ts). Server-only in firestore.rules, like the rest of the books:
//
//   bookInvoices/{id}  a draft, a sent invoice or proforma, or a voided one. The seller's counters (INV and PF) are on bookSettings/{uid}.
//
// Who: the owner, an organisation's admins and managers (lib/books.ts can, act "invoices"). Cashiers record sales and don't see them.
const COL = "bookInvoices";
export const invoiceUrl = (code: string) => `${SITE_URL}/bill/${code}`; // /invoice/<id> is the Team hub client invoice
const iso = (d: Date) => d.toISOString();
const newCode = () => makeTicketCode((n) => randomBytes(n));
const invOf = (d: DocumentSnapshot): BookInvoice => ({ ...(d.data() as Omit<BookInvoice, "id">), id: d.id });
const shopOf = (p: { displayName?: string; username?: string } | undefined) => p?.displayName || (p?.username ? `@${p.username}` : "My shop");
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
type Sale = { owesKobo: number; settledKobo?: number; paidKobo?: number; voidedAt?: string };

async function mine(c: Ctx, id: string): Promise<BookInvoice> {
  const s = id ? await c.db.doc(`${COL}/${id}`).get() : null;
  if (!s?.exists || s.data()?.ownerUid !== c.owner) throw new BooksError(404, "Invoice not found.");
  return invOf(s);
}
async function customer(c: Ctx, raw: Record<string, unknown>): Promise<Party> {
  if (typeof raw.partyId === "string" && raw.partyId) {
    const s = await c.db.doc(`bookParties/${raw.partyId}`).get();
    if (!s.exists || s.data()?.ownerUid !== c.owner || s.data()?.kind !== "customer") throw new BooksError(404, "Customer not found.");
    return { ...(s.data() as Omit<Party, "id">), id: s.id };
  }
  const p = (raw.party && typeof raw.party === "object" ? raw.party : {}) as Record<string, unknown>;
  if (!cleanName(p.name)) throw new BooksError(400, "Who is it for? Choose or add the customer.");
  return saveParty(c, { ...p, kind: "customer" });
}

// ---- Drafts: make or change one ----
export async function saveInvoice(c: Ctx, raw: Record<string, unknown>): Promise<BookInvoice> {
  let clean;
  try { clean = cleanInvoice(raw, c.today); } catch (e) { if (e instanceof InvoiceInputError) throw new BooksError(400, e.message); throw e; }
  const id = typeof raw.id === "string" ? raw.id : "";
  const cur = id ? await mine(c, id) : null;
  if (cur && cur.status !== "draft") throw new BooksError(409, "It has been sent, so it can't be changed. Void it and send a new one.");
  if (cur && cur.kind !== clean.kind) throw new BooksError(400, "A draft keeps its kind. Start a new one instead.");
  const party = await customer(c, raw);
  const fields = {
    kind: clean.kind, partyId: party.id, partyName: party.name, lines: clean.lines, totalKobo: clean.totalKobo,
    dueOn: clean.dueOn ?? "", validUntil: clean.validUntil ?? "", note: clean.note, updatedAt: iso(c.now),
  };
  if (cur) {
    await c.db.doc(`${COL}/${cur.id}`).update(fields);
    return { ...cur, ...fields };
  }
  const ref = c.db.collection(COL).doc();
  const doc = { ownerUid: c.owner, status: "draft" as const, createdAt: iso(c.now), createdBy: c.actor, ...fields };
  await ref.set(doc);
  return { ...doc, id: ref.id };
}

export async function deleteInvoice(c: Ctx, id: string): Promise<void> {
  const inv = await mine(c, id);
  if (inv.status !== "draft") throw new BooksError(409, "Only a draft can be deleted. Void a sent one instead.");
  await c.db.doc(`${COL}/${id}`).delete();
}

// ---- Send: give it its number and the customer's link. An invoice is booked as a sale on credit first. ----
export async function sendInvoice(c: Ctx, id: string): Promise<{ invoice: BookInvoice; link: string }> {
  const inv = await mine(c, id);
  if (inv.status === "sent" && inv.code) return { invoice: inv, link: invoiceUrl(inv.code) };
  if (inv.status !== "draft") throw new BooksError(409, "It was voided.");
  const day = inv.kind === "invoice" ? inv.dueOn : inv.validUntil;
  if (!day || day < c.today) throw new BooksError(400, inv.kind === "invoice" ? "The due date has passed. Change it, then send." : "The date it's valid until has passed. Change it, then send.");
  // The sale on credit (lib/books-server.ts recordSale): the customer owes it all, due on the due date. Its clientId makes it once only,
  // so sending again after a failure finds the same sale. The stock goes down now, as for any sale.
  let entryId = "";
  if (inv.kind === "invoice") {
    try {
      const sale = await recordSale(c, {
        clientId: `inv_${inv.id}`, method: "transfer", owes: true, paidKobo: 0, partyId: inv.partyId, dueOn: inv.dueOn,
        lines: inv.lines.map((l) => ({ ...(l.ref ? { ref: l.ref } : { title: l.title }), qty: l.qty, unitKobo: l.unitKobo })),
      });
      entryId = sale.entry.id;
    } catch (e) {
      if (e instanceof BooksError && /isn't in your store any more/.test(e.message)) throw new BooksError(400, `${e.message.replace(/^Line (\d+):.*/, "Line $1")}: that item isn't in your items any more. Change the draft, then send.`);
      throw e;
    }
  }
  const ref = c.db.doc(`${COL}/${inv.id}`), setRef = c.db.doc(`bookSettings/${c.owner}`);
  const code = newCode();
  const out = await c.db.runTransaction(async (t) => {
    const cur = invOf(await t.get(ref));
    if (cur.status !== "draft") return cur;
    const seq = ((await t.get(setRef)).data()?.invoiceSeq ?? {}) as Partial<Record<InvoiceKind, number>>;
    const n = (seq[inv.kind] ?? 0) + 1;
    const number = invoiceNumber(inv.kind, n);
    const add = { status: "sent" as const, number, code, issuedOn: c.today, sentAt: iso(c.now), sentBy: c.actor, ...(entryId ? { entryId } : {}) };
    t.set(setRef, { invoiceSeq: { ...seq, [inv.kind]: n } }, { merge: true });
    t.update(ref, add);
    if (entryId) t.update(c.db.doc(`bookEntries/${entryId}`), { note: `Invoice ${number}`, invoiceId: inv.id });
    return { ...cur, ...add };
  });
  return { invoice: out, link: invoiceUrl(out.code!) };
}

// ---- Share the link: WhatsApp on the seller's phone, or email and the bell for a customer on #NotesApp ----
export async function shareInvoice(c: Ctx, id: string, channel: "email" | "whatsapp", phoneRaw?: unknown): Promise<{ channel: string; url?: string; text: string; link: string }> {
  const inv = await mine(c, id);
  if (inv.status !== "sent" || !inv.code || !inv.number) throw new BooksError(400, inv.status === "void" ? "It was voided." : "Send it first.");
  const ps = await c.db.doc(`bookParties/${inv.partyId}`).get();
  const party = ps.exists ? ({ ...(ps.data() as Omit<Party, "id">), id: ps.id }) : null;
  const shop = shopOf(c.profile);
  const link = invoiceUrl(inv.code);
  const text = invoiceText({ kind: inv.kind, number: inv.number, customer: inv.partyName, shop, totalKobo: inv.totalKobo, dueOn: inv.dueOn || undefined, validUntil: inv.validUntil || undefined, link, domain: ROOT_DOMAIN });
  let url: string | undefined;
  if (channel === "email") {
    if (!party?.memberUid) throw new BooksError(400, "Only customers on #NotesApp get it by email. Send it by WhatsApp.");
    const to = await getUserEmail(party.memberUid);
    if (to) await sendEmail({ to, subject: `${KIND_LABEL[inv.kind]} ${inv.number} from ${shop}`, text: text.replace(/\n\n[\s\S]*$/, "\n\n#NotesApp"), action: { label: `See the ${inv.kind === "invoice" ? "invoice" : "proforma"}`, url: link }, bell: { uid: party.memberUid, type: "books", linkHref: `/bill/${inv.code}`, message: `${shop}: ${KIND_LABEL[inv.kind].toLowerCase()} ${inv.number} for ${naira(inv.totalKobo)}.` } });
  } else {
    const phone = waPhone(phoneRaw || party?.phone);
    if (!phone) throw new BooksError(400, "Enter the customer's WhatsApp number.");
    url = waLink(phone, text);
  }
  const ch = channel === "email" ? "email" : "whatsapp_link";
  await c.db.collection("bookReminders").add({ ownerUid: c.owner, partyId: inv.partyId, invoiceId: inv.id, kind: "invoice", channel: ch, at: iso(c.now), on: c.today, by: c.actor });
  return { channel: ch, url, text, link };
}

// ---- A proforma the customer agreed to becomes a draft invoice (the same customer, items and note; due in 7 days, to change) ----
export async function convertProforma(c: Ctx, id: string): Promise<BookInvoice> {
  const ref = c.db.doc(`${COL}/${id}`), next = c.db.collection(COL).doc();
  return c.db.runTransaction(async (t) => {
    const s = await t.get(ref);
    const pf = s.exists && s.data()?.ownerUid === c.owner ? invOf(s) : null;
    if (!pf || pf.kind !== "proforma") throw new BooksError(404, "Proforma not found.");
    if (pf.status !== "sent") throw new BooksError(409, pf.status === "void" ? "It was voided." : "Send the proforma first.");
    if (pf.convertedTo) { const done = await t.get(c.db.doc(`${COL}/${pf.convertedTo}`)); if (done.exists) return invOf(done); }
    const doc = {
      ownerUid: c.owner, kind: "invoice" as const, status: "draft" as const, partyId: pf.partyId, partyName: pf.partyName, lines: pf.lines, totalKobo: pf.totalKobo,
      dueOn: addDays(c.today, 7), validUntil: "", note: pf.note ?? "", fromProforma: pf.id, createdAt: iso(c.now), createdBy: c.actor, updatedAt: iso(c.now),
    };
    t.set(next, doc);
    t.update(ref, { convertedTo: next.id });
    return { ...doc, id: next.id };
  });
}

// ---- Void: a sent proforma, or a sent invoice with its sale (lib/books-server.ts voidEntry: not once any of it is paid back) ----
export async function voidInvoice(c: Ctx, id: string, reason: unknown): Promise<BookInvoice> {
  const why = cleanText(reason, 200);
  if (!why) throw new BooksError(400, "Say why (for example: the customer cancelled).");
  const inv = await mine(c, id);
  if (inv.status === "void") return inv;
  if (inv.status === "draft") throw new BooksError(400, "A draft isn't sent yet: delete it instead.");
  if (inv.entryId) await voidEntry(c, inv.entryId, `Invoice ${inv.number} voided: ${why}`);
  const add = { status: "void" as const, voidedAt: iso(c.now), voidedBy: c.actor, voidReason: why };
  await c.db.doc(`${COL}/${id}`).update(add);
  return { ...inv, ...add };
}

// ---- The Invoices tab: newest first, each with where it stands (from its sale for an invoice) ----
export type InvoiceRow = BookInvoice & { state: InvoiceState; paidKobo: number; link?: string };
export async function invoicesView(c: Ctx): Promise<{ invoices: InvoiceRow[]; today: string }> {
  const docs = (await c.db.collection(COL).where("ownerUid", "==", c.owner).get()).docs.map(invOf).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
  const ids = docs.filter((d) => d.entryId).map((d) => d.entryId!);
  const sales = new Map<string, Sale>((ids.length ? await c.db.getAll(...ids.map((e) => c.db.doc(`bookEntries/${e}`))) : []).filter((s) => s.exists).map((s) => [s.id, s.data() as Sale]));
  return {
    today: c.today,
    invoices: docs.map((d) => {
      const sale = d.entryId ? sales.get(d.entryId) : null;
      return { ...d, state: invoiceState(d, c.today, sale), paidKobo: paidOf(d, sale), ...(d.code && d.status !== "draft" ? { link: invoiceUrl(d.code) } : {}) };
    }),
  };
}

// ---- The customer's copy, /bill/<code> (no sign-in): no phone numbers or emails, ever ----
export async function publicInvoice(db: Firestore, code: string, now = new Date()) {
  if (!/^[2-9A-HJKMNP-Z]{10}$/.test(code)) return null;
  const s = await db.collection(COL).where("code", "==", code).limit(1).get();
  if (s.empty) return null;
  const inv = invOf(s.docs[0]);
  if (inv.status === "draft" || !inv.number) return null;
  const [shop, sale, party] = await Promise.all([
    db.doc(`users/${inv.ownerUid}`).get(),
    inv.entryId ? db.doc(`bookEntries/${inv.entryId}`).get() : Promise.resolve(null),
    db.doc(`bookParties/${inv.partyId}`).get(),
  ]);
  const p = shop.data() as { displayName?: string; username?: string; avatar?: string } | undefined;
  const saleData = sale?.exists ? (sale.data() as Sale) : null;
  const state = invoiceState(inv, lagosDay(now), saleData);
  const paidKobo = paidOf(inv, saleData);
  const owesKobo = inv.kind === "invoice" && state !== "void" ? Math.max(0, inv.totalKobo - paidKobo) : 0;
  const statementCode = owesKobo > 0 ? String(party.data()?.statementCode ?? "") : "";
  return {
    code, kind: inv.kind, number: inv.number, state, shopName: shopOf(p), shopUsername: String(p?.username ?? ""), shopLogo: String(p?.avatar ?? ""),
    customer: inv.partyName, lines: inv.lines.map((l) => ({ title: l.title, qty: l.qty, unitKobo: l.unitKobo })), totalKobo: inv.totalKobo, paidKobo, owesKobo,
    issuedOn: inv.issuedOn ?? "", dueOn: inv.dueOn || undefined, validUntil: inv.validUntil || undefined, note: inv.note || undefined,
    ...(statementCode ? { payUrl: statementUrl(statementCode) } : {}),
  };
}
