import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { setting } from "@/lib/config";
import { backfillPaystackCodes } from "@/lib/paystack-backfill";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

// Admin → Payments → Paystack codes (lib/paystack-backfill.ts), finance only.
// GET → the preview: what would be written, and what needs a person to look at it. Nothing is changed.
// POST { apply: true } → the same, written. Who ran it and the counts are kept in adminRuns/paystack-codes-{time}.
async function who(req: NextRequest) {
  return verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["finance"]);
}

async function run(req: NextRequest, write: boolean) {
  let uid: string;
  try { uid = await who(req); } catch { return NextResponse.json({ error: "Finance only." }, { status: 403 }); }
  const limited = await rateLimit(req, "paystack-codes", uid, 10, 3600);
  if (limited) return limited;
  const key = setting("PAYSTACK_SECRET_KEY");
  if (!key) return NextResponse.json({ error: "PAYSTACK_SECRET_KEY is not set on the server." }, { status: 500 });
  try {
    const db = getAdminDb();
    const report = await backfillPaystackCodes(db, key, { write });
    if (write) {
      const at = new Date().toISOString();
      await db.doc(`adminRuns/paystack-codes-${at.replace(/[:.]/g, "-")}`).set({
        kind: "paystack-codes", by: uid, at, written: report.written, matched: report.matched.length,
        skipped: report.skipped, none: report.none, ambiguous: report.ambiguous,
      }).catch((e) => console.error("[paystack-codes] couldn't record the run", e));
    }
    return NextResponse.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const f = friendlyMessage(err, "Couldn't read Paystack's subscriptions");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

export const GET = (req: NextRequest) => run(req, false);
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { apply?: unknown };
  if (b.apply !== true) return NextResponse.json({ error: "Send { apply: true } to write the codes." }, { status: 400 });
  return run(req, true);
}
