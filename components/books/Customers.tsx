"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import { naira, shortDate, waPhone } from "@/lib/books";
import { TAG_MAX, allTags, customersCsv, filterCustomers, quietSince, sortCustomers, type Activity, type CrmKey, type CrmNote, type CustomerRow, type Sort } from "@/lib/books-crm";
import { Badge, Icon, Sheet, WhatsAppIcon, download, field, pill, type Api } from "./shared";

// The Customers tab of Business books (lib/books-crm-server.ts): everyone who buys from you in one list, whether they bought in the shop
// (your books customers), from your online store or booked a session. Search, filter by tag, sort by last visit, what they spent or what
// they owe, and download the list. A customer's page shows everything they bought and booked, their invoices and what they owe, with your
// own tags and private notes. A member who bought online can be added to your books customers, to invoice them or sell on credit.
const CHANNEL: Record<CustomerRow["channels"][number], string> = { shop: "In the shop", online: "Online store", sessions: "Sessions" };
const SORTS: { id: Sort; label: string }[] = [{ id: "recent", label: "Last visit" }, { id: "spent", label: "Spent most" }, { id: "owes", label: "Owes most" }, { id: "name", label: "Name" }];

export default function Customers({ api, onChanged, goInvoices }: { api: Api; onChanged: () => void; goInvoices: () => void }) {
  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [today, setToday] = useState("");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [open, setOpen] = useState<CrmKey | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { const r = await api<{ customers: CustomerRow[]; today: string }>("view=crm"); setRows(r.customers); setToday(r.today); setErr(""); } catch (e) { setErr((e as Error).message); }
  }, [api]);
  useEffect(() => { load(); }, [load]);
  const tags = useMemo(() => allTags(rows ?? []), [rows]);
  const list = useMemo(() => sortCustomers(filterCustomers(rows ?? [], q, tag || undefined), sort), [rows, q, tag, sort]);
  const quiet = (rows ?? []).filter((r) => quietSince(r, today)).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Customers</p>
          <h2 className="mt-1 font-display text-3xl text-ink">Everyone who buys from you</h2>
          {rows && <p className="mt-1 text-sm text-slate">{rows.length} customer{rows.length === 1 ? "" : "s"}{quiet ? ` · ${quiet} regular${quiet === 1 ? "" : "s"} not seen in 60 days` : ""}</p>}
        </div>
        <button onClick={() => download(`customers-${today}.csv`, customersCsv(list))} disabled={!list.length} className={pill}><Icon name="download" className="h-4 w-4" />Download list</button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">Search customers</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, @username, phone or tag" className={`${field} pl-9`} />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${field} w-auto`} aria-label="Sort">{SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
      </div>
      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Filter by tag">
          <button onClick={() => setTag("")} className={`rounded-full px-3 py-1 font-ui text-xs ${!tag ? "bg-ink text-paper" : "bg-field text-ink"}`}>All</button>
          {tags.map((t) => <button key={t} onClick={() => setTag(tag === t ? "" : t)} className={`rounded-full px-3 py-1 font-ui text-xs ${tag === t ? "bg-ink text-paper" : "bg-field text-ink"}`}>{t}</button>)}
        </div>
      )}
      {err && <p className="mt-4 text-sm text-red-700" role="alert">{err}</p>}
      {rows === null ? <p className="mt-6 text-sm text-slate">Loading…</p> : !list.length ? (
        <div className="card mt-5 p-6 text-sm text-slate">
          <p className="font-ui font-semibold text-ink">{rows.length ? "No customer matches that." : "No customers yet."}</p>
          {!rows.length && <p className="mt-1">Customers appear here when you record a sale for someone by name, when a member buys from your online store, or when someone books a session with you.</p>}
        </div>
      ) : (
        <ul className="card mt-5 divide-y divide-rule">
          {list.map((r) => (
            <li key={r.key}>
              <button onClick={() => setOpen(r.key)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-field">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-ui font-semibold text-ink">{r.name}{r.username ? <span className="font-normal text-slate"> @{r.username}</span> : null}</span>
                  <span className="block text-xs text-slate">
                    {r.visits ? `${r.visits} visit${r.visits === 1 ? "" : "s"} · last ${r.lastOn ? shortDate(r.lastOn) : "—"}` : "No purchases yet"}{r.channels.length ? ` · ${r.channels.map((c) => CHANNEL[c]).join(", ")}` : ""}
                  </span>
                  {r.tags.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{r.tags.map((t) => <span key={t} className="rounded-full bg-field px-2 py-0.5 text-[11px] text-ink">{t}</span>)}</span>}
                </span>
                {r.owedKobo > 0 && <Badge tone="owes">Owes {naira(r.owedKobo)}</Badge>}
                {quietSince(r, today) && <Badge tone="late">Not seen lately</Badge>}
                <span className="w-28 text-right font-ui font-bold text-ink">{naira(r.spentKobo)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <Detail api={api} k={open} onClose={() => setOpen(null)} onChanged={(next) => { load(); onChanged(); if (next) setOpen(next); }} goInvoices={goInvoices} />}
    </div>
  );
}

type DetailData = { customer: CustomerRow; activity: Activity[]; notes: CrmNote[]; today: string };
const KIND_LABEL: Record<Activity["type"], string> = { sale: "Shop", order: "Online", booking: "Session", invoice: "Invoice" };

function Detail({ api, k, onClose, onChanged, goInvoices }: { api: Api; k: CrmKey; onClose: () => void; onChanged: (next?: CrmKey) => void; goInvoices: () => void }) {
  const [d, setD] = useState<DetailData | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [tagText, setTagText] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    try { setD(await api<DetailData>(`view=customer&key=${encodeURIComponent(k)}`)); } catch (e) { setMsg((e as Error).message); }
  }, [api, k]);
  useEffect(() => { load(); }, [load]);
  const act = async (body: Record<string, unknown>, after?: (r: Record<string, unknown>) => void) => {
    setBusy(true); setMsg("");
    try { const r = await api("", { ...body, key: k }); after?.(r); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const c = d?.customer;
  const wa = c?.phone ? waPhone(c.phone) : null;
  const setTags = (tags: string[]) => act({ action: "crmTags", tags }, () => onChanged());

  return (
    <Sheet title={c?.name ?? "Customer"} eyebrow={c?.username ? `@${c.username}` : c?.partyId ? "In your books" : "Bought from you on #NotesApp"} onClose={onClose} wide>
      {!d ? <p className="text-sm text-slate">{msg || "Loading…"}</p> : (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-field p-3"><p className="text-xs text-slate">Spent</p><p className="font-ui text-lg font-bold text-ink">{naira(c!.spentKobo)}</p></div>
            <div className="rounded-2xl bg-field p-3"><p className="text-xs text-slate">Visits</p><p className="font-ui text-lg font-bold text-ink">{c!.visits}</p><p className="text-[11px] text-slate">{c!.firstOn ? `since ${shortDate(c!.firstOn)}` : ""}</p></div>
            <div className="rounded-2xl bg-field p-3"><p className="text-xs text-slate">Owes you</p><p className={`font-ui text-lg font-bold ${c!.owedKobo ? "text-red-700" : "text-ink"}`}>{naira(c!.owedKobo)}</p></div>
          </div>

          <div className="flex flex-wrap gap-2">
            {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className={pill}><WhatsAppIcon className="h-4 w-4" />WhatsApp</a>}
            {c!.username && <Link href={`/u/${c!.username}`} className={pill}>Profile</Link>}
            {c!.partyId ? <button onClick={goInvoices} className={pill}><Icon name="file" className="h-4 w-4" />Invoice or quote</button>
              : <button disabled={busy} onClick={() => act({ action: "crmAdd" }, (r) => onChanged(r.key as CrmKey))} className={pill}><Icon name="plus" className="h-4 w-4" />Add to my books customers</button>}
          </div>
          {!c!.partyId && <p className="text-xs text-slate">Add them to your books customers to sell to them on credit, send an invoice or a quote, and remind them of what they owe.</p>}

          <section>
            <p className="font-ui text-sm font-semibold text-ink">Tags</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {c!.tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-field px-3 py-1 text-xs text-ink">
                  {t}<button disabled={busy} onClick={() => setTags(c!.tags.filter((x) => x !== t))} aria-label={`Remove ${t}`} className="text-slate hover:text-ink">×</button>
                </span>
              ))}
              {c!.tags.length < TAG_MAX && (
                <form onSubmit={(e) => { e.preventDefault(); if (tagText.trim()) { setTags([...c!.tags, tagText.trim()]); setTagText(""); } }} className="flex gap-1">
                  <input value={tagText} onChange={(e) => setTagText(e.target.value)} maxLength={24} placeholder="Add a tag (wholesale, VIP…)" className={`${field} !py-1.5 w-48`} />
                  <button disabled={busy || !tagText.trim()} className={pill}>Add</button>
                </form>
              )}
            </div>
          </section>

          <section>
            <p className="font-ui text-sm font-semibold text-ink">Notes</p>
            <p className="text-xs text-slate">Only you and the staff who can see your customers read these. The customer never does.</p>
            <form onSubmit={(e) => { e.preventDefault(); act({ action: "crmNote", text: note }, () => setNote("")); }} className="mt-2 flex gap-2">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder="Prefers delivery after 4pm; asked about the blue one in size 42…" className={field} />
              <button disabled={busy || !note.trim()} className="btn-primary self-start">Save</button>
            </form>
            {d.notes.length > 0 && (
              <ul className="mt-3 space-y-2">
                {d.notes.map((n) => (
                  <li key={n.id} className="rounded-xl bg-field p-3 text-sm">
                    <p className="whitespace-pre-wrap text-ink">{n.text}</p>
                    <p className="mt-1 flex justify-between text-[11px] text-slate">
                      <span>{n.byName} · {new Date(n.at).toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                      <button disabled={busy} onClick={() => act({ action: "crmNoteDelete", noteId: n.id })} className="hover:text-ink">Delete</button>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <p className="font-ui text-sm font-semibold text-ink">History</p>
            {!d.activity.length ? <p className="mt-1 text-sm text-slate">Nothing yet.</p> : (
              <ul className="mt-2 divide-y divide-rule rounded-2xl border border-rule">
                {d.activity.map((a) => (
                  <li key={`${a.type}-${a.id}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="w-16 shrink-0 text-xs text-slate">{shortDate(a.on)}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-ink">{a.what}</span><span className="text-[11px] text-slate">{KIND_LABEL[a.type]}{"status" in a ? ` · ${a.status.replace(/_/g, " ")}` : ""}{a.type === "sale" && a.openKobo ? ` · ${naira(a.openKobo)} still owed` : ""}</span></span>
                    <span className="tabular-nums font-semibold text-ink">{naira(a.totalKobo)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {msg && <p className="text-sm text-red-700" role="alert">{msg}</p>}
        </div>
      )}
    </Sheet>
  );
}
