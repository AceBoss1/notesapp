import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { BooksError, type Ctx } from "./books-server";
import { can, lagosDay, linesTotal, naira, whatOf, type Entry, type Line } from "./books";
import {
  DELIVERY_CATEGORY, DELIVERY_STATUS, buyerText, channelFor, cleanDeliveryInput, deliveryLine, partnerText, sellerPaysPartner, trackUrl,
  type DeliveryInput, type DeliveryRow,
} from "./books-delivery";
import { newParcelId, phoneLast4, type CustodyEntry, type Parcel, type StoreOrder } from "./orders";
import { expireLinks, hashToken, holderUrl, newLinkToken } from "./orders-server";
import { partnerOf, partnerQuote } from "./logistics-server";
import { spendInTx, walletDoc, walletOf } from "./wallet-server";
import { notifyBell } from "./email";
import { sendMessage } from "./messages-server";
import { SITE_URL } from "./host";
import type { LedgerEntry } from "./payments";

// Server side of delivery from Business books (lib/books-delivery.ts). The route (app/api/books/route.ts) has checked who may do what
// (lib/books.ts can: "deliveries", "deliver", and "deliverWallet" to spend the shop's NotesApp Credit).
//
// What it writes:
// - a walk-in sale: a new parcel (parcels/{NA-…}, kind "sale", orderRef the entry id) that the hand-over links and /track already
//   understand, the sale's `delivery`, and its Delivery line when the customer pays the fee;
// - an online order with no delivery: its `carrier` and the parcel's carrierUid, as if the buyer had chosen the partner at checkout, so
//   confirmOrder (lib/orders-server.ts) releases the partner's pay with the store's;
// - paid from the wallet: the spend (walletTx …_spend) and the partner's held ledger entry (kind "shipping"), released when it's
//   delivered (a walk-in sale has no buyer confirmation, so the hand-over or the seller marking it delivered releases it) and refunded
//   to the wallet if the delivery is cancelled before pick-up;
// - the seller paying the partner (wallet or directly): a Delivery expense in the books, which doesn't count toward Free Basic's cap.

const WALKIN_RELEASE_DAYS = 14; // a walk-in delivery nobody marks delivered still pays the partner after this, as orders auto-confirm
const ONLINE_HOLD_DAYS = 45; // an online order's partner pay waits for confirmOrder, which brings releaseAfter forward
const LIST_DAYS = 60;
const RECENT_SALE_DAYS = 14;
const shipRef = (parcelId: string) => `bookship_${parcelId}`;
const expenseId = (owner: string, parcelId: string) => `${owner}_delship_${parcelId}`;
const shopName = (c: Ctx) => c.profile.displayName || c.profile.username || "Your shop";
const iso = (d: Date) => d.toISOString();

type ParcelDelivery = DeliveryInput & { bookedBy: string; bookedAt: string; entryId?: string; walletKobo?: number; shipLedger?: string };
type SaleParcel = Parcel & { delivery?: ParcelDelivery; ownerUid?: string };

