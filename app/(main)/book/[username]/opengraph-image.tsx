import { getAdminDb } from "@/lib/firebase-admin";
import { publicLink } from "@/lib/book-call-server";
import { BOOK_CARD_SIZE, bookCard } from "@/lib/book-card";
import { BOOK_PATH } from "@/lib/book-call";
import { MAIN_HOST } from "@/lib/host";

// The link's share card (lib/book-card.tsx): what LinkedIn, WhatsApp, X and Facebook show when the link is pasted. A link that's off or
// a member who doesn't exist is a 404, so nothing about them shows. twitter-image.tsx beside it draws the same card.
export const runtime = "nodejs";
export const revalidate = 300;
export const size = BOOK_CARD_SIZE;
export const contentType = "image/png";
export const alt = "Book a call on #NotesApp";

export default async function Image({ params }: { params: { username: string } }) {
  const l = await Promise.race([publicLink(getAdminDb(), params.username).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
  if (!l) return new Response("Not found", { status: 404 });
  return bookCard({ title: l.title, minutes: l.minutes, kind: l.kind, name: l.displayName, headline: l.headline, avatar: /default-avatar/.test(l.avatar) ? "" : l.avatar, address: `${MAIN_HOST.replace(/^www\./, "")}${BOOK_PATH}/${l.username}` });
}
