import type { Firestore } from "firebase-admin/firestore";
import { notifyBell } from "./email";
import { expiredLine, walletDoc, walletOf } from "./wallet-server";
import { liveLots, nairaOf, type WalletTx } from "./wallet";
import {
  MATCH_KINDS, cleanAdMatch, dueReminder, leftToMatch, matchFor, newClaim, offerOpen, paidInWindow,
  type AdMatchClaim, type AdMatchSettings, type MatchKind,
} from "./ad-match";

// Server side of ad match (rules: lib/ad-match.ts). Stored:
//   platformSettings/adMatch   Admin → Ads, the offer's settings (server only)
//   adMatchClaims/{uid}        a member's claim: window, cap, what's been matched
//   adMatchLog/{reference}     one line per boost or advert matched (so one can never match twice)

export class AdMatchError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const settingsDoc = (db: Firestore) => db.doc("platformSettings/adMatch");
export const claimDoc = (db: Firestore, uid: string) => db.doc(`adMatchClaims/${uid}`);

export async function adMatchSettings(db: Firestore): Promise<AdMatchSettings> {
  return cleanAdMatch((await settingsDoc(db).get()).data());
}
export async function saveAdMatchSettings(db: Firestore, input: unknown, byUid: string): Promise<AdMatchSettings> {
  const s = cleanAdMatch(input);
  await settingsDoc(db).set({ ...s, byUid, at: new Date().toISOString() });
  return s;
}

async function hasPromoted(db: Firestore, uid: string): Promise<boolean> {
  const [b, a] = await Promise.all([
    db.collection("boosts").where("publisherUid", "==", uid).limit(1).get(),
    db.collection("adCampaigns").where("uid", "==", uid).limit(5).get(),
  ]);
  return !b.empty || a.docs.some((d) => !!d.data().paidAt);
}

// What the offer card and the wallet show.
export async function adMatchState(db: Firestore, uid: string | null, now = new Date()) {
  const s = await adMatchSettings(db);
  const claim = uid ? ((await claimDoc(db, uid).get()).data() as AdMatchClaim | undefined) : undefined;
  const log = uid && claim ? await db.collection("adMatchLog").where("uid", "==", uid).orderBy("at", "desc").limit(20).get() : null;
  const open = offerOpen(s, now);
  const eligible = !uid || claim ? true : s.who === "all" || !(await hasPromoted(db, uid));
  return {
    offer: { open, capKobo: s.capKobo, spendDays: s.spendDays, bonusDays: s.bonusDays, endsOn: s.endsOn, who: s.who },
    eligible,
    claim: claim ?? null,
    matches: (log?.docs ?? []).map((d) => d.data() as MatchLine),
  };
}

export async function claimAdMatch(db: Firestore, uid: string, now = new Date()): Promise<AdMatchClaim> {
  const s = await adMatchSettings(db);
  if (!offerOpen(s, now)) throw new AdMatchError(409, "Ad match isn't open right now.");
  if (s.who === "new" && (await hasPromoted(db, uid))) throw new AdMatchError(403, "Ad match is for members who haven't boosted or advertised before.");
  return db.runTransaction(async (t) => {
    const ref = claimDoc(db, uid);
    const had = (await t.get(ref)).data() as AdMatchClaim | undefined;
    if (had) return had; // one per member; claiming again changes nothing
    const c = newClaim(uid, s, now);
    t.set(ref, c);
    return c;
  });
}

export type MatchLine = {
  uid: string; reference: string; kind: MatchKind; title: string; amountKobo: number; refundedKobo: number; bonusKobo: number;
  paidKobo: number; matchKobo: number; lotId?: string; expiresAt?: string; at: string;
};

