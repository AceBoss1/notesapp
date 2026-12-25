"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { naira } from "@/lib/books";
import { DELIVERY_STATUS, DELIVERY_VIAS, deliveryOpen, type DeliveryPay, type DeliveryPayer, type DeliveryRow, type DeliveryVia } from "@/lib/books-delivery";
import { NIGERIAN_STATES } from "@/lib/merch";
import { waNumber } from "@/lib/shipments";
import { Icon, Sheet, WhatsAppIcon, field, nairaInput, pill, type Api } from "./shared";

// Delivery from Business books (lib/books-delivery.ts; mockups docs/mockups/books-delivery and docs/mockups/owner-asks-24dec): the
// Deliveries tab (online orders still waiting for delivery, recent walk-in sales to send, and every delivery with where it is) and the
// sheet that sends one. Messages: NotesChat when the customer is on #NotesApp, WhatsApp only when they aren't.

type View = {
  rows: DeliveryRow[];
  waiting: { orderRef: string; title: string; qty: number; amountKobo: number; buyer: string; address: { fullName: string; phone: string; street: string; city: string; state: string }; paidAt: string; onNotesApp: boolean }[];
  sendable: { entryId: string; title: string; totalKobo: number; partyName: string; at: string }[];
  partner: { name: string; username: string } | null;
  walletKobo: number | null;
};
export type DeliverTarget =
  | { kind: "sale"; entryId: string; title: string; totalKobo: number; name?: string; phone?: string }
  | { kind: "order"; orderRef: string; title: string; address: View["waiting"][number]["address"] };
type Booked = { parcelId: string; link: string; partner: string | null; partnerTold: boolean; buyer: { onNotesApp: boolean; channel: "notesapp" | "whatsapp"; phone: string; text: string } };

const seg = (on: boolean) => `rounded-xl border px-2 py-2.5 font-ui text-sm font-semibold ${on ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink"}`;

