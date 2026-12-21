import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { publicLink } from "@/lib/book-call-server";
import { bookCardPng } from "@/lib/book-card";
import { BOOK_PATH } from "@/lib/book-call";
import { sized } from "@/lib/media-image";
import { MAIN_HOST, familyHost, isMainHost } from "@/lib/host";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /book/<username>/card.png: the share card of a Book a call link (lib/book-card.tsx), named by the page as its og:image and
// twitter:image. Public, like the page; a link that's off or a member who doesn't exist is a 404, so nothing about them shows. Cached
// for 10 minutes at the edge (the page's address carries ?v= for when the link changes).
export async function GET(req: Request, { params }: { params: { username: string } }) {
  const l = await Promise.race([publicLink(getAdminDb(), decodeURIComponent(params.username)).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
  if (!l) return NextResponse.json({ error: "This booking link isn't open." }, { status: 404 });
  // The address printed on the card: the domain the card was asked for on (the page names it on the domain it was shared on).
  const host = (req.headers.get("host") || "").toLowerCase();
  const domain = (host && isMainHost(host) && !/^(localhost|127\.0\.0\.1)/.test(host) ? familyHost(host, "main") : MAIN_HOST).replace(/^www\./, "");
  const png = await bookCardPng({
    title: l.title, about: l.about, minutes: l.minutes, kind: l.kind, name: l.displayName, headline: l.headline,
    avatar: /default-avatar/.test(l.avatar) ? "" : sized(l.avatar, 260), address: `${domain}${BOOK_PATH}/${l.username}`,
  });
  return new NextResponse(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Content-Length": String(png.length), "Cache-Control": "public, max-age=600, s-maxage=600, stale-while-revalidate=86400" },
  });
}
