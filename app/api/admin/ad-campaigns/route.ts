import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";
import { refundPayment } from "@/lib/refunds";
import { sendEmail } from "@/lib/email";
import { formatNaira } from "@/lib/booking-time";
import { adEnded, settleAdCampaign } from "@/lib/promo-settle-server";
import type { AdCampaign } from "@/lib/ad-packages";
import { SITE_URL } from "@/lib/host";

export const dynamic = "force-dynamic";

const site = () => SITE_URL;
const lagosMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).slice(0, 7);

// Admin-only decisions on paid ad campaigns:
//   approve            — goes live (adCreatives) and the money is recorded as ad revenue
//   reject             — full refund, campaign closed
//   refund_undelivered — after it ends: refund the impressions never delivered
export async function POST(req: NextRequest) {
  try {
    const adminUid = await verifyAdminRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), ["marketing", "growth", "finance"]);
    const { action, id, reason } = await req.json();
    const db = getAdminDb();
    const ref = db.doc(`adCampaigns/${String(id)}`);
    const c = (await ref.get()).data() as AdCampaign | undefined;
    if (!c) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    const now = new Date().toISOString();

    if (action === "approve") {
      if (c.status !== "in_review") return NextResponse.json({ error: `This campaign is ${c.status}.` }, { status: 409 });
      const endsAt = new Date(Date.now() + c.windowDays * 86_400_000).toISOString();
      const batch = db.batch();
      batch.update(ref, { status: "live", approvedAt: now, endsAt });
      batch.set(db.doc(`adCreatives/${c.id}`), {
        title: c.creative.title, text: c.creative.text, image: c.creative.image, href: c.creative.href,
        ...(c.creative.billboard ? { billboard: c.creative.billboard } : {}),
        ...(c.creative.square ? { square: c.creative.square } : {}),
        placements: c.placements, weight: 5, active: true, provider: "notesapp",
        campaignId: c.id, impressionsBudget: c.impressionsBudget, endsAt, advertiser: c.advertiserName, createdAt: now, startsAt: now,
        ...(c.place ? { place: c.place } : {}), // Focus on a place (lib/promo-place.ts)
      });
      // The money is ad revenue from the day the ad goes live (a rejection would have refunded it).
      batch.set(db.doc(`adRevenue/campaign_${c.id}`), {
        month: lagosMonth(), source: "notesapp", label: `Campaign: ${c.advertiserName}`, amountKobo: c.amountKobo,
        note: `${c.packageName} · ${c.id}`, campaignId: c.id, createdAt: now, createdBy: adminUid,
      });
      await batch.commit();
      await sendEmail({ to: c.email, bell: { uid: c.uid, type: "ad", linkHref: "/advertise/campaigns" }, subject: "Your #NotesApp ad is live", text: `Your ad "${c.creative.title}" was approved and is now running (up to ${c.impressionsBudget.toLocaleString()} impressions over ${c.windowDays} days). Track it at ${site()}/advertise/campaigns.\n\n#NotesApp` }).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    if (action === "reject") {
      if (c.status !== "in_review") return NextResponse.json({ error: `This campaign is ${c.status}.` }, { status: 409 });
      const why = String(reason || "").trim().slice(0, 300);
      if (!why) return NextResponse.json({ error: "Give a reason — it's sent to the advertiser." }, { status: 400 });
      await refundPayment(c.id);
      const batch = db.batch();
      batch.update(ref, { status: "rejected", rejectedReason: why, refundedKobo: c.amountKobo });
      batch.update(db.doc(`payments/${c.id}`), { status: "refunded" });
      await batch.commit();
      await sendEmail({ to: c.email, bell: { uid: c.uid, type: "ad", linkHref: "/advertise/campaigns" }, subject: "Your #NotesApp ad wasn't approved", text: `We couldn't run "${c.creative.title}": ${why}\n\nYour ${formatNaira(c.amountKobo)} is being refunded in full. We've started the refund and Paystack handles the rest of the process; it can take several business days to reach your bank or card. You're welcome to submit a revised ad at ${site()}/advertise/new.\n\n#NotesApp` }).catch(() => {});
      return NextResponse.json({ ok: true });
    }

    if (action === "refund_undelivered") {
      // The same settlement the scheduled job runs (lib/promo-settle-server.ts); this button only does it sooner.
      if (!adEnded(c as never)) return NextResponse.json({ error: "The campaign is still running." }, { status: 409 });
      const r = await settleAdCampaign(db, c.id, { by: adminUid });
      if (!r.settled) return NextResponse.json({ error: "Already settled." }, { status: 409 });
      return NextResponse.json({ ok: true, refundKobo: r.refundKobo });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    console.error("Ad campaign action failed:", err);
    const f = friendlyMessage(err, "Couldn't update the campaign");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
