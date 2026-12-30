import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { checkIn, enrol, forget, joinTeam, lessonDone, observerView, pickPractice, saveEquipment, saveKit, startId, takeQuiz } from "@/lib/election-observers-server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { isKidUid } from "@/lib/kids";
import { fail as failOther } from "@/lib/moments-api";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const noStore = { headers: { "Cache-Control": "no-store" } };
const fail = (err: unknown, what: string) => (err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, what));
const token = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// The observers' portal, for the observer (lib/election-observers-server.ts). GET → whether enrolment is open and, signed in, my own steps.
// POST { action, … } → enrol { …the form } · equipment { phone, camera, sound, mbps, power, sim } · id · lesson { lesson } · quiz { answers } ·
// practice { at } · kit { devices, stops, emergency } · join · forget
export async function GET(req: NextRequest) {
  try {
    const limited = await rateLimit(req, "observers-view", clientIp(req), 240, 600);
    if (limited) return limited;
    const t = token(req);
    const uid = t ? (await verifySignedInRequest(t)).uid : null;
    return NextResponse.json(await observerView(getAdminDb(), uid), noStore);
  } catch (err) {
    return fail(err, "Couldn't open the observers' page");
  }
}

const PACE: Record<string, [number, number]> = { enrol: [20, 3600], id: [6, 3600], quiz: [12, 3600], join: [12, 600], forget: [5, 3600] };
export async function POST(req: NextRequest) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(b.action ?? "");
    const me = await verifySignedInRequest(token(req)), uid = me.uid;
    if (isKidUid(uid)) throw new CommunityError(403, "A child profile can't do that.");
    if (!me.emailVerified && action !== "forget") throw new CommunityError(403, "Verify your email first: open the link we sent to your inbox (check spam), or tap Resend link in the yellow bar at the top of the page.");
    const [most, secs] = PACE[action] ?? [60, 600];
    const limited = await rateLimit(req, `observers-${action in PACE ? action : "step"}`, uid, most, secs);
    if (limited) return limited;
    const db = getAdminDb();
    switch (action) {
      case "enrol": return NextResponse.json(await enrol(db, uid, b));
      case "equipment": return NextResponse.json(await saveEquipment(db, uid, b));
      case "id": return NextResponse.json(await startId(db, uid));
      case "lesson": return NextResponse.json(await lessonDone(db, uid, b.lesson));
      case "quiz": return NextResponse.json(await takeQuiz(db, uid, b.answers));
      case "practice": return NextResponse.json(await pickPractice(db, uid, b.at));
      case "kit": return NextResponse.json(await saveKit(db, uid, b));
      case "join": return NextResponse.json(await joinTeam(db, uid));
      case "check": return NextResponse.json(await checkIn(db, uid, b.kind));
      case "forget": return NextResponse.json(await forget(db, uid));
      default: throw new CommunityError(400, "Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
