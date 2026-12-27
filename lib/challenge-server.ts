// The #1MillionNairaNotesAppChallenge on the server (docs/CHALLENGE.md). lib/challenge.ts has the rules; this file reads and writes.
//
// Collections (all server-only: no client rule, so browsers can't read or write them):
//   serverConfig/challenge                     the settings (Admin → Growth → Challenge); `open` is the switch
//   challengeLog/{auto}                        every admin action, with who and why
//   challengeEntries/{uid}                     an influencer who enrolled: their counts, status and win
//   challengeEntries/{uid}/followers/{fuid}    each follower since enrolling, once checked: counted, flagged, held, pending or not
//   challengeMonths/{yyyy-mm}                  this month's paid slots
//   challengeWins/{roomId}                     a live that reached the bar: counts, review, the pick list, announced or not
//   challengeWins/{roomId}/viewers/{uid}       each viewer who watched long enough: their verdict and why (admins only)
//   challengePrizes/{id}                       each prize: who, how much, its status and claim window
//   challengeIdentity/{uid}                    a challenge identity check (Dojah) started without a gold badge application
// In a live: communityRooms/{id}/watchTime/{uid} (watch time from listeners' beats, kept when they leave) and
// communityRooms/{id}/challenge/chat (the comment counts kept at the end, before the chat is deleted).
//
// Money: NotesApp Credit, Bonus Credits and the badge months are granted by an admin (or by themselves once `autoGrant` is on) only after
// the person's identity check passed; the cash is NEVER sent from here: an admin approves it into the payout ledger as a held entry
// that needs approval, and Finance releases it in Admin → Payments.
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "./firebase-admin";
import { notifyBell } from "./email";
import { earnInTx, grantBonus, walletDoc } from "./wallet-server";
import { logBadgeIn } from "./badge-log-server";
import { blocklist } from "./throwaway-emails-server";
import { blockedBy } from "./throwaway-emails";
import { dojahWidgetUrl } from "./gold";
import { ttlCache } from "./ttl-cache";
import { countViewTotals, storedViewTotals } from "./view-totals-server";
import { checkOnly, getCheckSettings } from "./content-checks-server";
import { activeStrikes, type Standing } from "./content-checks";
import type { RoomDoc } from "./rooms";
import type { ListenTime } from "./live-rooms-server";
import { DEVICE_KEEP_DAYS, NETWORK_BURST_OVER, SHARED_DEVICE_OVER, freshUids } from "./account-signals";
import {
  DEFAULT_CHALLENGE, ENTRY_TEXT, PRIZE_STATUS_TEXT, PRIZE_TEXT, SIGNAL_TEXT, accountSignals, addMonths, cashAfterVat, cashSendable, challengeSettingsWith, checkPicks,
  cleanChallengeSettings, daysMs, excluded, giftCandidates, identicalWatch, lagosMonth, linkBursts, liveReview, naira, newFollowerKind, prizeStage, rankPicks,
  repeatedComments, score, unlocked, verdictFor,
  type Account, type ChallengeSettings, type EntryStatus, type LiveReview, type PickCandidate, type PrizeKind, type PrizeStatus, type Signal, type Verdict,
} from "./challenge";

export class ChallengeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// ── Settings ──
let DB: Firestore;
const settingsCache = ttlCache(30_000, async () => challengeSettingsWith((await DB.doc("serverConfig/challenge").get()).data()));
export const challengeSettings = (db: Firestore): Promise<ChallengeSettings> => { DB = db; return settingsCache(); };
export async function saveChallengeSettings(db: Firestore, by: string, input: unknown, now = new Date()): Promise<ChallengeSettings> {
  const clean = cleanChallengeSettings(input);
  if (typeof clean === "string") throw new ChallengeError(400, clean);
  const before = await challengeSettings(db);
  await db.doc("serverConfig/challenge").set({ ...clean, updatedBy: by, updatedAt: now.toISOString() }, { merge: true });
  settingsCache.invalidate();
  const changed = Object.keys(clean).filter((k) => (before as Record<string, unknown>)[k] !== (clean as Record<string, unknown>)[k]);
  if (changed.length) await log(db, by, "settings", { changed: Object.fromEntries(changed.map((k) => [k, (clean as Record<string, unknown>)[k]])) }, now);
  if (clean.open === true && !before.open) await db.doc("serverConfig/challenge").set({ openedAt: now.toISOString(), openedBy: by }, { merge: true });
  return challengeSettings(db);
}
async function log(db: Firestore, by: string, op: string, detail: Record<string, unknown>, now = new Date()) {
  await db.collection("challengeLog").add({ op, byUid: by, ...detail, at: now.toISOString() });
}

// ── Docs ──
export type EntryDoc = {
  uid: string; username: string; enrolledAt: string; status: EntryStatus;
  views: number; followers: number; followersFlagged: number; followersHeld: number; followersPending: number;
  countedAt?: string; cursor?: string; unlockedAt?: string; wonAt?: string; winId?: string; reason?: string; statusBy?: string;
};
export type WinStatus = "open" | "review" | "waitlisted" | "cancelled";
export type WinDoc = {
  id: string; hostUid: string; hostUsername: string; title: string; month: string; startedAt: string; qualifiedAt: string; endedAt?: string;
  counted: number; flagged: number; held: number; excluded: number; review: LiveReview; status: WinStatus; slot: number | null;
  final: boolean; picksAt?: string; announced: boolean; note?: string; holdReasons?: string[];
};
export type PrizeDoc = {
  id: string; winId: string; uid: string; username: string; kind: PrizeKind; kobo: number; status: PrizeStatus;
  createdAt: string; expiresAt: string; holdUntil?: string; grantedAt?: string; grantedBy?: string; ledgerId?: string; note?: string; netKobo?: number; vatKobo?: number;
};
const entryRef = (db: Firestore, uid: string) => db.doc(`challengeEntries/${uid}`);

// ── Public status (the banner, the hero, /challenge): cached 5 minutes ──
export type PublicStatus = { open: boolean; month: string; slots: number; taken: number; winners: { username: string; at: string }[]; bars: { views: number; followers: number; live: number; minutes: number } };
const statusCache = ttlCache(300_000, async (): Promise<PublicStatus> => {
  const s = await challengeSettings(DB);
  const month = lagosMonth(new Date());
  const [m, wins] = await Promise.all([
    DB.doc(`challengeMonths/${month}`).get(),
    DB.collection("challengeWins").where("announced", "==", true).limit(50).get(),
  ]);
  const winners = wins.docs.map((d) => d.data() as WinDoc).filter((w) => w.status === "open").sort((a, b) => b.qualifiedAt.localeCompare(a.qualifiedAt)).map((w) => ({ username: w.hostUsername, at: w.qualifiedAt }));
  return { open: s.open, month, slots: s.monthlySlots, taken: Number(m.data()?.taken ?? 0), winners, bars: { views: s.viewsBar, followers: s.followersBar, live: s.liveBar, minutes: s.watchMinutes } };
});
export const publicStatus = (db: Firestore): Promise<PublicStatus> => { DB = db; return statusCache(); };

