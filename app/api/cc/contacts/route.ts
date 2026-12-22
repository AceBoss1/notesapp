import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/host";
import { MESSAGES_PER_MINUTE } from "@/lib/messages-rules";
import { authed, fail } from "@/lib/moments-api";
import { MessageError } from "@/lib/messages-server";
import { cardSource } from "@/lib/card-contacts";
import { cardStatsFor, exchangeContacts, forgetPerson, haveMet, noteOn, peopleMet } from "@/lib/card-contacts-server";

export const dynamic = "force-dynamic";

// The digital card's People I've met (lib/card-contacts.ts).
// GET → { people, stats }: your list, newest first, each with their card as it is now, and your card's counts for the last 30 days.
// GET ?met=<username> → { met }: whether that card's owner is already on your list (the card page's Exchange contacts button).
export async function GET(req: NextRequest) {
  try {
    const me = await authed(req, "messages");
    const db = getAdminDb();
    const met = req.nextUrl.searchParams.get("met");
    if (met !== null) return NextResponse.json({ met: await haveMet(db, me.uid, met) });
    const [people, stats] = await Promise.all([peopleMet(db, me.uid, SITE_URL), cardStatsFor(db, me.uid)]);
    return NextResponse.json({ people, stats }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the people you've met");
  }
}

// POST { action: "exchange", username, s } → sends that card's owner your contact card and puts you on each other's lists.
// POST { action: "forget", uid } → takes them off your list. POST { action: "note", uid, note } → your note about them.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (body.action === "exchange") {
      const me = await authed(req, "messages", true);
      const limited = (await rateLimit(req, "dm", me.uid, MESSAGES_PER_MINUTE, 60)) || (await rateLimit(req, "cc-exchange", me.uid, 30, 3600));
      if (limited) return limited;
      return NextResponse.json(await exchangeContacts(db, me.uid, body.username, cardSource(body.s)));
    }
    const me = await authed(req, "messages");
    if (body.action === "forget") { await forgetPerson(db, me.uid, body.uid); return NextResponse.json({ ok: true }); }
    if (body.action === "note") return NextResponse.json({ note: await noteOn(db, me.uid, body.uid, body.note) });
    throw new MessageError(400, "Unknown action.");
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
