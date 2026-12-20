"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { auth } from "@/lib/firebase";
import { monthLabel } from "@/lib/ad-share";
import { AD_ITEM_FROM, AD_ITEM_PRODUCT, STATUS_LABEL, WHEN_FINAL, shareNote, type AdEarnings, type AdItemKind } from "@/lib/ad-earnings";

// A creator's ads and ad share for one product (lib/ad-earnings.ts), the same panel wherever they look: NotesCube's Channel analytics,
// NotesDrama's analytics, and Analytics → Ad share on the main site (journals, NotesCube, ClockIt-Na, NotesDrama). The amount is always
// called an estimate, with when the real one comes, and the real monthly statements sit under it.
export function useAdEarnings(kind: AdItemKind, days: number, on = true): { data: AdEarnings | null; error: string } {
  const [data, setData] = useState<AdEarnings | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!on) return;
    let live = true;
    setData(null); setError("");
    (async () => {
      const u = auth.currentUser;
      if (!u) throw new Error("Sign in to see your ad share.");
      const r = await fetch(`/api/ad-earnings?kind=${kind}&days=${days}`, { headers: { Authorization: `Bearer ${await u.getIdToken()}` }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load your ad share.");
      if (live) setData(j as AdEarnings);
    })().catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [kind, days, on]);
  return { data, error };
}

const n0 = (v: number) => Math.round(v).toLocaleString("en-NG");
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: k > 0 && k < 10_000 ? 2 : 0 })}`;
const fromLabel = new Date(`${AD_ITEM_FROM}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

type Tone = "dark" | "light";
const TONE: Record<Tone, { card: string; head: string; text: string; muted: string; value: string; gold: string; rule: string; badge: string; link: string }> = {
  dark: { card: "rounded-xl border border-white/10 bg-white/[0.03]", head: "text-white", text: "text-[#d6d6d6]", muted: "text-[#9a9a9a]", value: "text-white", gold: "text-[#e8cf8a]", rule: "border-white/10", badge: "bg-white/10 text-[#e8cf8a]", link: "text-[#e8c77d] hover:underline" },
  light: { card: "rounded-[14px] border border-rule bg-card", head: "text-ink", text: "text-ink", muted: "text-slate", value: "text-ink", gold: "text-crimson", rule: "border-rule", badge: "bg-crimson/10 text-crimson", link: "text-crimson underline" },
};