// ── Accounts ──
type AuthFacts = { emailVerified: boolean; emailDomain?: string };
export type ChallengeDeps = { auth: (uids: string[]) => Promise<Map<string, AuthFacts>> };
export const liveChallengeDeps: ChallengeDeps = {
  auth: async (uids) => {
    const out = new Map<string, AuthFacts>();
    for (let i = 0; i < uids.length; i += 100) {
      const r = await getAuth(getAdminApp()).getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
      for (const u of r.users) out.set(u.uid, { emailVerified: u.emailVerified === true, emailDomain: u.email?.split("@")[1]?.toLowerCase() });
    }
    return out;
  },
};
export async function getMany(db: Firestore, paths: string[]): Promise<Map<string, FirebaseFirestore.DocumentData | undefined>> {
  const out = new Map<string, FirebaseFirestore.DocumentData | undefined>();
  for (let i = 0; i < paths.length; i += 300) {
    const snaps = await db.getAll(...paths.slice(i, i + 300).map((p) => db.doc(p)));
    snaps.forEach((s, j) => out.set(paths[i + j], s.data()));
  }
  return out;
}
export async function accountsOf(db: Firestore, uids: string[], deps: ChallengeDeps): Promise<Map<string, Account>> {
  const [users, auth] = await Promise.all([getMany(db, uids.map((u) => `users/${u}`)), deps.auth(uids)]);
  const out = new Map<string, Account>();
  for (const uid of uids) {
    const u = users.get(`users/${uid}`);
    const a = auth.get(uid);
    out.set(uid, {
      uid, createdAt: u?.createdAt, emailVerified: a?.emailVerified ?? false, emailDomain: a?.emailDomain,
      name: String(u?.displayName ?? u?.name ?? ""), avatar: String(u?.photoURL ?? u?.avatar ?? ""), teen: u?.teen === true, kid: u?.kid === true, suspended: u?.suspended === true, staff: isStaffRole(u?.role),
      activity: !!(u?.username && (u?.bio || u?.postCount || u?.journalCount)),
    });
  }
  return out;
}
export const throwawayCheck = async (db: Firestore) => {
  const list = (await blocklist(db).catch(() => ({ domains: [] as string[] }))).domains;
  return (domain: string) => !!blockedBy(`x@${domain}`, list);
};
// Linked to the influencer: the same payout bank account (bank, last four digits and name), or a shared device (deviceSignals below).
// A shared phone, recovery email or card would count too, but the platform doesn't keep those per account (docs/CHALLENGE.md).
export async function linkedTo(db: Firestore, hostUid: string, uids: string[]): Promise<Set<string>> {
  const host = (await db.doc(`payoutAccounts/${hostUid}`).get()).data();
  if (!host?.accountLast4) return new Set();
  const key = (d: FirebaseFirestore.DocumentData | undefined) => (d?.accountLast4 ? `${d.bankCode ?? ""}|${d.accountLast4}|${String(d.accountName ?? "").trim().toLowerCase()}` : "");
  const hostKey = key(host);
  const accounts = await getMany(db, uids.map((u) => `payoutAccounts/${u}`));
  return new Set(uids.filter((u) => key(accounts.get(`payoutAccounts/${u}`)) === hostKey));
}
// The scrambled devices and sign-up networks (lib/account-signals-server.ts): linked to the influencer by a shared device (not counted),
// "same device as more than 3 accounts" and "more than 5 accounts from one network range" the same day. Accounts with no record (made
// or last seen before these were kept) simply have none of these signals.
export async function deviceSignals(db: Firestore, hostUid: string, uids: string[], now: Date): Promise<{ linked: Set<string>; shared: Set<string>; burst: Set<string> }> {
  const out = { linked: new Set<string>(), shared: new Set<string>(), burst: new Set<string>() };
  if (!uids.length) return out;
  const devs = await getMany(db, [hostUid, ...uids].map((u) => `accountDevices/${u}`));
  const hashesOf = (u: string) => Object.keys(keepDevicesFresh(devs.get(`accountDevices/${u}`)?.devices, now));
  const host = new Set(hashesOf(hostUid));
  const all = new Set<string>();
  for (const u of uids) for (const h of hashesOf(u)) { all.add(h); if (host.has(h)) out.linked.add(u); }
  const owners = await getMany(db, [...all].map((h) => `deviceAccounts/${h}`));
  const crowded = new Set([...all].filter((h) => freshUids(owners.get(`deviceAccounts/${h}`)?.uids, now).length > SHARED_DEVICE_OVER));
  for (const u of uids) if (hashesOf(u).some((h) => crowded.has(h))) out.shared.add(u);
  const nets = await getMany(db, uids.map((u) => `signupNetworks/${u}`));
  const byHash = new Map<string, string[]>();
  for (const u of uids) { const h = nets.get(`signupNetworks/${u}`)?.h; if (typeof h === "string") byHash.set(h, [...(byHash.get(h) ?? []), u]); }
  const hashes = [...byHash.keys()];
  for (let i = 0; i < hashes.length; i += 20) {
    const counts = await Promise.all(hashes.slice(i, i + 20).map((h) => db.collection("signupNetworks").where("h", "==", h).count().get().then((c) => c.data().count)));
    counts.forEach((n, j) => { if (n > NETWORK_BURST_OVER) byHash.get(hashes[i + j])!.forEach((u) => out.burst.add(u)); });
  }
  return out;
}
const keepDevicesFresh = (devices: Record<string, string> | undefined, now: Date) =>
  Object.fromEntries(Object.entries(devices ?? {}).filter(([, at]) => now.getTime() - Date.parse(at) <= DEVICE_KEEP_DAYS * 86_400_000));
// NotesApp staff can't win (Adams, 23 Dec 2026). Team access sets the profile's role (lib/admin-access-server.ts). Contractors and
// households aren't marked on accounts: the rules say so, and a person checks before any prize is paid.
export const isStaffRole = (role: unknown) => role === "admin" || role === "staff";
export async function linkSignups(db: Firestore, hostUid: string): Promise<Set<string>> {
  const s = await db.collection("referrals").where("referredBy", "==", hostUid).select("referredAt").limit(50_000).get();
  return linkBursts(s.docs.map((d) => ({ uid: d.id, at: Date.parse(String(d.data().referredAt ?? "")) })));
}

// ── Enrolling and the influencer's own counts ──
export async function enrol(db: Firestore, me: { uid: string; emailVerified: boolean }, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<EntryDoc> {
  const s = await challengeSettings(db);
  if (!s.open) throw new ChallengeError(409, "The challenge isn't open yet.");
  if (!me.emailVerified) throw new ChallengeError(403, "Verify your email first, then enrol.");
  const u = (await db.doc(`users/${me.uid}`).get()).data();
  if (!u?.username) throw new ChallengeError(409, "Choose a username first: your followers find you by it.");
  if (u.suspended === true) throw new ChallengeError(403, "Your account can't enrol right now.");
  if (u.teen === true || u.kid === true || me.uid.startsWith("kid_")) throw new ChallengeError(403, "The challenge is for adults (18 and over).");
  if (isStaffRole(u.role)) throw new ChallengeError(403, "NotesApp staff and contractors can't take part in the challenge.");
  const ref = entryRef(db, me.uid);
  const entry = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as EntryDoc | undefined;
    if (cur) return cur;
    const e: EntryDoc = { uid: me.uid, username: String(u.username), enrolledAt: now.toISOString(), status: "enrolled", views: 0, followers: 0, followersFlagged: 0, followersHeld: 0, followersPending: 0 };
    t.set(ref, e);
    return e;
  });
  await recountEntry(db, me.uid, now, deps).catch((e) => console.error("[challenge] first count", e));
  return ((await ref.get()).data() as EntryDoc) ?? entry;
}

// All-time views across what a member publishes: journals, profile, store items and courses (the daily owner rollup), Media posts,
// NotesCube videos and NotesDrama series. The rollup started on its first day, so older journal views aren't in it. Counted and stored by
// lib/view-totals-server.ts, which the profiles show, so a member never sees two totals.
export const allTimeViews = (db: Firestore, uid: string, now = new Date()): Promise<number> => countViewTotals(db, uid, now).then((t) => t.total);

