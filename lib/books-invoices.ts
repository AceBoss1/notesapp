// Invoices and proformas in Business books (docs/BUSINESS-BOOKS.md, "Invoices and proformas"). Pure: the kinds, the numbers, cleaning
// what the seller sends, where each one stands, and the WhatsApp message. The server side is lib/books-invoices-server.ts; the page is the
// Invoices tab of /profile/books, and the customer's copy is /bill/<code>.
//
// - A proforma is a quote: what the customer would pay, valid until a date. Nothing is booked. When they agree, it becomes an invoice.
// - An invoice is a bill. Sending it books the sale on credit in the books (a sale with the customer owing it all, due on its due date),
//   so the money owed, the reminders, the statement and Pay now all work as they do for any sale on credit. Paying it back is the
//   usual "payment received"; the invoice shows Part paid and Paid from that sale.
// - Drafts can be changed or deleted. A sent invoice can't be changed: void it (which voids its sale) and send a new one.
// - Numbers are given when a document is sent, one series each: INV-0001, PF-0001. A deleted draft leaves no gap.
import { MAX_LINES, cleanKobo, cleanQty, cleanText, firstName, footnote, isDay, linesTotal, naira, shortDate } from "./books";

export type InvoiceKind = "invoice" | "proforma";
export const INVOICE_KINDS: InvoiceKind[] = ["invoice", "proforma"];
export const isInvoiceKind = (v: unknown): v is InvoiceKind => v === "invoice" || v === "proforma";
export const KIND_LABEL: Record<InvoiceKind, string> = { invoice: "Invoice", proforma: "Proforma invoice" };
export const NOTE_MAX = 500;
export const MAX_VALID_DAYS = 366;

// A line: an item from the seller's items (ref, as in Record a sale, so the stock moves when the invoice is booked) or typed in.
export type InvoiceLine = { ref?: string; title: string; qty: number; unitKobo: number };
export type BookInvoice = {
  id: string; ownerUid: string; kind: InvoiceKind;
  number?: string; // INV-0001 / PF-0001, from when it's sent
  status: "draft" | "sent" | "void";
  partyId: string; partyName: string;
  lines: InvoiceLine[]; totalKobo: number;
  issuedOn?: string; // the day it was sent
  dueOn?: string; // invoices: when it's due
  validUntil?: string; // proformas: until when the prices hold
  note?: string; // terms, bank details for payment, anything else for the customer
  code?: string; // the customer's link, /invoice/<code>, from when it's sent
  entryId?: string; // invoices: the sale on credit booked when it was sent
  convertedTo?: string; // proformas: the invoice made from it
  fromProforma?: string; // invoices: the proforma it came from
  createdAt: string; createdBy: string; updatedAt: string; sentAt?: string; sentBy?: string;
  voidedAt?: string; voidedBy?: string; voidReason?: string;
};

export const invoiceNumber = (kind: InvoiceKind, n: number) => `${kind === "invoice" ? "INV" : "PF"}-${String(n).padStart(4, "0")}`;

