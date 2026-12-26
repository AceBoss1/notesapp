import { NextRequest, NextResponse } from "next/server";
import { saveOffer, sendOffer, withdrawOffer } from "@/lib/job-offers-server";
import { getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { canReviewHiring } from "@/lib/admin-access";
import { closeJob, deleteJob, firmBoard, inviteToApply, postJob, scoreApplication, setApplicationStatus, suggestedCandidates, updateJob } from "@/lib/jobs-server";
import { JobsError } from "@/lib/jobs";
import { bearer, jobsFail, signedIn } from "@/lib/jobs-api";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// The organisations a member handles jobs for: their own organisation account, and those whose owner put them in HR (orgMembers.hr).
async function firmsOf(uid: string) {
  const db = getAdminDb();
  const out: { uid: string; name: string; username: string; verified: boolean; role: "owner" | "hr" }[] = [];
  const me = (await db.doc(`users/${uid}`).get()).data();
  if (me?.accountKind === "organisation") out.push({ uid, name: String(me.displayName || me.username), username: String(me.username), verified: me.org?.rcStatus === "verified", role: "owner" });
  const rows = await db.collection("orgMembers").where("memberUid", "==", uid).get();
  for (const r of rows.docs.filter((d) => d.data().hr === true)) {
    const o = (await db.doc(`users/${r.data().orgUid}`).get()).data();
    if (o) out.push({ uid: String(r.data().orgUid), name: String(o.displayName || o.username), username: String(o.username), verified: o.org?.rcStatus === "verified", role: "hr" });
  }
  return out;
}

// GET ?org=<uid>: the firm's jobs and applications (and whether matching is on); without org, the organisations you can post for, and
// ownRoles: whether you review hiring for #NotesApp itself (canReviewHiring), whose roles are managed through /api/admin/hr.
export async function GET(req: NextRequest) {
  try {
    const me = await signedIn(req, false);
    const org = req.nextUrl.searchParams.get("org");
    if (!org) {
      const [firms, staff] = await Promise.all([firmsOf(me.uid), verifyAdminAccess(bearer(req)).catch(() => null)]);
      return NextResponse.json({ firms, ownRoles: canReviewHiring(staff?.access) });
    }
    return NextResponse.json(await firmBoard(getAdminDb(), me, org));
  } catch (err) {
    return jobsFail(err, "Couldn't load your jobs");
  }
}

// POST { action: "post" | "update" | "close" | "delete" | "appStatus" | "score" | "suggested" | "invite", … }
// appStatus answers { hire } when the applicant was marked Hired (the team invitation: lib/jobs-server.ts HireTeamResult).
export async function POST(req: NextRequest) {
  try {
    const me = await signedIn(req);
    const limited = await rateLimit(req, "jobs-manage", me.uid, 120, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb();
    switch (b.action) {
      case "post": return NextResponse.json({ job: await postJob(db, me, b.org, b.job ?? {}) });
      case "update": return NextResponse.json({ job: await updateJob(db, me, b.id, b.job ?? {}) });
      case "close": await closeJob(db, me, b.id); return NextResponse.json({ ok: true });
      case "delete": return NextResponse.json({ ok: true, ...(await deleteJob(db, me, b.id)) });
      case "appStatus": return NextResponse.json({ ok: true, ...(await setApplicationStatus(db, me, b.id, b.status)) });
      case "score": return NextResponse.json({ score: await scoreApplication(db, me, b.id, b.score ?? {}) });
      case "offerSave": return NextResponse.json({ offer: await saveOffer(db, me, b.id, b.offer ?? {}) });
      case "offerSend": return NextResponse.json({ offer: await sendOffer(db, me, b.id) });
      case "offerWithdraw": await withdrawOffer(db, me, b.id); return NextResponse.json({ ok: true });
      case "suggested": return NextResponse.json({ candidates: await suggestedCandidates(db, me, b.id) });
      case "invite": await inviteToApply(db, me, b.id, b.uid); return NextResponse.json({ ok: true });
      default: throw new JobsError("Unknown action.");
    }
  } catch (err) {
    return jobsFail(err, "Couldn't do that");
  }
}