const FOLLOW_BATCH = 1000;
const PENDING_BATCH = 500;
// New follows since the last count are listed; pending followers (too new to count yet) are checked again. Each follower is decided once.
export async function recountEntry(db: Firestore, uid: string, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<EntryDoc> {
  const s = await challengeSettings(db);
  const ref = entryRef(db, uid);
  const e = (await ref.get()).data() as EntryDoc | undefined;
  if (!e) throw new ChallengeError(404, "Not enrolled.");
  const views = await allTimeViews(db, uid, now);
  // 1. Follows since the cursor (or since enrolling).
  const since = e.cursor ?? e.enrolledAt;
  const fresh = await db.collection("follows").where("username", "==", e.username).where("followedAt", ">", since).orderBy("followedAt").limit(FOLLOW_BATCH).get();
  const fol = db.collection(`challengeEntries/${uid}/followers`);
  let cursor = since;
  if (!fresh.empty) {
    const b = db.batch();
    for (const d of fresh.docs) {
      const f = d.data();
      const fuid = String(f.followerUid ?? "");
      if (!fuid || fuid === uid) continue;
      b.set(fol.doc(fuid), { status: "pending", followedAt: String(f.followedAt ?? ""), at: now.toISOString() }, { merge: true });
      cursor = String(f.followedAt ?? cursor);
    }
    await b.commit();
  }
  // 2. Decide the pending ones.
  const pend = await fol.where("status", "==", "pending").limit(PENDING_BATCH).get();
  let dCounted = 0, dFlagged = 0, dHeld = 0;
  if (!pend.empty) {
    const ids = pend.docs.map((d) => d.id);
    const [accts, refs, follows, isThrowaway, bursts] = await Promise.all([
      accountsOf(db, ids, deps), getMany(db, ids.map((f) => `referrals/${f}`)), getMany(db, ids.map((f) => `follows/${f}_${e.username}`)), throwawayCheck(db), linkSignups(db, uid),
    ]);
    const [bank, dev] = await Promise.all([linkedTo(db, uid, ids), deviceSignals(db, uid, ids, now)]);
    const linked = new Set([...bank, ...dev.linked]);
    const b = db.batch();
    for (const d of pend.docs) {
      const fuid = d.id;
      const a = accts.get(fuid)!;
      const follow = follows.get(`follows/${fuid}_${e.username}`);
      if (!follow) { b.update(d.ref, { status: "not", why: "unfollowed", at: now.toISOString() }); continue; }
      const kind = newFollowerKind({ createdAt: a.createdAt, followedAt: String(follow.followedAt ?? ""), referredBy: refs.get(`referrals/${fuid}`)?.referredBy }, e, s);
      if (!kind) { b.update(d.ref, { status: "not", why: "existing_member", at: now.toISOString() }); continue; }
      const ex = excluded(a, { hostUid: uid, linked: linked.has(fuid), at: now, minAgeDays: s.accountAgeDays });
      if (ex === "new_account") continue; // checked again next time
      if (ex) { b.update(d.ref, { status: "not", why: ex, at: now.toISOString() }); continue; }
      // An unverified email may still be verified: wait up to 30 days from sign-up before holding it out for that alone.
      const young = !a.createdAt || now.getTime() - Date.parse(a.createdAt) < daysMs(30);
      if (!a.emailVerified && young) continue;
      const signals = accountSignals(a, isThrowaway);
      if (bursts.has(fuid)) signals.push("linkBurst");
      if (dev.shared.has(fuid)) signals.push("sharedDevice");
      if (dev.burst.has(fuid)) signals.push("networkBurst");
      const v = verdictFor(score(signals), s);
      b.update(d.ref, { status: v === "counts" ? "counted" : v, signals, via: kind, at: now.toISOString() });
      if (v === "held") dHeld++; else { dCounted++; if (v === "flagged") dFlagged++; }
    }
    await b.commit();
  }
  const pendingLeft = (await fol.where("status", "==", "pending").count().get()).data().count;
  const next = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as EntryDoc;
    const n: EntryDoc = { ...cur, views, followers: cur.followers + dCounted, followersFlagged: cur.followersFlagged + dFlagged, followersHeld: cur.followersHeld + dHeld, followersPending: pendingLeft, cursor, countedAt: now.toISOString() };
    t.set(ref, n);
    return n;
  });
  if (next.status === "enrolled" && unlocked(next, s)) await unlockEntry(db, next, now);
  return (await ref.get()).data() as EntryDoc;
}
// At the bar, the counted followers are checked once more (still following); then the entry is unlocked.
async function unlockEntry(db: Firestore, e: EntryDoc, now: Date) {
  const s = await challengeSettings(db);
  const fol = db.collection(`challengeEntries/${e.uid}/followers`);
  const counted = await fol.where("status", "in", ["counted", "flagged"]).select().get();
  const ids = counted.docs.map((d) => d.id);
  const follows = await getMany(db, ids.map((f) => `follows/${f}_${e.username}`));
  const gone = ids.filter((f) => !follows.get(`follows/${f}_${e.username}`));
  for (let i = 0; i < gone.length; i += 400) {
    const b = db.batch();
    gone.slice(i, i + 400).forEach((f) => b.update(fol.doc(f), { status: "not", why: "unfollowed", at: now.toISOString() }));
    await b.commit();
  }
  const followers = ids.length - gone.length;
  const ok = unlocked({ views: e.views, followers }, s);
  await entryRef(db, e.uid).update({ followers, ...(ok ? { status: "unlocked", unlockedAt: now.toISOString() } : {}) });
  if (ok) await notifyBell({ uid: e.uid, type: "challenge", linkHref: "/profile/challenge", message: `You've unlocked the #1MillionNairaNotesAppChallenge: from now on your lives count. Bring ${s.liveBar.toLocaleString("en-NG")} members into one live to open the ₦1,000,000 giveaway.` }).catch(() => {});
}

// ── Watch time in a live (called from lib/rooms-server.ts) ──
// A relay listener's beat adds the time since their last beat (at most a minute) to their people doc; leaving keeps it in watchTime.
export const beatWatchMs = (seenIso: string | undefined, now: Date) => {
  const gap = seenIso ? now.getTime() - Date.parse(seenIso) : NaN;
  return Number.isFinite(gap) && gap > 0 && gap <= 60_000 ? gap : 0;
};
export async function keepWatchTime(db: Firestore, roomId: string, uid: string, ms: number) {
  if (ms > 0) await db.doc(`communityRooms/${roomId}/watchTime/${uid}`).set({ ms: FieldValue.increment(ms) }, { merge: true });
}

type Watch = { ms: number; first?: number };
export async function watchOf(db: Firestore, roomId: string, now: Date): Promise<Map<string, Watch>> {
  const ref = db.doc(`communityRooms/${roomId}`);
  const [lt, wt, ppl] = await Promise.all([ref.collection("listenTime").get(), ref.collection("watchTime").get(), ref.collection("people").select("watchMs", "at").get()]);
  const out = new Map<string, Watch>();
  const add = (uid: string, ms: number) => out.set(uid, { ms: (out.get(uid)?.ms ?? 0) + ms });
  for (const d of lt.docs) { const t = d.data() as ListenTime; add(d.id, (t.ms ?? 0) + (t.open && t.openAt ? Math.max(0, now.getTime() - t.openAt) : 0)); }
  for (const d of wt.docs) add(d.id, Number(d.data().ms) || 0);
  for (const d of ppl.docs) add(d.id, Number(d.data().watchMs) || 0);
  return out;
}

