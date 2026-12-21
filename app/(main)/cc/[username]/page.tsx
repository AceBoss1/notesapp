import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminDb } from "@/lib/firebase-admin";
import { contactCardFor } from "@/lib/contact-card-server";
import { CC_PATH, roleLine } from "@/lib/contact-card";
import { SITE_URL } from "@/lib/host";
import DigitalCard from "@/components/messages/DigitalCard";

// The digital card (owner, 21 Dec 2026: "instead of the qrcode opening notesapp profile, can it actually open a digital card
// [naapp.tech/cc/username] with true links stated there and information on the card"). Public, like the profile it comes from: the same
// card as in a chat (lib/contact-card.ts), then every link written out in full, Save contact (a vCard) and the profile. A card that
// can't be shown (no such member, suspended, a child's profile) is a 404, so nothing about them shows.
export const dynamic = "force-dynamic";

async function load(raw: string) {
  const username = decodeURIComponent(raw || "").toLowerCase().replace(/^@/, "").slice(0, 40);
  if (!/^[a-z0-9._-]{2,40}$/.test(username)) return null;
  const db = getAdminDb();
  const uid = String((await db.doc(`usernames/${username}`).get()).data()?.uid ?? "");
  return uid ? contactCardFor(db, uid, SITE_URL).catch(() => null) : null;
}

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const c = await load(params.username);
  if (!c) return { title: "Contact card", robots: { index: false } };
  const role = roleLine(c);
  return {
    title: `${c.name} · Contact card`,
    description: role ? `${c.name}, ${role}. Contact links and details on #NotesApp.` : `${c.name}'s contact links and details on #NotesApp.`,
    alternates: { canonical: `${SITE_URL}${CC_PATH}/${c.username}` },
    openGraph: { title: `${c.name} · Contact card`, description: role || "#NotesApp contact card", url: `${SITE_URL}${CC_PATH}/${c.username}`, type: "profile", ...(c.avatar ? { images: [c.avatar] } : {}) },
  };
}

export default async function ContactCardPage({ params }: { params: { username: string } }) {
  const card = await load(params.username);
  if (!card) notFound();
  return <DigitalCard card={card} />;
}
