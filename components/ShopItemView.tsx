"use client";

import AppLink, { useAppPush } from "@/components/AppLink";
import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import CouponStrip from "@/components/CouponStrip";
import { useParams } from "next/navigation";
import { onAuthStateChanged, User } from "firebase/auth";
import { collection, doc, getDocs, getDoc, limit, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { startCheckout } from "@/lib/checkout";
import { formatNaira as nairaText } from "@/lib/booking-time";
import { moneyIn, priceCurrency, validateWorldAddress } from "@/lib/global-sales";
import PayPreview from "@/components/PayPreview";
import { NIGERIAN_STATES, validateAddress } from "@/lib/merch";
import { STORE_MAX_QTY } from "@/lib/orders";
import { digitalReady, isViewOnly, variantCombos, variantKey, type StoreItem } from "@/lib/store";
import { fmtSize } from "@/lib/store-files";
import NotifyWhenBack from "@/components/NotifyWhenBack";
import BoostNudge from "@/components/BoostNudge";
import { isMainHost } from "@/lib/host";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import FavoriteButton from "@/components/FavoriteButton";
import ReviewsPanel from "@/components/ReviewsPanel";
import MessageButton from "@/components/messages/MessageButton";
import { countView, useSavedItems } from "@/lib/store-social";
import { categoryOf } from "@/lib/store-meta";
import { useSiteOptional } from "@/components/site/SiteContext";
import { useBasket } from "@/lib/cart-client";
import DiscountCodeField from "@/components/DiscountCodeField";
import { ShareButton } from "@/components/share/ShareToNotesApp";

const field = "mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

export default function ShopItemPage() {
  const { itemId } = useParams<{ itemId: string }>();
  const push = useAppPush(); // a full page load on a member's own domain
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [item, setItem] = useState<(StoreItem & { ownerUid: string }) | null | undefined>(undefined);
  const [seller, setSeller] = useState<{ username: string; displayName: string; avatar: string; isOrg: boolean } | null>(null);
  const [more, setMore] = useState<StoreItem[]>([]);
  const [stat, setStat] = useState<{ views: number; favs: number } | null>(null);
  const { saved, toggle } = useSavedItems(user);
  const [quantity, setQuantity] = useState(1);
  const [selection, setSelection] = useState<string[]>([]); // one choice per option (Size, Colour …); "" = not chosen yet
  const [shown, setShown] = useState(0); // which photo is large
  const [addr, setAddr] = useState({ fullName: "", phone: "", street: "", city: "", state: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // On a member's site the item can also go in the basket (lib/cart-client.ts), to pay for several together.
  const site = useSiteOptional();
  const basket = useBasket(site?.uid ?? "");
  const [added, setAdded] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // The store's delivery partner (lib/logistics.ts): its price for this address replaces the item's own delivery fee.
  const [ship, setShip] = useState<{ partner: { name: string; username: string } | null; carrier: { name: string; feeKobo: number } | null } | null>(null);
  const [owned, setOwned] = useState(false); // this buyer already bought this download
  const [disc, setDisc] = useState<{ code: string; discountKobo: number } | null>(null);
  // On a seller's own domain (Enterprise) we only show the item; signing in and paying happen on the main site.
  const [customHost, setCustomHost] = useState(false);
  const [backTo, setBackTo] = useState<{ host: string; username: string } | null>(null);
  useEffect(() => {
    setCustomHost(!isMainHost(window.location.hostname));
    const from = new URLSearchParams(window.location.search).get("from");
    if (from) {
      fetch(`/api/public/domain-resolve?host=${encodeURIComponent(from)}`)
        .then((r) => r.json())
        .then((d) => d.found && setBackTo({ host: d.host, username: d.username }))
        .catch(() => {});
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u)), []);
  useEffect(() => {
    if (!user) return setOwned(false);
    getDocs(query(collection(db, "digitalPurchases"), where("buyerUid", "==", user.uid), where("itemId", "==", itemId), limit(1)))
      .then((s) => setOwned(!s.empty))
      .catch(() => setOwned(false));
  }, [user, itemId]);
  useEffect(() => {
    getDoc(doc(db, "storeItems", itemId))
      .then(async (s) => {
        const d = s.data() as (StoreItem & { ownerUid: string }) | undefined;
        if (!d || !d.sellable) return setItem(null);
        setItem({ ...d, id: s.id });
        const u = await getDoc(doc(db, "users", d.ownerUid));
        const ud = u.data();
        if (ud) setSeller({ username: ud.username, displayName: ud.displayName, avatar: ud.avatar || "", isOrg: ud.accountKind === "organisation" });
        getDocs(query(collection(db, "storeItems"), where("ownerUid", "==", d.ownerUid), limit(12)))
          .then((m) => setMore(m.docs.map((x) => ({ ...(x.data() as StoreItem), id: x.id })).filter((x) => x.id !== itemId && x.sellable && (x.kind === "digital" ? digitalReady(x) : (x.stock ?? 0) > 0)).slice(0, 4)))
          .catch(() => {});
      })
      .catch(() => setItem(null));
  }, [itemId]);

  // One look counted per browser per day, and the item's public numbers (views, saves).
  useEffect(() => {
    if (!item || user === undefined) return;
    countView(itemId, user);
    getDoc(doc(db, "storeStats", itemId)).then((s) => setStat(s.exists() ? { views: Number(s.data()?.views) || 0, favs: Number(s.data()?.favs) || 0 } : null)).catch(() => {});
  }, [itemId, !!item, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ask for the delivery partner's price once the buyer has said where it's going (and again when the quantity changes the weight).
  const physical = !!item && item.kind !== "digital";
  useEffect(() => {
    if (!physical || priceCurrency(item) !== "NGN") return; // our delivery partners work in Nigeria; elsewhere the seller delivers
    let gone = false;
    const t = window.setTimeout(() => {
      const q = new URLSearchParams({ view: "quote", itemId, qty: String(quantity), city: addr.city, state: addr.state });
      fetch(`/api/logistics?${q}`).then((r) => r.json()).then((j) => { if (!gone) setShip({ partner: j.partner ?? null, carrier: j.carrier ?? null }); }).catch(() => {});
    }, 400);
    return () => { gone = true; window.clearTimeout(t); };
  }, [physical, itemId, quantity, addr.city, addr.state]);

  if (item === undefined || user === undefined) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  if (!item) return <div className="px-6 py-24 text-center text-slate">This item isn&apos;t for sale here.</div>;

  const digital = item.kind === "digital";
  const viewOnly = isViewOnly(item);
  const unit = item.priceKobo ?? 0;
  const delivery = ship?.carrier ? ship.carrier.feeKobo : item.deliveryKobo ?? 0;
  const options = digital ? [] : item.options ?? [];
  const vs = item.variantStock ?? {};
  const chosen = options.length > 0 && options.every((_, i) => selection[i]);
  const selectedStock = chosen ? Number(vs[variantKey(selection)]) || 0 : null;
  // A choice can be picked if some combination with it (and with what's already chosen) is in stock.
  const available = (i: number, choice: string) =>
    variantCombos(options).some((c) => c[i] === choice && c.every((x, j) => j === i || !selection[j] || selection[j] === x) && (Number(vs[variantKey(c)]) || 0) > 0);
  const inStock = item.stock ?? 0; // total across options
  const maxQty = Math.max(1, Math.min(STORE_MAX_QTY, selectedStock ?? inStock));
  const photos = item.images?.length ? item.images : item.image ? [item.image] : [];
  const unitsLeft = selectedStock ?? inStock;
  const qty = Math.min(quantity, maxQty);
  const total = unit * qty + delivery;
  const off = disc?.discountKobo ?? 0;
  const partnerName = ship?.partner?.name;
  // Priced in the seller's own currency (lib/global-sales.ts), naira for most: every amount on the page is shown in it, the buyer pays
  // in theirs (PayPreview), and outside naira the seller delivers it themselves to an address anywhere.
  const cur = priceCurrency(item);
  const formatNaira = (minor: number) => moneyIn(minor, cur, nairaText);
  const set = (k: keyof typeof addr) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAddr((a) => ({ ...a, [k]: e.target.value }));

  async function payDigital() {
    setError("");
    if (!user) return push("/login");
    if (!agreed) return setError("Tick the box to confirm you understand a download is final.");
    setBusy(true);
    try {
      await startCheckout(user, { kind: "digital", itemId, acceptFinal: true, ...(disc ? { code: disc.code } : {}) }, { amountKobo: item?.priceKobo != null ? Math.max(0, item.priceKobo - off) : undefined, currency: cur });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start payment.");
      setBusy(false);
    }
  }

  function addToBasket() {
    setError("");
    if (!item?.id && !itemId) return;
    if (options.length && !chosen) return setError(`Choose ${options.map((o) => o.name.toLowerCase()).join(" and ")} first.`);
    if (selectedStock !== null && selectedStock <= 0) return setError("That option is sold out — pick another.");
    const ok = basket.add({
      itemId, quantity: qty, ...(options.length ? { variant: selection, variantLabel: options.map((o, i) => `${o.name}: ${selection[i]}`).join(", ") } : {}),
      title: item!.title, price: item!.price, priceKobo: unit, image: item!.image, ...(cur !== "NGN" ? { currency: cur } : {}),
    });
    if (!ok) return setError("Your basket is full. Pay for it first, then add more.");
    setAdded(true);
  }

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!user) return push("/login");
    if (options.length && !chosen) return setError(`Choose ${options.map((o) => o.name.toLowerCase()).join(" and ")} first.`);
    if (selectedStock !== null && selectedStock <= 0) return setError("That option is sold out — pick another.");
    const problem = cur === "NGN" ? validateAddress(addr) : validateWorldAddress(addr);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await startCheckout(user, { kind: "store", itemId, quantity: qty, ...(options.length ? { variant: selection } : {}), address: addr, ...(disc ? { code: disc.code } : {}) }, { amountKobo: Math.max(0, unit * qty + delivery - off), currency: cur });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start payment.");
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      {backTo && (
        <a href={`https://${backTo.host}/store`} className="mb-3 inline-block text-sm text-crimson underline">← Back to the store</a>
      )}
      <p className="text-sm text-slate">
        {seller ? <><Link href={`/u/${seller.username}/store`} className="text-crimson underline">{seller.displayName}&apos;s store</Link> <span aria-hidden="true">/</span> </> : null}
        {categoryOf(item)}{item.subcategory ? <> <span aria-hidden="true">›</span> {item.subcategory}</> : null}
      </p>
      <div className="mt-5 grid gap-10 lg:grid-cols-2">
        <div>
          {photos.length > 0 && (
            <div>
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photos[Math.min(shown, photos.length - 1)]} alt="" className="max-h-[36rem] w-full rounded-2xl border border-rule object-contain" />
                {!digital && user !== undefined && <FavoriteButton saved={saved.has(itemId)} onToggle={() => (user ? toggle(itemId) : push("/login"))} label={item.title} className="absolute right-3 top-3" />}
              </div>
              {photos.length > 1 && (
                <div className="mt-3 flex gap-2">
                  {photos.map((src, i) => (
                    <button key={src} type="button" onClick={() => setShown(i)} aria-label={`Photo ${i + 1}`} className={`overflow-hidden rounded-lg border-2 ${i === shown ? "border-crimson" : "border-rule"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="h-16 w-14 object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div>
          <span className="eyebrow">{digital ? (viewOnly ? "View only" : "Digital download") : "Physical item"}</span>
          <h1 className="mt-2 font-display text-3xl text-ink sm:text-4xl">{item.title}</h1>
          {seller && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Link href={`/u/${seller.username}/store`} className="flex items-center gap-2 text-sm text-ink">
                <Avatar src={seller.avatar} alt={seller.displayName} size={36} square={seller.isOrg} />
                <span>Sold by <span className="font-semibold text-crimson">{seller.displayName}</span><NameBadgeIcons username={seller.username} size={14} /></span>
              </Link>
              <MessageButton username={seller.username} profileUid={item.ownerUid} />
              {/* Share: Moments, Journals, another app, Copy link (components/share/ShareToNotesApp.tsx). */}
              <ShareButton shareRef={{ kind: "item", id: itemId }} path={typeof window === "undefined" ? `/shop/${itemId}` : window.location.pathname} title={item.title} />
            </div>
          )}
          <p className="mt-4 font-mono text-2xl text-crimson-bright">{formatNaira(unit)}</p>
          {seller && <CouponStrip seller={seller.username} itemId={itemId} className="mt-3" />}
          <ul className="mt-3 space-y-1 text-sm text-slate">
            {!digital && <li>📍 {item.shipsFrom ? <>Ships from <strong className="text-ink">{item.shipsFrom}</strong></> : "Ships from: the seller will confirm after your order"}</li>}
            {!digital && <li>🚚 {ship?.carrier ? <>{formatNaira(delivery)} delivery by <strong className="text-ink">{ship.carrier.name}</strong> to {addr.city || addr.state}</> : partnerName ? <>Delivered by <strong className="text-ink">{partnerName}</strong>: the price shows when you enter your address</> : delivery ? `${formatNaira(delivery)} delivery` : "Delivery arranged by the seller"}</li>}
            {stat && (stat.views > 0 || stat.favs > 0) && <li>👁 {stat.views} view{stat.views === 1 ? "" : "s"}{stat.favs > 0 ? ` · ♥ ${stat.favs} saved` : ""}</li>}
          </ul>

      {options.map((o, i) => (
        <div key={o.name} className="mt-6">
          <p className="font-ui text-xs font-bold text-ink">{o.name}{selection[i] ? <span className="ml-1 font-normal text-slate">: {selection[i]}</span> : null}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {o.choices.map((c) => {
              const ok = available(i, c);
              const on = selection[i] === c;
              return (
                <button
                  key={c}
                  type="button"
                  disabled={!ok && !on}
                  aria-pressed={on}
                  onClick={() => setSelection((cur) => { const n = options.map((_, j) => cur[j] || ""); n[i] = on ? "" : c; return n; })}
                  className={`min-w-[3rem] border px-3 py-2 text-sm ${on ? "border-ink bg-ink text-paper" : "border-rule text-ink"} ${!ok && !on ? "cursor-not-allowed text-slate/50 line-through opacity-60" : "hover:border-crimson"}`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {customHost && !user ? (
        <div className="card mt-8 p-5 text-sm">
          <p className="font-ui font-bold text-ink">{digital ? (viewOnly ? "View-only" : "Digital download") : "Buy this item"} · {formatNaira(unit)}</p>
          <p className="mt-1 text-slate">Sign in to buy. You&apos;ll be brought straight back here, then pay securely with Paystack.</p>
          <a href="/login" className="btn-primary mt-4 inline-block">Sign in to buy</a>
        </div>
      ) : digital ? (
        !digitalReady(item) ? (
          <p className="card mt-8 p-5 text-sm text-slate">The seller is still finishing setting this {viewOnly ? "up" : "download up"}. Check back soon.</p>
        ) : owned ? (
          <div className="card mt-8 p-5 text-sm">
            <p className="font-ui font-bold text-ink">{viewOnly ? "You own this" : "You own this download"}</p>
            <p className="mt-1 text-slate">Find it under My orders → My purchases.</p>
            <AppLink href="/orders" className="btn-primary mt-3 inline-block !px-4 !py-2 text-xs">{viewOnly ? "Open it" : "Go to my downloads"}</AppLink>
          </div>
        ) : (
          <div className="card mt-8 p-5 text-sm">
            {viewOnly ? (
              <>
                <p className="font-ui font-bold text-ink">{(item.lessonCount ?? 0) > 1 ? `Course · ${item.lessonCount} lessons` : "View-only"} · watch or read online</p>
                <p className="mt-1 text-slate">Instant access after payment. There is nothing to download: you watch the videos and read the PDFs here on #NotesApp, on up to <strong>2 devices</strong> (as many times as you like on those two).</p>
                {item.lessons && item.lessons.length > 0 && (
                  <ol className="mt-3 list-decimal space-y-0.5 pl-5 text-xs text-slate">
                    {item.lessons.map((l) => <li key={l.id}>{l.title} <span className="font-mono">· {l.kind === "video" ? "video" : "PDF"}</span></li>)}
                  </ol>
                )}
              </>
            ) : (
              <>
                <p className="font-ui font-bold text-ink">Digital download · {item.fileName}{item.fileSize ? ` (${fmtSize(item.fileSize)})` : ""}</p>
                <p className="mt-1 text-slate">Instant access after payment: no shipping, nothing to wait for.</p>
              </>
            )}
            <p className="mt-3 text-ink">Price: <strong>{formatNaira(unit)}</strong></p>
            <label className="mt-3 flex items-start gap-2 text-xs text-slate">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5" />
              <span>{viewOnly ? "I understand this is view-only, works on 2 devices, and once I open it the purchase is final and can't be refunded." : "I understand this is a digital download: once I download it the purchase is final and can't be refunded."} See <Link href="/terms" className="text-crimson underline">Terms 5g</Link>.</span>
            </label>
            {user && cur === "NGN" && <DiscountCodeField target="digital" seller={seller?.username} itemId={itemId} subtotalKobo={unit} onChange={setDisc} className="mt-3" />}
            {error && <p className="mt-3 text-sm text-crimson">{error}</p>}
            <button onClick={payDigital} disabled={busy} className="btn-primary mt-4">{busy ? "Please wait…" : user ? `Pay ${formatNaira(Math.max(0, unit - off))}` : "Sign in to buy"}</button>
            <PayPreview minor={Math.max(0, unit - off)} currency={cur} className="mt-2" />
          </div>
        )
      ) : inStock <= 0 ? (
        <div className="card mt-8 p-5 text-sm">
          <p className="font-ui font-bold text-ink">Sold out</p>
          <p className="mt-1 text-slate">This item is out of stock right now. We&apos;ll put an alert in your bell the moment the seller restocks it.</p>
          <div className="mt-3"><NotifyWhenBack itemId={itemId} /></div>
        </div>
      ) : (
      <form onSubmit={pay} className="mt-8 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate">Quantity
          <input type="number" min={1} max={maxQty} value={qty} onChange={(e) => setQuantity(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))} className={field} />
        </label>
        {site && (
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <button type="button" onClick={addToBasket} className="btn-primary">Add to basket</button>
            {added && <span className="text-sm text-ink">Added ✓ <Link href={`${site.base}/cart`} className="font-semibold text-crimson underline">View basket ({basket.count})</Link></span>}
            <span className="w-full text-xs text-slate">Or buy just this one now: fill in the address below.</span>
          </div>
        )}
        <div className="self-end text-sm text-ink">
          {formatNaira(unit)} × {qty}{delivery ? ` + ${formatNaira(delivery)} delivery${ship?.carrier ? ` by ${ship.carrier.name}` : ""}` : " · delivery arranged by the seller"} = <strong>{formatNaira(total)}</strong>
        </div>
        <p className="sm:col-span-2 mt-2 font-ui text-sm font-bold text-ink">Deliver to</p>
        <label className="text-xs text-slate">Full name<input value={addr.fullName} onChange={set("fullName")} className={field} /></label>
        <label className="text-xs text-slate">Phone (the seller and carriers may call this)<input value={addr.phone} onChange={set("phone")} placeholder={cur === "NGN" ? "08012345678" : "+254712345678"} className={field} /></label>
        <label className="text-xs text-slate sm:col-span-2">Street address<input value={addr.street} onChange={set("street")} className={field} /></label>
        <label className="text-xs text-slate">City / town<input value={addr.city} onChange={set("city")} className={field} /></label>
        {cur === "NGN" ? (
          <label className="text-xs text-slate">State
            <select value={addr.state} onChange={set("state")} className={field}>
              <option value="">Choose…</option>
              {NIGERIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        ) : (
          <label className="text-xs text-slate">Region and country<input value={addr.state} onChange={set("state")} placeholder="Nairobi County, Kenya" className={field} /></label>
        )}
        <p className="sm:col-span-2 text-xs text-slate">
          {unitsLeft <= 5 && <>Only {unitsLeft} left{selectedStock !== null ? " in that option" : ""} — we reserve your quantity for 30 minutes while you pay. </>}Your payment is held by #NotesApp until you confirm the parcel arrived (or 7 days after it&apos;s marked delivered). You get a parcel ID to track it, and you can report a problem.
          #NotesApp is not the seller or the carrier — see <Link href="/terms" className="text-crimson underline">Terms 5g</Link>.
        </p>
        {user && cur === "NGN" && <div className="sm:col-span-2"><DiscountCodeField target="store" seller={seller?.username} itemId={itemId} subtotalKobo={unit * qty} extraKobo={delivery} onChange={setDisc} className="mt-3" /></div>}
        {error && <p className="sm:col-span-2 text-sm text-crimson">{error}</p>}
        <button disabled={busy} className="btn-primary sm:col-span-2">{busy ? "Please wait…" : user ? `${site ? "Buy now: pay" : "Pay"} ${formatNaira(Math.max(0, total - off))}` : "Sign in to buy"}</button>
        <PayPreview minor={Math.max(0, total - off)} currency={cur} className="sm:col-span-2" />
      </form>
      )}
        </div>
      </div>

      {item.subtitle && (
        <div className="card mt-10 p-6">
          <h2 className="font-display text-xl text-ink">About this {digital ? "item" : "piece"}</h2>
          <p className="mt-2 whitespace-pre-line text-sm text-slate">{item.subtitle}</p>
        </div>
      )}

      {!customHost && <ReviewsPanel itemId={itemId} user={user} sellerUid={item.ownerUid} title="Reviews of this item" creatorUsername={seller?.username} />}

      {more.length > 0 && (
        <div className="mt-12">
          <div className="flex items-end justify-between">
            <h2 className="font-display text-2xl text-ink">More from {seller?.displayName ?? "this store"}</h2>
            {seller && <Link href={`/u/${seller.username}/store`} className="text-sm font-semibold text-crimson underline">Visit store →</Link>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {more.map((m) => (
              <Link key={m.id} href={`/shop/${m.id}`} className="card overflow-hidden hover:border-crimson">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.image} alt={m.title} className="aspect-[3/4] w-full object-cover" />
                <span className="block p-3"><span className="block truncate font-ui text-sm font-bold text-ink">{m.title}</span><span className="block font-mono text-xs text-crimson-bright">{m.price}</span></span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[["You pay here", "Through #NotesApp checkout, with Paystack."], ["Money is held", "The seller is paid only after you confirm delivery."], ["Parcel ID on every order", "Track it on the Track a parcel page."], ["Delivered by the seller", "See where it ships from, above."]].map(([h, t]) => (
          <div key={h} className="card p-5"><p className="font-ui text-sm font-bold text-ink">{h}</p><p className="mt-1 text-xs text-slate">{t}</p></div>
        ))}
      </div>
      <BoostNudge itemId={itemId} title={item.title} author={seller?.displayName || "Your store"} image={item.image} authorUid={item.ownerUid} />
    </section>
  );
}