// ── Counting a live ──
// While a live by an unlocked influencer is on (the host's beat, every few minutes) and once after it ends (the cron). Before enough
// people have watched long enough, only the raw number is written; at the bar, every viewer is checked and a win is recorded.
export async function challengeLiveFor(db: Firestore, r: Pick<RoomDoc, "hostUid">): Promise<boolean> {
  const s = await challengeSettings(db);
  if (!s.open) return false;
  const e = (await entryRef(db, r.hostUid).get()).data() as EntryDoc | undefined;
  return e?.status === "unlocked";
}
// The host's beat: at most every liveCheckMinutes. The first look decides whether this live is a challenge live at all (one read).
export async function maybeCheckLive(db: Firestore, roomId: string, r: RoomDoc, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<void> {
  if (r.challenge === false || r.status !== "live" || r.mode !== "relay") return;
  const s = await challengeSettings(db);
  if (r.challengeAt && now.getTime() - Date.parse(r.challengeAt) < s.liveCheckMinutes * 60_000) return;
  const ref = db.doc(`communityRooms/${roomId}`);
  if (r.challenge === undefined) {
    const yes = await challengeLiveFor(db, r);
    await ref.update({ challenge: yes, challengeAt: now.toISOString() });
    if (!yes) return;
  } else await ref.update({ challengeAt: now.toISOString() });
  if ((await db.doc(`challengeWins/${roomId}`).get()).exists) return; // already won: counted again after it ends
  await countLive(db, roomId, now, false, deps);
}
// The end of a challenge live (lib/rooms-server.ts endRoom, before people/ and chat/ are deleted): watch time and comments are kept,
// and the cron counts it.
export async function keepAtEnd(db: Firestore, roomId: string, r: RoomDoc, now: Date): Promise<void> {
  if (r.challenge !== true) return;
  const s = await challengeSettings(db);
  const ref = db.doc(`communityRooms/${roomId}`);
  const ppl = await ref.collection("people").select("watchMs").get();
  for (let i = 0; i < ppl.docs.length; i += 400) {
    const b = db.batch();
    for (const d of ppl.docs.slice(i, i + 400)) { const ms = Number(d.data().watchMs) || 0; if (ms > 0) b.set(ref.collection("watchTime").doc(d.id), { ms: FieldValue.increment(ms) }, { merge: true }); }
    await b.commit();
  }
  const from = now.getTime() - s.pickWindowMinutes * 60_000;
  const chat = await ref.collection("chat").select("from", "text", "at").limit(20_000).get();
  const msgs = chat.docs.map((d) => ({ from: String(d.data().from ?? ""), text: String(d.data().text ?? ""), at: Date.parse(String(d.data().at ?? "")) })).filter((m) => m.from);
  const late: Record<string, number> = {};
  for (const m of msgs) if (m.at >= from) late[m.from] = (late[m.from] ?? 0) + 1;
  await ref.collection("challenge").doc("chat").set({ late, repeated: [...repeatedComments(msgs)], windowFrom: new Date(from).toISOString(), at: now.toISOString() });
  await ref.update({ challengeFinal: "due" });
}

// The gifts sent during one live (gifts/{reference}, written when a gift payment is confirmed; lib/payments.ts).
async function liveGifts(db: Firestore, roomId: string): Promise<{ fromUid: string; toUid: string; kobo: number }[]> {
  const snap = await db.collection("gifts").where("liveId", "==", roomId).select("fromUid", "toUid", "amountKobo").limit(20_000).get();
  return snap.docs.map((d) => ({ fromUid: String(d.data().fromUid ?? ""), toUid: String(d.data().toUid ?? ""), kobo: Number(d.data().amountKobo) || 0 }));
}
type ViewerRow = { uid: string; via?: "gift"; verdict: Verdict | "excluded"; excluded?: string; points: number; signals: Signal[]; watchMs: number; follower: boolean; shares: number; likes: number; comments: number };
async function countLive(db: Firestore, roomId: string, now: Date, final: boolean, deps: ChallengeDeps = liveChallengeDeps): Promise<{ counted: number; won: boolean }> {
  const s = await challengeSettings(db);
  const ref = db.doc(`communityRooms/${roomId}`);
  const r = (await ref.get()).data() as RoomDoc | undefined;
  if (!r) return { counted: 0, won: false };
  const watch = await watchOf(db, roomId, now);
  const longEnough = [...watch.entries()].filter(([uid, w]) => uid !== r.hostUid && w.ms >= s.watchMinutes * 60_000);
  // Gifts toward the win, only while the switch is on: people who gifted the host enough in this live and didn't count by watching.
  const gifted = s.giftsCount ? giftCandidates(await liveGifts(db, roomId), r.hostUid, new Set(longEnough.map(([u]) => u)), s) : [];
  const raw = longEnough.length + Math.min(gifted.length, s.giftViewersMax);
  if (!final && raw < s.liveBar) { await ref.update({ challengeRaw: raw, challengeBar: s.liveBar }); return { counted: 0, won: false }; }
  const giftOnly = new Set(gifted);
  const ids = [...longEnough.map(([u]) => u), ...gifted];
  const started = new Date(r.createdAt);
  const hostUsername = String(r.profile?.hostUsername || r.hostUsername || "");
  const [accts, bank, dev, isThrowaway, bursts, chatKept, chatLive, marks, follows] = await Promise.all([
    accountsOf(db, ids, deps), linkedTo(db, r.hostUid, ids), deviceSignals(db, r.hostUid, ids, now), throwawayCheck(db), linkSignups(db, r.hostUid),
    ref.collection("challenge").doc("chat").get().then((d) => d.data()),
    final ? Promise.resolve(null) : ref.collection("chat").select("from", "text").limit(20_000).get(),
    final ? ref.collection("marks").get() : Promise.resolve(null),
    final && hostUsername ? getMany(db, ids.map((u) => `follows/${u}_${hostUsername}`)) : Promise.resolve(new Map()),
  ]);
  const linked = new Set([...bank, ...dev.linked]);
  const repeated = new Set<string>(chatKept?.repeated ?? (chatLive ? [...repeatedComments(chatLive.docs.map((d) => ({ from: String(d.data().from ?? ""), text: String(d.data().text ?? "") })))] : []));
  const same = identicalWatch(new Map(longEnough.map(([u, w]) => [u, w.ms])));
  const from = r.endedAt ? Date.parse(r.endedAt) - s.pickWindowMinutes * 60_000 : 0;
  const late = (chatKept?.late ?? {}) as Record<string, number>;
  const lateMark = new Map<string, number>();
  for (const d of marks?.docs ?? []) { const at = Date.parse(String(d.data().at ?? "")); if (at >= from) lateMark.set(d.id, 1); }
  const rows: ViewerRow[] = [];
  const tally = { counted: 0, flagged: 0, held: 0, excluded: 0 };
  let byGift = 0;
  for (const uid of ids) {
    const w = { ms: watch.get(uid)?.ms ?? 0 };
    const viaGift = giftOnly.has(uid);
    const a = accts.get(uid)!;
    const ex0 = excluded(a, { hostUid: r.hostUid, linked: linked.has(uid), at: started, minAgeDays: s.accountAgeDays });
    const ex = ex0 ?? (viaGift && byGift >= s.giftViewersMax ? "gift_cap" : null);
    const base = { uid, watchMs: w.ms, ...(viaGift ? { via: "gift" as const } : {}), follower: !!follows.get(`follows/${uid}_${hostUsername}`), shares: lateMark.get(`share_${uid}`) ?? 0, likes: lateMark.get(`like_${uid}`) ?? 0, comments: late[uid] ?? 0 };
    if (ex) { tally.excluded++; rows.push({ ...base, verdict: "excluded", excluded: ex, points: 0, signals: [] }); continue; }
    const signals = accountSignals(a, isThrowaway);
    if (bursts.has(uid)) signals.push("linkBurst");
    if (dev.shared.has(uid)) signals.push("sharedDevice");
    if (dev.burst.has(uid)) signals.push("networkBurst");
    if (same.has(uid)) signals.push("identicalWatch");
    if (repeated.has(uid)) signals.push("repeatedComment");
    const points = score(signals);
    const v = verdictFor(points, s);
    if (v === "held") tally.held++; else { tally.counted++; if (v === "flagged") tally.flagged++; if (viaGift) byGift++; }
    rows.push({ ...base, verdict: v, points, signals });
  }
  await ref.update({ challengeCount: tally.counted, challengeRaw: raw, challengeBar: s.liveBar, ...(s.giftsCount ? { challengeByGift: byGift } : {}) });
  const winRef = db.doc(`challengeWins/${roomId}`);
  let won = (await winRef.get()).exists;
  if (!won && tally.counted >= s.liveBar) won = await recordWin(db, roomId, r, hostUsername, tally, now);
  if (won) {
    const review = liveReview(tally, s);
    await winRef.update({ counted: tally.counted, flagged: tally.flagged, held: tally.held, excluded: tally.excluded, review, final, ...(final && r.endedAt ? { endedAt: r.endedAt } : {}) });
    if (review !== "ok") await sendToReview(db, roomId, review, now);
    if (final) await holdWin(db, roomId, await winHoldReasons(db, roomId, r).catch(() => ["the checks on the live couldn't run"]));
    // Every viewer's verdict is kept for the review queue (admins only), and the influencer's pick list from it.
    for (let i = 0; i < rows.length; i += 400) {
      const b = db.batch();
      rows.slice(i, i + 400).forEach((v) => b.set(winRef.collection("viewers").doc(v.uid), { ...v, eligible: final && v.verdict === "counts" && v.follower, at: now.toISOString() }));
      await b.commit();
    }
  }
  if (final) await ref.update({ challengeFinal: "done" });
  return { counted: tally.counted, won };
}

// A win: one per influencer ever, the first monthlySlots of the month by when they reached the bar; after that, waitlisted (recorded,
// not paid, and their one win isn't used).
async function recordWin(db: Firestore, roomId: string, r: RoomDoc, hostUsername: string, t: { counted: number; flagged: number; held: number; excluded: number }, now: Date): Promise<boolean> {
  const s = await challengeSettings(db);
  const month = lagosMonth(now);
  const winRef = db.doc(`challengeWins/${roomId}`);
  const monthRef = db.doc(`challengeMonths/${month}`);
  const eRef = entryRef(db, r.hostUid);
  const made = await db.runTransaction(async (tx) => {
    const [w, m, e] = await Promise.all([tx.get(winRef), tx.get(monthRef), tx.get(eRef)]);
    const entry = e.data() as EntryDoc | undefined;
    if (w.exists || !entry || entry.status !== "unlocked") return null;
    const taken = Number(m.data()?.taken ?? 0);
    const paid = taken < s.monthlySlots;
    const win: WinDoc = {
      id: roomId, hostUid: r.hostUid, hostUsername, title: String(r.title ?? ""), month, startedAt: r.createdAt, qualifiedAt: now.toISOString(),
      ...t, review: liveReview(t, s), status: paid ? "open" : "waitlisted", slot: paid ? taken + 1 : null, final: false, announced: false,
    };
    tx.set(winRef, win);
    if (paid) {
      tx.set(monthRef, { month, taken: taken + 1, wins: FieldValue.arrayUnion(roomId) }, { merge: true });
      tx.update(eRef, { status: "won", wonAt: now.toISOString(), winId: roomId });
    }
    return win;
  });
  if (!made) return false;
  statusCache.invalidate();
  if (made.status === "waitlisted") {
    await notifyBell({ uid: r.hostUid, type: "challenge", linkHref: "/profile/challenge", message: `Your live reached ${s.liveBar.toLocaleString("en-NG")} counted viewers, but this month's ${s.monthlySlots} paid places are taken. Your win is still yours to try for next month.` }).catch(() => {});
    return true;
  }
  const hold = await winHoldReasons(db, roomId, r).catch(() => ["the checks on the live couldn't run"]);
  if (hold.length) await holdWin(db, roomId, hold);
  else if (made.review === "ok") await openPrizes(db, made, now);
  await notifyBell({ uid: r.hostUid, type: "challenge", linkHref: "/profile/challenge", message: `Your live reached ${s.liveBar.toLocaleString("en-NG")} counted viewers: the ₦1,000,000 giveaway is open. Check your identity and pick your followers in your challenge dashboard.`, pin: { key: `win_${roomId}`, title: "Your ₦1,000,000 giveaway is open", text: "Check your identity and pick your followers.", act: "Open" } }).catch(() => {});
  return true;
}
async function sendToReview(db: Firestore, winId: string, review: LiveReview, now: Date) {
  const ref = db.doc(`challengeWins/${winId}`);
  const w = (await ref.get()).data() as WinDoc;
  if (w.status === "open" && !w.note) await ref.update({ status: "review" });
  if (review === "pause") await entryRef(db, w.hostUid).update({ status: "paused", reason: "More than half of a live's viewers were held out by the checks.", statusBy: "system" }).catch(() => {});
  // Prizes not yet granted wait while it's reviewed.
  void now;
}

// The influencer's two prizes, created when the win is open (at once, or when an admin clears a review).
async function openPrizes(db: Firestore, w: WinDoc, now: Date) {
  const s = await challengeSettings(db);
  const expiresAt = new Date(now.getTime() + daysMs(s.claimDays)).toISOString();
  const holdUntil = new Date(Date.parse(w.qualifiedAt) + daysMs(s.cashHoldDays)).toISOString();
  const b = db.batch();
  const mk = (kind: PrizeKind, kobo: number, extra: Partial<PrizeDoc> = {}): PrizeDoc => ({ id: `${w.id}_${kind}`, winId: w.id, uid: w.hostUid, username: w.hostUsername, kind, kobo, status: "waiting_identity", createdAt: now.toISOString(), expiresAt, ...extra });
  for (const p of [mk("credit", s.creditKobo), mk("cash", s.cashKobo, { holdUntil })]) b.create(db.doc(`challengePrizes/${p.id}`), p);
  await b.commit().catch((e) => { if (!/already exists/i.test(String(e?.message))) throw e; });
  await settleUid(db, w.hostUid, now);
}

// ── Holding back (security playbook, 22 Dec 2026: prize-eligible content fails closed; good standing is checked again at payout) ──
// A winning live is checked as it wins and again at the final count: its title and poster through the content check, which here acts on
// nothing (no strike, nothing taken down) and only decides whether a person looks first; an end by Trust & safety; the host stopped from
// going live; open reports on the host. Anything found, or a check that couldn't run, sends the win to review: its prizes wait.
export async function winHoldReasons(db: Firestore, roomId: string, r: Pick<RoomDoc, "hostUid" | "title" | "poster">): Promise<string[]> {
  const out: string[] = [];
  const poster = typeof r.poster === "string" && /^https:\/\//.test(r.poster) ? [r.poster] : [];
  const check = await checkOnly(db, { uid: r.hostUid, text: String(r.title ?? ""), pictures: poster }).catch(() => "down" as const);
  if (check === "hold") out.push("the live's title or poster needs a person to look at it");
  else if (check !== "pass") out.push("the content check couldn't run on the live's title and poster");
  const [ended, blocked, reports] = await Promise.all([
    db.collection("liveSafetyLog").where("roomId", "==", roomId).where("op", "==", "end").limit(1).get(),
    db.doc(`liveBlocks/${r.hostUid}`).get(),
    db.collection("contentReports").where("targetUid", "==", r.hostUid).where("status", "==", "open").limit(20).get(),
  ]);
  if (!ended.empty) out.push("Trust & safety ended this live");
  if (blocked.exists) out.push("the host is stopped from going live");
  if (!reports.empty) out.push(`${reports.size} open report${reports.size === 1 ? "" : "s"} on the host`);
  return out;
}
async function holdWin(db: Firestore, winId: string, reasons: string[]) {
  if (!reasons.length) return;
  const ref = db.doc(`challengeWins/${winId}`);
  const w = (await ref.get()).data() as WinDoc | undefined;
  // A win a person has already cleared (it carries their note) stays cleared.
  if (w?.status === "open" && !w.note) await ref.update({ status: "review", holdReasons: reasons });
}
// Good standing, checked again whenever a prize is granted or its cash approved: not suspended, posting not paused or closed, no content
// strike still counting, no open report, not stopped from going live, and (for an influencer) not paused or disqualified in the challenge.
export async function standingReasons(db: Firestore, uid: string, now = new Date()): Promise<string[]> {
  const [u, st, entry, blocked, reports, cs] = await Promise.all([
    db.doc(`users/${uid}`).get(), db.doc(`contentStanding/${uid}`).get(), entryRef(db, uid).get(), db.doc(`liveBlocks/${uid}`).get(),
    db.collection("contentReports").where("targetUid", "==", uid).where("status", "==", "open").limit(20).get(), getCheckSettings(db),
  ]);
  const out: string[] = [];
  if (u.data()?.suspended === true) out.push("the account is suspended");
  if (isStaffRole(u.data()?.role)) out.push("the account belongs to NotesApp staff, who can't win");
  const s = st.data() as Standing | undefined;
  if (s?.banned) out.push("posting is closed on the account");
  else if (s?.postingSuspendedUntil && Date.parse(s.postingSuspendedUntil) > now.getTime()) out.push("posting is paused on the account");
  const strikes = s?.strikes ? activeStrikes(s.strikes, now, cs.windowDays).length : 0;
  if (strikes) out.push(`${strikes} content strike${strikes === 1 ? "" : "s"} still counting`);
  if (!reports.empty) out.push(`${reports.size} open report${reports.size === 1 ? "" : "s"}`);
  if (blocked.exists) out.push("stopped from going live");
  const e = entry.data() as EntryDoc | undefined;
  if (e?.status === "paused" || e?.status === "disqualified") out.push(`${e.status} in the challenge`);
  return out;
}
async function needGoodStanding(db: Firestore, uid: string, now: Date) {
  const r = await standingReasons(db, uid, now);
  if (r.length) throw new ChallengeError(409, `Not in good standing, so it waits: ${r.join("; ")}.`);
}

// ── Identity (Dojah NIN and face match) ──
export async function identityPassed(db: Firestore, uid: string): Promise<boolean> {
  const [u, req, ch] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`badgeRequests/${uid}`).get(), db.doc(`challengeIdentity/${uid}`).get()]);
  if (u.data()?.goldBadge?.kind === "identity") return true;
  const r = req.data();
  if (r?.kind === "identity" && r.track !== "corporate" && r.dojah?.passed === true) return true;
  return ch.data()?.dojah?.passed === true;
}
// A winner or a picked follower starts the check here: no deposit and no gold application (the identity deposit is waived for the
// challenge). The Dojah webhook records the result on challengeIdentity/{uid} (app/api/dojah/webhook/route.ts).
export async function startIdentity(db: Firestore, uid: string, now = new Date()): Promise<{ url: string } | { passed: true }> {
  if (await identityPassed(db, uid)) return { passed: true };
  const open = await db.collection("challengePrizes").where("uid", "==", uid).where("status", "==", "waiting_identity").limit(1).get();
  if (open.empty) throw new ChallengeError(409, "You have no challenge prize waiting for an identity check.");
  const url = dojahWidgetUrl("personal", `na_${uid}`);
  if (!url) throw new ChallengeError(503, "Identity checks aren't set up yet. Try again later.");
  await db.doc(`challengeIdentity/${uid}`).set({ uid, startedAt: now.toISOString() }, { merge: true });
  return { url };
}
// The webhook: a result for a reference with no gold application, kept only if a challenge check was started.
export async function recordChallengeIdentity(db: Firestore, uid: string, dojah: { passed: boolean; terminal: boolean } & Record<string, unknown>): Promise<boolean> {
  const ref = db.doc(`challengeIdentity/${uid}`);
  const cur = (await ref.get()).data();
  if (!cur) return false;
  if (cur.dojah?.terminal && !dojah.terminal) return true;
  await ref.update({ dojah });
  return true;
}
// Any passed check (a gold application's or the challenge's): waiting prizes move on, and are granted when autoGrant is on.
export async function onIdentityPassed(db: Firestore, uid: string, now = new Date()): Promise<void> {
  await settleUid(db, uid, now);
}

