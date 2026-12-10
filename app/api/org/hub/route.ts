import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { HubError } from "@/lib/org-hub";
import {
  hubView, saveProfile, saveDoc, deleteDoc, ackDoc, clockIn, clockOutNow, saveReview, shareReview, ackReview, deleteReview, saveCompliance, doneCompliance, deleteCompliance,
} from "@/lib/org-hub-server";

// The Team hub for organisations (lib/org-hub.ts). GET ?org=<uid> (default: my own organisation account) → the hub as I may see it.
// POST { org, action, … } → one change; the server checks the caller's role in that organisation on every call.
export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
const fail = (err: unknown, fallback: string) => {
  if (err instanceof HubError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null);

export async function GET(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const org = id(req.nextUrl.searchParams.get("org")) ?? me.uid;
    return NextResponse.json(await hubView(getAdminDb(), org, me.uid));
  } catch (err) {
    return fail(err, "Couldn't load the Team hub");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(bearer(req)).catch(() => null);
    if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "org-hub", me.uid, 120, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb(), org = id(b.org) ?? me.uid, u = me.uid;
    switch (b.action) {
      case "profile": { const m = id(b.memberUid); if (!m) throw new HubError("Pick a person."); return NextResponse.json({ profile: await saveProfile(db, org, u, m, b) }); }
      case "doc": return NextResponse.json({ doc: await saveDoc(db, org, u, id(b.id), b) });
      case "docDelete": { const d = id(b.id); if (!d) throw new HubError("Pick a document."); await deleteDoc(db, org, u, d); return NextResponse.json({ ok: true }); }
      case "docAck": { const d = id(b.id); if (!d) throw new HubError("Pick a document."); return NextResponse.json({ version: await ackDoc(db, org, u, d) }); }
      case "clockIn": return NextResponse.json({ row: await clockIn(db, org, u) });
      case "clockOut": return NextResponse.json({ row: await clockOutNow(db, org, u, b.note) });
      case "review": { const m = id(b.memberUid); if (!m) throw new HubError("Pick a person."); return NextResponse.json({ review: await saveReview(db, org, u, id(b.id), m, b) }); }
      case "reviewShare": { const r = id(b.id); if (!r) throw new HubError("Pick a review."); await shareReview(db, org, u, r); return NextResponse.json({ ok: true }); }
      case "reviewAck": { const r = id(b.id); if (!r) throw new HubError("Pick a review."); await ackReview(db, org, u, r, b.reply); return NextResponse.json({ ok: true }); }
      case "reviewDelete": { const r = id(b.id); if (!r) throw new HubError("Pick a review."); await deleteReview(db, org, u, r); return NextResponse.json({ ok: true }); }
      case "compliance": return NextResponse.json({ item: await saveCompliance(db, org, u, id(b.id), b) });
      case "complianceDone": { const c = id(b.id); if (!c) throw new HubError("Pick an item."); return NextResponse.json({ next: await doneCompliance(db, org, u, c) }); }
      case "complianceDelete": { const c = id(b.id); if (!c) throw new HubError("Pick an item."); await deleteCompliance(db, org, u, c); return NextResponse.json({ ok: true }); }
      default: throw new HubError("Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
