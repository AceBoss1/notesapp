import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { authed, fail } from "@/lib/moments-api";
import { MessageError } from "@/lib/messages-server";
import { CALLS_LIVE } from "@/lib/moments-rules";
import { bookCall, myLink, openSlots, saveLink } from "@/lib/book-call-server";

export const dynamic = "force-dynamic";

// "Book a call with me" links (lib/book-call.ts).
// GET ?username=&date=YYYY-MM-DD → { slots } (public: the open start times that day, UTC ISO)
// GET ?mine=1 (signed in) → my link, for the settings page
// POST { action: "save", enabled, title, about, minutes, kind, availability, noticeHours, aheadDays } → my link
// POST { action: "book", username, startsAt, note? } → { id, conversationId, messageId, startsAt }
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    if (req.nextUrl.searchParams.get("mine") === "1") {
      const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
      return NextResponse.json(await myLink(db, me.uid), { headers: { "Cache-Control": "no-store" } });
    }
    const limited = await rateLimit(req, "book-slots", clientIp(req), 90, 60);
    if (limited) return limited;
    const r = await openSlots(db, req.nextUrl.searchParams.get("username") || "", req.nextUrl.searchParams.get("date") || "");
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the times");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (body.action === "save") {
      const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
      const limited = await rateLimit(req, "book-link-save", me.uid, 40, 3600);
      if (limited) return limited;
      return NextResponse.json(await saveLink(db, me.uid, body));
    }
    if (body.action === "book") {
      if (!CALLS_LIVE) throw new MessageError(404, "Calls aren't open yet.");
      // Booking sends a message, so it needs what a message needs: signed in, a verified email (Google and LinkedIn give one).
      const me = await authed(req, "messages", true);
      const limited = await rateLimit(req, "book-call", me.uid, 10, 3600);
      if (limited) return limited;
      return NextResponse.json(await bookCall(db, me.uid, body));
    }
    throw new MessageError(400, "Unknown action.");
  } catch (err) {
    return fail(err, "Couldn't book the call");
  }
}
