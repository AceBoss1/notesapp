import { getAdminDb } from "./firebase-admin";
import { logBadge, logBadgeIn } from "./badge-log-server";
import { isPromoSource } from "./promos";
import { FieldValue } from "firebase-admin/firestore";
import { codesOf, findSubscriptionDocs, subEventOf, type PaystackSubEvent } from "./paystack-subscriptions";
import { createPlan, disableSubscription, verifyTransaction, pricePaidKobo } from "./paystack";
import { TIERS, BADGE_PRICE_KOBO } from "./tiers";
import { ensurePricing } from "./pricing-server";
import { nairaText } from "./pricing";
import { GOLD_PRICING, GoldTrack } from "./gold";
import { sendEmail } from "./email";
import { getUserEmail } from "./firebase-admin";
import type { AccountTier } from "./users";
import { SITE_URL } from "@/lib/host";
import { setting } from "@/lib/config";
import { afterTrialTier, planName } from "./trials";
import { recordPlanEarning } from "./referrals-server";
import { markNudged, nudgesDue, recordTrialEnd, resultEmailText } from "./trial-earnings-server";

// Server-only. Pro / Business plan billing: one Paystack plan per
// (tier, interval), a `tierSubscriptions/{uid}` record per paying
// account, renewals via webhook, and an expiry sweep that drops lapsed
// accounts back to Free Basic (only if their tier is still the one
// they paid for — admin-set tiers are never touched).
export type BillingTier = "pro" | "business";
export type Interval = "monthly" | "annually";

export type TierSubscription = {
  uid: string;
  email: string;
  tier: BillingTier;
  interval: Interval;
  planCode: string;
  status: "active" | "cancelled" | "expired";
  subscribedAt: string;
  currentPeriodEnd: string;
  referralFirst?: boolean; // started with a referred friend's free month (lib/referrals-server.ts)
  couponFirst?: boolean; // started with a #NotesApp code on the first payment
  subscriptionPending?: boolean; // Paystack's subscription for after that month is not confirmed yet
  subscriptionCode?: string;
};

const GRACE_DAYS = 3; // renewal-failure slack before a downgrade
const periodDays = (i: Interval) => (i === "annually" ? 366 : 31);
export const periodEndFrom = (base: number, i: Interval) => new Date(base + periodDays(i) * 86_400_000).toISOString();

export function tierPrice(tier: string, interval: string): number | null {
  const t = TIERS.find((x) => x.tier === tier);
  if (!t) return null;
  return (interval === "annually" ? t.yearlyKobo : interval === "monthly" ? t.monthlyKobo : undefined) ?? null;
}

// Paystack plan for a tier/interval, created lazily and re-created if
// the configured price ever changes (existing subscribers stay on the
// plan they bought).
export async function getTierPlanCode(tier: BillingTier, interval: Interval): Promise<{ planCode: string; amountKobo: number }> {
  await ensurePricing();
  const amountKobo = tierPrice(tier, interval);
  if (!amountKobo) throw new Error("This plan isn't available.");
  const db = getAdminDb();
  const ref = db.doc(`platformPlans/${tier}_${interval}`);
  const cur = (await ref.get()).data();
  if (cur?.planCode && cur.amountKobo === amountKobo) return { planCode: cur.planCode, amountKobo };
  const label = TIERS.find((t) => t.tier === tier)?.label || tier;
  const { plan_code } = await createPlan({ name: `#NotesApp ${label} ${interval}`, amountKobo, interval });
  await ref.set({ tier, interval, planCode: plan_code, amountKobo, createdAt: new Date().toISOString() });
  return { planCode: plan_code, amountKobo };
}

export type BadgeSubscription = {
  uid: string;
  email: string;
  planCode: string;
  status: "active" | "cancelled" | "expired";
  subscribedAt: string;
  currentPeriodEnd: string;
};

