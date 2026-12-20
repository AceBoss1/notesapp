"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { monthLabel } from "@/lib/ad-share";
import { AD_ITEM_FROM, AD_ITEM_PRODUCT, AD_SHARE_MAX, effectiveShare, type AdItemKind } from "@/lib/ad-earnings";
import type { AdminAdItems } from "@/lib/ad-earnings-server";

// Admin → Content → Journals, NotesCube, ClockIt-Na and NotesDrama: what each item makes from adverts (Adams, 19 Dec 2026: "on admin
// dashboard it should show adshares or ads watched on each video or something that helps know what each video is making"). Each item with
// ads in the period, most first: its creator, the ads, the creator's estimated share and (NotesCube) the gifts it received. From
// /api/admin/ad-items (lib/ad-earnings-server.ts). Estimates only: the real amounts are the monthly statements on Admin → Ad share.
const n0 = (v: number) => Math.round(v).toLocaleString("en-NG");
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: k > 0 && k < 10_000 ? 2 : 0 })}`;
const PERIODS = [7, 28, 90, 365];

export default function AdItems({ user, kind }: { user: User; kind: AdItemKind }) {
  const p = AD_ITEM_PRODUCT[kind];
  const [days, setDays] = useState(28);
  const [d, setD] = useState<AdminAdItems | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setD(null); setError("");
    (async () => {
      const r = await fetch(`/api/admin/ad-items?kind=${kind}&days=${days}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load ads by item");
      if (live) setD(j as AdminAdItems);
    })().catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load ads by item"));
    return () => { live = false; };
  }, [user, kind, days, tick]);
  const noShare = kind !== "post" && kind !== "drama" && !(d && effectiveShare(kind, d.shares));
  const cube = kind === "cube";
  return (
    <section className="mt-10" aria-labelledby="ad-items" data-admin-ad-items={kind}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ad-items" className="font-display text-2xl text-ink">Ads and earnings by {p.one}</h2>
        <div className="flex gap-1 rounded-full border border-rule bg-card p-[3px] font-ui text-[12px]" role="group" aria-label="Period">
          {PERIODS.map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`rounded-full px-3 py-1 ${days === n ? "bg-crimson font-semibold text-paper" : "text-slate hover:text-ink"}`}>{n === 365 ? "1 year" : `${n} days`}</button>)}
        </div>
      </div>
      <p className="mt-1 text-sm text-slate">
        {p.ads[0].toUpperCase() + p.ads.slice(1)} on each {p.one}, counted from {new Date(`${AD_ITEM_FROM}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.{" "}
        {noShare ? `${p.name} has no creator ad share set, so there's no amount to estimate.` : d?.rpm ? `Estimated shares use ${monthLabel(d.rpm.month)}'s revenue per ad; the real amounts are the monthly statements on ` : "Estimates start once a month's ad revenue has been worked out on "}
        {!noShare && <Link href="/admin/ad-share" className="text-crimson underline">Admin → Ad share</Link>}{!noShare && "."}
      </p>
      {d && kind !== "post" && <ShareSetting user={user} kind={kind} current={effectiveShare(kind, d.shares)} onSaved={() => setTick((t) => t + 1)} />}
      {kind === "post" && <p className="mt-2 text-xs text-slate">Journals earn their publisher&apos;s plan share, set in <Link href="/admin/pricing" className="text-crimson underline">Admin → Pricing</Link>.</p>}
      {error && <p className="mt-3 text-sm text-crimson" role="alert">{error}</p>}
      {!d ? (!error && <p className="mt-4 text-sm text-slate">Counting…</p>) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={p.ads[0].toUpperCase() + p.ads.slice(1)} value={n0(d.totals.ads)} note={`on ${n0(d.totals.items)} ${d.totals.items === 1 ? p.one : p.many}${d.totals.clicks ? ` · ${n0(d.totals.clicks)} clicks` : ""}`} />
            <Tile label="Creators" value={n0(d.totals.creators)} />
            <Tile label="Estimated creator shares" value={noShare ? "Not set" : `≈ ${naira(d.totals.estimateKobo)}`} note={noShare ? "no share decided" : "not final"} />
            {cube ? <Tile label="Gifts on the listed videos" value={naira(d.totals.giftKobo ?? 0)} /> : <Tile label="Revenue per ad" value={d.rpm ? naira(d.rpm.kobo) : "—"} note={d.rpm ? monthLabel(d.rpm.month) : "no month worked out yet"} />}
          </div>
          <div className="card mt-4 overflow-x-auto p-0">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-slate"><tr className="border-b border-rule"><th className="p-3">{p.one[0].toUpperCase() + p.one.slice(1)}</th><th className="p-3">Creator</th><th className="p-3 text-right">Ads</th><th className="p-3 text-right">Clicks</th><th className="p-3 text-right">Est. creator share</th>{cube && <th className="p-3 text-right">Gifts</th>}<th className="p-3 text-right">Ads all time</th></tr></thead>
              <tbody className="divide-y divide-rule">
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[280px] p-3">{r.href ? <Link href={r.href} className="line-clamp-2 font-medium text-ink hover:text-crimson">{r.title}</Link> : <span className="line-clamp-2">{r.title}</span>}</td>
                    <td className="p-3 text-slate">{r.owner ? `@${r.owner}` : "—"}</td>
                    <td className="p-3 text-right tabular-nums">{n0(r.ads)}</td>
                    <td className="p-3 text-right tabular-nums">{n0(r.clicks)}</td>
                    <td className="p-3 text-right tabular-nums">{r.estimateKobo !== null ? `≈ ${naira(r.estimateKobo)}` : <span className="text-slate">{noShare ? "Not set" : r.rate === null ? "No share" : "—"}</span>}</td>
                    {cube && <td className="p-3 text-right tabular-nums">{naira(r.giftKobo ?? 0)}</td>}
                    <td className="p-3 text-right tabular-nums">{n0(r.allAds)}</td>
                  </tr>
                ))}
                {!d.rows.length && <tr><td colSpan={cube ? 7 : 6} className="p-4 text-slate">No ads counted on any {p.one} in this period yet.</td></tr>}
              </tbody>
            </table>
          </div>
          {kind === "post" && <p className="mt-2 text-xs text-slate">&ldquo;No share&rdquo;: a Free journal, or a paid publisher who hasn&apos;t turned on ads. Ads on publishers&apos; profiles count in their statements but belong to no one journal, so they aren&apos;t here.</p>}
          {kind === "clockit" && <p className="mt-2 text-xs text-slate">A sponsored slide counts for the video just before it in the feed.</p>}
        </>
      )}
    </section>
  );
}

// The product's creator ad share (Adams, 20 Dec 2026: "There's no place in admin dashboard to set ad shares for ClockIt-Na, drama and cube"),
// saved through /api/admin/ad-items (this page's staff and Finance; Finance also sets all three on Admin → Ad share). Empty: no share.
function ShareSetting({ user, kind, current, onSaved }: { user: User; kind: "cube" | "clockit" | "drama"; current: number | null; onSaved: () => void }) {
  const [v, setV] = useState(current === null ? "" : String(Math.round(current * 1000) / 10));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function save() {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/ad-items", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ kind, percent: v }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't save the share");
      setMsg("Saved. It counts from the next statements computed.");
      onSaved();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save the share"); }
    finally { setBusy(false); }
  }
  return (
    <div className="card mt-3 flex flex-wrap items-end gap-3 p-4" data-ad-share-setting={kind}>
      <label className="text-xs text-slate">Creators&apos; ad share (% of the ad revenue on their {AD_ITEM_PRODUCT[kind].many})
        <input type="number" min={0} max={AD_SHARE_MAX * 100} step={0.5} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder={kind === "drama" ? "60 (default)" : "Not set"}
          className="mt-1 block w-40 border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" />
      </label>
      <button type="button" onClick={save} disabled={busy} className="btn-primary !px-4 !py-2 text-xs disabled:opacity-50">{busy ? "Saving…" : "Save share"}</button>
      <p className="basis-full text-xs text-slate">Now: {current === null ? "not set, so creators see their ads and no amount" : `${Math.round(current * 1000) / 10}%`}. Empty means no share. Paid through the monthly statements on <Link href="/admin/ad-share" className="text-crimson underline">Admin → Ad share</Link>.</p>
      {msg && <p className="basis-full text-xs text-ink" role="status">{msg}</p>}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-4">
      <p className="font-ui text-xs text-slate">{label}</p>
      <p className="mt-1 font-display text-2xl text-ink">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate">{note}</p>}
    </div>
  );
}