// ── Prizes: where each stands, and granting ──
async function settleUid(db: Firestore, uid: string, now: Date) {
  const snap = await db.collection("challengePrizes").where("uid", "==", uid).get();
  const passed = await identityPassed(db, uid);
  const s = await challengeSettings(db);
  for (const d of snap.docs) {
    const p = d.data() as PrizeDoc;
    const win = (await db.doc(`challengeWins/${p.winId}`).get()).data() as WinDoc | undefined;
    if (win?.status !== "open") continue; // in review or cancelled: nothing moves
    const next = prizeStage(p, passed, now);
    if (next !== p.status) await d.ref.update({ status: next });
    if (next === "ready" && s.autoGrant && p.kind !== "cash") await grantPrize(db, "system", p.id, now).catch((e) => console.error("[challenge] auto grant", e));
    if (next === "ready" && p.status !== "ready") await notifyBell({ uid, type: "challenge", linkHref: "/profile/challenge", message: p.kind === "cash" ? "Your identity is checked. Your challenge cash is being processed." : `Your identity is checked. Your ${PRIZE_TEXT[p.kind]} ${s.autoGrant ? "is on its way" : "is being processed"}.` }).catch(() => {});
  }
}
// The cron: prizes past their claim window expire; ready ones are granted when autoGrant is on; due lives are counted; entries recounted.
export async function sweepChallenge(db: Firestore, now = new Date(), deps: ChallengeDeps = liveChallengeDeps): Promise<number> {
  let n = 0;
  const due = await db.collection("communityRooms").where("challengeFinal", "==", "due").limit(3).get();
  for (const d of due.docs) { await countLive(db, d.id, now, true, deps).catch((e) => console.error("[challenge] final count", d.id, e)); n++; }
  const open = await db.collection("challengePrizes").where("status", "in", ["waiting_identity", "ready"]).limit(200).get();
  for (const uid of new Set(open.docs.map((d) => String(d.data().uid)))) { await settleUid(db, uid, now).catch((e) => console.error("[challenge] settle", e)); n++; }
  const s = await challengeSettings(db);
  if (s.open) {
    const entries = await db.collection("challengeEntries").where("status", "==", "enrolled").limit(200).get();
    const stale = entries.docs.map((d) => d.data() as EntryDoc).filter((e) => !e.countedAt || now.getTime() - Date.parse(e.countedAt) > 3_600_000).slice(0, 10);
    for (const e of stale) { await recountEntry(db, e.uid, now, deps).catch((err) => console.error("[challenge] recount", e.uid, err)); n++; }
  }
  return n;
}

