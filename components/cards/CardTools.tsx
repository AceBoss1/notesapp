"use client";

import { useState, type ReactNode } from "react";
import Link from "@/components/IntentLink";
import type { ContactCard } from "@/lib/contact-card";
import { useMainSiteUrl } from "@/lib/use-family-url";
import NfcWrite from "./NfcWrite";
import WalletButtons from "./WalletButtons";

// "Use your card" on the staff hub's Staff cards tab (owner, 22 Dec 2026: "why would staff card be limited to only digital share card... I
// thought there were printed card options"): everything a member can do from their own digital card page (components/messages/DigitalCard.tsx),
// in one place. Each works on the card as it is now, so the staff card has to be on for it to be printed or saved.
const Row = ({ title, about, below = false, children }: { title: string; about: string; below?: boolean; children: ReactNode }) => (
  <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5">
    <span className="min-w-[11rem] flex-1"><span className="block text-sm font-semibold text-ink">{title}</span><span className="block text-xs leading-4 text-slate">{about}</span></span>
    <span className={`flex flex-wrap gap-2 ${below ? "w-full" : "shrink-0"} [&>.btn-ghost]:!px-4 [&>.btn-ghost]:!py-1.5 [&>.btn-ghost]:!text-xs`}>{children}</span>
  </li>
);

export default function CardTools({ card, on }: { card: ContactCard; on: boolean }) {
  const url = useMainSiteUrl(card.cardPath);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    // The phone's own share sheet where there is one (closing it is not a failure); elsewhere the address is copied.
    if (navigator.share) { await navigator.share({ title: `${card.name}'s contact card`, url }).catch(() => {}); return; }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("Your card's address", url); }
  };
  return (
    <section className="card p-4" aria-labelledby="use-card">
      <h2 id="use-card" className="font-ui text-sm font-bold text-ink">Use your card</h2>
      <p className="mt-1 text-xs text-slate">{on ? "Your staff card is what gets printed, saved and shared." : "Your staff card is off, so these use your own card. Turn it on first to use the staff one."}</p>
      <ul className="mt-2 divide-y divide-rule">
        <Row title="Print it" about="A business card PDF for a print shop, or an A4 sheet of 10"><Link href={`${card.cardPath}/print`} className="btn-ghost">Print</Link></Row>
        <Row title="Order an NFC card" about="Printed for you, and a tap on a phone opens your card"><Link href="/merchstore/nfc-card" className="btn-ghost">Order</Link></Row>
        <Row title="Write to an NFC sticker" about="Use a blank sticker, key fob or card you already have" below><NfcWrite card={card} /></Row>
        <Row title="Share it" about="By link, or let someone scan the QR code on your digital card"><button type="button" onClick={share} className="btn-ghost">{copied ? "Copied" : "Share"}</button><Link href={card.cardPath} className="btn-ghost">Open</Link></Row>
        <Row title="People you've met" about="Contacts swapped from your card"><Link href="/profile/contacts" className="btn-ghost">Open</Link></Row>
      </ul>
      <div className="empty:hidden mt-2"><WalletButtons card={card} /></div>
    </section>
  );
}
