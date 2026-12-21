"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useMember } from "@/lib/member-client";
import { api } from "@/lib/moments-client";
import { WEEKDAYS, formatSlot } from "@/lib/booking-time";
import { BOOK_ABOUT_MAX, CARD_REV, BOOK_AHEAD_DAYS, BOOK_MINUTES, BOOK_NOTICE_HOURS, BOOK_TITLE_MAX, bookUrl, shareLinks, weekSummary, type BookingLink } from "@/lib/book-call";
import { SITE_URL } from "@/lib/host";

// My account → Book a call link (lib/book-call.ts): switch it on, write the title and the line people see on LinkedIn, the length,
// voice or video, and the weekly times (Lagos time). Then copy the link or share it straight to LinkedIn, WhatsApp or X.
const TIMES = Array.from({ length: 34 }, (_, i) => {
  const m = 6 * 60 + i * 30; // 06:00 … 22:30
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

export default function BookingLinkSettings() {
  const { user } = useMember();
  const [link, setLink] = useState<BookingLink | null>(null);
  const [saved, setSaved] = useState<BookingLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    api<BookingLink>("/api/book-call?mine=1").then((l) => { setLink(l); setSaved(l); }).catch((e) => setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't load your link." }));
  }, [user]);

  if (user === null) return <p className="text-sm text-slate"><Link href="/login?next=/profile/book-a-call" className="text-crimson underline">Sign in</Link> to set up your booking link.</p>;
  if (!link) return <p className="text-sm text-slate">{msg?.text ?? "Loading…"}</p>;

  const url = bookUrl(SITE_URL, link.username);
  const share = shareLinks(url, link.title);
  const set = (p: Partial<BookingLink>) => setLink((l) => (l ? { ...l, ...p } : l));
  const toggle = (d: number, t: string) => setLink((l) => {
    if (!l) return l;
    const cur = l.availability[String(d)] ?? [];
    return { ...l, availability: { ...l.availability, [String(d)]: cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t].sort() } };
  });
  const dirty = JSON.stringify(saved) !== JSON.stringify(link);

  async function save(next = link) {
    if (!next) return;
    setBusy(true); setMsg(null);
    try {
      const l = await api<BookingLink>("/api/book-call", { body: { action: "save", ...next } });
      setLink(l); setSaved(l);
      setMsg({ ok: true, text: l.enabled ? "Saved. Your link is on." : "Saved. Your link is off: nobody can book until you switch it on." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." }); }
    finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("Copy your link", url); }
  }

  const input = "mt-1 w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";
  return (
    <div className="grid gap-6">
      <div className={`card p-5 ${link.enabled && saved?.enabled ? "border-crimson" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-ui text-base font-bold text-ink">Your booking link</p>
            <p className="mt-0.5 break-all font-mono text-sm text-crimson">{url}</p>
          </div>
          <label className="flex items-center gap-2 font-ui text-sm font-semibold text-ink">
            <input type="checkbox" checked={link.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> {link.enabled ? "On" : "Off"}
          </label>
        </div>
        {saved?.enabled ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="btn-primary !py-2 text-xs">{copied ? "Copied" : "Copy link"}</button>
            <a href={share.linkedin} target="_blank" rel="noopener noreferrer" className="btn-ghost !py-2 text-xs">Share on LinkedIn</a>
            <a href={share.whatsapp} target="_blank" rel="noopener noreferrer" className="btn-ghost !py-2 text-xs">WhatsApp</a>
            <a href={share.x} target="_blank" rel="noopener noreferrer" className="btn-ghost !py-2 text-xs">X</a>
            <Link href={`/book/${link.username}`} className="btn-ghost !py-2 text-xs">Open your page</Link>
          </div>
        ) : <p className="mt-3 text-xs text-slate">Switch it on and save, then copy it or share it.</p>}
        <p className="mt-3 text-xs text-slate">To show it on your LinkedIn profile like a booking card: LinkedIn → your profile → Add section → Featured → Add a link, then paste it. LinkedIn shows your photo, name and the title below.</p>
      </div>

      {saved?.enabled && (
        <div className="card overflow-hidden p-0">
          <p className="px-5 pt-4 font-ui text-sm font-semibold text-ink">How it looks when shared</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/book/${link.username}/card.png?v=${CARD_REV}.${saved.updatedAt.replace(/[^0-9]/g, "").slice(0, 14)}`} alt="The preview LinkedIn, WhatsApp and X show" className="mt-3 w-full" />
          <div className="bg-paper px-5 py-3">
            <p className="font-ui text-sm font-bold text-ink">{saved.title}</p>
            {saved.about && <p className="text-xs text-slate">{saved.about}</p>}
          </div>
        </div>
      )}

      <div className="card grid gap-4 p-5">
        <label className="block">
          <span className="eyebrow">Title (shows big on the preview)</span>
          <input value={link.title} maxLength={BOOK_TITLE_MAX} onChange={(e) => set({ title: e.target.value })} placeholder="Book a Product Strategy call" className={input} />
          <span className="mt-1 block text-right text-[11px] text-slate">{link.title.length}/{BOOK_TITLE_MAX}</span>
        </label>
        <label className="block">
          <span className="eyebrow">One line about it (shows under the preview)</span>
          <textarea value={link.about} maxLength={BOOK_ABOUT_MAX} rows={2} onChange={(e) => set({ about: e.target.value })} placeholder="Go from idea to launched product in 4 weeks, not months." className={input} />
          <span className="mt-1 block text-right text-[11px] text-slate">{link.about.length}/{BOOK_ABOUT_MAX}</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="eyebrow">How long</span>
            <select value={link.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })} className={input}>
              {BOOK_MINUTES.map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <label className="block">
            <span className="eyebrow">Call</span>
            <select value={link.kind} onChange={(e) => set({ kind: e.target.value === "audio" ? "audio" : "video" })} className={input}>
              <option value="video">Video call on #NotesApp</option>
              <option value="audio">Voice call on #NotesApp</option>
            </select>
          </label>
          <label className="block">
            <span className="eyebrow">Book at least</span>
            <select value={link.noticeHours} onChange={(e) => set({ noticeHours: Number(e.target.value) })} className={input}>
              {BOOK_NOTICE_HOURS.map((h) => <option key={h} value={h}>{h} hour{h === 1 ? "" : "s"} before</option>)}
            </select>
          </label>
          <label className="block">
            <span className="eyebrow">Book up to</span>
            <select value={link.aheadDays} onChange={(e) => set({ aheadDays: Number(e.target.value) })} className={input}>
              {BOOK_AHEAD_DAYS.map((d) => <option key={d} value={d}>{d} days ahead</option>)}
            </select>
          </label>
        </div>
        <div>
          <p className="eyebrow">When you take calls (Lagos time, tap to choose start times)</p>
          <p className="mt-1 text-xs text-slate">{weekSummary(link.availability)}. People see these in their own time zone.</p>
          {WEEKDAYS.map((name, d) => (
            <details key={name} className="mt-2 rounded-xl border border-rule px-3 py-2">
              <summary className="cursor-pointer text-sm text-ink">{name} <span className="text-slate">· {(link.availability[String(d)] ?? []).length} times</span></summary>
              <div className="mt-3 flex flex-wrap gap-2">
                {TIMES.map((t) => {
                  const on = (link.availability[String(d)] ?? []).includes(t);
                  return <button type="button" key={t} onClick={() => toggle(d, t)} aria-pressed={on} className={`rounded-full border px-3 py-1 text-xs ${on ? "border-crimson bg-crimson text-paper" : "border-rule text-ink"}`}>{formatSlot(t)}</button>;
                })}
              </div>
            </details>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => save()} disabled={busy || !dirty} className="btn-primary !py-2 text-sm disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
          {msg && <p className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`} role="status">{msg.text}</p>}
        </div>
      </div>
      <p className="text-xs text-slate">Bookings arrive in Messages as a call card with the time; you&apos;re down as going and can decline from the card. Both of you get a reminder before it starts. Free on every plan. For paid one-to-one time, use <Link href="/profile/publishing" className="text-crimson underline">Sessions in Rates &amp; payouts</Link>.</p>
    </div>
  );
}