// The ₦999/month verified-badge add-on has its own plan.
export async function getBadgePlanCode(): Promise<{ planCode: string; amountKobo: number }> {
  await ensurePricing();
  const db = getAdminDb();
  const ref = db.doc("platformPlans/badge_monthly");
  const cur = (await ref.get()).data();
  if (cur?.planCode && cur.amountKobo === BADGE_PRICE_KOBO) return { planCode: cur.planCode, amountKobo: BADGE_PRICE_KOBO };
  const { plan_code } = await createPlan({ name: "#NotesApp Verified badge monthly", amountKobo: BADGE_PRICE_KOBO, interval: "monthly" });
  await ref.set({ tier: "badge", interval: "monthly", planCode: plan_code, amountKobo: BADGE_PRICE_KOBO, createdAt: new Date().toISOString() });
  return { planCode: plan_code, amountKobo: BADGE_PRICE_KOBO };
}

// Gold badge monthly plan, one per track (same price on every tier).
export async function getGoldPlanCode(track: GoldTrack): Promise<{ planCode: string; amountKobo: number }> {
  await ensurePricing();
  const amountKobo = GOLD_PRICING[track].monthlyKobo;
  const ref = getAdminDb().doc(`platformPlans/gold_${track}_monthly`);
  const cur = (await ref.get()).data();
  if (cur?.planCode && cur.amountKobo === amountKobo) return { planCode: cur.planCode, amountKobo };
  const { plan_code } = await createPlan({ name: `#NotesApp Gold badge ${track} monthly`, amountKobo, interval: "monthly" });
  await ref.set({ tier: "gold", track, interval: "monthly", planCode: plan_code, amountKobo, createdAt: new Date().toISOString() });
  return { planCode: plan_code, amountKobo };
}

export type GoldSubscription = BadgeSubscription & { kind: "endorsement" | "identity"; track: GoldTrack };

// Recurring charge on a platform plan. Returns true if it was one of ours.
export async function fulfillTierRenewal(data: {
  reference: string;
  customer?: { email?: string; customer_code?: string };
  plan?: { plan_code?: string } | null;
}): Promise<boolean> {
  const ev: PaystackSubEvent = subEventOf(data);
  const planCode = ev.planCode;
  if (!planCode || (!ev.email && !ev.customerCode)) return false;
  const db = getAdminDb();
  const planSnap = await db.collection("platformPlans").where("planCode", "==", planCode).limit(1).get();
  if (planSnap.empty) return false;
  const planTier = planSnap.docs[0].data().tier;
  const isGold = planTier === "gold";
  const isBadge = planTier === "badge" || isGold;

  const seen = db.doc(`tierCharges/${data.reference}`);
  if ((await seen.get()).exists) return true;
  const tx = await verifyTransaction(data.reference);
  if (tx.status !== "success") return true;

  // The member's record, by Paystack's codes first (security audit NA-SEC-02, lib/paystack-subscriptions.ts).
  const subs = await findSubscriptionDocs(db, isGold ? "goldSubscriptions" : isBadge ? "badgeSubscriptions" : "tierSubscriptions", "email", ev);
  if (!subs.length) return true;
  const doc = subs[0];
  const codes = codesOf({ customerCode: ev.customerCode });
  // tierCharges/{reference} is created in the same transaction as the new period, so two deliveries of one charge arriving together
  // can't both add a period (security audit NA-SEC-01).
  if (isBadge) {
    await db.runTransaction(async (t) => {
      if ((await t.get(seen)).exists) return;
      const b = (await t.get(doc.ref)).data() as BadgeSubscription | undefined;
      if (!b) return;
      const end = periodEndFrom(Math.max(Date.now(), new Date(b.currentPeriodEnd).getTime()), "monthly");
      t.update(doc.ref, { status: "active", currentPeriodEnd: end, ...codes });
      t.set(db.doc(`users/${b.uid}`), isGold ? { goldUntil: end } : { badgeUntil: end }, { merge: true });
      t.create(seen, { reference: data.reference, uid: b.uid, kind: isGold ? "gold" : "badge", amountKobo: pricePaidKobo(tx), at: new Date().toISOString() });
      logBadgeIn(db, t, { uid: b.uid, badge: isGold ? "gold" : "maroon", action: "renewed", how: "payment", byUid: "system", byName: "", ref: data.reference });
    });
    return true;
  }
  const applied = await db.runTransaction(async (t) => {
    if ((await t.get(seen)).exists) return null;
    const sub = (await t.get(doc.ref)).data() as TierSubscription | undefined;
    if (!sub) return null;
    // A renewal keeps a free trial of a higher plan running (lib/trials.ts); lastPaidAt lets the account try another plan later.
    const u = (await t.get(db.doc(`users/${sub.uid}`))).data();
    const base = Math.max(Date.now(), new Date(sub.currentPeriodEnd).getTime());
    t.update(doc.ref, { status: "active", currentPeriodEnd: periodEndFrom(base, sub.interval), ...codes, ...(sub.referralFirst || sub.couponFirst ? { subscriptionPending: false } : {}) });
    const higherTrial = !!u?.trialUntil && new Date(u.trialUntil).getTime() > Date.now() && rankOf(u.trialTier) > rankOf(sub.tier);
    t.update(db.doc(`users/${sub.uid}`), { ...(higherTrial ? {} : { accountTier: sub.tier }), lastPaidAt: new Date().toISOString() });
    t.create(seen, { reference: data.reference, uid: sub.uid, kind: "tier", amountKobo: pricePaidKobo(tx), at: new Date().toISOString() });
    return sub;
  });
  // 20% to whoever brought this member, for 12 months from their first real payment (lib/referrals-server.ts).
  if (applied) await recordPlanEarning(db, applied.uid, data.reference, pricePaidKobo(tx), `${applied.tier === "pro" ? "Pro" : "Business"} plan`).catch((e) => console.error("plan earning", data.reference, e));
  return true;
}

