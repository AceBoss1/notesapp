import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminDb } from "@/lib/firebase-admin";
import { publicLink } from "@/lib/book-call-server";
import { BOOK_PATH, CARD_REV, kindWords, minutesWords } from "@/lib/book-call";
import { headers } from "next/headers";
import { MAIN_HOST, SITE_URL, familyHost, isMainHost } from "@/lib/host";
import { sized } from "@/lib/media-image";
const DEFAULT_AVATAR = "/images/headshots/default-avatar.png";
import BookCallClient from "@/components/book/BookCallClient";

// A member's "Book a call with me" page (lib/book-call.ts): their photo, name, the title and line they wrote, then their open times.
// Anyone can open it, signed in or not; LinkedIn's, WhatsApp's and X's previews read the title, the line and the share card
// (./card.png/route.ts) from here without signing in. Drawn for each visit, so the preview names the domain the link was shared on
// (naapp.tech or notesapp.name.ng); the times themselves load fresh in the browser.
export const dynamic = "force-dynamic";

// The main site of the domain this page was opened on (www.naapp.tech for a naapp.tech link), else the primary one.
function originHere(): string {
  const host = (headers().get("host") || "").toLowerCase();
  if (!host || !isMainHost(host) || /^(localhost|127\.0\.0\.1)/.test(host)) return SITE_URL;
  return `https://${familyHost(host, "main")}`;
}
const domainHere = () => originHere().replace(/^https?:\/\/(www\.)?/, "");

const load = (username: string) => publicLink(getAdminDb(), username).catch(() => null);

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const l = await load(params.username);
  if (!l) return { title: "Booking link", robots: { index: false } };
  const title = l.title;
  const description = l.about || `${minutesWords(l.minutes)} ${kindWords(l.kind).toLowerCase()} with ${l.displayName} on #NotesApp. Pick a time that suits you.`;
  const canonical = `${SITE_URL}${BOOK_PATH}/${l.username}`;
  const url = `${originHere()}${BOOK_PATH}/${l.username}`;
  const card = `${url}/card.png?v=${CARD_REV}.${l.version || 0}`;
  return {
    title: `${title} · ${l.displayName}`,
    description,
    alternates: { canonical },
    // The share card (./card.png/route.ts), named outright with its size, as LinkedIn's crawler likes it. ?v= changes when the link does,
    // so a preview cached by LinkedIn or WhatsApp is fetched again after an edit.
    openGraph: { title, description, url, type: "website", siteName: "#NotesApp", images: [{ url: card, secureUrl: card, width: 1200, height: 630, type: "image/png", alt: `${title}, with ${l.displayName}` }] },
    twitter: { card: "summary_large_image", title, description, images: [card] },
  };
}

export default async function BookPage({ params }: { params: { username: string } }) {
  const l = await load(params.username);
  if (!l) return notFound();
  return (
    <div className="min-h-[70vh] w-full min-w-0 max-w-[100vw] overflow-x-hidden bg-paper">
      {/* The top of the page in the share card's layout (lib/book-card.tsx; Adams, 19 Dec 2026: "design and layout like your old card"):
          the kicker in gold, the title, the line about it, a Book a call button that goes to the times, then who and the address, with
          the member's photo framed in gold on the right. */}
      <section className="relative overflow-hidden text-paper" style={{ background: "linear-gradient(120deg, #2A000D 0%, #7A0328 62%, #A6093D 100%)" }}>
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.16) 1.2px, transparent 1.3px)", backgroundSize: "12px 12px", maskImage: "linear-gradient(90deg, #000 0 12%, transparent 22% 55%, #000 70% 100%)", WebkitMaskImage: "linear-gradient(90deg, #000 0 12%, transparent 22% 55%, #000 70% 100%)" }} />
        <div className="relative mx-auto max-w-3xl px-5 py-6 sm:px-8 sm:py-10">
          <div className="flex items-start gap-4 sm:gap-8">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-ui text-sm font-extrabold">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/brand/notesapp-icon.png" alt="" width={22} height={22} className="rounded-md" /> #NotesApp
              </p>
              <p className="mt-4 font-body text-lg italic text-[#E2B659] sm:text-2xl">Book a {l.minutes}-minute {l.kind === "video" ? "video" : "voice"} call</p>
              <h1 className="mt-2 font-ui text-[1.9rem] font-extrabold leading-[1.08] tracking-tight sm:text-5xl">{l.title}</h1>
              {l.about && <p className="mt-3 hidden max-w-xl text-base leading-snug text-[#E9CFD7] sm:block">{l.about}</p>}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={sized(l.avatar || DEFAULT_AVATAR, 260)} alt={l.displayName} width={124} height={152}
              className="mt-1 h-[152px] w-[124px] shrink-0 rounded-[18px] border-[3px] border-[#E2B659] object-cover sm:h-[300px] sm:w-[250px] sm:rounded-[28px] sm:border-[5px]" />
          </div>
          {l.about && <p className="mt-3 text-sm leading-snug text-[#E9CFD7] sm:hidden">{l.about}</p>}
          <a href="#times" className="mt-4 inline-flex rounded-full bg-paper px-6 py-2.5 font-ui text-[15px] font-bold text-[#2A000D] hover:bg-white sm:mt-6 sm:px-8 sm:py-3 sm:text-lg">Book a call</a>
          <p className="mt-5 font-ui text-[15px] font-bold sm:text-lg">with {l.displayName}</p>
          {l.headline && <p className="mt-0.5 text-[13px] text-[#E9CFD7] sm:text-sm">{l.headline}</p>}
          <p className="mt-1.5 text-xs text-[#E9CFD7]/85">{domainHere()}{BOOK_PATH}/{l.username}</p>
        </div>
      </section>
      <section className="mx-auto w-full min-w-0 max-w-3xl px-4 py-8 sm:px-6">
        <BookCallClient link={l} host={MAIN_HOST} />
      </section>
    </div>
  );
}
