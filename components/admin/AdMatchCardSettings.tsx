"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { cleanAdMatchCard, type AdMatchCardKind, type AdMatchCardSettings as Settings } from "@/lib/ad-match-card";

// Admin → Ads → Ad match card (lib/ad-match-card.ts): turn the card and each of its kinds on or off, and see shows and taps over 30 days.
type Stats = Record<AdMatchCardKind, { shown: number; tapped: number }>;
const KINDS: { k: AdMatchCardKind; label: string; hint: string }[] = [
  { k: "claim", label: "Spend on ads, get it back", hint: "Members who can claim Ad match and haven't" },
  { k: "room", label: "Still to match", hint: "Claimed, spending window open, cap not reached" },
  { k: "bonus", label: "Boost again", hint: "Matched Bonus Credits in their wallet; first when they end within 5 days" },
];

export default function AdMatchCardSettings({ user }: { user: User }) {
  const [s, setS] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/admin/ad-match/card", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setS(j.settings); setStats(j.stats); } else setMsg({ ok: false, text: j.error || "Couldn't load the Ad match card." });
    })();
  }, [user]);
  if (!s) return msg ? <p className="mt-6 text-sm text-crimson">{msg.text}</p> : null;
  async function save(next: Settings) {
    setS(next); setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/ad-match/card", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(cleanAdMatchCard(next)) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't save.");
      setS(j.settings); setMsg({ ok: true, text: "Saved." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." }); }
    setBusy(false);
  }
  const row = "flex items-center gap-3 border-t border-rule py-2.5 text-sm";
  return (
    <section className="card mt-6 p-5" data-admin-ad-match-card>
      <h2 className="font-ui text-base font-bold text-ink">🎯 Ad match card</h2>
      <p className="mt-1 text-xs text-slate">One card in the journal feed (after the 12th post) and on Explore (taking turns with the NotesJob card), at most once a day, for signed-in members (never children or teens). It opens Boost. It&apos;s a house card, so it never takes a paid slot. It only shows while Ad match fits the member.</p>
      <label className={`${row} mt-3 cursor-pointer`}>
        <input type="checkbox" checked={s.on} disabled={busy} onChange={(e) => save({ ...s, on: e.target.checked })} className="h-5 w-5 accent-crimson" />
        <b className="text-ink">The Ad match card is {s.on ? "on" : "off"}</b>
      </label>
      {KINDS.map(({ k, label, hint }) => (
        <label key={k} className={`${row} cursor-pointer ${s.on ? "" : "opacity-50"}`}>
          <input type="checkbox" checked={s[k]} disabled={busy || !s.on} onChange={(e) => save({ ...s, [k]: e.target.checked })} className="h-5 w-5 accent-crimson" />
          <span className="flex-1"><span className="text-ink">{label}</span><small className="block text-xs text-slate">{hint}</small></span>
          {stats && <span className="text-right text-xs text-slate" data-ad-match-card-stat={k}><b className="text-ink">{stats[k].shown.toLocaleString()}</b> shown · <b className="text-ink">{stats[k].tapped.toLocaleString()}</b> tapped</span>}
        </label>
      ))}
      <p className="mt-2 text-[11px] text-slate">Last 30 days. {msg && <span className={msg.ok ? "text-green-700" : "text-crimson"} role="status">{msg.text}</span>}</p>
    </section>
  );
}
