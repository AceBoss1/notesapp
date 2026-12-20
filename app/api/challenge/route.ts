import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { ChallengeError, dashboard, enrol, pickList, publicStatus, recountEntry, savePicks, startIdentity } from "@/lib/challenge-server";

export const dynamic = "force-dynamic";

// The #1MillionNairaNotesAppChallenge (lib/challenge-server.ts).
// GET                    → the public status: open or coming soon, this month's paid places, announced winners (cached 5 minutes)
// GET ?me=1   (signed in) → the member's private dashboard (numbers only)
// GET ?picks=<winId>      → the influencer's ranked pick list for that win
// POST { action: "enrol" } | { action: "recount" } | { action: "identity" } | { action: "picks", win, picks: [{ uid, kobo }] }
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
async function me(req: NextRequest) {
  const u = await verifySignedInRequest(bearer(req)).catch(() => null);
  if (!u) throw new ChallengeError(401, "Sign in first.");
  return u;
}
const fail = (e: unknown) => {
  if (e instanceof ChallengeError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("challenge", e);
  return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 500 });
};

export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    if (q.get("me") === "1") return NextResponse.json(await dashboard(db, (await me(req)).uid), { headers: { "Cache-Control": "no-store" } });
    if (q.get("picks")) return NextResponse.json({ picks: await pickList(db, (await me(req)).uid, String(q.get("picks"))) }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(await publicStatus(db), { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const u = await me(req);
    const limited = await rateLimit(req, "challenge", u.uid, 20, 600);
    if (limited) return limited;
    const db = getAdminDb();
    const body = await req.json().catch(() => ({}));
    if (body.action === "enrol") return NextResponse.json({ entry: await enrol(db, u) });
    if (body.action === "recount") {
      const e = (await db.doc(`challengeEntries/${u.uid}`).get()).data();
      if (!e) throw new ChallengeError(404, "Enrol first.");
      if (e.countedAt && Date.now() - Date.parse(e.countedAt) < 10 * 60_000) return NextResponse.json({ entry: e, note: "Counted in the last 10 minutes." });
      return NextResponse.json({ entry: await recountEntry(db, u.uid) });
    }
    if (body.action === "identity") return NextResponse.json(await startIdentity(db, u.uid));
    if (body.action === "picks") return NextResponse.json(await savePicks(db, u.uid, body.win, body.picks));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
