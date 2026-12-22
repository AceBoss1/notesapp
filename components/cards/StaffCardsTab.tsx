"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import { ContactCardFace } from "@/components/messages/ContactCardMessage";
import { ACCENTS, TAGLINE_LEN, faceBackground, type CardBrand, type CardDesign } from "@/lib/card-brand";
import type { ContactCard } from "@/lib/contact-card";

// The Team hub's Staff cards tab (lib/staff-cards-server.ts, /api/org/cards): the owner and admins set the organisation's card design
// once (logo on or off, an accent from the fixed palette, a tagline), with a live preview; everyone on the team sees their own staff
// card and turns it on as their contact card. Business and Enterprise.
// #NotesApp's own staff use the same tab (app/(main)/admin/team/cards) with `api` pointing at the staff hub, their own words, and `tools`:
// everything a member can do with their card, under it.
type View = {
  role: string; manage: boolean; allowed: boolean; saved: boolean; design: CardDesign; brand: CardBrand;
  preview: ContactCard | null; previewTitle: string; mine: { on: boolean } | null;
  people: { uid: string; name: string; title: string; on: boolean }[];
};

type Props = { user: User | null; org: string; api?: { load: string; save: string }; intro?: ReactNode; tools?: (card: ContactCard, on: boolean) => ReactNode };
export default function StaffCardsTab({ user, org, api, intro, tools }: Props) {
  const loadUrl = api?.load ?? `/api/org/cards?org=${encodeURIComponent(org)}`, saveUrl = api?.save ?? "/api/org/cards";
  const [view, setView] = useState<View | null>(null);
  const [design, setDesign] = useState<CardDesign | null>(null);
  const [error, setError] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const r = await fetch(loadUrl, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setError(j.error || "Couldn't load staff cards."); return; }
    setError(""); setView(j); setDesign(j.design);
  }, [user, loadUrl]);
  useEffect(() => { load(); }, [load]);

  async function post(body: Record<string, unknown>, ok: string) {
    if (!user) return;
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await fetch(saveUrl, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ ...body, org }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't save that."); return; }
      await load(); setMsg(ok);
    } finally { setBusy(false); }
  }

  if (!view || !design) return <div className="mt-6">{error ? <p className="text-sm text-crimson">{error}</p> : <p className="text-sm text-slate">Loading…</p>}</div>;
  // The preview follows the form as it's changed (view.brand.logo is the organisation's picture, whether or not the design shows it).
  const brand: CardBrand = { ...view.brand, accent: design.accent, tagline: design.tagline.trim(), logo: design.showLogo ? view.brand.logo : "" };

  return (
    <div className="mt-6 space-y-6" data-staff-cards="">
      <p className="text-sm text-slate">
        {intro ?? <>Matching contact cards for your team: your logo and colour, the job title you gave each person under People &amp; duties, and their own photo and
        links. Each person turns theirs on, and it&apos;s then the card they share in chats and at naapp.tech/cc/their-name.</>}
      </p>
      {!view.allowed && (
        <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-ink">
          Staff cards come with Business and Enterprise. <Link href="/pricing" className="text-crimson underline">See the plans</Link>.
        </p>
      )}
      {error && <p className="text-sm text-crimson">{error}</p>}
      {msg && <p className="text-sm text-ink">{msg}</p>}

      <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-start">
        <div className="space-y-4">
          {view.manage ? (
            <form className="card space-y-4 p-4" onSubmit={(e) => { e.preventDefault(); post({ action: "design", ...design }, "Card design saved. Everyone's staff card shows it now."); }}>
              <h2 className="font-ui text-sm font-bold text-ink">Card design</h2>
              <fieldset>
                <legend className="text-xs text-slate">Colour</legend>
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Card colour">
                  {ACCENTS.map((a) => (
                    <button key={a.id} type="button" role="radio" aria-checked={design.accent === a.id} title={a.label} aria-label={a.label} onClick={() => setDesign({ ...design, accent: a.id })}
                      className={`h-9 w-9 rounded-full ring-2 ring-offset-2 ring-offset-paper transition ${design.accent === a.id ? "ring-[#E2B659]" : "ring-transparent hover:ring-rule"}`}
                      style={{ background: faceBackground(a) }} />
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate">{ACCENTS.find((a) => a.id === design.accent)?.label}. Every colour keeps the gold trim, so names stay easy to read.</p>
              </fieldset>
              <label className="block text-xs text-slate">Tagline (optional)
                <input className="mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" maxLength={TAGLINE_LEN} value={design.tagline}
                  onChange={(e) => setDesign({ ...design, tagline: e.target.value })} placeholder="Building Africa's logistics" />
              </label>
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={design.showLogo} onChange={(e) => setDesign({ ...design, showLogo: e.target.checked })} />
                {api ? "Show the #NotesApp logo" : "Show our logo (the organisation's profile picture)"}
              </label>
              {design.showLogo && !view.brand.logo && <p className="text-xs text-slate">Add a profile picture to your organisation&apos;s account to show a logo.</p>}
              <button disabled={busy || !view.allowed} className="btn-primary !px-4 !py-2 text-xs">{view.saved ? "Save design" : "Save and offer staff cards"}</button>
            </form>
          ) : (
            !api && <p className="text-sm text-slate">{view.saved ? "Your organisation's card design." : "Your organisation hasn't set its card design yet; this is how it starts."}</p>
          )}

          {view.mine && (
            <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-ui text-sm font-bold text-ink">{view.mine.on ? "Your staff card is on" : "Use this as my card"}</p>
                <p className="text-xs text-slate">{view.mine.on ? "It's the card you share in chats and at your digital card's address." : "Your own card comes back whenever you turn this off or leave the team."}</p>
                {!view.previewTitle && <p className="mt-1 text-xs text-slate">No job title set for you on People &amp; duties yet, so your own title shows.</p>}
              </div>
              <button disabled={busy || !view.allowed} onClick={() => post({ action: "use", on: !view.mine!.on }, view.mine!.on ? "Your own card is back." : "Your staff card is on.")}
                className={view.mine.on ? "btn-ghost !px-4 !py-2 text-xs" : "btn-primary !px-4 !py-2 text-xs"}>{view.mine.on ? "Turn off" : "Turn on"}</button>
            </div>
          )}

          {tools && view.mine && view.preview && tools(view.preview, view.mine.on)}

          {view.manage && view.people.length > 0 && (
            <div className="card p-4">
              <h2 className="font-ui text-sm font-bold text-ink">Who has theirs on</h2>
              <ul className="mt-2 divide-y divide-rule text-sm">
                {view.people.map((p) => (
                  <li key={p.uid} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-ink">{p.name}{p.title && <span className="text-slate"> · {p.title}</span>}</span>
                    <span className={`shrink-0 text-xs ${p.on ? "font-semibold text-ink" : "text-slate"}`}>{p.on ? "On" : "Not yet"}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate">Each person turns their own card on from this tab. Job titles come from People &amp; duties.</p>
            </div>
          )}
        </div>

        <div className="flex flex-col items-center gap-2">
          <p className="eyebrow">Preview</p>
          {view.preview ? <ContactCardFace card={view.preview} brand={brand} /> : <p className="text-sm text-slate">Add someone to the team to see a card.</p>}
        </div>
      </div>
    </div>
  );
}