// Granting a ready credit or follower prize: NotesApp Credit (or Bonus Credits) and the badge month, once (the wallet line's id is fixed).
export async function grantPrize(db: Firestore, by: string, id: unknown, now = new Date()): Promise<PrizeDoc> {
  const s = await challengeSettings(db);
  const ref = db.doc(`challengePrizes/${String(id ?? "")}`);
  const p0 = (await ref.get()).data() as PrizeDoc | undefined;
  if (!p0) throw new ChallengeError(404, "Prize not found.");
  if (p0.kind === "cash") throw new ChallengeError(409, "Cash is approved into the payout ledger, not granted.");
  if (p0.status === "granted") return p0;
  const win = (await db.doc(`challengeWins/${p0.winId}`).get()).data() as WinDoc | undefined;
  if (win?.status !== "open") throw new ChallengeError(409, "This win is in review or cancelled.");
  if (!(await identityPassed(db, p0.uid))) throw new ChallengeError(409, "Their identity check hasn't passed yet.");
  await needGoodStanding(db, p0.uid, now);
  await db.runTransaction(async (t: Transaction) => {
    const [pd, wd, ud] = await Promise.all([t.get(ref), t.get(walletDoc(db, p0.uid)), t.get(db.doc(`users/${p0.uid}`))]);
    const p = pd.data() as PrizeDoc;
    if (p.status === "granted") return;
    if (p.status !== "ready" && p.status !== "waiting_identity") throw new ChallengeError(409, `This prize is ${PRIZE_STATUS_TEXT[p.status].toLowerCase()}.`);
    const u = ud.data() ?? {};
    const walletId = `chal_${p.id}`;
    if (p.kind === "credit") {
      earnInTx(t, db, { uid: p.uid, walletData: wd.data(), creditKobo: p.kobo, bonusKobo: 0, label: "#1MillionNairaNotesAppChallenge prize", kind: "challenge", id: walletId, now });
      if (s.badgeMonths > 0) {
        t.set(db.doc(`users/${p.uid}`), { goldBadge: u.goldBadge?.kind === "identity" ? u.goldBadge : { kind: "identity", track: "personal", grantedAt: now.toISOString() }, goldUntil: addMonths(u.goldUntil, now, s.badgeMonths) }, { merge: true });
        logBadgeIn(db, t, { uid: p.uid, badge: "gold", action: "given", how: "challenge", goldKind: "identity", byUid: by, byName: by === "system" ? "" : "Admin", ref: `challengePrizes/${p.id}`, note: `${s.badgeMonths} free month(s) for winning the challenge` });
      }
    } else {
      grantBonus(t, db, p.uid, wd.data(), p.kobo, "#1MillionNairaNotesAppChallenge: picked by the influencer", walletId, now, "challenge");
      if (s.badgeMonths > 0) {
        t.set(db.doc(`users/${p.uid}`), { badgeUntil: addMonths(u.badgeUntil, now, s.badgeMonths) }, { merge: true });
        logBadgeIn(db, t, { uid: p.uid, badge: "maroon", action: "given", how: "challenge", byUid: by, byName: by === "system" ? "" : "Admin", ref: `challengePrizes/${p.id}`, note: `${s.badgeMonths} free month(s), picked in the challenge` });
      }
    }
    t.update(ref, { status: "granted", grantedAt: now.toISOString(), grantedBy: by });
  });
  await log(db, by, "grant", { prize: p0.id, uid: p0.uid, kobo: p0.kobo }, now);
  await notifyBell({ uid: p0.uid, type: "challenge", linkHref: "/profile/wallet", message: p0.kind === "credit" ? `${naira(p0.kobo)} in NotesApp Credit and your free gold ✔ month are in your account.` : `${naira(p0.kobo)} in Bonus Credits and a free maroon ✔ month are in your account, from @${win.hostUsername}'s live.` }).catch(() => {});
  return (await ref.get()).data() as PrizeDoc;
}
// The cash: an admin approves it into the payout ledger as a held entry that needs approval; Finance releases it in Admin → Payments.
// Nothing here sends money.
export async function approveCash(db: Firestore, by: string, id: unknown, now = new Date()): Promise<PrizeDoc> {
  const ref = db.doc(`challengePrizes/${String(id ?? "")}`);
  const p0 = (await ref.get()).data() as PrizeDoc | undefined;
  if (!p0 || p0.kind !== "cash") throw new ChallengeError(404, "Cash prize not found.");
  if (p0.status === "paid") return p0;
  const win = (await db.doc(`challengeWins/${p0.winId}`).get()).data() as WinDoc | undefined;
  if (win?.status !== "open") throw new ChallengeError(409, "This win is in review or cancelled.");
  if (!(await identityPassed(db, p0.uid))) throw new ChallengeError(409, "Their identity check hasn't passed yet.");
  await needGoodStanding(db, p0.uid, now);
  const stage = prizeStage(p0, true, now);
  if (!cashSendable({ status: stage, holdUntil: p0.holdUntil }, now)) throw new ChallengeError(409, p0.holdUntil && now.getTime() < Date.parse(p0.holdUntil) ? `The hold runs until ${p0.holdUntil.slice(0, 10)}.` : `This prize is ${PRIZE_STATUS_TEXT[p0.status].toLowerCase()}.`);
  const ledgerId = `challenge_${p0.id}`;
  const { netKobo, vatKobo } = cashAfterVat(p0.kobo, (await challengeSettings(db)).vatPct);
  await db.runTransaction(async (t) => {
    const p = (await t.get(ref)).data() as PrizeDoc;
    if (p.status === "paid") return;
    t.set(db.doc(`ledger/${ledgerId}`), {
      reference: ledgerId, kind: "challenge", publisherUid: p.uid, publisherUsername: p.username, payerUid: p.uid,
      grossKobo: netKobo, commissionKobo: 0, netKobo, prizeKobo: p.kobo, vatKobo, status: "held", releaseAfter: now.toISOString(), createdAt: now.toISOString(), needsApproval: true,
    });
    t.update(ref, { status: "paid", grantedAt: now.toISOString(), grantedBy: by, ledgerId, netKobo, vatKobo });
  });
  await log(db, by, "approve_cash", { prize: p0.id, uid: p0.uid, kobo: p0.kobo, netKobo, vatKobo, ledgerId }, now);
  await notifyBell({ uid: p0.uid, type: "challenge", linkHref: "/profile/challenge", message: `Your challenge cash is approved: ${naira(netKobo)} to your bank account (${naira(p0.kobo)} less ${naira(vatKobo)} VAT).` }).catch(() => {});
  return (await ref.get()).data() as PrizeDoc;
}
export async function cancelPrize(db: Firestore, by: string, id: unknown, note: unknown, now = new Date()): Promise<void> {
  const ref = db.doc(`challengePrizes/${String(id ?? "")}`);
  const why = String(note ?? "").trim().slice(0, 300);
  if (!why) throw new ChallengeError(400, "Say why it's cancelled.");
  await db.runTransaction(async (t) => {
    const p = (await t.get(ref)).data() as PrizeDoc | undefined;
    if (!p) throw new ChallengeError(404, "Prize not found.");
    if (p.status === "granted" || p.status === "paid") throw new ChallengeError(409, "It's already granted. Take it back from the member's wallet or the payout ledger instead.");
    t.update(ref, { status: "cancelled", note: why });
  });
  await log(db, by, "cancel_prize", { prize: String(id), note: why }, now);
}

