import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { hasAnyDept, hasDept, isSuper } from "@/lib/admin-access";
import {
  ValentineError, adminMembers, adminValentine, announceWinners, cancelPrize, decideRequest, giveCredit, givePlan, markGiven, nameOne, nameWinners, recount, saveValentineSettings, setOut,
} from "@/lib/valentine-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const REVIEW = ["marketing", "growth", "moderation"] as const;
const SHOW_KEYS = ["show"];
const fail = (err: unknown, fallback: string) => {
  if (err instanceof ValentineError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const refuse = (what: string) => new ValentineError(403, `Your role doesn't include ${what}.`);

// Admin → Growth → Valentine challenge (lib/valentine-server.ts). Who may do what:
//   read everything; answer "This story is about me"; take a creator out or back; recount; the show (singer, contenders, live, champion);
//   mark a kit or Hail-Na message as given              Marketing, Sales & partnerships, Trust & safety (and super admins)
//   give ads credit and plans, cancel a prize            Finance
//   the switches, dates, numbers and judges; name and announce the winners      super admins
export async function GET(req: NextRequest) {
  try {
    const a = await verifyAdminAccess(bearer(req));
    if (!hasAnyDept(a.access, [...REVIEW, "finance"])) throw refuse("the Valentine challenge");
    const db = getAdminDb();
    const who = req.nextUrl.searchParams.get("members");
    if (who) return NextResponse.json({ members: await adminMembers(db, who) }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ...(await adminValentine(db)), can: { review: hasAnyDept(a.access, REVIEW), money: hasDept(a.access, "finance"), settings: isSuper(a.access) } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the Valentine challenge");
  }
}
export async function POST(req: NextRequest) {
  try {
    const a = await verifyAdminAccess(bearer(req));
    const db = getAdminDb();
    const body = await req.json().catch(() => ({}));
    const review = () => { if (!hasAnyDept(a.access, REVIEW)) throw refuse("reviewing the challenge"); };
    const money = () => { if (!hasDept(a.access, "finance")) throw refuse("giving prizes (Finance)"); };
    const top = () => { if (!isSuper(a.access)) throw refuse("this (super admins)"); };
    switch (body.action) {
      case "settings": {
        const keys = Object.keys(body.settings ?? {});
        if (keys.length && keys.every((k) => SHOW_KEYS.includes(k))) review(); else top();
        return NextResponse.json({ settings: await saveValentineSettings(db, a.uid, body.settings) });
      }
      case "request": review(); return NextResponse.json({ request: await decideRequest(db, a.uid, body.id, body.decision, body.note) });
      case "out": review(); await setOut(db, a.uid, body.uid, body.out, body.why); return NextResponse.json({ ok: true });
      case "recount": review(); return NextResponse.json({ entrant: await recount(db, String(body.uid ?? "-")) });
      case "winners": top(); return NextResponse.json({ prizes: await nameWinners(db, a.uid) });
      case "name": top(); return NextResponse.json({ prize: await nameOne(db, a.uid, body.prize, body.uid) });
      case "announce": top(); return NextResponse.json({ announced: await announceWinners(db, a.uid) });
      case "credit": money(); return NextResponse.json({ prize: await giveCredit(db, a.uid, body.id) });
      case "plan": money(); return NextResponse.json({ prize: await givePlan(db, a.uid, body.id) });
      case "given": if (body.what === "plan") money(); else review(); return NextResponse.json({ prize: await markGiven(db, a.uid, body.id, body.what, body.note) });
      case "cancel": money(); await cancelPrize(db, a.uid, body.id, body.note); return NextResponse.json({ ok: true });
      default: return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