// ---- What the Deliveries tab shows ----
export async function deliveriesView(c: Ctx) {
  const { db, owner } = c;
  const since = new Date(c.now.getTime() - LIST_DAYS * 86_400_000).toISOString();
  const recentDay = lagosDay(new Date(c.now.getTime() - RECENT_SALE_DAYS * 86_400_000));
  const [sales, orders, recent, partner, wallet] = await Promise.all([
    db.collection("parcels").where("sellerUid", "==", owner).where("kind", "==", "sale").orderBy("createdAt", "desc").limit(100).get(),
    db.collection("storeOrders").where("sellerUid", "==", owner).where("paidAt", ">=", since).get(),
    db.collection("bookEntries").where("ownerUid", "==", owner).where("on", ">=", recentDay).get().catch(() => null),
    partnerOf(db, owner),
    can(c.role, "deliverWallet") ? walletDoc(db, owner).get() : Promise.resolve(null),
  ]);
  const rows: DeliveryRow[] = [];
  for (const d of sales.docs) {
    const p = d.data() as SaleParcel;
    rows.push({ parcelId: p.parcelId, source: "walkin", ref: p.orderRef, title: p.itemTitle, receiver: p.delivery?.receiverName ?? "", city: p.city, state: p.state,
      via: p.delivery?.via ?? "self", ...(p.carrierName ? { partner: p.carrierName } : {}), status: p.status, feeKobo: p.delivery?.feeKobo ?? 0, at: p.createdAt });
  }
  const waiting: { orderRef: string; title: string; qty: number; amountKobo: number; buyer: string; address: StoreOrder["address"]; paidAt: string; onNotesApp: boolean }[] = [];
  for (const d of orders.docs) {
    const o = { ...(d.data() as StoreOrder), reference: d.id };
    if (["refunded", "cancelled"].includes(o.status as string)) continue;
    const none = !o.carrier && !o.mode && !o.courier;
    if (none && o.status === "paid") {
      waiting.push({ orderRef: o.reference, title: `${o.itemTitle}${o.variantLabel ? ` (${o.variantLabel})` : ""}`, qty: o.quantity, amountKobo: o.amountKobo, buyer: o.address?.fullName ?? "", address: o.address, paidAt: o.paidAt, onNotesApp: !!o.buyerUid });
      continue;
    }
    rows.push({ parcelId: o.parcelId, source: "online", ref: o.reference, title: o.itemTitle, receiver: o.address?.fullName ?? "", city: o.address?.city ?? "", state: o.address?.state ?? "",
      via: o.carrier ? "partner" : o.mode === "courier" ? "courier" : o.mode === "handoff" ? "handoff" : "none", ...(o.carrier ? { partner: o.carrier.name } : {}),
      status: o.status, feeKobo: o.carrier?.feeKobo ?? o.deliveryKobo ?? 0, at: o.paidAt });
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  waiting.sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  const sendable = (recent?.docs ?? []).map((d) => ({ ...(d.data() as Omit<Entry, "id">), id: d.id }))
    .filter((e) => e.kind === "sale" && e.source === "walkin" && !e.voidedAt && !e.delivery)
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30)
    .map((e) => ({ entryId: e.id, title: whatOf(e.lines), totalKobo: e.totalKobo, partyName: e.partyName ?? "", at: e.at }));
  return {
    rows, waiting, sendable, statusLabels: DELIVERY_STATUS,
    partner: partner ? { name: partner.name, username: partner.username } : null,
    walletKobo: wallet ? walletOf(wallet.data()).creditKobo : null, // Bonus Credits can't pay for delivery
  };
}

// The partner's price for an address, for the form (the booking works it out again; the browser's figure is never used).
export async function quoteDelivery(c: Ctx, raw: Record<string, unknown>) {
  const city = String(raw.city ?? "").trim(), state = String(raw.state ?? "");
  const kg = Number(raw.weightKg);
  if (!city || !state) return { quote: null };
  const q = await partnerQuote(c.db, c.owner, { city, state }, Number.isFinite(kg) && kg > 0 ? kg : 1, c.now);
  return { quote: q ? { feeKobo: q.feeKobo, partner: q.name } : null };
}

export type Booked = {
  parcelId: string; link: string; partner: string | null; partnerTold: boolean;
  buyer: { onNotesApp: boolean; channel: "notesapp" | "whatsapp"; phone: string; text: string };
};