// ── The influencer's picks ──
export async function pickList(db: Firestore, uid: string, winId: string): Promise<(PickCandidate & { username: string })[]> {
  const w = (await db.doc(`challengeWins/${winId}`).get()).data() as WinDoc | undefined;
  if (!w || w.hostUid !== uid) throw new ChallengeError(404, "Win not found.");
  if (!w.final) return [];
  const snap = await db.collection(`challengeWins/${winId}/viewers`).where("eligible", "==", true).limit(5000).get();
  const rows = snap.docs.map((d) => d.data() as ViewerRow);
  const users = await getMany(db, rows.map((r) => `users/${r.uid}`));
  return rankPicks(rows.map((r) => ({ uid: r.uid, shares: r.shares, likes: r.likes, comments: r.comments, watchMs: r.watchMs, username: String(users.get(`users/${r.uid}`)?.username ?? ""), name: String(users.get(`users/${r.uid}`)?.displayName ?? "") }))).slice(0, 300);
}
export async function savePicks(db: Firestore, uid: string, winId: unknown, picks: unknown, now = new Date()): Promise<{ picked: number; kobo: number }> {
  const s = await challengeSettings(db);
  const id = String(winId ?? "");
  const winRef = db.doc(`challengeWins/${id}`);
  const w = (await winRef.get()).data() as WinDoc | undefined;
  if (!w || w.hostUid !== uid) throw new ChallengeError(404, "Win not found.");
  if (w.status !== "open") throw new ChallengeError(409, w.status === "review" ? "Your win is being reviewed. You can pick once it's cleared." : "This win can't be picked from.");
  if (!w.final) throw new ChallengeError(409, "Your live is still being counted. Picks open once the count is final.");
  if (w.picksAt) throw new ChallengeError(409, "You've already picked your followers.");
  if (now.getTime() > Date.parse(w.qualifiedAt) + daysMs(s.claimDays)) throw new ChallengeError(409, "The 30-day window to pick has closed.");
  const eligible = new Set((await pickList(db, uid, id)).map((p) => p.uid));
  const clean = checkPicks(picks, eligible, s);
  if (typeof clean === "string") throw new ChallengeError(400, clean);
  const users = await getMany(db, clean.map((p) => `users/${p.uid}`));
  const expiresAt = new Date(now.getTime() + daysMs(s.claimDays)).toISOString();
  await db.runTransaction(async (t) => {
    const cur = (await t.get(winRef)).data() as WinDoc;
    if (cur.picksAt) throw new ChallengeError(409, "You've already picked your followers.");
    for (const p of clean) {
      const prize: PrizeDoc = { id: `${id}_f_${p.uid}`, winId: id, uid: p.uid, username: String(users.get(`users/${p.uid}`)?.username ?? ""), kind: "follower", kobo: p.kobo, status: "waiting_identity", createdAt: now.toISOString(), expiresAt };
      t.set(db.doc(`challengePrizes/${prize.id}`), prize);
    }
    t.update(winRef, { picksAt: now.toISOString() });
  });
  for (const p of clean) {
    await notifyBell({ uid: p.uid, type: "challenge", linkHref: "/profile/challenge", message: `@${w.hostUsername} picked you in their #1MillionNairaNotesAppChallenge live: ${naira(p.kobo)} in Bonus Credits and a free maroon ✔ month, once your identity is checked.` }).catch(() => {});
    await settleUid(db, p.uid, now).catch(() => {});
  }
  return { picked: clean.length, kobo: clean.reduce((n, p) => n + p.kobo, 0) };
}

// ── The private dashboard (numbers only: never who wasn't counted or why) ──
export type Dashboard = {
  open: boolean; settings: Pick<ChallengeSettings, "viewsBar" | "followersBar" | "liveBar" | "watchMinutes" | "monthlySlots" | "claimDays" | "followerMinKobo" | "followerMaxKobo" | "followersPoolKobo" | "accountAgeDays" | "cashHoldDays" | "vatPct">;
  entry: (Omit<EntryDoc, "cursor" | "statusBy"> & { statusText: string }) | null;
  month: { taken: number; slots: number };
  wins: { id: string; title: string; qualifiedAt: string; counted: number; status: WinStatus; final: boolean; picked: boolean; pickBy: string }[];
  prizes: { id: string; kind: PrizeKind; kobo: number; status: PrizeStatus; statusText: string; expiresAt: string; daysLeft: number; from?: string }[];
  identity: "passed" | "started" | "not_started";
  notCounted: number;
  inGoodStanding: boolean;
};
export async function dashboard(db: Firestore, uid: string, now = new Date()): Promise<Dashboard> {
  const s = await challengeSettings(db);
  const month = lagosMonth(now);
  const [e, m, wins, prizes, passed, ch, seen] = await Promise.all([
    entryRef(db, uid).get().then((d) => d.data() as EntryDoc | undefined), db.doc(`challengeMonths/${month}`).get(),
    db.collection("challengeWins").where("hostUid", "==", uid).get(), db.collection("challengePrizes").where("uid", "==", uid).get(),
    identityPassed(db, uid), db.doc(`challengeIdentity/${uid}`).get(), storedViewTotals(db, uid),
  ]);
  const { cursor: _c, statusBy: _b, ...entry } = e ?? ({} as EntryDoc);
  void _c; void _b;
  const winsById = new Map(wins.docs.map((d) => [d.id, d.data() as WinDoc]));
  const fromWins = await getMany(db, [...new Set(prizes.docs.map((d) => (d.data() as PrizeDoc).winId))].map((w) => `challengeWins/${w}`));
  return {
    open: s.open,
    settings: { viewsBar: s.viewsBar, followersBar: s.followersBar, liveBar: s.liveBar, watchMinutes: s.watchMinutes, monthlySlots: s.monthlySlots, claimDays: s.claimDays, followerMinKobo: s.followerMinKobo, followerMaxKobo: s.followerMaxKobo, followersPoolKobo: s.followersPoolKobo, accountAgeDays: s.accountAgeDays, cashHoldDays: s.cashHoldDays, vatPct: s.vatPct },
    // Views as their profile shows them now (the profile may have counted since the last hourly recount).
    entry: e ? { ...(entry as EntryDoc), views: seen?.total ?? e.views, statusText: ENTRY_TEXT[e.status] } : null,
    month: { taken: Number(m.data()?.taken ?? 0), slots: s.monthlySlots },
    wins: [...winsById.values()].sort((a, b) => b.qualifiedAt.localeCompare(a.qualifiedAt)).map((w) => ({ id: w.id, title: w.title, qualifiedAt: w.qualifiedAt, counted: w.counted, status: w.status, final: w.final, picked: !!w.picksAt, pickBy: new Date(Date.parse(w.qualifiedAt) + daysMs(s.claimDays)).toISOString() })),
    prizes: prizes.docs.map((d) => d.data() as PrizeDoc).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => ({
      id: p.id, kind: p.kind, kobo: p.kobo, status: p.status, statusText: PRIZE_STATUS_TEXT[p.status], expiresAt: p.expiresAt,
      daysLeft: Math.max(0, Math.ceil((Date.parse(p.expiresAt) - now.getTime()) / 86_400_000)),
      ...(p.kind === "follower" ? { from: String((fromWins.get(`challengeWins/${p.winId}`) as WinDoc | undefined)?.hostUsername ?? "") } : {}),
    })),
    identity: passed ? "passed" : ch.exists ? "started" : "not_started",
    inGoodStanding: !prizes.docs.some((d) => ["ready", "waiting_identity"].includes(String(d.data().status))) || !(await standingReasons(db, uid, now).catch(() => [])).length,
    notCounted: e ? e.followersHeld : 0,
  };
}

