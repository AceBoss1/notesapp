import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminDb } from "@/lib/firebase-admin";
import { publicLink } from "@/lib/book-call-server";
import { BOOK_PATH, kindWords, minutesWords } from "@/lib/book-call";
import { headers } from "next/headers";
import { MAIN_HOST, SITE_URL, familyHost, isMainHost } from "@/lib/host";
import Avatar from "@/components/Avatar";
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

const load = (username: string) => publicLink(getAdminDb(), username).catch(() => null);

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const l = await load(params.username);
  if (!l) return { title: "Booking link", robots: { index: false } };
  const title = l.title;
  const description = l.about || `${minutesWords(l.minutes)} ${kindWords(l.kind).toLowerCase()} with ${l.displayName} on #NotesApp. Pick a time that suits you.`;
  const canonical = `${SITE_URL}${BOOK_PATH}/${l.username}`;
  const url = `${originHere()}${BOOK_PATH}/${l.username}`;
  const card = `${url}/card.png${l.version ? `?v=${l.version}` : ""}`;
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
      <section className="bg-gradient-to-br from-[#2A000D] via-crimson to-crimson-bright text-paper">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-10 sm:flex-row sm:items-center">
          <Avatar src={l.avatar} alt={l.displayName} size={96} className="ring-4 ring-[#E2B659]" />
          <div className="min-w-0">
            <p className="font-body text-lg italic text-[#E2B659]">Book a {l.minutes}-minute {l.kind === "video" ? "video" : "voice"} call</p>
            <h1 className="mt-1 font-ui text-3xl font-extrabold leading-tight sm:text-4xl">{l.title}</h1>
            <p className="mt-2 font-ui text-sm text-paper/85">with <b className="text-paper">{l.displayName}</b> <span className="font-mono">@{l.username}</span>{l.headline ? ` · ${l.headline}` : ""}</p>
            {l.about && <p className="mt-3 max-w-xl text-sm leading-relaxed text-paper/90">{l.about}</p>}
          </div>
        </div>
      </section>
      <section className="mx-auto w-full min-w-0 max-w-3xl px-4 py-8 sm:px-6">
        <BookCallClient link={l} host={MAIN_HOST} />
      </section>
    </div>
  );
}
