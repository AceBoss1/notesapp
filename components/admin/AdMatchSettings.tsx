"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { AD_MATCH_LIMITS, cleanAdMatch, type AdMatchSettings as Settings } from "@/lib/ad-match";
import { nairaOf } from "@/lib/wallet";

// Admin → Ads → Ad match (lib/ad-match.ts): the offer's switch and numbers, and how it's going (/api/admin/ad-match).
type Stats = { claimed: number; used: number; done: number; paidKobo: number; matchedKobo: number };
const field = "w-28 rounded-lg border border-rule bg-card px-2 py-1 text-right text-sm outline-none focus:border-crimson";

export default function AdMatchSettings({ user }: { user: User }) {
  const [s, setS] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/admin/ad-match", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setS(j.settings); setStats(j.stats); } else setMsg({ ok: false, text: j.error || "Couldn't load ad match." });
    })();
  }, [user]);
  if (!s) return msg ? <p className="text-sm text-crimson">{msg.text}</p> : null;
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  async function save() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/ad-match", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` }, body: JSON.stringify(cleanAdMatch(s)) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't save.");
      setS(j.settings); setMsg({ ok: true, text: "Saved. Members see the change straight away." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." }); }
    setBusy(false);
  }
  const row = "flex items-center gap-3 border-t border-rule py-2.5 text-sm";
  return (
    <section className="card mt-6 p-5" data-admin-ad-match>
      <h2 className="font-ui text-base font-bold text-ink">🎯 Ad match</h2>
      <p className="mt-1 text-xs text-slate">Members who claim it get back what they pay for boosts and adverts, from their own credit or a card, as Bonus Credits for boosts and adverts only.</p>
      <label className={`${row} mt-3 cursor-pointer`}>
        <input type="checkbox" checked={s.on} onChange={(e) => set({ on: e.target.checked })} className="h-5 w-5 accent-crimson" />
        <span><b className="text-ink">Ad match is {s.on ? "on" : "off"}</b><small className="block text-xs text-slate">The offer shows on Boost, Advertise and the wallet. Off: no new claims; matches already claimed still come back.</small></span>
      </label>
      <label className={row}><span className="flex-1">Most per member (₦)<small className="block text-xs text-slate">The match stops here</small></span>
        <input inputMode="numeric" className={field} value={s.capKobo / 100} onChange={(e) => set({ capKobo: (Number(e.target.value.replace(/[^\d]/g, "")) || 0) * 100 })} aria-label="Most per member in naira" /></label>
      <label className={row}><span className="flex-1">Days to spend after claiming<small className="block text-xs text-slate">{AD_MATCH_LIMITS.spendDays[0]} to {AD_MATCH_LIMITS.spendDays[1]}</small></span>
        <input inputMode="numeric" className={field} value={s.spendDays} onChange={(e) => set({ spendDays: Number(e.target.value) || 0 })} aria-label="Days to spend" /></label>
      <label className={row}><span className="flex-1">Matched Bonus Credits last (days)<small className="block text-xs text-slate">{AD_MATCH_LIMITS.bonusDays[0]} to {AD_MATCH_LIMITS.bonusDays[1]}</small></span>
        <input inputMode="numeric" className={field} value={s.bonusDays} onChange={(e) => set({ bonusDays: Number(e.target.value) || 0 })} aria-label="Days matched Bonus Credits last" /></label>
      <label className={row}><span className="flex-1">Who can claim<small className="block text-xs text-slate">Everyone, or only members who&apos;ve never boosted or advertised</small></span>
        <select className={`${field} w-44 text-left`} value={s.who} onChange={(e) => set({ who: e.target.value === "new" ? "new" : "all" })}><option value="all">Everyone</option><option value="new">Never boosted</option></select></label>
      <label className={row}><span className="flex-1">Offer ends<small className="block text-xs text-slate">The last day to claim (Lagos time)</small></span>
        <input type="date" className={`${field} w-40`} value={s.endsOn} onChange={(e) => set({ endsOn: e.target.value })} aria-label="Offer ends" /></label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={busy} className="btn-primary !px-5 !py-2 disabled:opacity-50">{busy ? "Saving…" : "Save ad match"}</button>
        {msg && <span className={`text-xs ${msg.ok ? "text-green-700" : "text-crimson"}`} role="status">{msg.text}</span>}
      </div>
      {stats && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" data-ad-match-stats>
          {[[String(stats.claimed), "claimed"], [String(stats.used), "matched at least once"], [nairaOf(stats.paidKobo), "paid spend that counted"], [nairaOf(stats.matchedKobo), "matched as Bonus Credits"]].map(([v, l]) => (
            <div key={l} className="rounded-xl border border-rule p-3"><b className="block text-ink">{v}</b><span className="text-[11px] text-slate">{l}</span></div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate">Every match is logged with the boost or advert it came from (adMatchLog).</p>
    </section>
  );
}
