"use client";

import PrintCard from "@/components/cards/PrintCard";
import NfcWrite from "@/components/cards/NfcWrite";
import WalletButtons from "@/components/cards/WalletButtons";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { roleLine, type ContactCard } from "@/lib/contact-card";
import { SOURCE_PARAM, cardSource, type CardSource } from "@/lib/card-contacts";
import { useMember } from "@/lib/member-client";
import { api } from "@/lib/moments-client";
import { ContactCardFace } from "./ContactCardMessage";

// The digital card page (app/(main)/cc/[username]): the card large, Save contact, then every link with its real address, and the profile.
// Save contact builds a vCard in the browser from what's on the card (name, role, organisation, photo address, links), so a phone adds it
// to its contacts in one tap. A signed-in visitor can Exchange contacts (their own card goes to the owner in Messages, and each goes on
// the other's People I've met, lib/card-contacts.ts); Book a call shows when the owner's Book a call link is on. Opens (by where from: the
// QR code's ?s=qr, an NFC tag's ?s=nfc, or a link) and saves are counted for the owner's scan counts (/api/cc/event).
function vcard(c: ContactCard, here: string): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(c.name)}`, `N:${esc(c.name)};;;;`];
  if (c.org) lines.push(`ORG:${esc(c.org)}`);
  if (c.title) lines.push(`TITLE:${esc(c.title)}`);
  if (c.avatar) lines.push(`PHOTO;VALUE=URI:${c.avatar}`);
  lines.push(`URL:${here}`);
  for (const l of c.links) lines.push(`URL;TYPE=${l.label.replace(/[^A-Za-z]/g, "") || "link"}:${l.href}`);
  lines.push("NOTE:Contact card on #NotesApp", "END:VCARD");
  return lines.join("\r\n");
}

// Counts an open or a save for the owner (fire and forget: counting never gets in the way of the card).
async function count(username: string, event: "open" | "save", s: CardSource, token?: string) {
  try {
    await fetch("/api/cc/event", {
      method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ username, event, s }),
    });
  } catch { /* not counted */ }
}

type Exchange = "idle" | "busy" | "done" | "already";

export default function DigitalCard({ card }: { card: ContactCard }) {
  const role = roleLine(card);
  const { user } = useMember();
  const own = !!user && user.uid === card.uid;
  const source = useRef<CardSource>("link");
  const counted = useRef(false);
  const [ex, setEx] = useState<Exchange>("idle");
  const [exMsg, setExMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Where this visit came from, read once; then ?s= comes off the address, so a reload or a copied link counts as a link.
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      // Only when it's there: run again (React's development double run), the address no longer has it and the first answer stands.
      if (u.searchParams.has(SOURCE_PARAM)) {
        source.current = cardSource(u.searchParams.get(SOURCE_PARAM));
        u.searchParams.delete(SOURCE_PARAM);
        window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
      }
    } catch { /* keep "link" */ }
  }, []);
  // Counted once Firebase has said who's looking, so the owner's own visits aren't counted.
  useEffect(() => {
    if (user === undefined || counted.current) return;
    counted.current = true;
    (async () => count(card.username, "open", source.current, user ? await user.getIdToken().catch(() => undefined) : undefined))();
  }, [user, card.username]);
  // Already exchanged? The button says so.
  useEffect(() => {
    if (!user || own) return;
    api<{ met: boolean }>(`/api/cc/contacts?met=${encodeURIComponent(card.username)}`).then((r) => { if (r.met) setEx("already"); }).catch(() => {});
  }, [user, own, card.username]);

  const save = async () => {
    const blob = new Blob([vcard(card, window.location.href)], { type: "text/vcard" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${card.username}.vcf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    void count(card.username, "save", source.current, user ? await user.getIdToken().catch(() => undefined) : undefined);
  };
  const exchange = async () => {
    setEx("busy"); setExMsg(null);
    try {
      const r = await api<{ sent: boolean; already: boolean }>("/api/cc/contacts", { body: { action: "exchange", username: card.username, s: source.current } });
      setEx(r.already ? "already" : "done");
      setExMsg({ ok: true, text: r.already ? "You've already exchanged contacts." : `Your contact card is in ${card.name}'s Messages, and you're on each other's People I've met.` });
    } catch (e) {
      setEx("idle"); setExMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't exchange contacts." });
    }
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-8 sm:py-12">
      <p className="eyebrow text-center">Digital contact card</p>
      <h1 className="mt-1 text-center font-display text-3xl text-ink">{card.name}</h1>
      {role && <p className="mt-1 text-center text-slate">{role}</p>}
      <div className="mt-6 flex w-full justify-center"><ContactCardFace card={card} large /></div>
      <div data-card-actions="" className="mt-6 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={save} className="btn-primary">Save contact</button>
        {!own && user && (
          <button type="button" onClick={exchange} disabled={ex !== "idle"} className="btn-ghost disabled:opacity-70">
            {ex === "busy" ? "Exchanging…" : ex === "done" || ex === "already" ? "Contacts exchanged ✓" : "Exchange contacts"}
          </button>
        )}
        {!own && user === null && (
          <Link href={`/login?next=${encodeURIComponent(card.cardPath)}`} className="btn-ghost">Sign in to exchange contacts</Link>
        )}
        {card.bookPath && !own && <Link href={card.bookPath} className="btn-ghost">Book a call</Link>}
        {own && <Link href="/profile/contacts" className="btn-ghost">People I&apos;ve met</Link>}
        {/* more card actions: NFC, printable card, Wallet pass and staff cards go here (components/cards/) */}
        <PrintCard card={card} />
        <NfcWrite card={card} />
        <WalletButtons card={card} />
        <Link href={card.profilePath} className="btn-ghost">View #NotesApp profile</Link>
      </div>
      {exMsg && <p role="status" className={`mt-3 text-center text-sm ${exMsg.ok ? "text-slate" : "text-crimson"}`}>{exMsg.text}</p>}
      <section aria-labelledby="cc-links" className="mt-8 w-full rounded-2xl border border-rule bg-card p-4 sm:p-5">
        <h2 id="cc-links" className="font-ui text-sm font-semibold text-ink">Contact me on</h2>
        <ul className="mt-2 divide-y divide-rule">
          {card.links.map((l) => (
            <li key={l.key} className="flex items-center justify-between gap-3 py-2.5">
              <span className="shrink-0 font-ui text-sm font-semibold text-ink">{l.label}</span>
              <a href={l.href} target={l.key === "notesapp" ? undefined : "_blank"} rel="noopener noreferrer nofollow" className="min-w-0 truncate text-right text-sm text-crimson underline underline-offset-2">{l.href.replace(/^https?:\/\//, "")}</a>
            </li>
          ))}
          {card.bookPath && (
            <li className="flex items-center justify-between gap-3 py-2.5">
              <span className="shrink-0 font-ui text-sm font-semibold text-ink">Book a call</span>
              <Link href={card.bookPath} className="min-w-0 truncate text-right text-sm text-crimson underline underline-offset-2">Pick a time</Link>
            </li>
          )}
        </ul>
      </section>
      <p className="mt-6 text-center text-xs text-slate">Make your own: share your contact card from any chat on #NotesApp.</p>
    </main>
  );
}
