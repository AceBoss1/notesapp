import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { SITE_URL } from "@/lib/host";
import { cardForUsername, squarePng } from "@/lib/wallet-pass-server";

export const dynamic = "force-dynamic";

// GET ?u=<username>&size= → the photo on that member's contact card as a square PNG, for Google Wallet (it fetches pictures by address
// and doesn't read WebP, which uploads are). Only for a card that can be shown (as the digital card, /cc/<username>), so nothing more
// than the public profile's picture. 404 when there's none.
const SIZES = [90, 180, 360];
export async function GET(req: NextRequest) {
  const size = SIZES.includes(Number(req.nextUrl.searchParams.get("size"))) ? Number(req.nextUrl.searchParams.get("size")) : 360;
  const card = await cardForUsername(getAdminDb(), req.nextUrl.searchParams.get("u") ?? "", SITE_URL).catch(() => null);
  const png = card?.avatar ? await squarePng(card.avatar, size) : null;
  if (!png) return NextResponse.json({ error: "No picture." }, { status: 404 });
  return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600, s-maxage=86400" } });
}