// subscription.disable / subscription.not_renew for a platform plan, badge or gold: the record Paystack's codes name, never every
// record sharing the plan and the email (security audit NA-SEC-02).
export async function markTierCancelled(ev: PaystackSubEvent): Promise<number> {
  const db = getAdminDb();
  let n = 0;
  for (const col of ["tierSubscriptions", "badgeSubscriptions", "goldSubscriptions"]) {
    const subs = await findSubscriptionDocs(db, col, "email", ev);
    for (const d of subs) if (d.data().status === "active") { await d.ref.update({ status: "cancelled", ...codesOf(ev) }); n++; }
  }
  return n;
}

// subscription.create: Paystack has made the subscription behind a plan payment. Its codes go on our record (found by the customer
// code we kept at the first payment, or the email for an older record), so the cancellation later names exactly this one.
export async function attachSubscriptionCodes(ev: PaystackSubEvent): Promise<number> {
  if (!ev.subscriptionCode) return 0;
  const db = getAdminDb();
  const lookup = { planCode: ev.planCode, email: ev.email, customerCode: ev.customerCode }; // not by the new code: no record has it yet
  let n = 0;
  for (const [col, field] of [["subscriptions", "subscriberEmail"], ["tierSubscriptions", "email"], ["badgeSubscriptions", "email"], ["goldSubscriptions", "email"]] as const) {
    const subs = await findSubscriptionDocs(db, col, field, lookup);
    // One record per customer and plan; if the email alone finds more than one, the codes can't be given to any of them safely.
    if (subs.length !== 1) { if (subs.length > 1) console.warn("[paystack] subscription.create matched more than one record", { col, planCode: ev.planCode }); continue; }
    await subs[0].ref.update(codesOf(ev));
    n++;
  }
  return n;
}

