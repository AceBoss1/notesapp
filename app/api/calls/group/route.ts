import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { authed, fail } from "@/lib/moments-api";
import { MessageError } from "@/lib/messages-server";
import { iceServers } from "@/lib/calls-server";
import { beatGroupCall, groupRelayStep, joinGroupCall, leaveGroupCall, startGroupCall } from "@/lib/group-calls-server";
import { CALLS_LIVE } from "@/lib/moments-rules";

export const dynamic = "force-dynamic";

// Group calls in a group chat (lib/group-calls.ts):
// POST { action: "start", cid, kind } → { id, mode, iceServers }   (joins the group's live call if there is one)
// POST { action: "join", id } → { others, mode, iceServers } · { action: "beat", id } → { live } · { action: "leave", id } → { ended }
// POST { action: "relay", id, op, … } → calls on the relay only: the browser's steps with Cloudflare, checked and passed on by the server
//      (lib/group-calls-server.ts groupRelayStep; the Cloudflare token never leaves the server)
export async function POST(req: NextRequest) {
  try {
    if (!CALLS_LIVE) throw new MessageError(404, "Not found.");
    const body = await req.json().catch(() => ({}));
    const me = await authed(req, "messages", body.action === "start");
    const db = getAdminDb();
    if (body.action === "start") {
      const limited = await rateLimit(req, "group-call-start", me.uid, 20, 3600);
      if (limited) return limited;
      const r = await startGroupCall(db, me.uid, body.cid, body.kind);
      return NextResponse.json({ ...r, iceServers: await iceServers() });
    }
    if (body.action === "join") return NextResponse.json({ ...(await joinGroupCall(db, me.uid, body.id)), iceServers: await iceServers() });
    if (body.action === "beat") return NextResponse.json(await beatGroupCall(db, me.uid, body.id));
    if (body.action === "leave") return NextResponse.json(await leaveGroupCall(db, me.uid, body.id));
    if (body.action === "relay") {
      const limited = await rateLimit(req, "group-call-relay", me.uid, 240, 600);
      if (limited) return limited;
      return NextResponse.json(await groupRelayStep(db, me.uid, body.id, body));
    }
    throw new MessageError(400, "Unknown action.");
  } catch (err) {
    return fail(err, "Couldn't connect the group call");
  }
}
