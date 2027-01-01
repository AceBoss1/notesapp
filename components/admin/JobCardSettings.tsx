"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { cleanJobCard, type JobCardKind, type JobCardSettings as Settings } from "@/lib/job-card";

// Admin → Ads → NotesJob card (lib/job-card.ts): turn the card and each of its kinds on or off, and see shows and taps over 30 days.
type Stats = Record<JobCardKind, { shown: number; tapped: number }>;
const KINDS: { k: JobCardKind; label: string; hint: string }[] = [
  { k: "match", label: "You're a match", hint: "3 or more roles that fit the member (NotesJob's match score)" },
  { k: "title", label: "See new job openings, for their job title", hint: "Roles opened this week like the job title on their profile" },
  { k: "near", label: "See jobs near you", hint: "Roles opened this week in their state or country" },
  { k: "general", label: "See new job openings", hint: "Any roles opened this week, when none of the others applies" },
];

export default function JobCardSettings({ user }: { user: User }) {
  const [s, setS] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      const r = await fetch("/api/admin/job-card", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setS(j.settings); setStats(j.stats); } else setMsg({ ok: false, text: j.error || "Couldn't load the NotesJob card." });
    })();
  }, [user]);
  if (!s) return msg ? <p className="mt-6 text-sm text-crimson">{msg.text}</p> : null;
  async function save(next: Settings) {
    setS(next); setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/job-card", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify(cleanJobCard(next)) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't save.");
      setS(j.settings); setMsg({ ok: true, text: "Saved." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." }); }
    setBusy(false);
  }
  const row = "flex items-center gap-3 border-t border-rule py-2.5 text-sm";
  return (
    <section className="card mt-6 p-5" data-admin-job-card>
      <h2 className="font-ui text-base font-bold text-ink">💼 NotesJob card</h2>
      <p className="mt-1 text-xs text-slate">One card in the journal feed and on Explore, at most once a day, for signed-in members (never children or teens). It opens Explore → Jobs. It&apos;s a house card, so it never takes a paid slot.</p>
      <label className={`${row} mt-3 cursor-pointer`}>
        <input type="checkbox" checked={s.on} disabled={busy} onChange={(e) => save({ ...s, on: e.target.checked })} className="h-5 w-5 accent-crimson" />
        <b className="text-ink">The NotesJob card is {s.on ? "on" : "off"}</b>
      </label>
      {KINDS.map(({ k, label, hint }) => (
        <label key={k} className={`${row} cursor-pointer ${s.on ? "" : "opacity-50"}`}>
          <input type="checkbox" checked={s[k]} disabled={busy || !s.on} onChange={(e) => save({ ...s, [k]: e.target.checked })} className="h-5 w-5 accent-crimson" />
          <span className="flex-1"><span className="text-ink">{label}</span><small className="block text-xs text-slate">{hint}</small></span>
          {stats && <span className="text-right text-xs text-slate" data-job-card-stat={k}><b className="text-ink">{stats[k].shown.toLocaleString()}</b> shown · <b className="text-ink">{stats[k].tapped.toLocaleString()}</b> tapped</span>}
        </label>
      ))}
      <p className="mt-2 text-[11px] text-slate">Last 30 days. {msg && <span className={msg.ok ? "text-green-700" : "text-crimson"} role="status">{msg.text}</span>}</p>
    </section>
  );
}