// Send a walk-in sale ({ entryId }) or a paid online order with no delivery ({ orderRef }) for delivery.
export async function sendForDelivery(c: Ctx, raw: Record<string, unknown>): Promise<Booked> {
  const { db, owner } = c;
  const entryId = typeof raw.entryId === "string" ? raw.entryId : "";
  const orderRef = typeof raw.orderRef === "string" ? raw.orderRef : "";
  if (!entryId === !orderRef) throw new BooksError(400, "Choose the sale or the order to deliver.");
  const online = !!orderRef;

  // The partner's price, worked out here.
  const r = (raw.delivery ?? {}) as Record<string, unknown>;
  const kg = Number(r.weightKg);
  const carrier = r.via === "partner" && r.city && r.state ? await partnerQuote(db, owner, { city: String(r.city).trim(), state: String(r.state) }, Number.isFinite(kg) && kg > 0 ? kg : 1, c.now) : null;
  const clean = cleanDeliveryInput(r, { online, partnerFeeKobo: carrier?.feeKobo ?? null });
  if (!clean.ok) throw new BooksError(400, clean.error);
  const d = clean.value;
  if (online && d.via !== "partner") throw new BooksError(400, "For your own riders or yourself, open the order in Orders and hand it over there: the buyer follows it the same way.");
  if (d.pay === "wallet" && !can(c.role, "deliverWallet")) throw new BooksError(403, "Only the owner or a manager pays from the shop's wallet. Choose \"I'll pay them\".", "role");
  const method = raw.method === "cash" || raw.method === "transfer" || raw.method === "pos" ? raw.method : "transfer";

  const parcelId = online ? "" : newParcelId();
  const at = iso(c.now);
  const base: ParcelDelivery = { ...d, bookedBy: c.actor, bookedAt: at };
  const fee = naira(d.feeKobo);
  let what = "", qty = 1, buyerUid = "", finalParcel = parcelId;

  await db.runTransaction(async (t) => {
    const wref = d.pay === "wallet" ? walletDoc(db, owner) : null;
    if (online) {
      const oref = db.doc(`storeOrders/${orderRef}`);
      const o = (await t.get(oref)).data() as StoreOrder | undefined;
      if (!o || o.sellerUid !== owner) throw new BooksError(404, "Order not found.");
      if (o.status !== "paid" || o.carrier || o.mode || o.courier) throw new BooksError(409, "This order's delivery is already arranged, or it's no longer waiting.");
      const pref = db.doc(`parcels/${o.parcelId}`);
      const wsnap = wref ? await t.get(wref) : null;
      const xref = sellerPaysPartner(d) ? db.doc(`bookEntries/${expenseId(owner, o.parcelId)}`) : null;
      what = `${o.itemTitle}${o.variantLabel ? ` (${o.variantLabel})` : ""}`; qty = o.quantity; buyerUid = o.buyerUid; finalParcel = o.parcelId;
      const c0 = carrier!;
      t.update(oref, { carrier: { uid: c0.uid, username: c0.username, name: c0.name, feeKobo: c0.feeKobo, cutKobo: c0.cutKobo }, booksDelivery: { pay: d.pay, payer: d.payer, bookedBy: c.actor, bookedAt: at } });
      t.update(pref, { carrierUid: c0.uid, carrierName: c0.name, delivery: { ...base, ...(d.pay === "wallet" ? { walletKobo: d.feeKobo, shipLedger: `${orderRef}_ship` } : {}) } });
      if (wref && wsnap) {
        spendInTx(t, db, { uid: owner, walletData: wsnap.data(), kobo: d.feeKobo, bonusAllowed: false, label: `Delivery: ${what} (${o.parcelId})`, kind: "delivery", reference: shipRef(o.parcelId), now: c.now });
        // Same id checkout uses, so confirmOrder releases it with the store's money.
        t.set(db.doc(`ledger/${orderRef}_ship`), ledgerFor(c0, owner, orderRef, c.now, ONLINE_HOLD_DAYS, o.parcelId));
      }
      if (xref) t.set(xref, expenseDoc(c, o.parcelId, "partner", d.feeKobo, d.pay === "wallet" ? "wallet" : method, `Delivery by ${c0.name}: ${what}`));
      return;
    }
    const eref = db.doc(`bookEntries/${entryId}`);
    const e0 = await t.get(eref);
    const e = e0.exists ? ({ ...(e0.data() as Omit<Entry, "id">), id: e0.id }) : null;
    if (!e || e.ownerUid !== owner || e.kind !== "sale") throw new BooksError(404, "Sale not found.");
    if (e.voidedAt) throw new BooksError(409, "That sale was voided.");
    if (e.delivery) throw new BooksError(409, "That sale is already out for delivery.");
    const party = e.partyId ? await t.get(db.doc(`bookParties/${e.partyId}`)) : null;
    const wsnap = wref ? await t.get(wref) : null;
    const goods = e.lines.filter((l) => !l.delivery);
    what = whatOf(goods); qty = goods.reduce((n, l) => n + l.qty, 0) || 1; buyerUid = String(party?.data()?.memberUid ?? "");
    // The customer pays the fee: a Delivery line on the sale, paid now the same way, or added to what they owe if they owe.
    const charge = d.payer === "customer" && d.feeKobo > 0;
    const lines: Line[] = charge ? [...e.lines, deliveryLine(d.feeKobo)] : e.lines;
    const owing = e.owesKobo > 0;
    t.update(eref, {
      delivery: { parcelId, via: d.via },
      ...(charge ? { lines, totalKobo: linesTotal(lines), ...(owing ? { owesKobo: e.owesKobo + d.feeKobo, open: true } : { paidKobo: e.paidKobo + d.feeKobo }) } : {}),
    });
    if (charge && e.receiptCode) t.update(db.doc(`bookReceipts/${e.receiptCode}`), { lines: lines.map((l) => ({ title: l.title, qty: l.qty, unitKobo: l.unitKobo })), totalKobo: linesTotal(lines), ...(owing ? { owesKobo: e.owesKobo + d.feeKobo } : { paidKobo: e.paidKobo + d.feeKobo }) });
    if (charge && owing && party?.exists) t.update(party.ref, { balanceKobo: (Number(party.data()?.balanceKobo) || 0) + d.feeKobo });
    const parcel: SaleParcel = {
      parcelId, orderRef: entryId, sellerUid: owner, sellerUsername: c.profile.username ?? "", sellerName: shopName(c), buyerUid, buyerPhoneLast4: phoneLast4(d.receiverPhone),
      itemTitle: what, quantity: qty, city: d.city, state: d.state, status: "paid", kind: "sale", custody: [], createdAt: at,
      ...(carrier && d.via === "partner" ? { carrierUid: carrier.uid, carrierName: carrier.name } : {}),
      delivery: { ...base, entryId, ...(d.pay === "wallet" ? { walletKobo: d.feeKobo, shipLedger: shipRef(parcelId) } : {}) },
    };
    t.create(db.doc(`parcels/${parcelId}`), parcel);
    if (wref && wsnap && carrier) {
      spendInTx(t, db, { uid: owner, walletData: wsnap.data(), kobo: d.feeKobo, bonusAllowed: false, label: `Delivery: ${what} (${parcelId})`, kind: "delivery", reference: shipRef(parcelId), now: c.now });
      t.set(db.doc(`ledger/${shipRef(parcelId)}`), ledgerFor(carrier, owner, shipRef(parcelId), c.now, WALKIN_RELEASE_DAYS, parcelId));
    }
    if (sellerPaysPartner(d) && carrier) t.set(db.doc(`bookEntries/${expenseId(owner, parcelId)}`), expenseDoc(c, parcelId, "partner", d.feeKobo, d.pay === "wallet" ? "wallet" : method, `Delivery by ${carrier.name}: ${what}`));
  });

  // Tell the partner in NotesChat (they're always on #NotesApp), with a bell as well; a message that can't go (they don't take messages
  // from people they don't follow) still leaves the bell.
  let partnerTold = false;
  if (carrier && d.via === "partner") {
    const text = partnerText({ shop: shopName(c), what, qty, d, parcelId: finalParcel, fee });
    partnerTold = await sendMessage(db, owner, carrier.uid, { text }).then(() => true, () => false);
    await notifyBell({ uid: carrier.uid, type: "order", linkHref: `/track/${finalParcel}`, message: `New delivery from @${c.profile.username}: ${qty} × ${what} to ${d.city}, ${d.state}` }).catch(() => {});
  }
  const link = trackUrl(SITE_URL, finalParcel);
  return {
    parcelId: finalParcel, link, partner: carrier && d.via === "partner" ? carrier.name : null, partnerTold,
    buyer: { onNotesApp: !!buyerUid, channel: channelFor(!!buyerUid), phone: d.receiverPhone, text: buyerText({ shop: shopName(c), receiverName: d.receiverName, what, parcelId: finalParcel, link, partner: carrier && d.via === "partner" ? carrier.name : undefined }) },
  };
}