export default function AdEarningsPanel({ data, error, tone = "dark", items = true, title = "Ad share" }: { data: AdEarnings | null; error?: string; tone?: Tone; items?: boolean; title?: string }) {
  const c = TONE[tone];
  if (error) return <section aria-label={title}><h2 className={`text-[16px] font-semibold ${c.head}`}>{title}</h2><p className={`mt-1 text-[13px] ${c.muted}`} role="alert">{error}</p></section>;
  if (!data) return <section aria-label={title} aria-busy="true"><h2 className={`text-[16px] font-semibold ${c.head}`}>{title}</h2><p className={`mt-1 text-[13px] ${c.muted}`}>Loading…</p></section>;
  const p = AD_ITEM_PRODUCT[data.kind];
  const set = data.share.rate !== null;
  return (
    <section aria-label={title} data-ad-earnings={data.kind}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={`text-[16px] font-semibold ${c.head}`}>{title}</h2>
        {set && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.badge}`}>Estimate</span>}
      </div>
      <p className={`mt-1 text-[13px] ${c.muted}`}>{shareNote(data.kind, data.share, data.rpm)}</p>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className={`${c.card} p-4`}>
          <p className={`text-[12px] ${c.muted}`}>{p.ads[0].toUpperCase() + p.ads.slice(1)}</p>
          <p className={`mt-1 text-[26px] font-bold tabular-nums ${c.value}`}>{n0(data.ads)}</p>
          <p className={`mt-0.5 text-[11px] leading-snug ${c.muted}`}>{data.clicks ? `${n0(data.clicks)} clicked through · ` : ""}last {data.period.days} days</p>
        </div>
        <div className={`${c.card} p-4`}>
          <p className={`text-[12px] ${c.muted}`}>{set ? "Estimated ad share" : "Ad share"}</p>
          <p className={`mt-1 text-[26px] font-bold tabular-nums ${set && data.estimateKobo !== null ? c.gold : c.muted}`}>{data.estimateKobo !== null ? `≈ ${naira(data.estimateKobo)}` : "Not set yet"}</p>
          <p className={`mt-0.5 text-[11px] leading-snug ${c.muted}`}>{data.estimateKobo !== null ? "Not final: see your monthly statement" : set ? "Waiting for the first month's ad revenue" : `No creator share on ${p.name} yet`}</p>
        </div>
        <div className={`${c.card} col-span-2 p-4 lg:col-span-1`}>
          <p className={`text-[12px] ${c.muted}`}>Your share</p>
          <p className={`mt-1 text-[26px] font-bold tabular-nums ${c.value}`}>{set ? `${Math.round(data.share.rate! * 100)}%` : "—"}</p>
          <p className={`mt-0.5 text-[11px] leading-snug ${c.muted}`}>{data.share.reason === "plan" ? "your plan's ad share" : data.share.reason === "drama" ? "of the unlock ads on your series" : data.share.reason === "product" ? `of the ads on your ${p.many}` : data.share.reason === "not_opted_in" ? <>Ads are off. <Link href="/profile/publishing" className={c.link}>Turn them on</Link></> : data.share.reason === "free_plan" ? <>Comes with Pro and up. <Link href="/pricing" className={c.link}>See plans</Link></> : "not decided yet"}</p>
        </div>
      </div>
      {set && <p className={`mt-3 text-[12px] leading-relaxed ${c.muted}`}>{WHEN_FINAL}</p>}
      {items && (
        <div className={`mt-4 overflow-x-auto ${c.card}`}>
          <table className={`w-full min-w-[520px] text-left text-[13px] ${c.text}`} data-ad-items>
            <thead className={`text-[11px] uppercase tracking-wider ${c.muted}`}><tr className={`border-b ${c.rule}`}><th className="p-3 font-medium">{p.one[0].toUpperCase() + p.one.slice(1)}</th><th className="p-3 text-right font-medium">Ads</th><th className="p-3 text-right font-medium">Estimated share</th><th className="p-3 text-right font-medium">Ads all time</th></tr></thead>
            <tbody>
              {data.items.slice(0, 15).map((r) => (
                <tr key={r.id} className={`border-b ${c.rule} last:border-0`}>
                  <td className="max-w-[320px] p-3">{r.href ? <Link href={r.href} className="line-clamp-2 font-medium hover:underline">{r.title}</Link> : <span className="line-clamp-2 font-medium">{r.title}</span>}</td>
                  <td className="p-3 text-right tabular-nums">{n0(r.ads)}</td>
                  <td className={`p-3 text-right tabular-nums ${r.estimateKobo !== null ? c.gold : c.muted}`}>{r.estimateKobo !== null ? `≈ ${naira(r.estimateKobo)}` : "Not set"}</td>
                  <td className="p-3 text-right tabular-nums">{n0(r.allAds)}</td>
                </tr>
              ))}
              {!data.items.length && <tr><td colSpan={4} className={`p-4 ${c.muted}`}>No ads on your {p.many} in this period yet.</td></tr>}
            </tbody>
          </table>
          <p className={`border-t ${c.rule} px-3 py-2 text-[11px] ${c.muted}`}>Ads on each {p.one} are counted from {fromLabel}.{data.kind === "post" ? " Your statement also counts the ads on your profile, which belong to no one journal." : data.kind === "clockit" ? " A sponsored slide counts for the video just before it in the feed." : ""}</p>
        </div>
      )}
      {(set || data.statements.length > 0) && (
        <div className={`mt-4 ${c.card} p-4`}>
          <p className={`text-[13px] font-semibold ${c.head}`}>Your monthly statements: real earnings</p>
          {data.statements.length ? (
            <ul className={`mt-2 space-y-1.5 text-[13px] ${c.text}`}>
              {data.statements.map((s) => (
                <li key={s.month} className="flex flex-wrap justify-between gap-2">
                  <span>{monthLabel(s.month)}</span>
                  <span className="tabular-nums">{naira(s.payableKobo ?? s.shareKobo)} <span className={c.muted}>· {STATUS_LABEL[s.status] ?? s.status.replace(/_/g, " ")}</span></span>
                </li>
              ))}
            </ul>
          ) : <p className={`mt-1 text-[13px] ${c.muted}`}>None yet. A statement comes after each month&apos;s ad revenue is worked out.</p>}
        </div>
      )}
    </section>
  );
}
