import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, getUserEmail } from "@/lib/firebase-admin";
import { sendEmail } from "@/lib/email";
import { summarizeDojahEvent, verifyDojahSignature } from "@/lib/dojah";
import { SITE_URL } from "@/lib/host";
import { setting } from "@/lib/config";
import { logBadge } from "@/lib/badge-log-server";
import { onIdentityPassed, recordChallengeIdentity } from "@/lib/challenge-server";
import { recordReporterId } from "@/lib/election-badge-server";

export const dynamic = "force-dynamic";
const site = () => SITE_URL;

// Dojah → us: the result of a hosted identity check (kyc_widget). We verify the signature on
// the RAW body, find the application from reference_id (we launch the widget with `na_<uid>`),
// and record only a pass/fail summary on badgeRequests/{uid}.dojah for the admin to see.
// By default nothing is approved automatically ("Completed" only means the session finished);
// set DOJAH_AUTO_APPROVE=true to approve applications whose every step passed.
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyDojahSignature(raw, req.headers.get("x-dojah-signature"), setting("DOJAH_WEBHOOK_SECRET"))) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  try {
    const event = JSON.parse(raw);
    const ref = String(event?.reference_id ?? "");
    const m = ref.match(/^na_([A-Za-z0-9]{10,64})$/);
    if (!m) return NextResponse.json({ ok: true, ignored: "unknown reference" }); // acknowledge so Dojah doesn't retry
    const uid = m[1];
    const db = getAdminDb();
    const reqRef = db.doc(`badgeRequests/${uid}`);
    const request = (await reqRef.get()).data();
    if (!request || request.kind !== "identity") {
      // A #1MillionNairaNotesAppChallenge identity check (a winner or a picked follower, no gold application): lib/challenge-server.ts.
      const s = summarizeDojahEvent(event, "personal", null);
      // An election reporter's check (lib/election-badge-server.ts) may be the same one: a person has one reference with Dojah.
      const reporter = await recordReporterId(db, uid, s);
      if (await recordChallengeIdentity(db, uid, s)) {
        if (s.passed) await onIdentityPassed(db, uid).catch((e) => console.error("challenge identity", e));
        return NextResponse.json({ ok: true });
      }
      return NextResponse.json(reporter ? { ok: true } : { ok: true, ignored: "no identity application" });
    }

    const track = request.track === "corporate" ? "corporate" : "personal";
    const expectedRc = track === "corporate" ? ((await db.doc(`users/${uid}`).get()).data()?.org?.rcNumber ?? null) : null;
    const s = summarizeDojahEvent(event, track, expectedRc);
    // Don't let a late "Ongoing" event overwrite a terminal result we already have.
    if (request.dojah?.terminal && !s.terminal) return NextResponse.json({ ok: true });
    await reqRef.update({ dojah: s });
    if (s.passed && track === "personal") await onIdentityPassed(db, uid).catch((e) => console.error("challenge identity", e)); // challenge prizes waiting
    // The first final result goes in the badge log (lib/badge-log.ts) as "identity checked by Dojah": passed or not, never ID data.
    if (s.terminal && !request.dojah?.terminal) {
      await logBadge(db, { uid, badge: "gold", action: "checked", how: "dojah", goldKind: "identity", byUid: "dojah", byName: "Dojah", ref: `badgeRequests/${uid}`, dojah: { passed: s.passed, status: s.verificationStatus, at: s.receivedAt } }).catch((e) => console.error("badge log failed", e));
    }

    // Opt-in automatic approval: only for an application that is waiting for review.
    if (s.passed && request.status === "pending" && setting("DOJAH_AUTO_APPROVE") === "true") {
      await reqRef.update({ status: "approved", resolvedAt: new Date().toISOString(), resolvedByUid: "dojah" });
      await logBadge(db, { uid, badge: "gold", action: "approved", how: "dojah", goldKind: "identity", byUid: "dojah", byName: "Dojah", ref: `badgeRequests/${uid}`, note: "Approved automatically: every Dojah step passed" }).catch((e) => console.error("badge log failed", e));
      const to = await getUserEmail(uid);
      if (to) await sendEmail({ to, bell: { uid, type: "badge", linkHref: "/badges" }, subject: "Your identity check passed", text: `Your identity check with our verification partner passed and your gold badge application is approved. Subscribe to switch the badge on: ${site()}/badges\n\n#NotesApp` }).catch(() => {});
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Dojah webhook failed:", err);
    // A real processing error: let Dojah retry.
    return NextResponse.json({ error: "Couldn't process the event." }, { status: 500 });
  }
}
