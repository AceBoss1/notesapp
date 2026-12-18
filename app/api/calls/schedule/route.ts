import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { authed, fail } from "@/lib/moments-api";
import { MessageError } from "@/lib/messages-server";
import { answerCall, cancelCall, scheduleCall } from "@/lib/scheduled-calls-server";
import { CALLS_LIVE } from "@/lib/moments-rules";

export const dynamic = "force-dynamic";

// Scheduled calls in Messages (lib/scheduled-calls.ts).
// POST { action: "create", toUid | conversationId, kind, startsAt, minutes, topic?, replyToId? } → { id, conversationId, messageId }
//      { action: "rsvp", id, answer: "yes" | "no" } → { rsvp } · { action: "cancel", id } → { ok }
export async function POST(req: NextRequest) {
  try {
    if (!CALLS_LIVE) throw new MessageError(404, "Not found.");
    const body = await req.json().catch(() => ({}));
    // Scheduling sends a message, so it needs a verified email like any message; answering and cancelling don't.
    const me = await authed(req, "messages", body.action === "create");
    const db = getAdminDb();
    if (body.action === "create") {
      const limited = await rateLimit(req, "call-schedule", me.uid, 30, 3600);
      if (limited) return limited;
      return NextResponse.json(await scheduleCall(db, me.uid, body));
    }
    const limited = await rateLimit(req, "call-schedule-answer", me.uid, 120, 3600);
    if (limited) return limited;
    if (body.action === "rsvp") return NextResponse.json(await answerCall(db, me.uid, body.id, body.answer));
    if (body.action === "cancel") return NextResponse.json(await cancelCall(db, me.uid, body.id));
    throw new MessageError(400, "Unknown action.");
  } catch (err) {
    return fail(err, "Couldn't schedule the call");
  }
}
