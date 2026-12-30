import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { isKidUid } from "@/lib/kids";
import { fail as failOther } from "@/lib/moments-api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { addGuest, centreView, forgetCentre, saveCentre, saveSpeed, takeTurn, volunteer, volunteerLink, volunteerView } from "@/lib/viewing-centres-server";

export const dynamic = "force-dynamic";
const noStore = { headers: { "Cache-Control": "no-store" } };
const fail = (err: unknown, what: string) => (err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, what));
const token = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// Viewing centres (lib/viewing-centres-server.ts). GET → whether sign-up is open and, signed in, my centre · ?volunteer=<code> → the volunteer's page.
// POST { action, … } → the centre: save { …the form } · speed { mbps } · link · forget
//                      its volunteer: volunteer { code } · guest { code, name, how, agree, version } · turn { code, kind, about, guests, signs }
export async function GET(req: NextRequest) {
  try {
    const limited = await rateLimit(req, "viewing-view", clientIp(req), 400, 600);
    if (limited) return limited;
    const t = token(req), uid = t ? (await verifySignedInRequest(t)).uid : null, code = req.nextUrl.searchParams.get("volunteer");
    return NextResponse.json(code ? await volunteerView(getAdminDb(), uid, code) : await centreView(getAdminDb(), uid), noStore);
  } catch (err) {
    return fail(err, "Couldn't open this page");
  }
}

const PACE: Record<string, [number, number]> = { save: [20, 3600], link: [10, 3600], volunteer: [12, 600], guest: [60, 3600], turn: [40, 3600], forget: [5, 3600] };
export async function POST(req: NextRequest) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>, action = String(b.action ?? "");
    const me = await verifySignedInRequest(token(req)), uid = me.uid;
    if (isKidUid(uid)) throw new CommunityError(403, "A child profile can't do that.");
    if (!me.emailVerified && action !== "forget") throw new CommunityError(403, "Verify your email first: open the link we sent to your inbox (check spam), or tap Resend link in the yellow bar at the top of the page.");
    const [most, secs] = PACE[action] ?? [60, 600];
    const limited = await rateLimit(req, `viewing-${action in PACE ? action : "step"}`, uid, most, secs);
    if (limited) return limited;
    const db = getAdminDb();
    switch (action) {
      case "save": return NextResponse.json(await saveCentre(db, uid, b));
      case "speed": return NextResponse.json(await saveSpeed(db, uid, b.mbps));
      case "link": return NextResponse.json(await volunteerLink(db, uid));
      case "forget": return NextResponse.json(await forgetCentre(db, uid));
      case "volunteer": return NextResponse.json(await volunteer(db, uid, b.code));
      case "guest": return NextResponse.json(await addGuest(db, uid, b));
      case "turn": return NextResponse.json(await takeTurn(db, uid, b));
      default: throw new CommunityError(400, "Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