function ledgerFor(carrier: { uid: string; username: string; feeKobo: number; cutKobo: number }, owner: string, reference: string, now: Date, days: number, parcelId: string): LedgerEntry & { parcelId: string; paidFrom: "wallet" } {
  return {
    reference, kind: "shipping", publisherUid: carrier.uid, publisherUsername: carrier.username, payerUid: owner,
    grossKobo: carrier.feeKobo, commissionKobo: carrier.cutKobo, netKobo: carrier.feeKobo - carrier.cutKobo,
    status: "held", releaseAfter: new Date(now.getTime() + days * 86_400_000).toISOString(), createdAt: iso(now), parcelId, paidFrom: "wallet",
  };
}
function expenseDoc(c: Ctx, parcelId: string, via: string, kobo: number, method: string, note: string): Omit<Entry, "id"> {
  return {
    ownerUid: c.owner, kind: "expense", source: "walkin", on: c.today, at: iso(c.now), by: c.actor, lines: [], totalKobo: kobo, paidKobo: kobo,
    method: method as Entry["method"], owesKobo: 0, settledKobo: 0, open: false, category: DELIVERY_CATEGORY.id, note: note.slice(0, 200), files: [],
    counts: false, delivery: { parcelId, via },
  };
}

// ---- Steps on a walk-in delivery (online orders move on in Orders) ----
export type DeliveryStep = "picked_up" | "link" | "delivered" | "cancel";
export async function deliveryStep(c: Ctx, parcelId: string, body: Record<string, unknown>): Promise<{ status: string; url?: string; message?: string }> {
  const { db, owner } = c;
  const ref = db.doc(`parcels/${parcelId}`);
  const p = (await ref.get()).data() as SaleParcel | undefined;
  if (!p || p.kind !== "sale" || p.sellerUid !== owner) throw new BooksError(404, "No delivery with that tracking number.");
  const at = iso(c.now);
  const open = p.status === "paid" || p.status === "dispatched";
  switch (body.step as DeliveryStep) {
    case "picked_up": {
      if (!open) throw new BooksError(409, "This delivery can't be changed now.");
      const holderName = String(body.holderName ?? p.carrierName ?? "").trim().slice(0, 80) || (p.delivery?.via === "self" ? shopName(c) : "Rider");
      const holderPhone = String(body.holderPhone ?? "").replace(/[^\d+]/g, "").slice(0, 16);
      const entry: CustodyEntry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, holderType: p.delivery?.via === "self" ? "seller" : "bike", holderName, ...(holderPhone ? { holderPhone } : {}), location: `${p.city}, ${p.state}`, at, status: "confirmed", by: "seller" };
      await ref.update({ status: "dispatched", mode: "handoff", custody: FieldValue.arrayUnion(entry) });
      await expireLinks(parcelId).catch(() => {});
      return { status: "dispatched" };
    }
    case "link": {
      if (!open) throw new BooksError(409, "This delivery can't be changed now.");
      const last = p.custody[p.custody.length - 1];
      if (!last) throw new BooksError(409, "Record who picked it up first.");
      const token = newLinkToken();
      await db.doc(`parcelLinks/${hashToken(token)}`).set({ parcelId, entryId: last.id, active: true, createdAt: at, expiresAt: new Date(c.now.getTime() + 14 * 86_400_000).toISOString() });
      return { status: p.status, url: holderUrl(token) };
    }
    case "delivered": {
      if (!open) throw new BooksError(409, "This delivery can't be changed now.");
      await saleDelivered(db, p, c.now);
      return { status: "delivered" };
    }
    case "cancel": {
      if (p.status !== "paid") throw new BooksError(409, p.status === "dispatched" ? "It's already on its way: mark it delivered when it arrives." : "This delivery can't be cancelled now.");
      await db.runTransaction(async (t) => cancelInTx(t, db, c, p));
      await expireLinks(parcelId).catch(() => {});
      return { status: "cancelled", message: p.delivery?.payer === "customer" && p.delivery.feeKobo ? "Cancelled. The Delivery charge stays on the sale: give it back to the customer and record it, or void the sale and record it again." : "Cancelled." };
    }
  }
  throw new BooksError(400, "Unknown step.");
}

