"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { naira, shortDate } from "@/lib/books";
import { KIND_LABEL, STATE_LABEL, type InvoiceKind, type InvoiceLine, type InvoiceState } from "@/lib/books-invoices";
import { Badge, Icon, Sheet, WhatsAppIcon, field, koboToInput, nairaInput, pill, type Api } from "./shared";

// The Invoices tab of Business books (lib/books-invoices-server.ts): invoices and proformas, newest first, each with where it stands.
// New invoice / New proforma open the editor: the customer, the items (yours or typed in), the due date (or how long the prices hold) and
// a note. Save a draft, or save and send: sending an invoice books it as a sale on credit, so it's in Money owed to you with its reminders.
// A sent one has the customer's link (/bill/<code>), its PDF, and WhatsApp (or email for a customer on #NotesApp).
type Row = {
  id: string; kind: InvoiceKind; number?: string; status: "draft" | "sent" | "void"; state: InvoiceState; partyId: string; partyName: string;
  lines: InvoiceLine[]; totalKobo: number; paidKobo: number; dueOn?: string; validUntil?: string; issuedOn?: string; note?: string; link?: string; convertedTo?: string; fromProforma?: string;
};
type CatItem = { ref: string; title: string; sku: string; priceKobo: number };
type Customer = { id: string; name: string; balanceKobo: number; member: boolean; hasPhone: boolean };
const TONE: Record<InvoiceState, "plain" | "owes" | "store" | "late" | "void"> = { draft: "plain", sent: "store", part_paid: "owes", paid: "plain", overdue: "late", expired: "late", converted: "plain", void: "void" };
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export default function Invoices({ api, onChanged }: { api: Api; onChanged: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [today, setToday] = useState("");
  const [show, setShow] = useState<"all" | InvoiceKind>("all");
  const [edit, setEdit] = useState<{ kind: InvoiceKind; row?: Row } | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { const r = await api<{ invoices: Row[]; today: string }>("view=invoices"); setRows(r.invoices); setToday(r.today); setErr(""); } catch (e) { setErr((e as Error).message); }
  }, [api]);
  useEffect(() => { load(); }, [load]);
  const changed = async (next?: Row | null) => { await load(); onChanged(); if (next !== undefined) setOpen(next); };
  const list = (rows ?? []).filter((r) => show === "all" || r.kind === show);
  const owed = (rows ?? []).filter((r) => r.kind === "invoice" && (r.state === "sent" || r.state === "part_paid" || r.state === "overdue")).reduce((n, r) => n + r.totalKobo - r.paidKobo, 0);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Invoices and proformas</p>
          <h2 className="mt-1 font-display text-3xl text-ink">Bill a customer, or send a quote</h2>
          {owed > 0 && <p className="mt-1 text-sm text-slate">Still to be paid on invoices: <span className="font-semibold text-ink">{naira(owed)}</span></p>}
        </div>
        <div className="flex gap-2">
          <button onClick={() => setEdit({ kind: "proforma" })} className={pill}><Icon name="file" className="h-4 w-4" />New proforma</button>
          <button onClick={() => setEdit({ kind: "invoice" })} className="btn-primary"><Icon name="plus" className="h-4 w-4" />New invoice</button>
        </div>
      </div>
      <div className="mt-4 flex gap-2" role="tablist" aria-label="Show">
        {(["all", "invoice", "proforma"] as const).map((k) => <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)} className={`rounded-full px-3.5 py-1.5 font-ui text-sm ${show === k ? "bg-ink text-paper" : "bg-field text-ink"}`}>{k === "all" ? "All" : k === "invoice" ? "Invoices" : "Proformas"}</button>)}
      </div>
      {err && <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>}
      {rows === null ? <p className="mt-6 text-sm text-slate">Loading…</p> : !list.length ? (
        <div className="card mt-5 p-6 text-sm text-slate">
          <p className="font-ui font-semibold text-ink">Nothing here yet.</p>
          <p className="mt-1">A proforma is a quote with your prices, valid until a date. An invoice is the bill: sending it puts it in Money owed to you, with reminders, and your customer can pay it online from their link.</p>
        </div>
      ) : (
        <ul className="card mt-5 divide-y divide-rule">
          {list.map((r) => (
            <li key={r.id}>
              <button onClick={() => setOpen(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-field">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-ui font-semibold text-ink">{r.partyName}</span>
                  <span className="block text-xs text-slate">{r.number ?? "Draft"} · {r.kind === "invoice" ? "Invoice" : "Proforma"}{r.kind === "invoice" && r.dueOn ? ` · due ${shortDate(r.dueOn)}` : ""}{r.kind === "proforma" && r.validUntil ? ` · until ${shortDate(r.validUntil)}` : ""}</span>
                </span>
                <Badge tone={TONE[r.state]}>{STATE_LABEL[r.state]}</Badge>
                <span className="w-28 text-right font-ui font-bold text-ink">{naira(r.totalKobo)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && <Editor api={api} today={today} kind={edit.kind} row={edit.row} onClose={() => setEdit(null)} onDone={(r) => { setEdit(null); changed(r); }} />}
      {open && !edit && <Detail api={api} row={open} onClose={() => setOpen(null)} onEdit={() => setEdit({ kind: open.kind, row: open })} onChanged={changed} />}
    </div>
  );
}

// ---- One document: what it is, and what can be done with it now ----
function Detail({ api, row, onClose, onEdit, onChanged }: { api: Api; row: Row; onClose: () => void; onEdit: () => void; onChanged: (next?: Row | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [why, setWhy] = useState("");
  const [voiding, setVoiding] = useState(false);
  const act = async (body: Record<string, unknown>, after: (r: Record<string, unknown>) => void) => {
    setBusy(true); setMsg("");
    try { after(await api("", { ...body, id: row.id })); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const label = row.kind === "invoice" ? "invoice" : "proforma";
  return (
    <Sheet title={row.number ?? "Draft"} eyebrow={`${KIND_LABEL[row.kind]} · ${row.partyName}`} onClose={onClose}>
      <div className="rounded-2xl bg-field p-4">
        <div className="flex items-start justify-between gap-3"><p className="font-ui text-2xl font-bold text-ink">{naira(row.totalKobo)}</p><Badge tone={TONE[row.state]}>{STATE_LABEL[row.state]}</Badge></div>
        <p className="mt-1 text-sm text-slate">
          {row.kind === "invoice" ? (row.status === "draft" ? `Due ${row.dueOn ? shortDate(row.dueOn) : "—"} once sent.` : `${naira(row.paidKobo)} paid, ${naira(Math.max(0, row.totalKobo - row.paidKobo))} to go${row.dueOn ? `, due ${shortDate(row.dueOn)}` : ""}.`) : `Prices hold until ${row.validUntil ? shortDate(row.validUntil) : "—"}.`}
        </p>
        <ul className="mt-3 space-y-1 text-sm text-ink">{row.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span>{l.title}{l.qty > 1 ? ` × ${l.qty}` : ""}</span><span className="tabular-nums">{naira(l.qty * l.unitKobo)}</span></li>)}</ul>
      </div>
      {row.status === "draft" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={onEdit} className={pill}>Change</button>
          <button disabled={busy} onClick={() => act({ action: "invoiceDelete" }, () => onChanged(null))} className={pill}>Delete draft</button>
          <button disabled={busy} onClick={() => act({ action: "invoiceSend" }, (r) => onChanged({ ...(r.invoice as Row), link: String(r.link), state: "sent", paidKobo: 0 }))} className="btn-primary col-span-2">{busy ? "Sending…" : `Send ${label}`}</button>
          {row.kind === "invoice" && <p className="col-span-2 text-xs text-slate">Sending books it as a sale on credit: {row.partyName} owes it, it&apos;s in Money owed to you, and the stock goes down.</p>}
        </div>
      )}
      {row.status === "sent" && row.link && row.state !== "void" && <Share api={api} row={row} />}
      {row.kind === "proforma" && row.status === "sent" && !row.convertedTo && row.state !== "void" && (
        <button disabled={busy} onClick={() => act({ action: "invoiceConvert" }, (r) => onChanged({ ...(r.invoice as Row), state: "draft", paidKobo: 0 }))} className="btn-primary mt-3 w-full">The customer agreed: make it an invoice</button>
      )}
      {row.status === "sent" && row.state !== "void" && (row.kind === "proforma" || row.paidKobo === 0) && (
        voiding ? (
          <div className="mt-4 rounded-2xl border border-rule p-3">
            <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? (for example: the customer cancelled)" aria-label="Why void it" className={field} />
            <button disabled={busy || !why.trim()} onClick={() => act({ action: "invoiceVoid", reason: why }, (r) => onChanged({ ...(r.invoice as Row), state: "void", paidKobo: 0 }))} className={`${pill} mt-2 w-full`}>Void {label}{row.kind === "invoice" ? " and its sale" : ""}</button>
          </div>
        ) : <button onClick={() => setVoiding(true)} className="mt-4 text-sm font-semibold text-red-700 underline">Void this {label}</button>
      )}
      {row.kind === "invoice" && row.paidKobo > 0 && row.state !== "paid" && <p className="mt-3 text-xs text-slate">Part of it is paid, so it can&apos;t be voided. Record what they pay in Money owed to you.</p>}
      {msg && <p className="mt-3 text-sm text-red-700" role="alert">{msg}</p>}
    </Sheet>
  );
}

function Share({ api, row }: { api: Api; row: Row }) {
  const [phone, setPhone] = useState("");
  const [needPhone, setNeedPhone] = useState(false);
  const [msg, setMsg] = useState("");
  const copy = async () => { try { if (navigator.share) await navigator.share({ title: row.number, url: row.link }); else { await navigator.clipboard.writeText(row.link!); setMsg("Link copied."); } } catch { /* closed */ } };
  const send = async (channel: "whatsapp" | "email") => {
    setMsg("");
    try {
      const r = await api<{ url?: string }>("", { action: "invoiceShare", id: row.id, channel, ...(phone ? { phone } : {}) });
      if (r.url) { window.open(r.url, "_blank", "noopener"); setMsg("WhatsApp opened with the message written. Tap Send there."); } else setMsg("Sent by email and to their bell.");
    } catch (e) { const m = (e as Error).message; if (/WhatsApp number/.test(m)) setNeedPhone(true); setMsg(m); }
  };
  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-2">
        <button onClick={copy} className={pill}><Icon name="link" className="h-4 w-4" />Share link</button>
        <a href={`${row.link}?print=1`} target="_blank" rel="noopener" className={pill}><Icon name="file" className="h-4 w-4" />PDF</a>
      </div>
      {needPhone && <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Customer's WhatsApp number" aria-label="Customer's WhatsApp number" inputMode="tel" className={`${field} mt-3`} />}
      <button onClick={() => send("whatsapp")} className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1E7A4C] px-5 py-3 font-ui text-sm font-semibold text-white hover:bg-[#17633d]"><WhatsAppIcon />Send by WhatsApp</button>
      <button onClick={() => send("email")} className={`${pill} mt-2 w-full`}>Send by email and bell (customers on #NotesApp)</button>
      {msg && <p className="mt-2 text-sm text-ink" role="status">{msg}</p>}
    </div>
  );
}

// ---- The editor: a new draft, or a draft changed ----
type L = { key: string; ref?: string; title: string; qty: number; price: string };
function Editor({ api, today, kind, row, onClose, onDone }: { api: Api; today: string; kind: InvoiceKind; row?: Row; onClose: () => void; onDone: (r: Row) => void }) {
  const [cat, setCat] = useState<CatItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [who, setWho] = useState(row?.partyId ?? "");
  const [newName, setNewName] = useState(""); const [newPhone, setNewPhone] = useState(""); const [newUser, setNewUser] = useState("");
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<L[]>(() => (row?.lines ?? []).map((l, i) => ({ key: `r${i}`, ref: l.ref, title: l.title, qty: l.qty, price: koboToInput(l.unitKobo) })));
  const [day, setDay] = useState((kind === "invoice" ? row?.dueOn : row?.validUntil) || (today ? addDays(today, kind === "invoice" ? 7 : 14) : ""));
  const [note, setNote] = useState(row?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ items: CatItem[] }>("view=catalog").then((r) => setCat(r.items)).catch(() => setCat([]));
    api<{ customers: Customer[] }>("view=customers").then((r) => setCustomers(r.customers)).catch(() => setCustomers([]));
  }, [api]);
  const matches = useMemo(() => { const s = q.trim().toLowerCase(); return s ? cat.filter((x) => x.title.toLowerCase().includes(s) || x.sku.toLowerCase().includes(s)).slice(0, 6) : []; }, [q, cat]);
  const total = lines.reduce((n, l) => n + (nairaInput(l.price) ?? 0) * l.qty, 0);
  const add = (it: CatItem | null) => {
    if (it) { const have = lines.find((l) => l.ref === it.ref); setLines(have ? lines.map((l) => (l === have ? { ...l, qty: l.qty + 1 } : l)) : [...lines, { key: it.ref, ref: it.ref, title: it.title, qty: 1, price: koboToInput(it.priceKobo) }]); }
    else if (q.trim()) setLines([...lines, { key: `t${Date.now()}`, title: q.trim(), qty: 1, price: "" }]);
    setQ("");
  };
  const setLine = (key: string, p: Partial<L>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...p } : l)).filter((l) => l.qty > 0));
  const save = async (send: boolean) => {
    setErr("");
    if (!who) return setErr("Who is it for? Choose or add the customer.");
    if (!lines.length) return setErr("Add at least one item.");
    if (lines.some((l) => nairaInput(l.price) === null)) return setErr("Enter a price for each item.");
    setBusy(true);
    try {
      const body = {
        action: "invoiceSave", ...(row ? { id: row.id } : {}), kind, note, ...(kind === "invoice" ? { dueOn: day } : { validUntil: day }),
        ...(who === "new" ? { party: { name: newName, phone: newPhone, username: newUser } } : { partyId: who }),
        lines: lines.map((l) => ({ ...(l.ref ? { ref: l.ref } : {}), title: l.title, qty: l.qty, unitKobo: nairaInput(l.price) ?? 0 })),
      };
      const saved = (await api<{ invoice: Row }>("", body)).invoice;
      if (!send) return onDone({ ...saved, state: "draft", paidKobo: 0 });
      const sent = await api<{ invoice: Row; link: string }>("", { action: "invoiceSend", id: saved.id });
      onDone({ ...sent.invoice, link: sent.link, state: "sent", paidKobo: 0 });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet title={row ? "Change the draft" : kind === "invoice" ? "New invoice" : "New proforma"} eyebrow={KIND_LABEL[kind]} onClose={onClose} wide>
      <label className="block text-sm font-semibold text-ink">For
        <select value={who} onChange={(e) => setWho(e.target.value)} className={`${field} mt-1`}>
          <option value="">Choose a customer…</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="new">＋ A new customer</option>
        </select>
      </label>
      {who === "new" && (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name or company" aria-label="Customer's name" className={field} />
          <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="WhatsApp number" aria-label="Customer's WhatsApp number" inputMode="tel" className={field} />
          <input value={newUser} onChange={(e) => setNewUser(e.target.value)} placeholder="@username, if on #NotesApp" aria-label="Customer's #NotesApp username" className={field} />
        </div>
      )}
      <label className="mt-4 flex items-center gap-2 rounded-2xl bg-field px-4 py-3">
        <Icon name="search" className="h-5 w-5 text-slate" />
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(matches[0] ?? null); } }} placeholder="Add an item: search yours, or type one" aria-label="Add an item" className="w-full bg-transparent text-base text-ink outline-none placeholder:text-slate" />
      </label>
      {q.trim() && (
        <ul className="mt-1">
          {matches.map((it) => <li key={it.ref}><button onClick={() => add(it)} className="flex w-full justify-between rounded-xl px-2 py-2 text-left text-sm hover:bg-field"><span className="text-ink">{it.title}</span><span className="font-semibold text-ink">{naira(it.priceKobo)}</span></button></li>)}
          <li><button onClick={() => add(null)} className="w-full rounded-xl px-2 py-2 text-left text-sm text-ink hover:bg-field">＋ Add “{q.trim()}” as a line</button></li>
        </ul>
      )}
      {lines.length > 0 && (
        <ul className="mt-3 divide-y divide-rule rounded-2xl border border-rule">
          {lines.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center gap-3 p-3">
              <p className="min-w-0 flex-1 basis-40 font-ui font-semibold text-ink">{l.title}</p>
              <label className="flex items-center gap-1 text-xs text-slate">Qty<input value={l.qty} onChange={(e) => setLine(l.key, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} inputMode="numeric" aria-label={`Quantity of ${l.title}`} className="w-16 rounded-lg border border-rule bg-card px-2 py-1 text-sm text-ink" /></label>
              <label className="flex items-center gap-1 text-xs text-slate">₦<input value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} inputMode="decimal" placeholder="price" aria-label={`Price each for ${l.title}`} className="w-24 rounded-lg border border-rule bg-card px-2 py-1 text-sm text-ink" /> each</label>
              <span className="w-24 text-right font-ui font-bold text-ink">{naira((nairaInput(l.price) ?? 0) * l.qty)}</span>
              <button onClick={() => setLine(l.key, { qty: 0 })} aria-label={`Remove ${l.title}`} className="text-slate hover:text-crimson"><Icon name="close" className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-ink">{kind === "invoice" ? "Due on" : "Prices hold until"}<input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} className={`${field} mt-1`} /></label>
        <div className="flex items-end justify-end"><p className="font-ui text-2xl font-bold text-ink">{naira(total)}</p></div>
      </div>
      <label className="mt-3 block text-sm font-semibold text-ink">Note for the customer <span className="font-normal text-slate">(optional: terms, your account details for a transfer)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} className={`${field} mt-1`} />
      </label>
      {err && <p className="mt-3 text-sm text-red-700" role="alert">{err}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => save(false)} className={pill}>Save draft</button>
        <button disabled={busy} onClick={() => save(true)} className="btn-primary">{busy ? "Saving…" : "Save and send"}</button>
      </div>
      <p className="mt-3 text-xs text-slate">{kind === "invoice" ? "Sending books it as a sale on credit, due on the date above, so it shows in Money owed to you and your customer can pay from their link." : "A proforma is a quote: nothing is booked. When the customer agrees, make it an invoice in one tap."}</p>
    </Sheet>
  );
}
