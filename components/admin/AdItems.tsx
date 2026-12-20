"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { monthLabel } from "@/lib/ad-share";
import { AD_ITEM_FROM, AD_ITEM_PRODUCT, type AdItemKind } from "@/lib/ad-earnings";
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
  }, [user, kind, days]);
  const noShare = kind === "cube" || kind === "clockit";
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
        {noShare ? `${p.name} has no creator ad share yet, so there's no amount to estimate.` : d?.rpm ? `Estimated shares use ${monthLabel(d.rpm.month)}'s revenue per ad; the real amounts are the monthly statements on ` : "Estimates start once a month's ad revenue has been worked out on "}
        {!noShare && <Link href="/admin/ad-share" className="text-crimson underline">Admin → Ad share</Link>}{!noShare && "."}
      </p>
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

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-4">
      <p className="font-ui text-xs text-slate">{label}</p>
      <p className="mt-1 font-display text-2xl text-ink">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate">{note}</p>}
    </div>
  );
}