// Cancelled before pick-up: the wallet gets its money back (credit only: Bonus Credits never paid for it), the partner's entry is marked
// refunded, the Delivery expense is voided and the sale is free to be sent again.
async function cancelInTx(t: Transaction, db: Firestore, c: Ctx, p: SaleParcel) {
  const d = p.delivery;
  const lref = d?.shipLedger ? db.doc(`ledger/${d.shipLedger}`) : null;
  const wref = d?.walletKobo ? walletDoc(db, c.owner) : null;
  const xref = db.doc(`bookEntries/${expenseId(c.owner, p.parcelId)}`);
  const eref = d?.entryId ? db.doc(`bookEntries/${d.entryId}`) : null;
  const [l, w, x] = await Promise.all([lref ? t.get(lref) : null, wref ? t.get(wref) : null, t.get(xref)]);
  const at = iso(c.now);
  t.update(db.doc(`parcels/${p.parcelId}`), { status: "cancelled", "delivery.cancelledAt": at });
  if (lref && l?.exists && l.data()?.status === "held") t.update(lref, { status: "refunded" });
  if (wref && w && d?.walletKobo) {
    const cur = walletOf(w.data());
    t.set(wref, { creditKobo: cur.creditKobo + d.walletKobo, bonusLots: cur.bonusLots, updatedAt: at });
    t.set(db.doc(`walletTx/${shipRef(p.parcelId)}_refund`), { uid: c.owner, type: "refund", creditKobo: d.walletKobo, bonusKobo: 0, label: `Delivery cancelled: ${p.itemTitle} (${p.parcelId})`, reference: shipRef(p.parcelId), kind: "delivery", at });
  }
  if (x.exists && !x.data()?.voidedAt) t.update(xref, { voidedAt: at, voidedBy: c.actor, voidReason: "Delivery cancelled" });
  if (eref) t.update(eref, { delivery: FieldValue.delete() });
}

