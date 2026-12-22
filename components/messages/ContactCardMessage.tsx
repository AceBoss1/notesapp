"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import { FacebookIcon, GlobeIcon, InstagramIcon, LinkedInIcon, TikTokIcon, WhatsAppIcon, XIcon } from "@/components/ContactIcons";
import { roleLine, shortAddress, type ContactCard, type ContactLinkKey } from "@/lib/contact-card";
import { qrUrl } from "@/lib/card-contacts";
import { useMainSiteUrl } from "@/lib/use-family-url";
import { accentOf, faceBackground, type CardBrand } from "@/lib/card-brand";

// A contact card in a chat (lib/contact-card.ts): printed like a complimentary card in #NotesApp's own look (the deep crimson and gold
// of the Book a call card, lib/book-card.tsx): the photo as a rounded rectangle, the name, their latest role and where, "Contact me on"
// with an icon for each link they added to their profile (#NotesApp first), and a QR code to their digital card (/cc/<username>). Tapping the card opens the
// profile; each icon opens its link, and "Book a call" their Book a call link when it's on (card.bookPath). What it shows is read from the profile when it's drawn, so it stays current.
const seen = new Map<string, ContactCard | null>();
const qrs = new Map<string, string>();

const ICON: Record<Exclude<ContactLinkKey, "notesapp">, (size: number) => ReactNode> = {
  facebook: (s) => <FacebookIcon size={s} />, linkedin: (s) => <LinkedInIcon size={s} />, twitter: (s) => <XIcon size={s} />,
  instagram: (s) => <InstagramIcon size={s} />, tiktok: (s) => <TikTokIcon size={s} />, whatsapp: (s) => <WhatsAppIcon size={s} />, website: (s) => <GlobeIcon size={s} />,
};

const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="5.5" width="16" height="14" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </svg>
);

const DEEP = "#2A000D", CRIMSON = "#7A0328";
const FACE = { background: `radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1.2px) 0 0 / 9px 9px, linear-gradient(135deg, ${DEEP} 0%, ${CRIMSON} 62%, #A6093D 100%)` };

