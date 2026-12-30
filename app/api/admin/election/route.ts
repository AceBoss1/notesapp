import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { isSuper } from "@/lib/admin-access";
import { ElectionError, addElectionEntry, electionLog, getElectionCoverage, removeElectionEntry, saveElection } from "@/lib/election-coverage-server";
import { getRoomSettings } from "@/lib/rooms-server";
import { getRecordingSettings } from "@/lib/live-recording-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// Admin → Election coverage (lib/election-coverage.ts), super admins only. GET → { coverage, log, usual, recordingHours }. POST { action: "save", on?, dates? },
// { action: "add", what } (a @username, or a live's or a group's link) or { action: "remove", kind, id }. Every change is logged.
async function superCaller(req: NextRequest) {
  const a = await verifyAdminAccess(bearer(req));
  if (!isSuper(a.access)) throw new AccessError("Your role doesn't include this area");
  return { uid: a.uid, email: a.email, super: true };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof ElectionError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

export async function GET(req: NextRequest) {
  try {
    await superCaller(req);
    const db = getAdminDb();
    const [coverage, log, rooms, rec] = await Promise.all([getElectionCoverage(db, 0), electionLog(db), getRoomSettings(db), getRecordingSettings(db)]);
    return NextResponse.json({
      coverage, log, recordingHours: rec.maxHours,
      usual: { videoBudgetMinutes: rooms.videoBudgetMinutes, relayListeners: rooms.relayListeners, hostAwayMinutes: rooms.hostAwayMinutes },
    });
  } catch (err) {
    return fail(err, "Couldn't load election coverage");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await superCaller(req);
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    const coverage = body.action === "add" ? await addElectionEntry(db, me, body.what)
      : body.action === "remove" ? await removeElectionEntry(db, me, body.kind, body.id)
      : body.action === "save" ? await saveElection(db, me, body) : null;
    if (!coverage) return NextResponse.json({ error: "Which change?" }, { status: 400 });
    return NextResponse.json({ coverage, log: await electionLog(db) });
  } catch (err) {
    return fail(err, "Couldn't save election coverage");
  }
}
