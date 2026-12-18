import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { applyToJob, myApplications, withdrawApplication } from "@/lib/jobs-server";
import { respondToOffer } from "@/lib/job-offers-server";
import { jobsFail, signedIn } from "@/lib/jobs-api";
import { rateLimit } from "@/lib/rate-limit";
import { firstValue } from "@/lib/growth-server";
import { turnstileGate, withoutTurnstile } from "@/lib/turnstile-server";

export const dynamic = "force-dynamic";

// GET: my job applications. POST { jobId, coverNote, links?, phone?, city?, consent: true, turnstileToken? } applies; { withdraw: <applicationId> } withdraws;
// { offer: <applicationId>, accept: true, name } accepts an offer (name typed in full), { offer, accept: false, reason? } declines it.
export async function GET(req: NextRequest) {
  try {
    const me = await signedIn(req, false);
    return NextResponse.json({ applications: await myApplications(getAdminDb(), me.uid) });
  } catch (err) {
    return jobsFail(err, "Couldn't load your applications");
  }
}
export async function POST(req: NextRequest) {
  try {
    const me = await signedIn(req);
    const b = await req.json().catch(() => ({}));
    if (b.offer) return NextResponse.json(await respondToOffer(getAdminDb(), me.uid, b.offer, b));
    if (b.withdraw) { await withdrawApplication(getAdminDb(), me.uid, b.withdraw); return NextResponse.json({ ok: true }); }
    const limited = await rateLimit(req, "jobs-apply", me.uid, 20, 86400);
    if (limited) return limited;
    const bot = await turnstileGate(req, b); // the "are you a person" check on applying, when it's on (lib/turnstile-server.ts)
    if (bot) return bot;
    const r = await applyToJob(getAdminDb(), me, b.jobId, withoutTurnstile(b));
    await firstValue(getAdminDb(), me.uid, "job"); // growth: first value for job-seekers (lib/growth.ts)
    return NextResponse.json(r);
  } catch (err) {
    return jobsFail(err, "Couldn't send your application");
  }
}
