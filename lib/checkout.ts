import { User } from "firebase/auth";
import { PAY_EVENT, WALLET_LIVE, isWalletKind, type PayAsk } from "./wallet";
import { isSaleKind } from "./global-sales";
import { preferredCurrency } from "./local-currency";

// Ask "wallet or card?" when the member has anything in their wallet and this can be paid from it; card otherwise.
async function choosePayment(user: User, kind: string, amountKobo?: number): Promise<"wallet" | "card" | null> {
  if (!WALLET_LIVE || !isWalletKind(kind)) return "card";
  const w = await fetch(`/api/wallet?brief=1&kind=${encodeURIComponent(kind)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!w || (w.creditKobo <= 0 && w.bonusKobo <= 0)) return "card";
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<PayAsk & { resolve: typeof resolve }>(PAY_EVENT, { detail: { kind, amountKobo, creditKobo: w.creditKobo, bonusKobo: w.bonusKobo, resolve } }));
  });
}

async function post(user: User, body: unknown) {
  const res = await fetch("/api/paystack/initialize", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  return { res, json: await res.json() };
}

// Browser side of a Paystack checkout: ask the server to start one,
// then send the buyer to Paystack's hosted page. Accounts created
// before consent was collected are asked to accept the Terms and
// Privacy Policy once, then the checkout is retried.
export async function startCheckout(
  user: User,
  // `code`: a discount code the buyer applied (components/DiscountCodeField.tsx); the server checks it again and prices the order.
  body: { code?: string } & (
    | { kind: "booking"; username: string; date: string; slot: string; mode?: "in_person" | "online" }
    | { kind: "subscription"; username: string; tier?: "premium" | "vip" | "vvip" }
    | { kind: "boost"; noteId: string; packageId: string; place?: import("./promo-place").PromoPlace }
    | { kind: "boost"; itemId: string; packageId: string; place?: import("./promo-place").PromoPlace }
    | { kind: "digital"; itemId: string; acceptFinal: boolean }
    | { kind: "course"; courseId: string }
    | { kind: "tier"; tier: "pro" | "business"; interval: "monthly" | "annually" }
    | { kind: "badge" }
    | { kind: "gold_deposit" }
    | { kind: "gold" }
    | { kind: "ad"; packageId: string; advertiserName: string; title: string; text: string; image: string; href: string; placements: string[]; agreed: boolean; place?: import("./promo-place").PromoPlace }
    | { kind: "store"; itemId: string; quantity: number; variant?: string[]; address: import("./merch").DeliveryAddress }
    | { kind: "store_cart"; lines: import("./cart").CartLine[]; address: import("./merch").DeliveryAddress }
    | { kind: "merch"; product: string; colour?: string; logoId?: string; place?: import("./merch").MerchPlace; size?: string; name?: string; pattern?: string; quantity: number; address: import("./merch").DeliveryAddress }
    | { kind: "gift"; username: string; amountNaira: number; giftId?: string; noteId?: string; liveId?: string; message?: string; anonymous?: boolean; quantity?: number; toKind?: string; context?: string; mediaId?: string; replayId?: string; cubeVideoId?: string; cubeCommentId?: string }
    | { kind: "wallet_topup"; amountNaira: number }
    | { kind: "life_naira"; amountNaira: number }
    | { kind: "nana_credit"; packId: string }
    | { kind: "logistics_addon" }
    | { kind: "inventory_addon" }
    | { kind: "hotel_addon"; addon: string }
    | { kind: "certificate"; courseId: string; learnerName: string }
    | { kind: "giving"; cid: string; amountNaira: number; fund: string; note?: string; anonymous?: boolean; cover?: boolean }
    | { kind: "ticket"; eventId: string; typeId: string; quantity: number }
    | { kind: "live_ticket"; eventId: string }
    | { kind: "meeting"; meetingId: string }
    | { kind: "invite_pack"; pack: string }
    | { kind: "seat_pack"; pack: string; period: "monthly" | "yearly" }),
  // payWith: the buyer already chose (Notes Life has its own Wallet and Card buttons, and no chooser on its page).
  // stayIfPaid: paid from the wallet already, so don't leave the page (a gift during a live: leaving would drop the sender out of
  // the room, and end it if they host). Returns { paid: true, reference } then; otherwise goes to the payment page as before.
  // currency: what the price is in (an item priced in the seller's own currency, lib/global-sales.ts); the wallet holds naira only.
  opts: { amountKobo?: number; payWith?: "wallet" | "card"; stayIfPaid?: boolean; currency?: string } = {},
): Promise<{ paid: true; reference: string } | void> {
  const foreign = !!opts.currency && opts.currency !== "NGN";
  const how = opts.payWith ?? (foreign ? "card" : await choosePayment(user, body.kind, opts.amountKobo));
  if (!how) throw new Error(""); // closed the chooser: nothing to show
  // Downloads, shop items, baskets, courses and sessions are paid in the buyer's currency (their pick in the footer, else where they
  // are; lib/local-currency.ts): the server sends anything but naira-for-naira to Stripe, Flutterwave or Paystack in that currency.
  const withCurrency = isSaleKind(body.kind) ? { ...body, payCurrency: preferredCurrency().currency } : body;
  const sent: object = how === "wallet" ? { ...withCurrency, payWith: "wallet" } : withCurrency;
  let { res, json } = await post(user, sent);
  if (res.status === 403 && json.code === "consent_required") {
    const ok = window.confirm(
      "Before paying, please confirm you agree to the Terms of Service (/terms) and Privacy Policy (/privacy)."
    );
    if (!ok) throw new Error("You need to accept the Terms and Privacy Policy to pay.");
    const c = await fetch("/api/consent", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    if (!c.ok) throw new Error("Couldn't record your acceptance. Try again.");
    ({ res, json } = await post(user, sent));
  }
  if (!res.ok) throw new Error(json.error || "Couldn't start payment.");
  if (opts.stayIfPaid && json.paid === true) return { paid: true, reference: String(json.reference ?? "") };
  window.location.href = json.authorizationUrl;
}