// ── Admin ──
export type AdminView = {
  settings: ChallengeSettings; month: { month: string; taken: number; slots: number };
  entries: (EntryDoc & { statusText: string })[];
  wins: (WinDoc & { prizes: PrizeDoc[] })[];
  log: { op: string; byUid: string; at: string; [k: string]: unknown }[];
  standing: Record<string, string[]>; // for each member with a prize still to grant: why it waits, if it does
};
export async function adminView(db: Firestore, now = new Date()): Promise<AdminView> {
  const s = await challengeSettings(db);
  const month = lagosMonth(now);
  const [m, entries, wins, prizes, logs] = await Promise.all([
    db.doc(`challengeMonths/${month}`).get(), db.collection("challengeEntries").limit(500).get(), db.collection("challengeWins").limit(200).get(),
    db.collection("challengePrizes").limit(2000).get(), db.collection("challengeLog").orderBy("at", "desc").limit(30).get(),
  ]);
  const byWin = new Map<string, PrizeDoc[]>();
  for (const d of prizes.docs) { const p = d.data() as PrizeDoc; byWin.set(p.winId, [...(byWin.get(p.winId) ?? []), p]); }
  const waiting = [...new Set(prizes.docs.map((d) => d.data() as PrizeDoc).filter((p) => p.status === "ready" || p.status === "waiting_identity").map((p) => p.uid))].slice(0, 200);
  const standing = Object.fromEntries(await Promise.all(waiting.map(async (uid) => [uid, await standingReasons(db, uid, now).catch(() => ["couldn't check"])] as const)));
  return {
    standing,
    settings: s, month: { month, taken: Number(m.data()?.taken ?? 0), slots: s.monthlySlots },
    entries: entries.docs.map((d) => d.data() as EntryDoc).map((e) => ({ ...e, statusText: ENTRY_TEXT[e.status] })).sort((a, b) => b.followers - a.followers),
    wins: wins.docs.map((d) => d.data() as WinDoc).sort((a, b) => b.qualifiedAt.localeCompare(a.qualifiedAt)).map((w) => ({ ...w, prizes: byWin.get(w.id) ?? [] })),
    log: logs.docs.map((d) => d.data() as AdminView["log"][number]),
  };
}
// One win's viewers for the review queue: every verdict with its reasons in words.
export async function adminViewers(db: Firestore, winId: unknown): Promise<{ uid: string; username: string; verdict: string; points: number; reasons: string[]; watchMinutes: number }[]> {
  const snap = await db.collection(`challengeWins/${String(winId ?? "")}/viewers`).where("verdict", "in", ["flagged", "held", "excluded"]).limit(3000).get();
  const rows = snap.docs.map((d) => d.data() as ViewerRow);
  const users = await getMany(db, rows.map((r) => `users/${r.uid}`));
  return rows.map((r) => ({ uid: r.uid, username: String(users.get(`users/${r.uid}`)?.username ?? ""), verdict: r.verdict, points: r.points, reasons: r.excluded ? [r.excluded.replace(/_/g, " ")] : r.signals.map((x) => SIGNAL_TEXT[x]), watchMinutes: Math.round(r.watchMs / 60_000) })).sort((a, b) => b.points - a.points);
}
// The review queue's decisions on a win: clear it (the prizes open), keep it in review, or cancel it (and say why).
export async function decideWin(db: Firestore, by: string, winId: unknown, decision: unknown, note: unknown, now = new Date()): Promise<WinDoc> {
  const id = String(winId ?? "");
  const ref = db.doc(`challengeWins/${id}`);
  const w = (await ref.get()).data() as WinDoc | undefined;
  if (!w) throw new ChallengeError(404, "Win not found.");
  const why = String(note ?? "").trim().slice(0, 300);
  if (decision === "clear") {
    if (w.status !== "review") throw new ChallengeError(409, "Only a win in review can be cleared.");
    await ref.update({ status: "open", note: why || "Cleared after review" });
    await openPrizes(db, { ...w, status: "open" }, now);
  } else if (decision === "review") {
    if (w.status !== "open") throw new ChallengeError(409, "Only an open win can be sent to review.");
    await ref.update({ status: "review", note: why || "Sent to review" });
  } else if (decision === "cancel") {
    if (!why) throw new ChallengeError(400, "Say why the win is cancelled.");
    if (w.status === "cancelled") throw new ChallengeError(409, "Already cancelled.");
    await ref.update({ status: "cancelled", note: why });
    const prizes = await db.collection("challengePrizes").where("winId", "==", id).get();
    for (const d of prizes.docs) { const p = d.data() as PrizeDoc; if (p.status === "waiting_identity" || p.status === "ready") await d.ref.update({ status: "cancelled", note: why }); }
    if (w.slot) await db.doc(`challengeMonths/${w.month}`).set({ taken: FieldValue.increment(-1) }, { merge: true });
    statusCache.invalidate();
  } else throw new ChallengeError(400, "Unknown decision.");
  await log(db, by, `win_${decision}`, { win: id, note: why }, now);
  return (await ref.get()).data() as WinDoc;
}
// Announcing a winner shows them on /challenge (the public page). Posting anywhere else is a person's job.
export async function announceWin(db: Firestore, by: string, winId: unknown, on: unknown, now = new Date()): Promise<void> {
  const ref = db.doc(`challengeWins/${String(winId ?? "")}`);
  const w = (await ref.get()).data() as WinDoc | undefined;
  if (!w) throw new ChallengeError(404, "Win not found.");
  if (on === true && w.status !== "open") throw new ChallengeError(409, "Only a cleared win can be announced.");
  await ref.update({ announced: on === true });
  statusCache.invalidate();
  await log(db, by, on === true ? "announce" : "unannounce", { win: w.id }, now);
}
// An influencer paused, disqualified (with the reason recorded) or put back.
export async function setEntryStatus(db: Firestore, by: string, who: unknown, status: unknown, note: unknown, now = new Date()): Promise<EntryDoc> {
  const u = String(who ?? "").trim().toLowerCase().replace(/^@/, "");
  const uid = /^[a-z0-9_-]{2,30}$/.test(u) ? String((await db.doc(`usernames/${u}`).get()).data()?.uid ?? "") : String(who ?? "");
  const ref = entryRef(db, uid);
  const e = (await ref.get()).data() as EntryDoc | undefined;
  if (!e) throw new ChallengeError(404, "That member hasn't enrolled.");
  const why = String(note ?? "").trim().slice(0, 300);
  if (status === "paused" || status === "disqualified") {
    if (!why) throw new ChallengeError(400, "Say why.");
    await ref.update({ status, reason: why, statusBy: by });
  } else if (status === "restore") {
    const s = await challengeSettings(db);
    const back: EntryStatus = e.wonAt ? "won" : unlocked(e, s) ? "unlocked" : "enrolled";
    await ref.update({ status: back, reason: FieldValue.delete(), statusBy: by });
  } else throw new ChallengeError(400, "Unknown status.");
  await log(db, by, `entry_${String(status)}`, { uid, note: why }, now);
  return (await ref.get()).data() as EntryDoc;
}
export { DEFAULT_CHALLENGE };
