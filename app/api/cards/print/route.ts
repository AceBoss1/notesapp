import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyAdminRequest, verifySignedInRequest } from "@/lib/firebase-admin";
import { contactCardFor } from "@/lib/contact-card-server";
import { mainSiteUrl } from "@/lib/host";
import { printableCard } from "@/lib/card-pdf-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// GET ?username=&layout=card|sheet → the printable contact card as a PDF (lib/card-pdf.ts): "card" is one 85 × 55 mm card, front and
// back; "sheet" is an A4 sheet of 10 with crop marks. Only for the card's owner, signed in, and for staff who fulfil NFC card orders
// (Admin → Merch: finance or support), who print the card a member ordered. The QR code leads to the main site on the visitor's domain.
export async function GET(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  let me: { uid: string };
  try { me = await verifySignedInRequest(token); } catch { return NextResponse.json({ error: "Sign in first." }, { status: 401 }); }
  const username = (req.nextUrl.searchParams.get("username") ?? "").toLowerCase().replace(/^@/, "").slice(0, 41);
  const layout = req.nextUrl.searchParams.get("layout") === "sheet" ? "sheet" : "card";
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(username)) return NextResponse.json({ error: "No such card." }, { status: 404 });
  const db = getAdminDb();
  const uid = String((await db.doc(`usernames/${username}`).get()).data()?.uid ?? "");
  const card = uid ? await contactCardFor(db, uid, mainSiteUrl(req.headers.get("host"))).catch(() => null) : null;
  if (!card) return NextResponse.json({ error: "No such card." }, { status: 404 });
  if (card.uid !== me.uid) {
    const staff = await verifyAdminRequest(token, ["finance", "support"]).then(() => true, () => false);
    if (!staff) return NextResponse.json({ error: "Only the card's owner can print it." }, { status: 403 });
  }
  const pdf = await printableCard(card, mainSiteUrl(req.headers.get("host")), layout);
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${card.username}-${layout === "sheet" ? "a4-sheet" : "card"}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
