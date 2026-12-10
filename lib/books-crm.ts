// Customers in Business books: one page per customer that brings together what a seller knows about them, so they can look after the
// relationship. A customer is a books customer (bookParties, kind customer: walk-in sales, money owed, invoices) and/or a #NotesApp
// member who bought from the store (storeOrders) or booked a session (bookings). The seller adds tags and private notes, kept in
// bookCrm/{owner}_{key}. Pure: the server (lib/books-crm-server.ts) reads the records and passes them here.
import { lagosDay } from "./books";

// A customer's key: "p:<bookParties id>" for a books customer, "m:<uid>" for a member who isn't one yet.
export type CrmKey = `p:${string}` | `m:${string}`;
export const isCrmKey = (v: unknown): v is CrmKey => typeof v === "string" && /^[pm]:[A-Za-z0-9_-]{1,128}$/.test(v);
export const crmDocId = (owner: string, key: CrmKey) => `${owner}_${key.replace(":", "-")}`;

export const TAG_MAX = 10;
export const TAG_LEN = 24;
export const NOTE_LEN = 1000;
export const NOTES_KEPT = 100;

export class CrmInputError extends Error {}

// Tags: short words the seller chooses ("wholesale", "VIP", "Lekki"), up to 10, each once whatever its case.
export function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new CrmInputError("Tags should be a list.");
  const out: string[] = [];
  for (const t of raw) {
    const s = String(t ?? "").replace(/[\r\n\t,]+/g, " ").replace(/\s+/g, " ").trim().slice(0, TAG_LEN);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  if (out.length > TAG_MAX) throw new CrmInputError(`Up to ${TAG_MAX} tags for a customer.`);
  return out;
}

export function cleanNote(raw: unknown): string {
  const s = String(raw ?? "").replace(/\r/g, "").trim();
  if (!s) throw new CrmInputError("Write the note first.");
  if (s.length > NOTE_LEN) throw new CrmInputError(`Keep a note under ${NOTE_LEN} characters.`);
  return s;
}

// What the server hands over. Amounts are kobo, days are Lagos YYYY-MM-DD.
export type CrmParty = { id: string; name: string; phone?: string; memberUid?: string; memberUsername?: string; email?: string; balanceKobo: number; createdAt: string };
export type CrmSale = { id: string; partyId?: string; on: string; totalKobo: number; owesKobo: number; settledKobo: number; titles: string[]; source: string; receiptCode?: string; refund?: boolean };
export type CrmOrder = { reference: string; buyerUid: string; buyerEmail?: string; buyerName: string; buyerPhone?: string; on: string; amountKobo: number; itemTitle: string; quantity: number; status: string };
export type CrmBooking = { reference: string; clientUid: string; clientEmail?: string; on: string; amountKobo: number; minutes: number; slot: string; status: string };
export type CrmInvoice = { id: string; partyId: string; number?: string; kind: string; state: string; totalKobo: number; on: string };
export type CrmMember = { uid: string; name: string; username: string };
export type CrmNote = { id: string; at: string; by: string; byName: string; text: string };
export type CrmExtra = { key: CrmKey; tags: string[]; notes: CrmNote[] };

export type CustomerRow = {
  key: CrmKey; partyId?: string; memberUid?: string; username?: string; name: string; phone?: string;
  tags: string[]; spentKobo: number; visits: number; owedKobo: number; firstOn?: string; lastOn?: string;
  channels: ("shop" | "online" | "sessions")[]; notes: number;
};

export type Activity =
  | { type: "sale"; on: string; id: string; totalKobo: number; openKobo: number; what: string; receiptCode?: string }
  | { type: "order"; on: string; id: string; totalKobo: number; what: string; status: string }
  | { type: "booking"; on: string; id: string; totalKobo: number; what: string; status: string }
  | { type: "invoice"; on: string; id: string; totalKobo: number; what: string; status: string };