export default function ContactCardMessage({ uid, user }: { uid: string; user: User | null }) {
  const [card, setCard] = useState<ContactCard | null | undefined>(seen.get(uid));
  useEffect(() => {
    if (seen.has(uid) || !user) return;
    let alive = true;
    (async () => {
      try {
        const r = await fetch(`/api/messages/contact-card?uid=${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        const j = r.ok ? ((await r.json()) as { card: ContactCard | null }) : { card: null };
        seen.set(uid, j.card); if (alive) setCard(j.card);
      } catch { if (alive) setCard(null); }
    })();
    return () => { alive = false; };
  }, [uid, user]);
  if (card === null) return <p className="rounded-xl border border-dashed border-rule bg-card px-4 py-3 text-sm italic text-slate">This contact card isn&apos;t available any more.</p>;
  if (!card) return <div aria-label="Loading the contact card" className="h-[188px] w-[320px] max-w-full animate-pulse rounded-2xl" style={FACE} />;
  return <ContactCardFace card={card} />;
}

// The card itself, in a chat and on the digital card page (app/(main)/cc/[username]). Its QR code and the address in its footer lead to
// the digital card, naapp.tech/cc/<username> on the visitor's own domain (owner, 21 Dec 2026).
// A staff card (card.brand, or `brand` to preview one; null shows the plain #NotesApp card) takes its organisation's accent, tagline and
// logo (lib/card-brand.ts).
export function ContactCardFace({ card, large = false, brand: brandProp }: { card: ContactCard; large?: boolean; brand?: CardBrand | null }) {
  const brand = brandProp === null ? undefined : brandProp ?? card.brand;
  const [qr, setQr] = useState<string>("");
  const url = useMainSiteUrl(card.cardPath);
  useEffect(() => {
    if (!url) return;
    if (qrs.has(url)) { setQr(qrs.get(url)!); return; }
    let alive = true;
    // The QR code carries ?s=qr, so a scan is counted as one in the owner's scan counts (lib/card-contacts.ts); the footer keeps the short address.
    import("qrcode").then(({ toDataURL }) => toDataURL(qrUrl(url), { margin: 0, width: 256, errorCorrectionLevel: "M", color: { dark: DEEP, light: "#ffffff" } }))
      .then((d) => { qrs.set(url, d); if (alive) setQr(d); }).catch(() => {});
    return () => { alive = false; };
  }, [url]);
  const role = roleLine(card);
  return (
    <article data-contact-card="" aria-label={`Contact card: ${card.name}`} className={`relative max-w-full overflow-hidden rounded-2xl text-white shadow-lg ring-1 ring-black/10 ${large ? "w-[460px]" : "w-[340px]"}`} style={brand ? { background: faceBackground(accentOf(brand.accent)) } : FACE} data-brand={brand?.accent}>
      {/* The whole card opens the profile; the icons and the QR code sit above this link. */}
      <Link href={card.profilePath} aria-label={`Open ${card.name}'s profile`} className="absolute inset-0 z-0" />
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#E2B659] via-[#F4D88C] to-[#E2B659]" />
      <div className="pointer-events-none relative flex gap-3.5 p-4 pb-3">
        {card.avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={card.avatar} alt="" className="h-[92px] w-[76px] shrink-0 rounded-xl object-cover ring-2 ring-[#E2B659]/80" />
          : <span aria-hidden className="flex h-[92px] w-[76px] shrink-0 items-center justify-center rounded-xl bg-white/10 font-display text-3xl ring-2 ring-[#E2B659]/80">{card.name.replace(/^@/, "").slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="font-mono text-[9px] uppercase tracking-eyebrow text-[#E2B659] [overflow-wrap:anywhere]">{brand ? brand.tagline || "Staff card" : "Contact card"}</p>
          <p className="mt-0.5 font-display text-[21px] font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2">{card.name}</p>
          {card.title && <p className="mt-1 font-display text-[15px] italic leading-snug text-[#F4D88C] line-clamp-2">{card.title}</p>}
          {card.org && <p className="mt-0.5 font-ui text-xs font-semibold leading-snug text-white/85 line-clamp-2">{card.org}</p>}
          {!role && <p className="mt-1 font-ui text-xs text-white/75">@{card.username}</p>}
        </div>
        {brand?.logo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logo} alt={brand.orgName} title={brand.orgName} className={`shrink-0 self-start rounded-lg bg-white object-contain p-1 shadow ring-1 ring-[#E2B659]/70 ${large ? "h-12 w-12" : "h-10 w-10"}`} />
        )}
      </div>
      <div className="relative mx-4 h-px bg-gradient-to-r from-[#E2B659]/70 via-[#E2B659]/30 to-transparent" aria-hidden />
      <div className="pointer-events-none relative flex items-end gap-3 p-4 pt-3">
        <div className="pointer-events-none min-w-0 flex-1">
          <p className="font-ui text-[11px] font-semibold text-white/80">Contact me on</p>
          <ul className="mt-1.5 flex flex-wrap gap-1">
            {card.links.map((l) => (
              <li key={l.key}>
                {l.key === "notesapp"
                  ? <Link href={card.profilePath} title="#NotesApp" aria-label={`${card.name} on #NotesApp`} className="pointer-events-auto relative z-10 flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-[#E2B659]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/images/brand/notesapp-icon.png" alt="" width={28} height={28} className="block h-7 w-7 max-w-none object-cover" />
                    </Link>
                  : <a href={l.href} target="_blank" rel="noopener noreferrer nofollow" title={l.label} aria-label={`${card.name} on ${l.label}`}
                      className="pointer-events-auto relative z-10 flex h-7 w-7 items-center justify-center rounded-full border border-[#E2B659]/70 bg-white/10 text-white transition-colors hover:bg-white hover:text-[#7A0328]">{ICON[l.key](14)}</a>}
              </li>
            ))}
            {card.bookPath && (
              <li>
                <Link href={card.bookPath} title="Book a call" aria-label={`Book a call with ${card.name}`}
                  className="pointer-events-auto relative z-10 flex h-7 items-center gap-1 rounded-full bg-[#E2B659] px-2.5 font-ui text-[11px] font-semibold text-[#2A000D] transition-colors hover:bg-[#F4D88C]">
                  <CalendarIcon />Book a call
                </Link>
              </li>
            )}
          </ul>
          <Link href={card.cardPath} className="pointer-events-auto relative z-10 mt-2 block truncate font-ui text-[11px] text-white/80 hover:text-white hover:underline">{shortAddress(url)}</Link>
        </div>
        <Link href={card.cardPath} aria-label={`Scan or tap for ${card.name}'s digital card`} className="pointer-events-auto relative z-10 shrink-0 rounded-lg bg-white p-1.5 shadow-md">
          {qr
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={qr} alt={`QR code for ${url}`} width={68} height={68} className={`block ${large ? "h-[92px] w-[92px]" : "h-[68px] w-[68px]"}`} />
            : <span aria-hidden className={`block animate-pulse rounded bg-[#f1e6ea] ${large ? "h-[92px] w-[92px]" : "h-[68px] w-[68px]"}`} />}
        </Link>
      </div>
    </article>
  );
}
