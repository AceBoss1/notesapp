import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { REFERRAL_COOKIE } from "@/lib/referrals";
import { ReferralError, claimReferral, referralOfferFor, summary, withdraw } from "@/lib/referrals-server";
import { MilestoneError, claimMilestone, myMilestones } from "@/lib/referral-milestones-server";
import { creditEarnings } from "@/lib/wallet-server";
import { WALLET_LIVE } from "@/lib/wallet";
import { rateLimit } from "@/lib/rate-limit";
import { FIRST_TOUCH_COOKIE, INSTALL_COOKIE } from "@/lib/growth";
import { recordSignupSource } from "@/lib/growth-server";

export const dynamic = "force-dynamic";

// A member's referrals: GET → their earnings, friends and (if they were invited) their first-month offer.
// POST { action: "claim" }                       after sign-up: record who brought them (from the referral cookie), and the channel
//                                                that brought them (the first-touch cookie, lib/growth.ts) for Admin → Growth
// POST { action: "withdraw", method: "cash"|"credit" }
async function me(req: NextRequest) {
  const u = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
  if (!u) throw new ReferralError(401, "Sign in first.");
  return u;
}
const fail = (e: unknown) => {
  if (e instanceof ReferralError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof MilestoneError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("referrals", e);
  return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 500 });
};

export async function GET(req: NextRequest) {
  try {
    const u = await me(req);
    const db = getAdminDb();
    const [s, offer, username, bank, ms] = await Promise.all([
      summary(db, u.uid), referralOfferFor(db, u.uid), db.doc(`users/${u.uid}`).get().then((d) => String(d.data()?.username ?? "")),
      db.doc(`payoutAccounts/${u.uid}`).get().then((d) => d.data()),
      myMilestones(db, u.uid).catch(() => null),
    ]);
    const payout = bank?.recipientCode ? { bankName: String(bank.bankName ?? ""), accountLast4: String(bank.accountLast4 ?? "") } : null;
    return NextResponse.json({ ...s, username, verified: u.emailVerified, walletLive: WALLET_LIVE, payout, offer: offer ? { from: offer.referrerUsername } : null, ...(ms ? { milestones: ms.milestones, qualified: ms.qualified } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e); }
}

export async function POST(req: NextRequest) {
  try {
    const u = await me(req);
    const limited = await rateLimit(req, "referrals", u.uid, 20, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (body.action === "claim") {
      const r = await claimReferral(db, u.uid, req.cookies.get(REFERRAL_COOKIE)?.value);
      // Growth measurement, separate from the referral: it never changes the referral's answer.
      await recordSignupSource(db, u.uid, req.cookies.get(FIRST_TOUCH_COOKIE)?.value, { installed: req.cookies.get(INSTALL_COOKIE)?.value === "1" })
        .catch((e) => console.error("growth signup source", e));
      // Who the new account follows (lib/follows.ts startingFollows): the person whose link it was, even when the referral itself
      // can't be counted (their email isn't confirmed yet, say). Any real, active member but themselves.
      const by = r.by ?? await linkSender(db, req.cookies.get(REFERRAL_COOKIE)?.value, u.uid);
      return NextResponse.json({ ...r, ...(by ? { by } : {}) });
    }
    // A referral milestone's Bonus Credits (lib/referral-milestones.ts).
    if (body.action === "milestone") return NextResponse.json(await claimMilestone(db, u, body.id, { walletLive: WALLET_LIVE }));
    if (body.action === "withdraw") {
      if (!u.emailVerified) throw new ReferralError(403, "Verify your email first.");
      const method = body.method === "credit" ? "credit" : "cash";
      const r = await withdraw(db, u.uid, method, new Date(), {
        walletLive: WALLET_LIVE,
        creditWallet: (t, uid, creditKobo, bonusKobo, id, now) => creditEarnings(t, db, uid, creditKobo, bonusKobo, id, now),
      });
      return NextResponse.json(r);
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) { return fail(e); }
}

async function linkSender(db: ReturnType<typeof getAdminDb>, raw: unknown, uid: string): Promise<string | null> {
  const name = String(raw ?? "").toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(name)) return null;
  const owner = String((await db.doc(`usernames/${name}`).get()).data()?.uid ?? "");
  if (!owner || owner === uid) return null;
  const d = (await db.doc(`users/${owner}`).get()).data();
  return d && d.suspended !== true && d.kid !== true ? name : null;
}