export function DeliverSheet({ api, target, onClose, onDone }: { api: Api; target: DeliverTarget; onClose: () => void; onDone?: () => void }) {
  const online = target.kind === "order";
  const a = online ? target.address : null;
  const [info, setInfo] = useState<Pick<View, "partner" | "walletKobo"> | null>(null);
  const [via, setVia] = useState<DeliveryVia>("partner");
  const [name, setName] = useState(a?.fullName ?? (target.kind === "sale" ? target.name ?? "" : ""));
  const [phone, setPhone] = useState(a?.phone ?? (target.kind === "sale" ? target.phone ?? "" : ""));
  const [address, setAddress] = useState(a?.street ?? "");
  const [city, setCity] = useState(a?.city ?? "");
  const [state, setState] = useState(a?.state ?? "Lagos");
  const [kg, setKg] = useState("1");
  const [pay, setPay] = useState<DeliveryPay>("direct");
  const [payer, setPayer] = useState<DeliveryPayer>(online ? "seller" : "customer");
  const [fee, setFee] = useState("");
  const [method, setMethod] = useState("transfer");
  const [quote, setQuote] = useState<{ feeKobo: number; partner: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Booked | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => { api<View>("view=deliveries").then((v) => { setInfo({ partner: v.partner, walletKobo: v.walletKobo }); if (!v.partner) setVia(online ? "partner" : "riders"); if (v.walletKobo !== null && v.walletKobo > 0) setPay("wallet"); }).catch(() => setInfo({ partner: null, walletKobo: null })); }, [api, online]);
  // The partner's price for this address (the server works it out again when booking).
  useEffect(() => {
    if (via !== "partner" || !info?.partner || !city.trim() || !state) { setQuote(undefined); return; }
    const t = setTimeout(() => { api<{ quote: { feeKobo: number; partner: string } | null }>("", { action: "deliveryQuote", city, state, weightKg: Number(kg) || 1 }).then((r) => setQuote(r.quote)).catch(() => setQuote(null)); }, 400);
    return () => clearTimeout(t);
  }, [api, via, info, city, state, kg]);
  useEffect(() => { if (pay === "wallet" && payer === "buyer_on_delivery") setPayer("seller"); }, [pay, payer]);

  const feeKobo = via === "partner" ? quote?.feeKobo ?? 0 : nairaInput(fee) ?? 0;
  const canWallet = info?.walletKobo !== null && info?.walletKobo !== undefined;
  const short = pay === "wallet" && canWallet && via === "partner" && feeKobo > (info?.walletKobo ?? 0);

  const save = async () => {
    setErr(""); setBusy(true);
    try {
      const r = await api<Booked>("", {
        action: "deliver", ...(target.kind === "order" ? { orderRef: target.orderRef } : { entryId: target.entryId }), method,
        delivery: { via, pay: via === "partner" ? pay : null, payer, feeKobo: via === "partner" ? undefined : feeKobo, receiverName: name, receiverPhone: phone, address, city, state, weightKg: Number(kg) || 1 },
      });
      setDone(r); onDone?.();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const tellInChat = async () => {
    if (!done) return;
    setMsg("");
    try { await api("", { action: "deliveryTell", parcelId: done.parcelId }); setMsg("Sent in NotesChat."); } catch (e) { setMsg((e as Error).message); }
  };

  if (done) return (
    <Sheet title="Delivery booked" eyebrow={`Parcel ${done.parcelId}`} onClose={onClose}>
      <div className="rounded-2xl bg-field p-4 text-sm text-ink">
        <p className="font-ui font-semibold">{done.partner ? `${done.partner} · waiting for pick-up` : "Waiting for pick-up"}</p>
        {done.partner && <p className="mt-1 text-slate">{done.partnerTold ? `${done.partner} has the address and number in NotesChat.` : `${done.partner} got a bell with the details. Message them too.`}</p>}
      </div>
      <p className="mt-4 font-ui text-sm font-semibold text-ink">Tell the customer</p>
      {done.buyer.onNotesApp ? (
        <>
          <button onClick={tellInChat} className="btn-primary mt-2 w-full"><Icon name="chat" className="h-4 w-4" />Send tracking link in NotesChat</button>
          <p className="mt-2 text-xs text-slate">They&apos;re on #NotesApp, so it goes to NotesChat.</p>
        </>
      ) : (
        <>
          <a href={`https://wa.me/${waNumber(done.buyer.phone)}?text=${encodeURIComponent(done.buyer.text)}`} target="_blank" rel="noopener" className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1E7A4C] px-5 py-3 font-ui text-sm font-semibold text-white hover:bg-[#17633d]"><WhatsAppIcon />Send tracking link on WhatsApp</a>
          <p className="mt-2 text-xs text-slate">They aren&apos;t on #NotesApp, so it goes by WhatsApp from your phone.</p>
        </>
      )}
      <button onClick={() => { void navigator.clipboard?.writeText(done.link); setMsg("Tracking link copied."); }} className={`${pill} mt-2 w-full`}><Icon name="link" className="h-4 w-4" />Copy tracking link</button>
      {msg && <p className="mt-3 text-sm text-ink" role="status">{msg}</p>}
      <button onClick={onClose} className="btn-ghost mt-4 w-full">Done</button>
    </Sheet>
  );

  return (
    <Sheet title={online ? "Arrange delivery" : "Deliver this sale"} eyebrow={online ? `Online order · ${target.title}` : `Sale · ${target.title}`} onClose={onClose}>
      {!info ? <p className="text-sm text-slate">Loading…</p> : <>
        <p className="font-ui text-sm font-semibold text-ink">Who delivers it?</p>
        <div className="mt-2 grid gap-2">
          {DELIVERY_VIAS.filter((v) => !online || v.id === "partner").map((v) => {
            const off = v.id === "partner" && !info.partner;
            return (
              <button key={v.id} disabled={off} onClick={() => setVia(v.id)} className={`rounded-2xl border px-4 py-3 text-left disabled:opacity-50 ${via === v.id ? "border-crimson bg-crimson/5" : "border-rule bg-card"}`}>
                <span className="flex items-center justify-between gap-2 font-ui text-sm font-semibold text-ink">{v.id === "partner" && info.partner ? info.partner.name : v.name}{v.id === "partner" && via === "partner" && quote ? <span>{naira(quote.feeKobo)}</span> : null}</span>
                <span className="block text-xs text-slate">{v.id === "partner" ? (info.partner ? "Your delivery partner · priced from their rate card" : "No delivery partner yet") : v.blurb}</span>
              </button>
            );
          })}
        </div>
        {!info.partner && <p className="mt-2 text-xs text-slate"><Link href="/logistics/network" className="font-semibold text-crimson">Find a delivery partner</Link> in the logistics network{online ? ". Or hand the order to your own rider in " : "."}{online && <Link href="/orders" className="font-semibold text-crimson">Orders</Link>}</p>}
        {online && info.partner && <p className="mt-2 text-xs text-slate">Your own riders or yourself? Hand it over in <Link href="/orders" className="font-semibold text-crimson">Orders</Link>: the buyer follows it the same way.</p>}

        <div className="mt-4 grid gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Receiver's name" aria-label="Receiver's name" className={field} />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Receiver's phone" aria-label="Receiver's phone" inputMode="tel" className={field} />
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Delivery address" aria-label="Delivery address" className={field} />
          <div className="grid grid-cols-2 gap-2">
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="City or town" aria-label="City or town" className={field} />
            <select value={state} onChange={(e) => setState(e.target.value)} aria-label="State" className={field}>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select>
          </div>
          {via === "partner" && <label className="flex items-center gap-2 text-sm text-slate">Weight <input value={kg} onChange={(e) => setKg(e.target.value)} inputMode="decimal" aria-label="Weight in kilograms" className={`${field} !w-20`} /> kg</label>}
        </div>
        {via === "partner" && quote === null && <p className="mt-2 text-sm text-amber-900">Your partner doesn&apos;t deliver to {state} yet.</p>}

        {via === "partner" ? (
          <>
            <p className="mt-4 font-ui text-sm font-semibold text-ink">Pay {info.partner?.name ?? "your partner"} how?</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button disabled={!canWallet} onClick={() => setPay("wallet")} className={`${seg(pay === "wallet")} disabled:opacity-40`}>From my wallet</button>
              <button onClick={() => setPay("direct")} className={seg(pay === "direct")}>I&apos;ll pay them</button>
            </div>
            <p className="mt-1 text-xs text-slate">{pay === "wallet" ? `From your NotesApp Credit${canWallet ? ` (${naira(info.walletKobo ?? 0)})` : ""}. Held until it's delivered, then paid to them; back to your wallet if you cancel before pick-up.` : canWallet ? "You pay them cash or transfer. Books just records it." : "Only the owner or a manager pays from the shop's wallet. You pay them; Books records it."}</p>
            {short && <p className="mt-1 text-sm text-amber-900">Not enough in your wallet. <Link href="/profile/wallet" className="font-semibold text-crimson">Top up</Link> or choose &quot;I&apos;ll pay them&quot;.</p>}
            {pay === "direct" && payer !== "buyer_on_delivery" && (
              <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="How you pay them" className={`${field} mt-2`}><option value="transfer">I pay by transfer</option><option value="cash">I pay cash</option><option value="pos">I pay by POS</option></select>
            )}
          </>
        ) : (
          <label className="mt-4 block text-sm font-semibold text-ink">Delivery charge to the customer <span className="font-normal text-slate">(₦, optional)</span>
            <input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder="0" className={`${field} mt-1`} />
          </label>
        )}

        <p className="mt-4 font-ui text-sm font-semibold text-ink">Who pays {feeKobo ? naira(feeKobo) : "for delivery"}?</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {online
            ? <><button onClick={() => setPayer("seller")} className={seg(payer === "seller")}>Me (an expense)</button><button disabled={pay === "wallet"} onClick={() => setPayer("buyer_on_delivery")} className={`${seg(payer === "buyer_on_delivery")} disabled:opacity-40`}>Buyer pays the rider</button></>
            : <><button onClick={() => setPayer("customer")} className={seg(payer === "customer")}>Customer (add to sale)</button><button onClick={() => { setPayer("seller"); if (via !== "partner") setFee(""); }} className={seg(payer === "seller")}>Me{via === "partner" ? " (an expense)" : ""}</button></>}
        </div>
        <p className="mt-1 text-xs text-slate">{payer === "customer" ? "A Delivery line is added to the sale and its receipt." : payer === "buyer_on_delivery" ? "The buyer pays the rider when it arrives. Nothing is recorded in your books." : via === "partner" ? "Booked as a Delivery expense, so your profit stays true." : "Your own delivery costs: add them under Expenses when you pay them."}</p>

        {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
        <button onClick={save} disabled={busy || short || (via === "partner" && !quote)} className="btn-primary mt-5 w-full disabled:opacity-40">{busy ? "Booking…" : `Book delivery${feeKobo ? ` · ${naira(feeKobo)}` : ""}`}</button>
      </>}
    </Sheet>
  );
}

export default function DeliveriesTab({ api, onChanged }: { api: Api; onChanged: () => void }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [show, setShow] = useState<"open" | "done" | "all">("open");
  const [target, setTarget] = useState<DeliverTarget | null>(null);
  const [more, setMore] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => api<View>("view=deliveries").then(setV).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => (v?.rows ?? []).filter((r) => (show === "all" ? true : show === "open" ? deliveryOpen(r.status) : !deliveryOpen(r.status))), [v, show]);
  const step = async (r: DeliveryRow, s: "picked_up" | "link" | "delivered" | "cancel") => {
    setMsg("");
    try {
      const extra = s === "picked_up" ? { holderName: window.prompt("Who picked it up? (rider's name)", r.partner ?? "") ?? "" } : {};
      if (s === "cancel" && !window.confirm("Cancel this delivery? Money paid from your wallet comes back.")) return;
      const res = await api<{ url?: string; message?: string }>("", { action: "deliveryStep", parcelId: r.parcelId, step: s, ...extra });
      if (res.url) { await navigator.clipboard?.writeText(res.url).catch(() => {}); setMsg(`Hand-over link copied. Send it to the rider: ${res.url}`); }
      else if (res.message) setMsg(res.message);
      await load(); onChanged();
    } catch (e) { setMsg((e as Error).message); }
  };

  if (err) return <p className="text-sm text-red-700">{err}</p>;
  if (!v) return <p className="text-sm text-slate">Loading deliveries…</p>;
  const counts = { open: v.rows.filter((r) => deliveryOpen(r.status)).length, done: v.rows.filter((r) => !deliveryOpen(r.status)).length };
  return (
    <div className="space-y-6">
      {v.waiting.length > 0 && (
        <section>
          <h3 className="font-ui text-base font-semibold text-ink">Online orders waiting for delivery</h3>
          <p className="text-sm text-slate">Paid, with no delivery chosen yet.</p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {v.waiting.map((o) => (
              <div key={o.orderRef} className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4">
                <p className="font-ui text-sm font-semibold text-ink">{o.qty} × {o.title} · {naira(o.amountKobo)}</p>
                <p className="text-xs text-slate">{o.buyer} · {o.address?.city}, {o.address?.state}{o.onNotesApp ? " · on #NotesApp" : ""}</p>
                <button onClick={() => setTarget({ kind: "order", orderRef: o.orderRef, title: o.title, address: o.address })} className="btn-primary mt-3 !py-2 text-sm">Arrange delivery</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-ui text-base font-semibold text-ink">Deliveries</h3>
          <div className="flex gap-2">
            {(["open", "done", "all"] as const).map((k) => <button key={k} onClick={() => setShow(k)} className={`rounded-full px-3 py-1.5 font-ui text-sm font-semibold ${show === k ? "bg-crimson text-paper" : "border border-rule bg-card text-ink"}`}>{k === "open" ? `Open · ${counts.open}` : k === "done" ? "Delivered" : "All"}</button>)}
          </div>
        </div>
        {msg && <p className="mt-3 break-all rounded-2xl bg-field px-4 py-3 text-sm text-ink" role="status">{msg}</p>}
        {rows.length === 0 ? <p className="mt-3 rounded-2xl bg-field px-4 py-6 text-center text-sm text-slate">{show === "open" ? "Nothing on the way right now." : "No deliveries here yet."}</p> : (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {rows.map((r) => (
              <div key={r.parcelId} className="rounded-2xl border border-rule bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-ui text-sm font-semibold text-ink">{r.source === "online" ? "Online order · " : ""}{r.title}</p>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 font-ui text-[11px] font-bold ${r.status === "dispatched" ? "bg-blue-50 text-blue-800" : deliveryOpen(r.status) ? "bg-amber-50 text-amber-900" : r.status === "cancelled" ? "bg-field text-slate" : "bg-emerald-50 text-emerald-800"}`}>{DELIVERY_STATUS[r.status] ?? r.status}</span>
                </div>
                <p className="mt-1 text-xs text-slate">{r.parcelId} · {r.partner ?? (r.via === "self" ? "You deliver it" : r.via === "riders" || r.via === "handoff" ? "Your rider" : r.via === "courier" ? "Courier" : "")} · {r.receiver ? `${r.receiver}, ` : ""}{r.city}{r.feeKobo ? ` · ${naira(r.feeKobo)}` : ""}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/track/${r.parcelId}`} className={`${pill} !px-3 !py-1.5 text-xs`}>Track</Link>
                  {r.source === "online" ? <Link href="/orders" className={`${pill} !px-3 !py-1.5 text-xs`}>Open in Orders</Link> : deliveryOpen(r.status) && <>
                    {r.status === "paid" && <button onClick={() => step(r, "picked_up")} className={`${pill} !px-3 !py-1.5 text-xs`}>Picked up</button>}
                    {r.status === "dispatched" && r.via !== "self" && <button onClick={() => step(r, "link")} className={`${pill} !px-3 !py-1.5 text-xs`}>Rider&apos;s link</button>}
                    <button onClick={() => step(r, "delivered")} className={`${pill} !px-3 !py-1.5 text-xs`}>Delivered</button>
                    {r.status === "paid" && <button onClick={() => step(r, "cancel")} className={`${pill} !px-3 !py-1.5 text-xs`}>Cancel</button>}
                  </>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <button onClick={() => setMore(!more)} aria-expanded={more} className="flex w-full items-center justify-between rounded-2xl border border-rule bg-card px-4 py-3 text-left font-ui text-sm font-semibold text-ink">
          Send a recent walk-in sale for delivery <span className="text-slate">{v.sendable.length} {more ? "▴" : "▾"}</span>
        </button>
        {more && (v.sendable.length === 0 ? <p className="mt-2 text-sm text-slate">No walk-in sales in the last two weeks still to deliver.</p> : (
          <div className="mt-2 divide-y divide-rule rounded-2xl border border-rule bg-card">
            {v.sendable.map((s) => (
              <div key={s.entryId} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{s.title}</span><span className="text-xs text-slate">{s.partyName || "Walk-in customer"} · {naira(s.totalKobo)} · {new Date(s.at).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })}</span></span>
                <button onClick={() => setTarget({ kind: "sale", entryId: s.entryId, title: s.title, totalKobo: s.totalKobo, name: s.partyName })} className={`${pill} !px-3 !py-1.5 text-xs`}>Deliver</button>
              </div>
            ))}
          </div>
        ))}
      </section>
      <p className="text-xs text-slate">Delivery partners come from the <Link href="/logistics/network" className="font-semibold text-crimson">logistics network</Link>. Fees you charge customers show inside Sales; fees you pay show as a Delivery expense in Profit and loss.</p>

      {target && <DeliverSheet api={api} target={target} onClose={() => setTarget(null)} onDone={() => { void load(); onChanged(); }} />}
    </div>
  );
}