// Delivered (the seller said so, or the last holder's link did, app/api/track/holder/route.ts): the record, the partner's pay released
// now when it came from the wallet, and the bell.
export async function saleDelivered(db: Firestore, p: Pick<SaleParcel, "parcelId" | "sellerUid" | "itemTitle" | "delivery" | "carrierUid" | "buyerUid">, now = new Date()): Promise<void> {
  const at = iso(now);
  const batch = db.batch();
  batch.update(db.doc(`parcels/${p.parcelId}`), { status: "delivered", "delivery.deliveredAt": at });
  if (p.delivery?.shipLedger) batch.update(db.doc(`ledger/${p.delivery.shipLedger}`), { releaseAfter: at });
  await batch.commit();
  await expireLinks(p.parcelId).catch(() => {});
  await notifyBell({ uid: p.sellerUid, type: "order", linkHref: "/profile/books?tab=deliveries", message: `Delivered: ${p.itemTitle} (${p.parcelId})` }).catch(() => {});
  if (p.carrierUid && p.delivery?.walletKobo) await notifyBell({ uid: p.carrierUid, type: "order", linkHref: `/track/${p.parcelId}`, message: `Delivered: ${p.itemTitle} (${p.parcelId}). Your pay is released.` }).catch(() => {});
  if (p.buyerUid) await notifyBell({ uid: p.buyerUid, type: "order", linkHref: `/track/${p.parcelId}`, message: `Delivered: ${p.itemTitle}` }).catch(() => {});
}

// Send the buyer the tracking link in NotesChat, from the shop's account (only when the buyer is on #NotesApp: anyone else gets the
// WhatsApp button, which the browser opens).
export async function tellBuyerInChat(c: Ctx, parcelId: string): Promise<{ sent: true }> {
  const { db, owner } = c;
  const p = (await db.doc(`parcels/${parcelId}`).get()).data() as SaleParcel | undefined;
  if (!p || p.sellerUid !== owner) throw new BooksError(404, "No delivery with that tracking number.");
  if (!p.buyerUid) throw new BooksError(400, "This customer isn't on #NotesApp: send the link on WhatsApp.");
  const name = p.delivery?.receiverName ?? "";
  const text = buyerText({ shop: shopName(c), receiverName: name, what: p.itemTitle, parcelId, link: trackUrl(SITE_URL, parcelId), partner: p.carrierName });
  try {
    await sendMessage(db, owner, p.buyerUid, { text });
  } catch (e) {
    throw new BooksError(409, `Couldn't send it in NotesChat (${(e as Error).message}). Send it on WhatsApp instead.`);
  }
  return { sent: true };
}
