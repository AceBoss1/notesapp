"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { contentProduct, count, trend, type ContentProductKey, type ListedRow, type ProductStats } from "@/lib/content-products";

// Admin → Content → <product>: the product's general analytics (lib/content-products.ts, /api/admin/content-stats): how many there are
// and how many are live, who makes them, the ranking number (views, tickets, going, plays), what's new this week and month against the
// month before, the last 30 days as bars, the status breakdown, the product's own numbers, and its top and newest items.
// Counted at most once an hour; "Refresh now" counts again.
export default function ProductOverview({ user, product }: { user: User; product: ContentProductKey }) {
  const p = contentProduct(product)!;
  const [s, setS] = useState<ProductStats | null>(null);
  const [asOf, setAsOf] = useState("");
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setBusy(true); setError("");
    (async () => {
      const r = await fetch(`/api/admin/content-stats?product=${product}${fresh ? "&fresh=1" : ""}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load the numbers");
      if (live) { setS(j.stats); setAsOf(j.asOf); }
    })().catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load the numbers")).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [user, product, fresh]);

  const busiest = s ? Math.max(0, ...s.daily.map((d) => d.n)) : 0;
  const max = Math.max(1, busiest);
  const t = s ? trend(s.new30, s.prev30) : "";
  return (
    <section className="mt-8" aria-labelledby="analytics">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics" className="font-display text-2xl text-ink">Analytics</h2>
        <div className="flex items-center gap-3 text-xs text-slate">
          {asOf && <span>Counted {new Date(asOf).toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })}</span>}
          <button type="button" onClick={() => setFresh((n) => n + 1)} disabled={busy} className="btn-ghost !px-3 !py-1.5 text-xs disabled:opacity-50">{busy && s ? "Counting…" : "Refresh now"}</button>
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-crimson" role="alert">{error}</p>}
      {!s ? (!error && <p className="mt-4 text-sm text-slate">Counting…</p>) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={`All ${p.many}`} value={count(s.total)} note={`${count(s.live)} ${p.liveLabel.toLowerCase()}`} />
            <Tile label="Creators" value={count(s.creators)} note={s.creators ? `${(s.total / s.creators).toFixed(1)} ${p.many} each on average` : undefined} />
            <Tile label={cap(p.metric)} value={count(s.score)} note={p.metric === "plays" ? "since the start" : `across every ${p.one}`} />
            <Tile label={p.key === "sounds" ? "New artist songs, 30 days" : "New in 30 days"} value={count(s.new30)} note={[`${count(s.new7)} in the last 7 days`, t].filter(Boolean).join(" · ")} />
          </div>

          <div className="card mt-4 p-4">
            <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">{p.dailyLabel}, last 30 days</p>
            <div className="mt-3 flex h-24 items-end gap-[3px]" role="img" aria-label={`${p.dailyLabel}: ${s.daily.map((d) => `${d.day} ${d.n}`).join(", ")}`}>
              {s.daily.map((d) => (
                <div key={d.day} title={`${d.day}: ${count(d.n)}`} className="flex-1 rounded-t bg-crimson/80" style={{ height: `${d.n ? Math.max(4, Math.round((d.n / max) * 100)) : 1}%`, opacity: d.n ? 1 : 0.25 }} />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-slate"><span>{short(s.daily[0]?.day)}</span><span>Busiest day: {count(busiest)}</span><span>{short(s.daily[s.daily.length - 1]?.day)}</span></div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="card p-4">
              <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">By status</p>
              {!s.statuses.length ? <p className="mt-2 text-sm text-slate">Nothing yet.</p> : (
                <ul className="mt-2 space-y-1 text-sm">{s.statuses.map((x) => <li key={x.label} className="flex justify-between gap-3"><span>{x.label}</span><b className="text-ink">{count(x.n)}</b></li>)}</ul>
              )}
            </div>
            {s.extra.length > 0 && (
              <div className="card p-4">
                <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">More numbers</p>
                <ul className="mt-2 space-y-1 text-sm">{s.extra.map((x) => <li key={x.label} className="flex justify-between gap-3"><span>{x.label}</span><b className="text-right text-ink">{x.value}</b></li>)}</ul>
              </div>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <List title={`Top ${p.many} by ${p.metric}`} rows={s.top} metric={p.metric} empty={`No ${p.metric} yet.`} />
            <List title={`Newest ${p.many}`} rows={s.recent} metric={p.metric} empty={`No ${p.many} yet.`} dated />
          </div>
        </>
      )}
    </section>
  );
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const short = (day?: string) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-4">
      <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">{label}</p>
      <p className="mt-1 font-display text-3xl text-ink">{value}</p>
      {note && <p className="mt-1 text-xs text-slate">{note}</p>}
    </div>
  );
}

function List({ title, rows, metric, empty, dated }: { title: string; rows: ListedRow[]; metric: string; empty: string; dated?: boolean }) {
  return (
    <div className="card p-4">
      <p className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">{title}</p>
      {!rows.length ? <p className="mt-2 text-sm text-slate">{empty}</p> : (
        <ol className="mt-2 space-y-2 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="min-w-0">
              <div className="flex justify-between gap-3">
                {r.href ? <Link href={r.href} className="truncate text-ink hover:text-crimson">{r.title}</Link> : <span className="truncate text-ink">{r.title}</span>}
                <span className="shrink-0 text-slate">{count(r.score)} {metric}</span>
              </div>
              <p className="truncate text-xs text-slate">{[r.by, r.status, dated && r.at ? new Date(r.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
