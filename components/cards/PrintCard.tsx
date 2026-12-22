"use client";

import Link from "@/components/IntentLink";
import { CC_PATH, type ContactCard } from "@/lib/contact-card";
import { useIsCardOwner } from "./useIsCardOwner";

// "Print my card" on the digital card (components/messages/DigitalCard.tsx's card actions): only for the card's owner, signed in. It
// opens /cc/<username>/print, a business card PDF and an A4 sheet of 10 (lib/card-pdf.ts).
export default function PrintCard({ card }: { card: ContactCard }) {
  const mine = useIsCardOwner(card.uid);
  if (!mine) return null;
  return (
    <Link href={`${CC_PATH}/${card.username}/print`} className="btn-ghost inline-flex items-center gap-1.5">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" />
      </svg>
      Print my card
    </Link>
  );
}
