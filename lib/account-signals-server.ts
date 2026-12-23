import { createHmac } from "crypto";
import type { Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { setting } from "@/lib/config";
import { getAdminApp } from "@/lib/firebase-admin";
import {
  DEVICE_KEEP_DAYS, NETWORK_KEEP_DAYS, expireIn, freshUids, isFreshSignup, keepDevices, networkRange, validDeviceId,
} from "@/lib/account-signals";

// Server-only. Records, for spotting linked and fake accounts in prize contests (lib/account-signals.ts, docs/CHALLENGE.md):
//   accountDevices/{uid}  { devices: { <hash>: lastSeenIso } }   at most 10, each kept 90 days after it was last seen
//   deviceAccounts/{hash} { uids: { <uid>: lastSeenIso }, expireAt } the accounts seen on one device (TTL on expireAt)
//   signupNetworks/{uid}  { h, at, expireAt }                     the scrambled sign-up network range, 30 days (TTL on expireAt)
// All three are closed to clients (firestore.rules). The hashes use a key derived from a server secret, and the network's changes
// every day, so the same range on two days can't be matched. Called once a day per browser from the growth "seen" report.
const baseSecret = () => setting("ACCOUNT_DATA_KEY") || setting("EMAIL_LINK_SECRET") || setting("CRON_SECRET") || "";
export function signalsKey(secret = baseSecret()): Buffer | null {
  return secret ? createHmac("sha256", secret).update("account-signals v1").digest() : null;
}
export const hashDevice = (key: Buffer, id: string) => createHmac("sha256", key).update(`device|${id}`).digest("base64url").slice(0, 32);
export const hashNetwork = (key: Buffer, day: string, range: string) => createHmac("sha256", key).update(`net|${day}|${range}`).digest("base64url").slice(0, 32);

const liveAuthCreated = async (uid: string) => {
  const t = (await getAuth(getAdminApp()).getUser(uid)).metadata.creationTime;
  return t ? new Date(t).toISOString() : undefined;
};
export async function recordSeen(
  db: Firestore, uid: string, input: { deviceId?: unknown; ip?: string | null }, now = new Date(), key = signalsKey(),
  authCreated: (uid: string) => Promise<string | undefined> = liveAuthCreated,
): Promise<{ device: boolean; network: boolean }> {
  const out = { device: false, network: false };
  if (!key || !uid) return out;
  if (validDeviceId(input.deviceId)) {
    const h = hashDevice(key, input.deviceId);
    const mine = db.doc(`accountDevices/${uid}`);
    const dev = db.doc(`deviceAccounts/${h}`);
    await db.runTransaction(async (t) => {
      const [m, d] = await Promise.all([t.get(mine), t.get(dev)]);
      t.set(mine, { devices: keepDevices(m.data()?.devices, h, now), at: now.toISOString() });
      const uids = Object.fromEntries(freshUids(d.data()?.uids, now).map((u) => [u, String(d.data()?.uids?.[u])]));
      uids[uid] = now.toISOString();
      // Keep the 50 most recent: "more than 3 accounts" is all that's asked of it.
      const kept = Object.fromEntries(Object.entries(uids).sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, 50));
      t.set(dev, { uids: kept, expireAt: expireIn(now, DEVICE_KEEP_DAYS) });
    });
    out.device = true;
  }
  const range = networkRange(input.ip);
  if (range) {
    const ref = db.doc(`signupNetworks/${uid}`);
    if (!(await ref.get()).exists) {
      // The profile may not be written yet in a brand-new account's first seconds: then the sign-in record says when it was made.
      const saved = (await db.doc(`users/${uid}`).get()).data()?.createdAt;
      const createdAt = typeof saved === "string" ? saved : await authCreated(uid).catch(() => undefined);
      if (isFreshSignup(createdAt, now)) {
        const day = now.toISOString().slice(0, 10);
        await ref.create({ h: hashNetwork(key, day, range), at: now.toISOString(), expireAt: expireIn(now, NETWORK_KEEP_DAYS) }).catch(() => {});
        out.network = true;
      }
    }
  }
  return out;
}

// Account deletion: the account's own records, and its line on each device it was seen on.
export async function eraseSeen(db: Firestore, uid: string): Promise<number> {
  const mine = db.doc(`accountDevices/${uid}`);
  const hashes = Object.keys((await mine.get()).data()?.devices ?? {});
  for (const h of hashes) {
    const dev = db.doc(`deviceAccounts/${h}`);
    await db.runTransaction(async (t) => {
      const d = (await t.get(dev)).data();
      if (!d?.uids?.[uid]) return;
      const uids = { ...d.uids };
      delete uids[uid];
      if (Object.keys(uids).length) t.set(dev, { ...d, uids }); else t.delete(dev);
    });
  }
  await Promise.all([mine.delete(), db.doc(`signupNetworks/${uid}`).delete()]);
  return hashes.length;
}
