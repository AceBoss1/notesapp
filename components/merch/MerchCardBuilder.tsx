"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { startCheckout } from "@/lib/checkout";
import { formatNaira } from "@/lib/booking-time";
import { MERCH_MAX_QTY, NIGERIAN_STATES, MerchError, applyMerch, getMerchCard, quoteMerch, validateAddress, type DeliveryAddress, type MerchSettings } from "@/lib/merch";
import { roleLine, shortAddress, type ContactCard } from "@/lib/contact-card";
import { nfcCardUrl } from "@/lib/nfc-card";
import { useMainSiteUrl } from "@/lib/use-family-url";
import DiscountCodeField from "@/components/DiscountCodeField";
import NfcCardMockup from "./NfcCardMockup";

// The item page of an NFC contact card or sticker pack (lib/merch.ts MERCH_CARDS). Nothing to choose but how many: each is made for the
// buyer, printed with their own contact card and written with their card's address. The page shows them that card and address (from
// /api/cards/mine); checkout takes the username from their profile again on the server, so what's printed is always theirs.
const field = "mt-1 w-full rounded-lg border border-rule bg-card px-3 py-2 font-body text-sm focus:border-crimson outline-none";
const EMPTY: DeliveryAddress = { fullName: "", phone: "", street: "", city: "", state: "" };

