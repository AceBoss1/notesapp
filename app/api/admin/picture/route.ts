import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { isSuper } from "@/lib/admin-access";
import { PictureError, approvePicture, endPicture, getPictureConfig, pictureLog, pictureRows, savePictureSwitches } from "@/lib/picture-size-server";
import type { PictureConfig } from "@/lib/picture-size";
import { getElectionCoverage } from "@/lib/election-coverage-server";
import { getRoomSettings } from "@/lib/rooms-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// Admin → Picture size (lib/picture-size.ts), super admins only. GET → { config, rows, log, usual, election }. POST { action: "switches", on?,
// election?, usd?, recorder?, saver? }, { action: "approve", who, sizes, from, until, hours } (again: the same account, its hours start from nothing),
// { action: "off", uid } (switched off, stays on the list) or { action: "remove", uid }. Every change is logged.
async function superCaller(req: NextRequest) {
  const a = await verifyAdminAccess(bearer(req));
  if (!isSuper(a.access)) throw new AccessError("Your role doesn't include this area");
  return { uid: a.uid, email: a.email, super: true };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof PictureError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
async function view(db: FirebaseFirestore.Firestore, c: PictureConfig) {
  const [rows, log] = await Promise.all([pictureRows(db, c), pictureLog(db)]);
  return { config: { on: c.on, election: c.election, usd: c.usd, recorder: c.recorder, saver: c.saver }, rows, log };
}

export async function GET(req: NextRequest) {
  try {
    await superCaller(req);
    const db = getAdminDb();
    const [config, rooms, election] = await Promise.all([getPictureConfig(db, 0), getRoomSettings(db), getElectionCoverage(db)]);
    return NextResponse.json({ ...(await view(db, config)), usual: { height: rooms.videoHeight, kbps: rooms.videoKbps }, election: { on: election.on, dates: election.dates } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return fail(err, "Couldn't load the approvals"); }
}
export async function POST(req: NextRequest) {
  try {
    const me = await superCaller(req);
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    const config = body.action === "switches" ? await savePictureSwitches(db, me, body) : body.action === "approve" ? await approvePicture(db, me, body)
      : body.action === "off" || body.action === "remove" ? await endPicture(db, me, body.uid, body.action === "remove") : null;
    if (!config) return NextResponse.json({ error: "Which change?" }, { status: 400 });
    return NextResponse.json(await view(db, config));
  } catch (err) { return fail(err, "Couldn't save the change"); }
}
