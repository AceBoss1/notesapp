import { getAdminDb, getUserEmail } from "./firebase-admin";
import { emitWebhook } from "./webhooks";
import { initiateTransfer } from "./paystack";
import { canUsePaylony, payViaPaylony } from "./paylony-payouts";
import { notifyBell, sendEmail } from "./email";
import { formatNaira } from "./booking-time";
import { PAYOUT_HOLD_HOURS } from "./cancellation";
import type { LedgerEntry } from "./payments";
import { setting, settingOn } from "@/lib/config";
import { CONTACT_EMAIL } from "@/lib/host";

// Server-only. The one place a publisher payout is sent, used by the admin "Release" button and
// by the scheduled auto-release (bookings, PAYOUT_HOLD_HOURS after the session ends).
export type ReleaseResult = { ok: true; transferStatus: string } | { ok: false; status: number; error: string };

export async function releaseLedgerEntry(
  reference: string,
  opts: { allowDisputed?: boolean; transfer?: typeof initiateTransfer } = {}
): Promise<ReleaseResult> {
  const db = getAdminDb();
  const ledgerRef = db.doc(`ledger/${reference}`);
  const ledger = (await ledgerRef.get()).data() as LedgerEntry | undefined;
  if (!ledger) return { ok: false, status: 404, error: "No payout entry for this payment" };
  const releasable = ledger.status === "held" || (opts.allowDisputed === true && ledger.status === "disputed");
  if (!releasable) return { ok: false, status: 409, error: `Payout is ${ledger.status}.` };
  if (ledger.awaitingLive) return { ok: false, status: 409, error: "Waiting for the paid live to happen." };
  if (new Date(ledger.releaseAfter).getTime() > Date.now()) {
    return { ok: false, status: 409, error: `Not releasable until ${ledger.releaseAfter}.` };
  }
  const account = (await db.doc(`payoutAccounts/${ledger.publisherUid}`).get()).data();
  if (!account?.recipientCode) return { ok: false, status: 409, error: "Publisher has no payout account." };
  // Through Paylony only when the admin chose it and this account has what Paylony needs; otherwise Paystack, as before.
  const viaPaylony = await canUsePaylony({ uid: ledger.publisherUid, accountName: String(account.accountName || ""), paylonyBankCode: account.paylonyBankCode }).catch(() => false);

  // Claim first so a double-click (or the cron overlapping an admin) can't send two transfers.
  const claimed = await db.runTransaction(async (t) => {
    const cur = (await t.get(ledgerRef)).data() as LedgerEntry;
    const ok = cur.status === "held" || (opts.allowDisputed === true && cur.status === "disputed");
    if (!ok) return false;
    t.update(ledgerRef, { status: "transferring", failureReason: "" });
    return true;
  });
  if (!claimed) return { ok: false, status: 409, error: "Already being released." };
  try {
    if (viaPaylony) {
      // Our own reference is Paylony's idempotency key: sending it twice can't pay twice (Paylony answers "09 already exists").
      const attempt = (ledger as LedgerEntry).paylonyAttempts ?? 0;
      const reference_ = attempt ? `payout_${reference}_r${attempt}` : `payout_${reference}`;
      const res = await payViaPaylony({
        account: { uid: ledger.publisherUid, accountName: String(account.accountName || ""), paylonyBankCode: account.paylonyBankCode },
        amountKobo: ledger.netKobo,
        reference: reference_,
        narration: `#NotesApp ${ledger.kind} payout`,
      });
      if (res.state === "sent" || res.state === "uncertain") {
        // Accepted, or unclear: either way it may exist, so never fall back to Paystack. It stays "transferring" until Paylony's
        // result is read (webhook, scheduled check, or the admin's "Check now"); an unclear one is flagged for the admin.
        await ledgerRef.update({ transferProvider: "paylony", transferReference: reference_, transferStartedAt: new Date().toISOString(), failureReason: res.state === "uncertain" ? `Paylony reply unclear (${res.reason}) — check the transfer status` : "" });
        await emitWebhook(ledger.publisherUid, "payout.released", { id: reference, kind: ledger.kind, net_kobo: ledger.netKobo, transfer_status: "pending" });
        return { ok: true, transferStatus: "pending" };
      }
      // Definitely refused: nothing was created, so Paystack can safely take it.
      await ledgerRef.update({ failureReason: `Paylony refused (${res.reason}); sent through Paystack instead` });
    }
    const tr = await (opts.transfer ?? initiateTransfer)({
      amountKobo: ledger.netKobo,
      recipient: account.recipientCode,
      reference: `payout_${reference}`,
      reason: `#NotesApp ${ledger.kind} payout`,
    });
    if (tr.status === "otp") {
      // Transfers OTP is on in Paystack: nothing has moved yet. It waits, "transferring", until an admin types the emailed OTP on
      // /admin/payments (lib/payout-otp-server.ts); the publisher's payout.released webhook goes out then.
      await ledgerRef.update({ transferCode: tr.transfer_code, transferProvider: "paystack", transferReference: `payout_${reference}`, transferStartedAt: new Date().toISOString(), awaitingOtp: true, otpSentAt: new Date().toISOString(), otpTries: 0, otpResends: 0 });
      return { ok: true, transferStatus: "otp" };
    }
    await ledgerRef.update({ transferCode: tr.transfer_code });
    await emitWebhook(ledger.publisherUid, "payout.released", { id: reference, kind: ledger.kind, net_kobo: ledger.netKobo, transfer_status: tr.status });
    return { ok: true, transferStatus: tr.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Transfer failed";
    await ledgerRef.update({ status: "held", failureReason: msg });
    throw err;
  }
}

const AUTO_MAX_ATTEMPTS = 3;
const AUTO_BATCH = 100;

// Scheduled: pay out booking earnings once the session is over and the problem-report window
// (PAYOUT_HOLD_HOURS) has passed, and digital-download earnings once their dispute window
// (releaseAfter, set at purchase) has passed. Skips anything an admin froze ("disputed"), publishers
// without a payout account, and entries that already failed AUTO_MAX_ATTEMPTS times (those
// wait for a manual release, with the reason shown on /admin/payments). Set
// Business books debts paid online (kind "debt") go once their hold (books.debtHoldDays) is over, like a download sale. Set
// Runs only with AUTO_PAYOUTS=on in the environment: unset (a fresh environment) or anything else pauses it, so money never leaves
// automatically by omission (security audit NA-SEC-07, 19 Dec 2026). AUTO_PAYOUTS_RUN_CAP_NAIRA, when set, is the most one run may
// send: the run stops before the entry that would go over it, and Support gets an email; the rest wait for the next run or for a
// person in Admin → Payments. Returns how many transfers were started.
export function autoPayoutsOn(): boolean {
  return settingOn("AUTO_PAYOUTS");
}
export function runCapKobo(): number | null {
  const n = Number(String(setting("AUTO_PAYOUTS_RUN_CAP_NAIRA") ?? "").replace(/[,\s₦]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}
export async function autoReleasePayouts(opts: { transfer?: typeof initiateTransfer; now?: number; alert?: (subject: string, text: string) => Promise<unknown> } = {}): Promise<number> {
  if (!autoPayoutsOn()) return 0;
  const cap = runCapKobo();
  let sentKobo = 0;
  const alert = opts.alert ?? ((subject: string, text: string) => sendEmail({ to: setting("SUPPORT_EMAIL") || CONTACT_EMAIL, subject, text }));
  const db = getAdminDb();
  const now = opts.now ?? Date.now();
  const dueBefore = now - PAYOUT_HOLD_HOURS * 3_600_000; // releaseAfter is the session end
  const snap = await db.collection("ledger").where("status", "==", "held").limit(AUTO_BATCH * 5).get();
  const due = snap.docs
    .map((d) => d.data() as LedgerEntry & { autoAttempts?: number })
    .filter((l) => {
      // Event tickets wait like sessions (the event's end plus the problem-report window); gifts to a community wait their day
      // (releaseAfter, lib/giving.ts) and then go out on the same run.
      // Paid-live tickets: once the live has ended (awaitingLive cleared), its end plus the same window. Pay-per-minute sessions: the
      // entry is written when the call ends (releaseAfter = the end), then the same window. Notes Tasks: written when the work is approved, then
      // the same window.
      if (l.awaitingLive) return false;
      // A gift withdrawal (lib/gift-earnings-server.ts) under the withdrawal line goes on the next run if sending it straight away failed;
      // one from the line up (needsApproval) waits for a person to release it in Admin → Payments.
      const due = l.kind === "booking" || l.kind === "ticket" || l.kind === "live_ticket" || l.kind === "ppm" || l.kind === "task" ? dueBefore
        : l.kind === "digital" || l.kind === "course" || l.kind === "affiliate" || l.kind === "giving" || l.kind === "debt" || (l.kind === "gift_payout" && !l.needsApproval) ? now : -Infinity;
      return new Date(l.releaseAfter).getTime() <= due && (l.autoAttempts ?? 0) < AUTO_MAX_ATTEMPTS;
    })
    .slice(0, AUTO_BATCH);
  let started = 0;
  for (const l of due) {
    const ref = db.doc(`ledger/${l.reference}`);
    if (cap !== null && sentKobo + (Number(l.netKobo) || 0) > cap) {
      const left = due.length - due.indexOf(l);
      console.error("[payouts] run cap reached", { capKobo: cap, sentKobo, left });
      await alert(
        `Automatic payouts stopped at the run limit (${formatNaira(cap)})`,
        `This run sent ${formatNaira(sentKobo)} in ${started} payouts and stopped at AUTO_PAYOUTS_RUN_CAP_NAIRA (${formatNaira(cap)}). ${left} more due now wait for the next run, or release them in Admin → Payments.\n\n#NotesApp`,
      ).catch((e) => console.error("[payouts] cap alert not sent", e));
      break;
    }
    try {
      const r = await releaseLedgerEntry(l.reference, { transfer: opts.transfer });
      if (r.ok) {
        started++;
        sentKobo += Number(l.netKobo) || 0;
        await ref.update({ autoReleasedAt: new Date(now).toISOString() });
        // Waiting for the OTP Paystack emailed the business: the publisher hears once it is actually sent (lib/payout-otp-server.ts).
        if (r.transferStatus === "otp") continue;
        const to = await getUserEmail(l.publisherUid);
        const what = l.kind === "gift_payout" ? { subject: "Your gift earnings are on their way", for: "from gifts you received", short: "gift earnings", link: `/u/${l.publisherUsername}?tab=gifts` }
          : l.kind === "giving" ? { subject: "Gifts to your community are on their way", for: "from gifts to your community (after the charges)", short: "community gifts", link: "/community" }
          : l.kind === "ticket" ? { subject: "Your ticket sales payout is on its way", for: "for event tickets", short: "ticket sales", link: "/events" }
          : l.kind === "live_ticket" ? { subject: "Your paid live payout is on its way", for: "for a ticket to your paid live", short: "paid live ticket", link: "/lives/paid" }
          : l.kind === "ppm" ? { subject: "Your pay-per-minute session payout is on its way", for: "for a pay-per-minute session", short: "pay-per-minute session", link: "/ppm" }
          : l.kind === "affiliate" ? { subject: "Your referral earnings are on their way", for: "from referrals and affiliate links", short: "referral earnings", link: "/profile/referrals" }
          : l.kind === "course" ? { subject: "Your course sale payout is on its way", for: "for a course sale", short: "sale", link: "/profile/publishing" }
          : l.kind === "digital" ? { subject: "Your download sale payout is on its way", for: "for a download sale", short: "sale", link: "/profile/publishing" }
          : l.kind === "challenge" ? { subject: "Your #1MillionNairaNotesAppChallenge prize is on its way", for: "from your #1MillionNairaNotesAppChallenge win", short: "challenge prize", link: "/profile/challenge" }
          : l.kind === "debt" ? { subject: "Money a customer paid you online is on its way", for: "that a customer paid towards what they owe (Business books)", short: "Business books payment", link: "/profile/books?tab=owed" }
          : { subject: "Your session payout is on its way", for: "for a completed session", short: "session", link: "/profile/publishing" };
        const bell = { uid: l.publisherUid, type: "booking" as const, linkHref: what.link, message: `Payout of ${formatNaira(l.netKobo)} for your ${what.short} is on its way.` };
        // Gift money (gift earnings, and gifts to a community): a bell only, never an email (owner, 7 Nov 2026: "no gift email, to any party").
        if (!to || l.kind === "gift_payout" || l.kind === "giving") await notifyBell(bell);
        else await sendEmail({
          priority: true, // money on its way to the member
          to,
          subject: what.subject,
          text: `Your earnings of ${formatNaira(l.netKobo)} ${what.for} are being paid to your bank account now. Transfers usually arrive within minutes.\nReference: ${l.reference}\n\n#NotesApp`,
          bell,
        }).catch(() => {});
      } else if (r.error === "Publisher has no payout account.") {
        await ref.update({ failureReason: r.error, autoAttempts: AUTO_MAX_ATTEMPTS });
        await notifyBell({ uid: l.publisherUid, type: "booking", linkHref: "/profile/publishing", message: `We couldn't pay your ${l.kind === "affiliate" ? "referral" : l.kind === "giving" ? "community gifts" : l.kind === "ticket" ? "ticket sales" : l.kind === "live_ticket" ? "paid live" : l.kind === "ppm" ? "pay-per-minute session" : "session"} earnings of ${formatNaira(l.netKobo)} — add your bank account under Rates & payouts.`, pin: { key: "payout_account", title: `${formatNaira(l.netKobo)} payout on hold`, text: "Add your bank account to get it.", act: "Add bank" } });
      }
    } catch (err) {
      const attempts = (l.autoAttempts ?? 0) + 1;
      await ref.update({ autoAttempts: attempts, ...(attempts >= AUTO_MAX_ATTEMPTS ? { failureReason: `Auto-release failed ${attempts} times — release manually. Last error: ${err instanceof Error ? err.message : "unknown"}` } : {}) }).catch(() => {});
    }
  }
  return started;
}