type Input = { parties: CrmParty[]; sales: CrmSale[]; orders: CrmOrder[]; bookings: CrmBooking[]; invoices: CrmInvoice[]; members: CrmMember[]; extras: CrmExtra[] };

// Which customer each store order and booking belongs to: the books customer linked to that member (by username, or by the email an
// import kept), otherwise the member themselves.
export function keyForMember(parties: CrmParty[], uid: string, email?: string): CrmKey {
  const p = parties.find((x) => x.memberUid === uid) ?? (email ? parties.find((x) => x.email && x.email.toLowerCase() === email.toLowerCase()) : undefined);
  return p ? `p:${p.id}` : `m:${uid}`;
}

const ORDER_COUNTS = (s: string) => s !== "refunded";
const BOOKING_COUNTS = (s: string) => s === "confirmed" || s === "completed";

export function buildCustomers(x: Input): CustomerRow[] {
  const rows = new Map<CrmKey, CustomerRow>();
  const memberOf = new Map(x.members.map((m) => [m.uid, m]));
  const extraOf = new Map(x.extras.map((e) => [e.key, e]));
  const touch = (r: CustomerRow, on: string, kobo: number, ch: CustomerRow["channels"][number]) => {
    r.spentKobo += kobo; r.visits += 1;
    if (!r.firstOn || on < r.firstOn) r.firstOn = on;
    if (!r.lastOn || on > r.lastOn) r.lastOn = on;
    if (!r.channels.includes(ch)) r.channels.push(ch);
  };
  for (const p of x.parties) {
    rows.set(`p:${p.id}`, { key: `p:${p.id}`, partyId: p.id, memberUid: p.memberUid || undefined, username: p.memberUsername || undefined, name: p.name, phone: p.phone || undefined, tags: [], spentKobo: 0, visits: 0, owedKobo: Math.max(0, p.balanceKobo || 0), channels: [], notes: 0 });
  }
  for (const s of x.sales) {
    const r = s.partyId ? rows.get(`p:${s.partyId}`) : undefined;
    if (r && s.refund) r.spentKobo -= s.totalKobo; // money given back (imports)
    else if (r) touch(r, s.on, s.totalKobo, "shop");
  }
  const memberRow = (uid: string, email: string | undefined, fallback: { name: string; phone?: string }): CustomerRow => {
    const key = keyForMember(x.parties, uid, email);
    let r = rows.get(key);
    if (!r) {
      const m = memberOf.get(uid);
      r = { key, memberUid: uid, username: m?.username, name: m?.name || fallback.name || "A #NotesApp member", phone: fallback.phone, tags: [], spentKobo: 0, visits: 0, owedKobo: 0, channels: [], notes: 0 };
      rows.set(key, r);
    }
    if (!r.phone && fallback.phone) r.phone = fallback.phone;
    return r;
  };
  for (const o of x.orders) if (ORDER_COUNTS(o.status)) touch(memberRow(o.buyerUid, o.buyerEmail, { name: o.buyerName, phone: o.buyerPhone }), o.on, o.amountKobo, "online");
  for (const b of x.bookings) if (BOOKING_COUNTS(b.status)) touch(memberRow(b.clientUid, b.clientEmail, { name: "" }), b.on, b.amountKobo, "sessions");
  for (const r of rows.values()) {
    r.spentKobo = Math.max(0, r.spentKobo);
    const e = extraOf.get(r.key);
    if (e) { r.tags = e.tags; r.notes = e.notes.length; }
  }
  return [...rows.values()];
}

export type Sort = "recent" | "spent" | "owes" | "name";
export function sortCustomers(rows: CustomerRow[], by: Sort): CustomerRow[] {
  const out = [...rows];
  if (by === "spent") out.sort((a, b) => b.spentKobo - a.spentKobo || a.name.localeCompare(b.name));
  else if (by === "owes") out.sort((a, b) => b.owedKobo - a.owedKobo || a.name.localeCompare(b.name));
  else if (by === "name") out.sort((a, b) => a.name.localeCompare(b.name));
  else out.sort((a, b) => (b.lastOn ?? "").localeCompare(a.lastOn ?? "") || a.name.localeCompare(b.name));
  return out;
}

