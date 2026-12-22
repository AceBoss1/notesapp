import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { cardSource } from "@/lib/card-contacts";
import { countCardEvent, uidForUsername } from "@/lib/card-contacts-server";

export const dynamic = "force-dynamic";

// POST { username, event: "open" | "save", s } → counts one open (by source: ?s=qr from the QR code, ?s=nfc from an NFC tag, else a link)
// or one Save contact on a digital card (lib/card-contacts.ts), for its owner's scan counts. Once a day per visitor (their uid when
// signed in, else the address the request came from, held by the rate limiter for the day and never stored), the owner's own visits and
// known bots not counted. Exchanges are counted where they happen (/api/cc/contacts). Never breaks the page: always 200.
export async function POST(req: NextRequest) {
  try {
    if (/bot|crawl|spider|preview|facebookexternalhit|slurp|headless/i.test(req.headers.get("user-agent") || "")) return NextResponse.json({ counted: false });
    const body = await req.json().catch(() => ({}));
    const event = body.event;
    if (event !== "open" && event !== "save") return NextResponse.json({ counted: false });
    if (await rateLimit(req, "cc-ip", clientIp(req), 120, 600)) return NextResponse.json({ counted: false });
    const viewer = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || undefined).catch(() => null);
    const db = getAdminDb();
    const owner = await uidForUsername(db, body.username);
    if (!owner) return NextResponse.json({ counted: false });
    const counted = await countCardEvent(db, owner, event, cardSource(body.s), {
      viewerUid: viewer?.uid, visitor: viewer?.uid ?? clientIp(req),
      once: async (key) => !(await rateLimit(req, "cc-day", key, 1, 86_400)),
    });
    return NextResponse.json({ counted });
  } catch (err) {
    console.error("card count failed:", err);
    return NextResponse.json({ counted: false });
  }
}
