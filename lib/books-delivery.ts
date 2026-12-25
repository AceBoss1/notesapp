import { NIGERIAN_STATES } from "./merch";
import { cleanText, normalizePhone } from "./orders";
import type { Line } from "./books";

// Delivery from Business books (owner, 24 Dec 2026: "Business book is supposed to have an option to link sales with logistics if seller
// offers delivery"; mockups in docs/mockups/books-delivery and docs/mockups/owner-asks-24dec). A seller sends a walk-in sale, or a paid
// online order that had no delivery, for delivery:
// - with their delivery partner from the logistics network (lib/logistics.ts), priced from the partner's rate card for the customer's
//   city and state, the same price checkout uses;
// - with their own riders (the hand-off links store orders use), or by themselves, just tracked here.
// The partner is paid one of two ways (owner: "both"): from the seller's NotesApp Credit, held like a checkout delivery fee and released
// to the partner (less our cut) once it's delivered, or by the seller directly, which Books only records. Who bears the fee: the customer
// (a Delivery line added to the walk-in sale), the seller (a Delivery expense), or, for an online order paid directly, the buyer pays the
// rider on arrival. Every plan that can sell has it: Business books is already only open to them (lib/books.ts booksAccess).
// Messages follow one rule (owner, 24 Dec 2026): NotesChat when both sides are on #NotesApp, WhatsApp only for someone who isn't.
// Pure and client-safe; the server side is lib/books-delivery-server.ts.

export type DeliveryVia = "partner" | "riders" | "self";
export type DeliveryPay = "wallet" | "direct";
export type DeliveryPayer = "customer" | "seller" | "buyer_on_delivery";
export const DELIVERY_VIAS: { id: DeliveryVia; name: string; blurb: string }[] = [
  { id: "partner", name: "My delivery partner", blurb: "Priced from their rate card" },
  { id: "riders", name: "My own riders", blurb: "Hand-over links, like store orders" },
  { id: "self", name: "I'll deliver it myself", blurb: "Just track it here" },
];
export const DELIVERY_CATEGORY = { id: "delivery", label: "Delivery" };
export const DELIVERY_LINE_TITLE = "Delivery";

export type DeliveryInput = {
  via: DeliveryVia; pay: DeliveryPay | null; payer: DeliveryPayer; feeKobo: number;
  receiverName: string; receiverPhone: string; address: string; city: string; state: string; weightKg: number;
};
export type DeliveryTarget = { entryId: string } | { orderRef: string };

const FEE_MAX_KOBO = 500_000 * 100;
// The seller's choices, checked. `online` is a paid store order (no line can be added to it, so the customer can't be charged the fee
// through Books; the buyer can pay the rider instead, but only when the partner is paid directly). `partnerFeeKobo` is the quote the
// server worked out: for a partner the fee is never what the browser says.
export function cleanDeliveryInput(raw: unknown, o: { online: boolean; partnerFeeKobo?: number | null }): { ok: true; value: DeliveryInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const via = r.via;
  if (via !== "partner" && via !== "riders" && via !== "self") return { ok: false, error: "Choose who delivers it." };
  const receiverName = cleanText(r.receiverName, 80);
  if (!receiverName) return { ok: false, error: "Who is it going to? Enter their name." };
  const receiverPhone = normalizePhone(r.receiverPhone);
  if (!receiverPhone) return { ok: false, error: "Enter the receiver's phone number." };
  const address = cleanText(r.address, 200);
  if (!address) return { ok: false, error: "Enter the delivery address." };
  const city = cleanText(r.city, 60);
  if (!city) return { ok: false, error: "Enter the city or town." };
  const state = String(r.state ?? "");
  if (!(NIGERIAN_STATES as readonly string[]).includes(state)) return { ok: false, error: "Choose the state." };
  const kg = Number(r.weightKg);
  const weightKg = Number.isFinite(kg) && kg > 0 && kg <= 500 ? Math.round(kg * 10) / 10 : 1;

  let pay: DeliveryPay | null = null;
  let feeKobo: number;
  if (via === "partner") {
    if (r.pay !== "wallet" && r.pay !== "direct") return { ok: false, error: "Choose how your partner is paid: from your wallet, or by you." };
    pay = r.pay;
    if (!o.partnerFeeKobo) return { ok: false, error: "Your delivery partner doesn't deliver to that state yet. Choose your own riders, or deliver it yourself." };
    feeKobo = o.partnerFeeKobo;
  } else {
    const f = r.feeKobo === undefined || r.feeKobo === "" ? 0 : Number(r.feeKobo);
    if (!Number.isInteger(f) || f < 0 || f > FEE_MAX_KOBO) return { ok: false, error: "The delivery charge should be an amount in naira." };
    feeKobo = f;
  }
  const p = r.payer;
  let payer: DeliveryPayer;
  if (p === "customer" || p === "seller" || p === "buyer_on_delivery") payer = p; else return { ok: false, error: "Choose who pays for delivery." };
  if (o.online && payer === "customer") return { ok: false, error: "The order is already paid, so the fee can't be added to it. Choose you, or the buyer paying the rider." };
  if (payer === "buyer_on_delivery" && !(o.online && via === "partner" && pay === "direct")) return { ok: false, error: "The buyer can pay the rider only on an online order, when you don't pay your partner from your wallet." };
  if (via !== "partner" && payer === "seller") feeKobo = 0; // your own riders cost what they cost you: add it as an expense yourself
  if (via !== "partner" && payer === "customer" && !feeKobo) return { ok: false, error: "Enter what you're charging the customer for delivery." };
  return { ok: true, value: { via, pay, payer, feeKobo, receiverName, receiverPhone, address, city, state, weightKg } };
}