// A boost or advert has ended and been settled: match it, once. Safe to call for anything (no claim, outside the window, nothing
// paid, already matched → nothing happens). Never throws into the settlement that called it: the caller catches.
export async function matchPromotion(db: Firestore, p: { kind: MatchKind; reference: string; uid: string; amountKobo: number; refundedKobo: number; title: string; paidAt: string }, now = new Date()): Promise<MatchLine | null> {
  if (!p.uid || !MATCH_KINDS.includes(p.kind)) return null;
  const line = await db.runTransaction(async (t) => {
    const cRef = claimDoc(db, p.uid), logRef = db.doc(`adMatchLog/${p.reference}`), payRef = db.doc(`payments/${p.reference}`), wRef = walletDoc(db, p.uid);
    const [cs, ls, ps, ws] = await Promise.all([t.get(cRef), t.get(logRef), t.get(payRef), t.get(wRef)]);
    const c = cs.data() as AdMatchClaim | undefined;
    if (!c || ls.exists || !paidInWindow(c, p.paidAt)) return null;
    const pay = ps.data();
    if (pay && pay.uid && pay.uid !== p.uid) return null;
    const bonusKobo = pay?.payWith === "wallet" ? Number(pay.walletDebit?.bonusKobo) || 0 : 0;
    const { paidKobo, matchKobo } = matchFor({ amountKobo: p.amountKobo, refundedKobo: p.refundedKobo, bonusKobo, leftKobo: leftToMatch(c) });
    const at = now.toISOString();
    const base = { uid: p.uid, reference: p.reference, kind: p.kind, title: p.title.slice(0, 120), amountKobo: p.amountKobo, refundedKobo: p.refundedKobo, bonusKobo, paidKobo, matchKobo, at };
    if (matchKobo <= 0) {
      t.set(logRef, base satisfies MatchLine);
      return null;
    }
    const lotId = `match_${p.reference}`;
    const expiresAt = new Date(now.getTime() + c.bonusDays * 86_400_000).toISOString();
    const w = walletOf(ws.data());
    expiredLine(t, db, p.uid, w, now);
    const lots = liveLots(w, now);
    lots.push({ id: lotId, kobo: matchKobo, expiresAt, source: "match", only: [...MATCH_KINDS] });
    t.set(wRef, { creditKobo: w.creditKobo, bonusLots: lots, updatedAt: at });
    t.set(db.doc(`walletTx/${lotId}`), {
      uid: p.uid, type: "bonus", creditKobo: 0, bonusKobo: matchKobo, label: `🎯 Ad match: ${p.kind === "ad" ? "advert" : "boost"} "${base.title || "yours"}"`,
      reference: p.reference, kind: "ad_match", at,
    } satisfies WalletTx);
    const matched = c.matchedKobo + matchKobo;
    t.set(cRef, {
      ...c, matchedKobo: matched, paidKobo: c.paidKobo + paidKobo, count: c.count + 1, ...(matched >= c.capKobo ? { doneAt: at } : {}),
      lots: [...(c.lots ?? []).filter((l) => Date.parse(l.expiresAt) > now.getTime()), { id: lotId, expiresAt }],
    } satisfies AdMatchClaim);
    const l: MatchLine = { ...base, lotId, expiresAt };
    t.set(logRef, l);
    return { line: l, done: matched >= c.capKobo && c.matchedKobo < c.capKobo, cap: c.capKobo };
  });
  if (!line) return null;
  const ends = new Date(line.line.expiresAt!).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  const what = line.line.kind === "ad" ? "advert" : "boost";
  await notifyBell({
    uid: p.uid, type: "plan", linkHref: "/boost",
    message: `🎯 ${nairaOf(line.line.matchKobo)} back to boost again. Your ${what} "${line.line.title || "yours"}" has finished, so we've added ${nairaOf(line.line.matchKobo)} in Bonus Credits. Use them on boosts and adverts by ${ends}.`,
  }).catch(() => {});
  if (line.done) {
    await notifyBell({ uid: p.uid, type: "plan", linkHref: "/profile/wallet", message: `🏁 Ad match is done: you got ${nairaOf(line.cap)} back. Your Bonus Credits still work until they end.` }).catch(() => {});
  }
  return line.line;
}

// The scheduled job: a bell when matched Bonus Credits that are still unspent end within REMIND_DAYS. Returns how many were sent.
export async function remindAdMatchLots(db: Firestore, now = new Date()): Promise<number> {
  const snap = await db.collection("adMatchClaims").where("matchedKobo", ">", 0).limit(500).get();
  let n = 0;
  for (const d of snap.docs) {
    const c = d.data() as AdMatchClaim;
    const due = (c.lots ?? []).filter((l) => dueReminder(l, now));
    if (!due.length) continue;
    const w = walletOf((await walletDoc(db, c.uid).get()).data());
    const left = liveLots(w, now).filter((l) => due.some((x) => x.id === l.id)).reduce((s, l) => s + l.kobo, 0);
    await d.ref.update({ lots: (c.lots ?? []).map((l) => (due.some((x) => x.id === l.id) ? { ...l, reminded: true } : l)) });
    if (left <= 0) continue;
    const first = due.map((l) => l.expiresAt).sort()[0];
    const ends = new Date(first).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
    await notifyBell({ uid: c.uid, type: "plan", linkHref: "/boost", message: `⏳ ${nairaOf(left)} in ad match Bonus Credits ends on ${ends}. Boost a post before then so they don't go to waste.` }).catch(() => {});
    n++;
  }
  return n;
}

// Admin → Ads: how it's going.
export async function adMatchStats(db: Firestore) {
  const snap = await db.collection("adMatchClaims").limit(5000).get();
  let paidKobo = 0, matchedKobo = 0, done = 0, used = 0;
  for (const d of snap.docs) {
    const c = d.data() as AdMatchClaim;
    paidKobo += c.paidKobo || 0; matchedKobo += c.matchedKobo || 0;
    if (c.doneAt) done++;
    if (c.count) used++;
  }
  return { claimed: snap.size, used, done, paidKobo, matchedKobo };
}
