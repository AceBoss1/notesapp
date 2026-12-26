import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifyPublisherRequest, verifySignedInRequest } from "@/lib/firebase-admin";
import { createTransferRecipient, resolveAccount } from "@/lib/paystack";
import { rateLimit } from "@/lib/rate-limit";
import { clearPins } from "@/lib/notice-pins-server";
import { accountCryptoConfigured, encryptAccountNumber } from "@/lib/account-crypto";
import { paylonyBankCodeFor } from "@/lib/paylony-payouts";

// Registers where a publisher gets paid. Paystack resolves the
// account name from the bank (so we never pay an unverified account),
// then we create a transfer recipient. Only the last 4 digits and the
// recipient code are stored in the account record (the owner can read those, nobody else). When ACCOUNT_DATA_KEY is set we also
// keep the full number, encrypted, in payoutSecrets/{uid} (no client can read it) so a payout can be sent through Paylony, and
// Paylony's own bank code, found by the bank's name.
// A member who isn't a publisher can add one too once they have referral or affiliate earnings to take as cash (lib/referrals.ts).
async function affiliateUid(idToken: string | undefined): Promise<string | null> {
  const u = await verifySignedInRequest(idToken).catch(() => null);
  if (!u?.emailVerified) return null;
  const earned = await getAdminDb().collection("referralEarnings").where("uid", "==", u.uid).limit(1).get();
  return earned.empty ? null : u.uid;
}

export async function POST(req: NextRequest) {
  try {
    const idToken = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const publisherUid = await verifyPublisherRequest(idToken).catch(() => null);
    const uid = publisherUid ?? (await affiliateUid(idToken));
    if (!uid) return NextResponse.json({ error: "Only publishing accounts, and members with referral earnings, can add payout details." }, { status: 403 });
    const limited = await rateLimit(req, "payout-acct", uid, 5, 3600);
    if (limited) return limited;

    const { bankCode, bankName, accountNumber } = await req.json();
    if (!/^\d{10}$/.test(String(accountNumber))) {
      return NextResponse.json({ error: "Account number must be 10 digits." }, { status: 400 });
    }
    if (typeof bankCode !== "string" || !/^\d{2,6}$/.test(bankCode)) {
      return NextResponse.json({ error: "Pick a bank." }, { status: 400 });
    }
    const resolved = await resolveAccount(accountNumber, bankCode);
    const recipient = await createTransferRecipient({
      name: resolved.account_name,
      accountNumber,
      bankCode,
    });
    const record = {
      uid,
      bankCode,
      bankName: recipient.details?.bank_name || bankName || "",
      accountName: resolved.account_name,
      accountLast4: String(accountNumber).slice(-4),
      recipientCode: recipient.recipient_code,
      updatedAt: new Date().toISOString(),
    };
    const db = getAdminDb();
    const paylonyBankCode = await paylonyBankCodeFor(record.bankName || String(bankName || ""));
    await db.doc(`payoutAccounts/${uid}`).set({ ...record, ...(paylonyBankCode ? { paylonyBankCode } : {}) });
    await clearPins(db, uid, "payout_account"); // the "payout on hold, add your bank account" one is done
    if (accountCryptoConfigured()) await db.doc(`payoutSecrets/${uid}`).set({ accountNumberEnc: encryptAccountNumber(String(accountNumber)), updatedAt: record.updatedAt });
    else await db.doc(`payoutSecrets/${uid}`).delete().catch(() => {}); // never leave an old number behind for a changed account
    const username = publisherUid ? (await db.doc(`users/${uid}`).get()).data()?.username : "";
    if (publisherUid) await db.doc(`publisherSettings/${uid}`).set({ uid, username, payoutReady: true }, { merge: true });
    return NextResponse.json({ ok: true, accountName: record.accountName, bankName: record.bankName, accountLast4: record.accountLast4 });
  } catch (err) {
    console.error("Payout account failed:", err);
    const f = friendlyMessage(err, "Couldn't verify that account");
    return NextResponse.json({ error: f.message }, { status: f.status === 503 ? 503 : 400 });
  }
}