// The line a walk-in sale gets when the customer pays for delivery: income, no cost, never one of the best sellers.
export const deliveryLine = (feeKobo: number): Line => ({ title: DELIVERY_LINE_TITLE, qty: 1, unitKobo: feeKobo, costKobo: 0, delivery: true });
// Whether the seller pays the partner and so books a Delivery expense: yes unless the buyer pays the rider, or there's no partner.
export const sellerPaysPartner = (d: Pick<DeliveryInput, "via" | "payer">) => d.via === "partner" && d.payer !== "buyer_on_delivery";

// ---- Telling people (NotesChat first) ----
export type Channel = "notesapp" | "whatsapp";
export const channelFor = (onNotesApp: boolean): Channel => (onNotesApp ? "notesapp" : "whatsapp");
export const trackUrl = (siteUrl: string, parcelId: string) => `${siteUrl}/track/${parcelId}`;
export function buyerText(o: { shop: string; receiverName: string; what: string; parcelId: string; link: string; partner?: string }): string {
  const first = o.receiverName.trim().split(/\s+/)[0] || "there";
  return `Hi ${first}, your ${o.what} from ${o.shop} is on the way${o.partner ? ` with ${o.partner}` : ""}. Follow it here: ${o.link} (tracking number ${o.parcelId}).`;
}
export function partnerText(o: { shop: string; what: string; qty: number; d: Pick<DeliveryInput, "receiverName" | "receiverPhone" | "address" | "city" | "state" | "pay" | "payer" | "feeKobo">; parcelId: string; fee: string }): string {
  const paid = o.d.payer === "buyer_on_delivery" ? `The buyer pays you ${o.fee} on delivery.` : o.d.pay === "wallet" ? `Your ${o.fee} is paid through #NotesApp once it's delivered.` : `${o.shop} pays you the ${o.fee} directly.`;
  return `New delivery from ${o.shop}: ${o.qty} × ${o.what} (tracking number ${o.parcelId}).\nDeliver to ${o.d.receiverName}, ${o.d.receiverPhone}, ${o.d.address}, ${o.d.city}, ${o.d.state}.\n${paid}`;
}

// ---- The Deliveries list ----
export type DeliveryRow = {
  parcelId: string; source: "walkin" | "online"; ref: string; title: string; receiver: string; city: string; state: string;
  via: DeliveryVia | "courier" | "handoff" | "none"; partner?: string; status: string; feeKobo: number; at: string;
};
export const DELIVERY_STATUS: Record<string, string> = {
  paid: "Waiting for pick-up", dispatched: "On the way", delivered: "Delivered", confirmed: "Delivered", cancelled: "Cancelled", refunded: "Refunded", disputed: "Problem reported",
};
export const deliveryOpen = (status: string) => status === "paid" || status === "dispatched";
