import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { setting } from "@/lib/config";
import { EndRefused, backfillPaystackCodes, endUnmatched } from "@/lib/paystack-backfill";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

// Admin → Payments → Paystack codes (lib/paystack-backfill.ts), finance only.
// GET → the preview: what would be written, and what needs a person to look at it. Nothing is changed.
// POST { apply: true } → the same, written. Who ran it and the counts are kept in adminRuns/paystack-codes-{time}.
// POST { end: "<collection>/<id>" } → one record the preview found no Paystack subscription for, marked cancelled (lib/paystack-backfill.ts
// endUnmatched), kept in adminRuns/paystack-end-{time}.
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
async function end(req: NextRequest, path: string) {
  let uid: string;
  try { uid = await who(req); } catch { return NextResponse.json({ error: "Finance only." }, { status: 403 }); }
  const limited = await rateLimit(req, "paystack-end", uid, 30, 3600);
  if (limited) return limited;
  const key = setting("PAYSTACK_SECRET_KEY");
  if (!key) return NextResponse.json({ error: "PAYSTACK_SECRET_KEY is not set on the server." }, { status: 500 });
  try {
    const db = getAdminDb();
    const r = await endUnmatched(db, key, path, { by: uid });
    const at = new Date().toISOString();
    await db.doc(`adminRuns/paystack-end-${at.replace(/[:.]/g, "-")}`).set({ kind: "paystack-end", by: uid, at, path: r.path })
      .catch((e) => console.error("[paystack-codes] couldn't record the end", e));
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    if (err instanceof EndRefused) return NextResponse.json({ error: err.message }, { status: 409 });
    const f = friendlyMessage(err, "Couldn't end that subscription");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { apply?: unknown; end?: unknown };
  if (typeof b.end === "string") return end(req, b.end);
  if (b.apply !== true) return NextResponse.json({ error: "Send { apply: true } to write the codes." }, { status: 400 });
  return run(req, true);
}
