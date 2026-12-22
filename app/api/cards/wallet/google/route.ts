import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/host";
import { cardForUsername, googleSaveUrl, googleWalletConfig } from "@/lib/wallet-pass-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// GET ?u=<username> → { url }: a "Save to Google Wallet" link for the contact card, for the card's owner only (to start). 503 until the
// Google Wallet settings are set (lib/config.ts: GOOGLE_WALLET_*).
export async function GET(req: NextRequest) {
  try {
    const cfg = googleWalletConfig();
    if (!cfg) return NextResponse.json({ error: "Google Wallet passes aren't set up yet." }, { status: 503 });
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "wallet-google", me.uid, 20, 3600);
    if (limited) return limited;
    const card = await cardForUsername(getAdminDb(), req.nextUrl.searchParams.get("u") ?? "", SITE_URL);
    if (!card) return NextResponse.json({ error: "That card isn't available." }, { status: 404 });
    if (card.uid !== me.uid) return NextResponse.json({ error: "Only the card's owner can add it to Wallet." }, { status: 403 });
    return NextResponse.json({ url: googleSaveUrl(card, cfg, SITE_URL) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't make the Google Wallet pass");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