// Search by name, username, phone or tag; a tag filter matches exactly (any case).
export function filterCustomers(rows: CustomerRow[], q: string, tag?: string): CustomerRow[] {
  const s = q.trim().toLowerCase().replace(/^@/, "");
  const digits = s.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `234${digits.slice(1)}` : digits; // 0803… and 234803… are the same number
  return rows.filter((r) =>
    (!tag || r.tags.some((t) => t.toLowerCase() === tag.toLowerCase()))
    && (!s || r.name.toLowerCase().includes(s) || (r.username ?? "").toLowerCase().includes(s) || r.tags.some((t) => t.toLowerCase().includes(s))
      || (digits.length >= 4 && [digits, intl].some((d) => (r.phone ?? "").replace(/\D/g, "").includes(d)))));
}

export const allTags = (rows: CustomerRow[]) => [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b));

// Not bought for a while: a regular (3 visits or more) whose last visit was over 60 days ago. Shown as "Not seen lately".
export const quietSince = (r: CustomerRow, today: string, days = 60) =>
  r.visits >= 3 && !!r.lastOn && Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.lastOn}T00:00:00Z`) > days * 86_400_000;

// One customer's history, newest first.
export function activityFor(key: CrmKey, x: Omit<Input, "members" | "extras">): Activity[] {
  const out: Activity[] = [];
  const partyId = key.startsWith("p:") ? key.slice(2) : "";
  const party = partyId ? x.parties.find((p) => p.id === partyId) : undefined;
  const mine = (uid: string, email?: string) => keyForMember(x.parties, uid, email) === key || (!!party?.memberUid && party.memberUid === uid);
  if (partyId) {
    for (const s of x.sales) if (s.partyId === partyId) out.push({ type: "sale", on: s.on, id: s.id, totalKobo: s.refund ? -s.totalKobo : s.totalKobo, openKobo: s.refund ? 0 : Math.max(0, s.owesKobo - s.settledKobo), what: `${s.refund ? "Refund: " : ""}${s.titles.join(", ") || "Sale"}`, receiptCode: s.refund ? undefined : s.receiptCode });
    for (const i of x.invoices) if (i.partyId === partyId) out.push({ type: "invoice", on: i.on, id: i.id, totalKobo: i.totalKobo, what: `${i.kind === "proforma" ? "Proforma" : "Invoice"} ${i.number ?? "(draft)"}`, status: i.state });
  }
  for (const o of x.orders) if (mine(o.buyerUid, o.buyerEmail)) out.push({ type: "order", on: o.on, id: o.reference, totalKobo: o.amountKobo, what: `${o.quantity > 1 ? `${o.quantity} × ` : ""}${o.itemTitle}`, status: o.status });
  for (const b of x.bookings) if (mine(b.clientUid, b.clientEmail)) out.push({ type: "booking", on: b.on, id: b.reference, totalKobo: b.amountKobo, what: `${b.minutes}-minute session`, status: b.status });
  return out.sort((a, b) => b.on.localeCompare(a.on));
}

// The list as a spreadsheet (CSV), for the seller's own records or a mailing list they keep elsewhere.
export function customersCsv(rows: CustomerRow[]): string {
  const cell = (v: string | number | undefined) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // never a formula when opened in a spreadsheet
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ["Name", "Username", "Phone", "Tags", "Spent (NGN)", "Visits", "Owes (NGN)", "First", "Last", "Where"];
  const lines = rows.map((r) => [r.name, r.username ?? "", r.phone, r.tags.join("; "), (r.spentKobo / 100).toFixed(2), r.visits, (r.owedKobo / 100).toFixed(2), r.firstOn, r.lastOn, r.channels.join("; ")].map(cell).join(","));
  return [head.join(","), ...lines].join("\n");
}

export const dayOf = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : lagosDay(new Date(iso)));
