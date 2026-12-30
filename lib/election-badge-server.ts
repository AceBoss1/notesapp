// The election reporter's badge, on the server (rules: lib/election-badge.ts). electionReporters/{uid} is server-only and holds a pass or a
// fail, never an ID number or a picture. What people see is on the live (room.callers[uid].badge) and, after the elections and only if the
// reporter chose it, on their profile (users/{uid}.electionReporter, which browsers can't write).
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { getElectionCoverage } from "./election-coverage-server";
import { crewMemberOf } from "./studio-crew-door-server";
import type { CrewMember } from "./studio-crew";
import { dojahWidgetUrl } from "./gold";
import { ELECTION_BADGE, ID_STARTS_MAX, afterElections, idState, mayShowBadge, type BadgeView, type ElectionReporter } from "./election-badge";

const ref = (db: Firestore, uid: string) => db.doc(`electionReporters/${uid}`);

// The hosts whose shows cover the elections: the hosts on Admin's election list (lib/election-coverage-server.ts), while it's switched on. Only
// they can give the badge, so nobody else's volunteers can look like election reporters. The covered dates don't matter here: people pass
// the check in the days before.
export async function electionHost(db: Firestore, hostUid: string, now = Date.now()): Promise<boolean> {
  const c = await getElectionCoverage(db, now).catch(() => null);
  return !!c?.on && c.entries.some((e) => e.kind === "host" && e.id === hostUid);
}
// Any identity check of ours that passed: this one, a gold badge's, or the challenge's (the same Dojah check, so nobody does it twice).
export async function idPassed(db: Firestore, uid: string, e?: ElectionReporter): Promise<boolean> {
  if (e?.dojah?.passed === true) return true;
  const [u, r, c] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`badgeRequests/${uid}`).get(), db.doc(`challengeIdentity/${uid}`).get()]);
  const b = r.data();
  return u.data()?.goldBadge?.kind === "identity" || (b?.kind === "identity" && b.track !== "corporate" && b.dojah?.passed === true) || c.data()?.dojah?.passed === true;
}
// A presenter, a commentator or a party's representative isn't a volunteer reporter, so never wears it.
const reports = (m: CrewMember | null) => !!m && m.access !== "updates" && !m.standby;
const reporterOf = async (db: Firestore, uid: string) => (await ref(db, uid).get()).data() as ElectionReporter | undefined;

// Beside their name in this host's show: a passed check, and this host's approval as a reporter or producer.
export async function wearsBadge(db: Firestore, hostUid: string, uid: string): Promise<boolean> {
  try {
    if (!(await electionHost(db, hostUid))) return false;
    const m = await crewMemberOf(db, hostUid, uid);
    return reports(m) && (await idPassed(db, uid, await reporterOf(db, uid)));
  } catch { return false; } // a badge is never worth stopping someone from coming on
}
export async function badgeView(db: Firestore, hostUid: string, uid: string, now = Date.now()): Promise<BadgeView | null> {
  const [host, m, e] = await Promise.all([electionHost(db, hostUid, now), crewMemberOf(db, hostUid, uid), reporterOf(db, uid)]);
  if (!host && !e?.tookPart) return null;
  const passed = await idPassed(db, uid, e), approved = reports(m);
  return { offered: host && approved, id: idState(e, passed), approved, badge: passed && approved, tookPart: !!e?.tookPart, mayShow: mayShowBadge(e, passed && !!e?.tookPart, now), show: e?.show === true };
}
// For Edit profile: only someone who took part has anything there.
export async function myBadge(db: Firestore, uid: string, now = Date.now()): Promise<{ badge: BadgeView | null }> {
  const e = await reporterOf(db, uid);
  if (!e?.tookPart) return { badge: null };
  const passed = await idPassed(db, uid, e);
  return { badge: { offered: false, id: idState(e, passed), approved: false, badge: passed, tookPart: true, mayShow: mayShowBadge(e, passed, now), show: e.show === true } };
}
// The check itself, on Dojah's own page. Only for someone a listed host approved, because each check costs us money.
export async function startReporterId(db: Firestore, hostUid: string, uid: string, now = new Date()): Promise<{ url: string } | { passed: true }> {
  const e = await reporterOf(db, uid);
  if (await idPassed(db, uid, e)) return { passed: true };
  const m = await crewMemberOf(db, hostUid, uid);
  if (!reports(m) || !(await electionHost(db, hostUid, now.getTime()))) throw new CommunityError(403, "The badge is for reporters a host on our election list has approved.");
  if ((e?.starts ?? 0) >= ID_STARTS_MAX) throw new CommunityError(429, "You've started the check as many times as we allow. Ask the host to write to us.");
  const url = dojahWidgetUrl("personal", `na_${uid}`);
  if (!url) throw new CommunityError(503, "Identity checks aren't set up yet. Try again later.");
  await ref(db, uid).set({ uid, startedAt: now.toISOString(), starts: FieldValue.increment(1) }, { merge: true });
  return { url };
}
// The webhook's result (app/api/dojah/webhook/route.ts), kept only if this check was started here.
export async function recordReporterId(db: Firestore, uid: string, dojah: { passed: boolean; terminal: boolean } & Record<string, unknown>): Promise<boolean> {
  const cur = await reporterOf(db, uid);
  if (!cur?.startedAt) return false;
  if (cur.dojah?.terminal && !dojah.terminal) return true;
  await ref(db, uid).update({ dojah });
  return true;
}
// They went on air with the badge, or a producer showed their update.
export async function tookPart(db: Firestore, uid: string, now = new Date()): Promise<void> {
  const e = await reporterOf(db, uid).catch(() => undefined);
  if (!e || e.tookPart || !(await idPassed(db, uid, e))) return;
  await ref(db, uid).update({ tookPart: now.toISOString() }).catch(() => {});
}
// After the elections: on their profile, or not.
export async function showBadge(db: Firestore, uid: string, on: unknown, now = Date.now()): Promise<{ show: boolean }> {
  const e = await reporterOf(db, uid);
  if (!e?.tookPart) throw new CommunityError(403, "The badge is for reporters who took part.");
  if (!afterElections(now)) throw new CommunityError(409, "You can switch this once the elections are over, from 7 February 2027.");
  const show = on === true && (await idPassed(db, uid, e));
  await ref(db, uid).update({ show });
  await db.doc(`users/${uid}`).update({ electionReporter: show ? { label: ELECTION_BADGE } : FieldValue.delete() });
  return { show };
}
