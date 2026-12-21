"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import { FacebookIcon, GlobeIcon, InstagramIcon, LinkedInIcon, TikTokIcon, WhatsAppIcon, XIcon } from "@/components/ContactIcons";
import { roleLine, type ContactCard, type ContactLinkKey } from "@/lib/contact-card";

// A contact card in a chat (lib/contact-card.ts): printed like a complimentary card in #NotesApp's own look (the deep crimson and gold
// of the Book a call card, lib/book-card.tsx): the photo as a rounded rectangle, the name, their latest role and where, "Contact me on"
// with an icon for each link they added to their profile (#NotesApp first), and a QR code to their profile. Tapping the card opens the
// profile; each icon opens its link. What it shows is read from the profile when it's drawn, so it stays current.
const seen = new Map<string, ContactCard | null>();
const qrs = new Map<string, string>();

const ICON: Record<Exclude<ContactLinkKey, "notesapp">, (size: number) => ReactNode> = {
  facebook: (s) => <FacebookIcon size={s} />, linkedin: (s) => <LinkedInIcon size={s} />, twitter: (s) => <XIcon size={s} />,
  instagram: (s) => <InstagramIcon size={s} />, tiktok: (s) => <TikTokIcon size={s} />, whatsapp: (s) => <WhatsAppIcon size={s} />, website: (s) => <GlobeIcon size={s} />,
};

const DEEP = "#2A000D", CRIMSON = "#7A0328";
const FACE = { background: `radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1.2px) 0 0 / 9px 9px, linear-gradient(135deg, ${DEEP} 0%, ${CRIMSON} 62%, #A6093D 100%)` };

export default function ContactCardMessage({ uid, user }: { uid: string; user: User | null }) {
  const [card, setCard] = useState<ContactCard | null | undefined>(seen.get(uid));
  const [qr, setQr] = useState<string>("");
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
  const url = card?.links[0]?.href ?? "";
  useEffect(() => {
    if (!url) return;
    if (qrs.has(url)) { setQr(qrs.get(url)!); return; }
    let alive = true;
    import("qrcode").then(({ toDataURL }) => toDataURL(url, { margin: 0, width: 192, errorCorrectionLevel: "M", color: { dark: DEEP, light: "#ffffff" } }))
      .then((d) => { qrs.set(url, d); if (alive) setQr(d); }).catch(() => {});
    return () => { alive = false; };
  }, [url]);

  if (card === null) return <p className="rounded-xl border border-dashed border-rule bg-card px-4 py-3 text-sm italic text-slate">This contact card isn&apos;t available any more.</p>;
  if (!card) return <div aria-label="Loading the contact card" className="h-[188px] w-[320px] max-w-full animate-pulse rounded-2xl" style={FACE} />;
  const role = roleLine(card);
  return (
    <article data-contact-card="" aria-label={`Contact card: ${card.name}`} className="relative w-[340px] max-w-full overflow-hidden rounded-2xl text-white shadow-lg ring-1 ring-black/10" style={FACE}>
      {/* The whole card opens the profile; the icons and the QR code sit above this link. */}
      <Link href={card.profilePath} aria-label={`Open ${card.name}'s profile`} className="absolute inset-0 z-0" />
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#E2B659] via-[#F4D88C] to-[#E2B659]" />
      <div className="pointer-events-none relative flex gap-3.5 p-4 pb-3">
        {card.avatar
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={card.avatar} alt="" className="h-[92px] w-[76px] shrink-0 rounded-xl object-cover ring-2 ring-[#E2B659]/80" />
          : <span aria-hidden className="flex h-[92px] w-[76px] shrink-0 items-center justify-center rounded-xl bg-white/10 font-display text-3xl ring-2 ring-[#E2B659]/80">{card.name.replace(/^@/, "").slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="font-mono text-[9px] uppercase tracking-eyebrow text-[#E2B659]">Contact card</p>
          <p className="mt-0.5 font-display text-[21px] font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2">{card.name}</p>
          {card.title && <p className="mt-1 font-display text-[15px] italic leading-snug text-[#F4D88C] line-clamp-2">{card.title}</p>}
          {card.org && <p className="mt-0.5 font-ui text-xs font-semibold leading-snug text-white/85 line-clamp-2">{card.org}</p>}
          {!role && <p className="mt-1 font-ui text-xs text-white/75">@{card.username}</p>}
        </div>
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
          </ul>
          <p className="mt-2 truncate font-ui text-[11px] text-white/70">#NotesApp · @{card.username}</p>
        </div>
        <Link href={card.profilePath} aria-label={`Scan or tap for ${card.name}'s profile`} className="pointer-events-auto relative z-10 shrink-0 rounded-lg bg-white p-1.5 shadow-md">
          {qr
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={qr} alt={`QR code for ${url}`} width={68} height={68} className="block h-[68px] w-[68px]" />
            : <span aria-hidden className="block h-[68px] w-[68px] animate-pulse rounded bg-[#f1e6ea]" />}
        </Link>
      </div>
    </article>
  );
}