// What the seller sends: the lines, the date and the note. Throws a plain message the page can show.
export class InvoiceInputError extends Error {}
export function cleanInvoice(raw: Record<string, unknown>, today: string): { kind: InvoiceKind; lines: InvoiceLine[]; totalKobo: number; dueOn?: string; validUntil?: string; note: string } {
  const kind = isInvoiceKind(raw.kind) ? raw.kind : null;
  if (!kind) throw new InvoiceInputError("Choose an invoice or a proforma.");
  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  if (!rawLines.length) throw new InvoiceInputError("Add at least one item.");
  if (rawLines.length > MAX_LINES) throw new InvoiceInputError(`Up to ${MAX_LINES} lines.`);
  const lines = rawLines.map((r, n): InvoiceLine => {
    const l = (r ?? {}) as Record<string, unknown>;
    const qty = cleanQty(l.qty);
    if (qty === null) throw new InvoiceInputError(`Line ${n + 1}: the quantity is a whole number, 1 or more.`);
    const unitKobo = cleanKobo(l.unitKobo);
    if (unitKobo === null) throw new InvoiceInputError(`Line ${n + 1}: enter the price in naira.`);
    const title = cleanText(l.title, 120);
    if (!title) throw new InvoiceInputError(`Line ${n + 1}: say what it is.`);
    const ref = typeof l.ref === "string" && /^[ib]:\S/.test(l.ref) && l.ref.length <= 300 ? l.ref : undefined; // checked against the items when booked
    return { ...(ref ? { ref } : {}), title, qty, unitKobo };
  });
  const totalKobo = linesTotal(lines);
  if (totalKobo <= 0) throw new InvoiceInputError("It comes to ₦0. Check the prices.");
  const day = kind === "invoice" ? raw.dueOn : raw.validUntil;
  if (!isDay(day)) throw new InvoiceInputError(kind === "invoice" ? "Choose when it's due." : "Choose until when the prices hold.");
  if (day < today) throw new InvoiceInputError(kind === "invoice" ? "The due date has already passed." : "That date has already passed.");
  const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days > MAX_VALID_DAYS) throw new InvoiceInputError("Choose a date within a year.");
  return { kind, lines, totalKobo, ...(kind === "invoice" ? { dueOn: day } : { validUntil: day }), note: cleanText(String(raw.note ?? "").replace(/\r?\n/g, " "), NOTE_MAX) };
}

// Where a document stands, for the list and the customer's copy. paid/owes come from the invoice's sale.
export type InvoiceState = "draft" | "sent" | "part_paid" | "paid" | "overdue" | "expired" | "converted" | "void";
export const STATE_LABEL: Record<InvoiceState, string> = { draft: "Draft", sent: "Sent", part_paid: "Part paid", paid: "Paid", overdue: "Overdue", expired: "Expired", converted: "Now an invoice", void: "Void" };
export function invoiceState(inv: Pick<BookInvoice, "kind" | "status" | "dueOn" | "validUntil" | "convertedTo" | "totalKobo">, today: string, sale?: { owesKobo: number; settledKobo?: number; voidedAt?: string } | null): InvoiceState {
  if (inv.status === "void") return "void";
  if (inv.status === "draft") return "draft";
  if (inv.kind === "proforma") return inv.convertedTo ? "converted" : inv.validUntil && inv.validUntil < today ? "expired" : "sent";
  if (sale?.voidedAt) return "void";
  const open = sale ? Math.max(0, sale.owesKobo - (sale.settledKobo || 0)) : inv.totalKobo;
  if (open === 0) return "paid";
  if (inv.dueOn && inv.dueOn < today) return "overdue";
  return open < inv.totalKobo ? "part_paid" : "sent";
}
export const paidOf = (inv: Pick<BookInvoice, "totalKobo">, sale?: { owesKobo: number; settledKobo?: number; paidKobo?: number } | null) =>
  sale ? Math.min(inv.totalKobo, (sale.paidKobo || 0) + (sale.settledKobo || 0)) : 0;

// The message that goes with the link (WhatsApp, opened on the seller's phone; or email for a customer on #NotesApp).
export function invoiceText(m: { kind: InvoiceKind; number: string; customer: string; shop: string; totalKobo: number; dueOn?: string; validUntil?: string; link: string; domain: string }): string {
  const when = m.kind === "invoice" ? (m.dueOn ? `, due on ${shortDate(m.dueOn)}` : "") : m.validUntil ? `. These prices hold until ${shortDate(m.validUntil)}` : "";
  const what = m.kind === "invoice" ? `your invoice ${m.number} for ${naira(m.totalKobo)}${when}` : `a proforma invoice, ${m.number}, for ${naira(m.totalKobo)}${when}`;
  return `Hello ${firstName(m.customer)}, ${m.shop} has sent you ${what}. See it here: ${m.link}\n\n${footnote(m.domain)}`;
}