export default function MerchCardBuilder({ product, settings, state }: { product: string; settings: MerchSettings; state: "open" | "soon" | "closed" }) {
  useMemo(() => applyMerch(settings), [settings]); // Admin's prices, not the built-in defaults
  const id = product.split(":")[1];
  const card = getMerchCard(id);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [mine, setMine] = useState<ContactCard | null | undefined>(undefined);
  const [qty, setQty] = useState(1);
  const [addr, setAddr] = useState<DeliveryAddress>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [disc, setDisc] = useState<{ code: string; discountKobo: number } | null>(null);
  const base = useMainSiteUrl();
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (!user) { setMine(user === null ? null : undefined); return; }
    let alive = true;
    user.getIdToken().then((t) => fetch("/api/cards/mine", { headers: { Authorization: `Bearer ${t}` } }))
      .then((r) => (r.ok ? r.json() : { card: null })).then((j: { card: ContactCard | null }) => { if (alive) setMine(j.card); })
      .catch(() => { if (alive) setMine(null); });
    return () => { alive = false; };
  }, [user]);

  let quote: ReturnType<typeof quoteMerch> | null = null, problem = "";
  try { quote = quoteMerch({ product, quantity: qty }); } catch (e) { problem = e instanceof MerchError ? e.message : "Check your choices."; }
  if (!card) return null;
  const address = mine ? nfcCardUrl(base, mine.username) : "";
  const total = quote ? quote.quote.subtotalKobo + quote.quote.deliveryKobo - (disc?.discountKobo ?? 0) : 0;

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const bad = validateAddress(addr);
    if (bad) return setError(bad);
    if (!user || !quote || !mine) return;
    setBusy(true);
    try {
      await startCheckout(user, { kind: "merch", product, quantity: qty, address: addr, ...(disc ? { code: disc.code } : {}) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start payment.");
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <NfcCardMockup card={card} name={mine?.name} role={mine ? roleLine(mine) : undefined} photo={mine?.avatar || undefined} />
      </div>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="font-display text-3xl text-ink">{card.name}</h1>
          {quote && <p className="font-mono text-lg text-crimson-bright" aria-live="polite">{formatNaira(quote.quote.eachKobo)}</p>}
        </div>
        <p className="mt-2 text-sm text-ink">{card.blurb}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate">
          <li>Works with any phone that reads NFC: Android phones and iPhone XS or newer. No app needed.</li>
          <li>Phones without NFC can scan the QR code{card.id === "nfc-card" ? " on the back" : " printed on the pack"}.</li>
          <li>Change your job or links any time: the card opens your card as it is now, so it never goes out of date.</li>
        </ul>

        <div className="card mt-5 p-4 text-sm" aria-live="polite">
          <p className="font-bold text-ink">Made for you</p>
          {user === null ? <p className="mt-1 text-slate">Sign in to see your card and the address we write on the chip.</p>
            : mine === undefined ? <p className="mt-1 text-slate">Loading your card…</p>
            : mine === null ? <p className="mt-1 text-crimson">An NFC card is made with your username. Choose one on your profile (<Link href="/profile/edit" className="underline">Edit profile</Link>) first.</p>
            : <>
                <p className="mt-1 text-slate">Printed with <b className="text-ink">{mine.name}</b>{roleLine(mine) ? <>, {roleLine(mine)}</> : null}, and written with your card&apos;s address:</p>
                <p className="mt-1 break-all font-mono text-xs text-ink">{shortAddress(address)}</p>
                <p className="mt-1 text-xs text-slate">See it now: <Link href={mine.cardPath} className="text-crimson underline">your digital card</Link>. The card prints what your profile says when the batch is printed.</p>
              </>}
        </div>

        <div className="mt-5 flex items-center gap-3">
          <span className="text-sm font-bold text-ink">How many</span>
          <button type="button" aria-label="One fewer" onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-9 w-9 rounded-full border border-rule text-lg">−</button>
          <b className="w-6 text-center text-lg" aria-live="polite">{qty}</b>
          <button type="button" aria-label="One more" onClick={() => setQty((q) => Math.min(MERCH_MAX_QTY, q + 1))} className="h-9 w-9 rounded-full border border-rule text-lg">+</button>
          <span className="text-xs text-slate">{card.pack > 1 ? `packs of ${card.pack}, ` : ""}up to {MERCH_MAX_QTY}</span>
        </div>

        {quote ? (
          <dl className="card mt-5 p-4 text-sm" aria-live="polite">
            {quote.quote.lines.map((l) => <div key={l.label} className="flex justify-between py-0.5"><dt>{l.label}</dt><dd>{formatNaira(l.kobo)}</dd></div>)}
            {qty > 1 && <div className="flex justify-between py-0.5"><dt>× {qty}</dt><dd>{formatNaira(quote.quote.subtotalKobo)}</dd></div>}
            <div className="flex justify-between py-0.5"><dt>Delivery anywhere in Nigeria</dt><dd>{formatNaira(quote.quote.deliveryKobo)}</dd></div>
            {disc && <div className="flex justify-between py-0.5 text-emerald-700"><dt>Code {disc.code}</dt><dd>−{formatNaira(disc.discountKobo)}</dd></div>}
            <div className="mt-1 flex justify-between border-t border-rule pt-2 text-base font-extrabold"><dt>Total</dt><dd>{formatNaira(total)}</dd></div>
          </dl>
        ) : <p className="mt-5 text-sm text-crimson">{problem}</p>}

        {state !== "open" ? (
          <p className="mt-5 rounded-xl border border-rule bg-card px-4 py-3 text-sm text-ink" role="status">
            {state === "soon" ? <>Orders open on <b>{settings.batch.opensOn}</b> for {settings.batch.label}. You can look now and come back then.</> : <>Orders aren&apos;t open right now: the next batch opens soon. You can still see the price.</>}
          </p>
        ) : user === null ? (
          <p className="mt-5 text-sm text-slate"><Link href={`/login?next=/merchstore/${id}`} className="font-semibold text-crimson underline">Sign in</Link> to pre-order.</p>
        ) : user && quote && mine ? (
          <form onSubmit={pay} className="mt-5 grid gap-2">
            <p className="text-sm font-bold text-ink">Deliver to</p>
            <label className="text-xs text-slate">Recipient name<input value={addr.fullName} onChange={(e) => setAddr({ ...addr, fullName: e.target.value })} className={field} autoComplete="name" /></label>
            <label className="text-xs text-slate">Phone<input value={addr.phone} onChange={(e) => setAddr({ ...addr, phone: e.target.value })} placeholder="08012345678" className={field} autoComplete="tel" /></label>
            <label className="text-xs text-slate">Street address<input value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} className={field} autoComplete="street-address" /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate">City or town<input value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} className={field} /></label>
              <label className="text-xs text-slate">State
                <select value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} className={field}>
                  <option value="">Choose…</option>
                  {NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>
            </div>
            <DiscountCodeField target="merch" itemId={`card-${card.id}`} subtotalKobo={quote.quote.subtotalKobo} extraKobo={quote.quote.deliveryKobo} onChange={setDisc} className="mt-2" />
            {error && <p className="text-sm text-crimson" role="alert">{error}</p>}
            <button disabled={busy} className="btn-primary mt-1 !py-3 text-sm">{busy ? "Starting…" : `Pre-order for ${formatNaira(Math.max(0, total))}`}</button>
            <p className="text-[11px] text-slate">{settings.batch.label} closes {settings.batch.closesOn}. {settings.batch.note} Refunds are available until the batch is printed.</p>
          </form>
        ) : null}
      </div>
    </div>
  );
}
