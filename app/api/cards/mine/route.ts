import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { contactCardFor } from "@/lib/contact-card-server";
import { SITE_URL } from "@/lib/host";

export const dynamic = "force-dynamic";

// GET → { card } : the signed-in member's own contact card (lib/contact-card.ts), or null when it can't be shown yet (no username,
// suspended, a child's profile). The NFC card's item page uses it to show the buyer the card they're ordering, and why not when it can't.
export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    const card = await contactCardFor(getAdminDb(), me.uid, SITE_URL).catch(() => null);
    return NextResponse.json({ card }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
}
