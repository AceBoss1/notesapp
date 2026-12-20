import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { hasAnyDept, hasDept, isSuper } from "@/lib/admin-access";
import { ChallengeError, adminView, adminViewers, announceWin, approveCash, cancelPrize, decideWin, grantPrize, recountEntry, saveChallengeSettings, setEntryStatus } from "@/lib/challenge-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const REVIEW = ["marketing", "growth", "moderation"] as const;
const fail = (err: unknown, fallback: string) => {
  if (err instanceof ChallengeError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const refuse = (what: string) => new ChallengeError(403, `Your role doesn't include ${what}.`);

// Admin → Growth → Challenge (lib/challenge-server.ts). Who may do what:
//   read the page, the review queue and a win's viewers; clear, review or cancel a win; pause, disqualify or restore an influencer;
//   recount; announce a winner on /challenge                      Marketing, Sales & partnerships, Trust & safety (and super admins)
//   grant a credit or follower prize; approve cash into the payout ledger (Finance then releases it in Payments)      Finance
//   change the settings, including the switch that opens the challenge                                                super admins
export async function GET(req: NextRequest) {
  try {
    const a = await verifyAdminAccess(bearer(req));
    if (!hasAnyDept(a.access, [...REVIEW, "finance"])) throw refuse("the challenge");
    const db = getAdminDb();
    const win = req.nextUrl.searchParams.get("viewers");
    if (win) return NextResponse.json({ viewers: await adminViewers(db, win) }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ...(await adminView(db)), can: { review: hasAnyDept(a.access, REVIEW), money: hasDept(a.access, "finance"), settings: isSuper(a.access) } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the challenge");
  }
}
export async function POST(req: NextRequest) {
  try {
    const a = await verifyAdminAccess(bearer(req));
    const db = getAdminDb();
    const body = await req.json().catch(() => ({}));
    const review = () => { if (!hasAnyDept(a.access, REVIEW)) throw refuse("the review queue"); };
    const money = () => { if (!hasDept(a.access, "finance")) throw refuse("granting prizes (Finance)"); };
    switch (body.action) {
      case "settings":
        if (!isSuper(a.access)) throw refuse("the challenge settings (super admins)");
        return NextResponse.json({ settings: await saveChallengeSettings(db, a.uid, body.settings) });
      case "win": review(); return NextResponse.json({ win: await decideWin(db, a.uid, body.id, body.decision, body.note) });
      case "announce": review(); await announceWin(db, a.uid, body.id, body.on); return NextResponse.json({ ok: true });
      case "entry": review(); return NextResponse.json({ entry: await setEntryStatus(db, a.uid, body.who, body.status, body.note) });
      case "recount": review(); return NextResponse.json({ entry: await recountEntry(db, String(body.uid ?? "")) });
      case "grant": money(); return NextResponse.json({ prize: await grantPrize(db, a.uid, body.id) });
      case "cash": money(); return NextResponse.json({ prize: await approveCash(db, a.uid, body.id) });
      case "cancel": money(); await cancelPrize(db, a.uid, body.id, body.note); return NextResponse.json({ ok: true });
      default: return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
