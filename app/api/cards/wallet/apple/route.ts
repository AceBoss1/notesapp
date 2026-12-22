import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/host";
import { appleWalletConfig, buildPkpass, cardForUsername } from "@/lib/wallet-pass-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// GET ?u=<username> → the contact card as an Apple Wallet pass (.pkpass), for the card's owner only (to start). 503 until the
// Apple Wallet settings are set (lib/config.ts: APPLE_WALLET_*).
export async function GET(req: NextRequest) {
  try {
    const cfg = appleWalletConfig();
    if (!cfg) return NextResponse.json({ error: "Apple Wallet passes aren't set up yet." }, { status: 503 });
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "wallet-apple", me.uid, 20, 3600);
    if (limited) return limited;
    const card = await cardForUsername(getAdminDb(), req.nextUrl.searchParams.get("u") ?? "", SITE_URL);
    if (!card) return NextResponse.json({ error: "That card isn't available." }, { status: 404 });
    if (card.uid !== me.uid) return NextResponse.json({ error: "Only the card's owner can add it to Wallet." }, { status: 403 });
    const pass = await buildPkpass(card, cfg, SITE_URL);
    return new NextResponse(new Uint8Array(pass), {
      headers: { "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": `attachment; filename="${card.username}.pkpass"`, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't make the Apple Wallet pass");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
