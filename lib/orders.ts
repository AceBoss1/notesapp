import type { ShipmentInfo } from "./shipments";

// Seller checkout for physical goods + parcel tracking.
//
// A buyer pays on-platform for an item in a publisher's store. The money is held
// (ledger kind "order") until the buyer confirms delivery, or 7 days after the
// parcel is marked delivered, whichever comes first. The SELLER is responsible for
// getting the parcel to the buyer and for keeping its custody log (#NotesApp is not
// the carrier). Either a courier (name + tracking number + link) or a hand-off chain
// (bike / bus / park holders, each with a phone number) describes where it is.
export type OrderStatus = "paid" | "dispatched" | "delivered" | "confirmed" | "disputed" | "refunded";

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  paid: "Paid — waiting for the seller to dispatch",
  dispatched: "On its way",
  delivered: "Marked delivered",
  confirmed: "Delivery confirmed",
  disputed: "Problem reported — under review",
  refunded: "Refunded",
};

export const ESCROW_AUTO_RELEASE_DAYS = 7; // after "delivered", if the buyer says nothing
export const ESCROW_PLACEHOLDER_DAYS = 120; // ledger hold until a confirmation sets the real release time
export const STORE_MAX_QTY = 10;
export const STORE_ITEM_MIN_KOBO = 100 * 100;
export const STORE_ITEM_MAX_KOBO = 5_000_000 * 100;
export const STORE_DELIVERY_MAX_KOBO = 50_000 * 100;

export type HolderType = "seller" | "bike" | "bus" | "park" | "courier" | "buyer";
export const HOLDER_LABEL: Record<HolderType, string> = {
  seller: "Seller",
  bike: "Bike rider",
  bus: "Bus / driver",
  park: "Motor park / agent",
  courier: "Courier",
  buyer: "Buyer",
};
export const isHolderType = (v: unknown): v is HolderType => typeof v === "string" && v in HOLDER_LABEL;

export type CustodyEntry = {
  id: string;
  holderType: HolderType;
  holderName: string;
  holderPhone?: string; // shown only to the buyer/seller, or to someone who proves they're the receiver
  location: string; // where the parcel is / was handed over
  at: string;
  status: "confirmed" | "pending"; // pending = handed on, waiting for the next holder to confirm
  by: "seller" | "holder";
};

export type CourierInfo = { name: string; trackingNumber: string; trackingUrl: string };

// A hand-off the seller (or a logistics business) records: who holds the parcel now and where. `shownTo` names who sees the phone
// number in the consent message ("buyer" for store orders, "receiver" for shipments).
export type CustodyInput = { holderType: Exclude<HolderType, "buyer" | "courier">; holderName: string; holderPhone?: string; location: string };
export function parseCustody(body: Record<string, unknown>, shownTo: "buyer" | "receiver"): CustodyInput | string {
  if (!isHolderType(body.holderType) || body.holderType === "buyer" || body.holderType === "courier") return "Choose who holds the parcel.";
  const holderName = cleanText(body.holderName, 60);
  const location = cleanText(body.location, 120);
  if (!holderName || !location) return "Enter the holder's name and where the parcel is.";
  if (!String(body.holderPhone || "").trim()) return { holderType: body.holderType, holderName, location };
  const holderPhone = normalizePhone(body.holderPhone);
  if (!holderPhone) return "Enter a valid Nigerian phone number for the holder (e.g. 08012345678).";
  if (body.consent !== true) return `Confirm the holder agrees to their phone number being shown to the ${shownTo}.`;
  return { holderType: body.holderType, holderName, holderPhone, location };
}

// parcels/{parcelId} — the public face of an order (server-written; read only through /api/track)
export type Parcel = {
  parcelId: string;
  orderRef: string; // payments/storeOrders doc id
  sellerUid: string;
  sellerUsername: string;
  sellerName: string;
  buyerUid: string;
  buyerPhoneLast4: string;
  itemTitle: string;
  quantity: number;
  city: string;
  state: string;
  status: OrderStatus | "cancelled"; // "cancelled": only a logistics business's own shipment (lib/shipments.ts)
  // Official #NotesApp merch uses the same tracking page; its own four stages replace
  // the escrow-flavoured `status` wording (see lib/merch.ts MERCH_STEPS). A "shipment" is one a logistics business booked for its
  // own customer (no order, no escrow, no NotesApp buyer): buyerUid is "" and orderRef is the parcel ID.
  kind?: "store" | "merch" | "shipment" | "sale"; // "sale": a Business books sale sent for delivery (lib/books-delivery.ts)
  shipment?: ShipmentInfo;
  carrierUid?: string; // a store order delivered by the store's delivery partner
  carrierName?: string;
  merchStatus?: "preordered" | "printed" | "shipped" | "delivered" | "refunded";
  mode?: "courier" | "handoff";
  courier?: CourierInfo;
  custody: CustodyEntry[];
  createdAt: string;
  failedLookups?: { count: number; windowStart: string };
  lockedUntil?: string;
};

export type StoreOrder = {
  reference: string;
  parcelId: string;
  sellerUid: string;
  sellerUsername: string;
  buyerUid: string;
  buyerEmail: string;
  itemId: string;
  itemTitle: string;
  itemImage: string;
  quantity: number;
  variantLabel?: string; // e.g. "Size: XL, Colour: Red" for an item with options
  unitKobo: number;
  deliveryKobo: number;
  amountKobo: number;
  commissionKobo: number;
  address: { fullName: string; phone: string; street: string; city: string; state: string };
  status: OrderStatus;
  mode?: "courier" | "handoff";
  courier?: CourierInfo;
  paidAt: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  autoReleaseAt?: string;
  confirmedAt?: string;
  autoConfirmed?: boolean;
  disputeReason?: string;
  // Delivered by the store's delivery partner (lib/logistics.ts): who, what the buyer paid them and our commission from it.
  carrier?: { uid: string; username: string; name: string; feeKobo: number; cutKobo: number };
  // The partner was booked later from Business books (lib/books-delivery-server.ts), not chosen at checkout: paid from the shop's
  // wallet, or by the shop (or the buyer, on delivery) directly, when no partner pay is held here.
  booksDelivery?: { pay: "wallet" | "direct" | null; payer: string; bookedBy: string; bookedAt: string };
};

const ID_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O/1/I
export function newParcelId(): string {
  let s = "";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (const b of bytes) s += ID_CHARS[b % ID_CHARS.length];
  return `NA-${s}`;
}
export const normalizeParcelId = (v: unknown): string | null => {
  const s = String(v ?? "").toUpperCase().replace(/\s/g, "");
  const m = s.match(/^(?:NA-?)?([2-9A-HJ-NP-Z]{8})$/);
  return m ? `NA-${m[1]}` : null;
};

export const phoneLast4 = (phone: string) => String(phone).replace(/\D/g, "").slice(-4);
export const normalizePhone = (v: unknown): string | null => {
  const p = String(v ?? "").replace(/[\s-]/g, "");
  return /^(\+234|0)\d{10}$/.test(p) ? p : null;
};

export function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function isHttpsUrl(v: unknown): v is string {
  try {
    const u = new URL(String(v));
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}