// Business/Enterprise include the badge, so a running ₦999 add-on would
// be double-billing — stop it (best effort; the badge stays either way).
export async function cancelBadgeIfCovered(uid: string): Promise<void> {
  try {
    const ref = getAdminDb().doc(`badgeSubscriptions/${uid}`);
    const b = (await ref.get()).data() as BadgeSubscription | undefined;
    if (!b || b.status !== "active") return;
    const found = await findPaystackSubscription(b.email, b.planCode);
    if (found) await disableSubscription(found.code, found.token);
    await ref.update({ status: "cancelled", cancelledAt: new Date().toISOString(), note: "covered by plan" });
  } catch (err) {
    console.error("cancelBadgeIfCovered failed:", err);
  }
}

// Downgrades accounts whose paid period (plus grace) has ended.
export async function expireTiers(): Promise<number> {
  const db = getAdminDb();
  const cutoff = new Date(Date.now() - GRACE_DAYS * 86_400_000).toISOString();
  const snap = await db.collection("tierSubscriptions").where("currentPeriodEnd", "<", cutoff).get();
  let n = 0;
  for (const d of snap.docs) {
    const sub = d.data() as TierSubscription;
    if (sub.status === "expired") continue;
    const userRef = db.doc(`users/${sub.uid}`);
    const user = (await userRef.get()).data();
    if (user?.accountTier === sub.tier) await userRef.update({ accountTier: "basic" as AccountTier });
    await d.ref.update({ status: "expired", expiredAt: new Date().toISOString() });
    if (sub.email) {
      await sendEmail({
        to: sub.email,
        bell: { uid: sub.uid, type: "plan", linkHref: "/pricing" },
        subject: `Your #NotesApp ${sub.tier === "pro" ? "Pro" : "Business"} plan has ended`,
        text: `Your paid plan ended, so your account is back on Free Basic. Your journal, bookings and earnings are untouched. You can upgrade again any time from ${SITE_URL}/pricing.`,
      }).catch(() => {});
    }
    n++;
  }
  // Lapsed badge add-ons just get marked (badgeUntil already stops the ✔).
  const badges = await db.collection("badgeSubscriptions").where("currentPeriodEnd", "<", cutoff).get();
  // Each one that lapses now gets a badge log line (lib/badge-log.ts), once: only when its status first turns to expired.
  const lapse = (badge: "gold" | "maroon") => async (d: FirebaseFirestore.QueryDocumentSnapshot) => {
    if (d.data().status === "expired") return;
    await d.ref.update({ status: "expired" });
    await logBadge(db, { uid: String(d.data().uid ?? d.id), badge, action: "lapsed", how: "payment", byUid: "system", byName: "", note: "Paid period ended" }).catch(() => {});
  };
  await Promise.all(badges.docs.map(lapse("maroon")));
  const golds = await db.collection("goldSubscriptions").where("currentPeriodEnd", "<", cutoff).get();
  await Promise.all(golds.docs.map(lapse("gold")));
  return n + (await expireOrgTrials());
}

const TRIAL_REMINDER_DAYS = 3;
const rankOf = (t: unknown) => ({ basic: 1, pro: 2, business: 3, enterprise: 4 } as Record<string, number>)[String(t)] ?? 0;

// Free trials (lib/trials.ts): remind a few days before the end, then move the account to the plan it pays for, or to Free Basic.
export async function expireOrgTrials(): Promise<number> {
  await ensurePricing();
  const db = getAdminDb();
  const site = SITE_URL;
  const now = Date.now();
  const snap = await db.collection("users").where("trialUntil", "<", new Date(now + TRIAL_REMINDER_DAYS * 86_400_000).toISOString()).get();
  let n = 0;
  for (const d of snap.docs) {
    const u = d.data();
    const end = new Date(u.trialUntil).getTime();
    const email = await getUserEmail(d.id);
    const plan = planName(u.trialTier || "business");
    // A free plan from a promo code (lib/promos.ts) ends the same way; only the words differ, and it's not a trial they used up.
    const promo = isPromoSource(u.trialSource);
    const what = promo ? `free ${plan} plan` : `free ${plan} trial`;
    if (end > now) {
      if (!u.trialReminderSent && email) {
        const price = TIERS.find((t) => t.tier === u.trialTier)?.monthlyKobo;
        await sendEmail({ to: email, bell: { uid: d.id, type: "plan", linkHref: "/pricing" }, subject: promo ? "Your free #NotesApp plan ends soon" : "Your #NotesApp free trial ends soon", text: `Your ${what} for ${u.displayName} ends on ${new Date(end).toDateString()}. Keep ${plan}${price ? ` (${nairaText(price)}/month)` : ""} from ${site}/pricing, or your account moves to Free Basic — your journal, followers and earnings stay.\n\n#NotesApp` }).catch(() => {});
        await d.ref.update({ trialReminderSent: true });
      }
      continue;
    }
    const paid = (await db.doc(`tierSubscriptions/${d.id}`).get()).data();
    const paidTier = paid && paid.status === "active" ? (paid.tier as string) : null;
    // What the trial kept them, worked out before the account moves back (lib/trial-earnings-server.ts).
    const result = promo ? null : await recordTrialEnd(db, d.id, u, paidTier).catch((e) => { console.error("Trial result failed:", e); return null; });
    await d.ref.update({
      ...(u.accountTier === u.trialTier ? { accountTier: afterTrialTier(paidTier) as AccountTier } : {}),
      trialUntil: FieldValue.delete(),
      trialTier: FieldValue.delete(),
      trialSource: FieldValue.delete(),
      trialReminderSent: FieldValue.delete(),
    });
    if (email) {
      const next = paidTier ? `your ${planName(paidTier)} plan` : "Free Basic";
      await sendEmail({ to: email, bell: { uid: d.id, type: "plan", linkHref: "/pricing" }, subject: promo ? "Your free #NotesApp plan has ended" : "Your #NotesApp free trial has ended", text: `The ${what} for ${u.displayName} has ended, so the account is on ${next}. Everything you published stays. ${paidTier ? "" : promo ? `Upgrade any time at ${site}/pricing.` : `Upgrade any time at ${site}/pricing (another free trial needs a paid plan first).`}${result && !promo ? `\n\n${resultEmailText(result)} See how we worked it out: ${site}/profile/trial` : ""}\n\n#NotesApp` }).catch(() => {});
    }
    n++;
  }
  return n;
}

// "Pro would have kept you ₦X more last month": the one message after a trial that didn't pay yet, when the member's own last 30 days pass the
// point where the plan pays for itself (lib/trial-earnings-server.ts nudgesDue). At most once every 60 days.
export async function sendTrialNudges(db = getAdminDb()): Promise<number> {
  await ensurePricing();
  const due = await nudgesDue(db);
  for (const n of due) {
    const email = await getUserEmail(n.uid);
    const plan = planName(n.tier);
    if (email) {
      await sendEmail({ to: email, bell: { uid: n.uid, type: "plan", linkHref: "/profile/trial" }, subject: `${plan} would have kept you ${nairaText(n.extraKobo)} more last month`,
        text: `In the last 30 days, ${plan} would have kept you ${nairaText(n.extraKobo)} more of what you earned than your plan did. ${plan} costs ${nairaText(n.monthlyKobo)} a month, so it would now pay for itself. See the numbers: ${SITE_URL}/profile/trial\n\nWe send this at most once every two months. #NotesApp` }).catch(() => {});
    }
    await markNudged(db, n.id, new Date().toISOString());
  }
  return due.length;
}

// Paystack's subscription list — used to find the subscription code + email
// token needed to cancel (scans a few pages; fine at this scale).
export async function findPaystackSubscription(email: string, planCode: string): Promise<{ code: string; token: string } | null> {
  const key = setting("PAYSTACK_SECRET_KEY");
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set.");
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.paystack.co/subscription?perPage=100&page=${page}`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    const json = await res.json();
    const list: any[] = json?.data || [];
    const hit = list.find((s) => s?.plan?.plan_code === planCode && s?.customer?.email?.toLowerCase() === email.toLowerCase() && s.status === "active");
    if (hit) return { code: hit.subscription_code, token: hit.email_token };
    if (list.length < 100) break;
  }
  return null;
}
