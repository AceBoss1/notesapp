// The #1MillionNairaNotesAppChallenge end to end on the emulator (lib/challenge-server.ts): closed until switched on; enrolling; views
// and new followers counted to the bar; a live counted while it's on and after it ends; the win, the month's places and the review;
// picks; identity before anything is granted; credits and badges granted once; cash only into the payout ledger as a held entry that
// needs approval, after the hold. Run: npm run test:challenge-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const C = await import("../../lib/challenge-server");
  const CC = await import("../../lib/content-checks-server");
  let checkerDown = false;
  CC.setContentCheckDeps({ check: async () => { if (checkerDown) throw new Error("checker down"); return []; }, frames: async () => [] });
  const deps = { auth: async (uids: string[]) => new Map(uids.map((u) => [u, { emailVerified: !u.startsWith("unv"), emailDomain: u.startsWith("throw") ? "mailinator.com" : "gmail.com" }])) };
  const day = 86_400_000;
  const T0 = new Date("2027-01-05T09:00:00Z");
  const at = (d: number) => new Date(T0.getTime() + d * day);
  const old = "2026-06-01T00:00:00Z";
  await db.doc("users/host").set({ username: "host", createdAt: old, displayName: "Host" });

  // Closed: nobody can enrol.
  await assert.rejects(C.enrol(db, { uid: "host", emailVerified: true }, T0, deps), /isn't open/);
  await C.saveChallengeSettings(db, "admin1", { open: true, viewsBar: 10, followersBar: 2, liveBar: 3, monthlySlots: 1, liveCheckMinutes: 1 }, T0);
  await assert.rejects(C.enrol(db, { uid: "host", emailVerified: false }, T0, deps), /Verify/);
  await db.doc("users/teen").set({ username: "teen", teen: true, createdAt: old });
  await assert.rejects(C.enrol(db, { uid: "teen", emailVerified: true }, T0, deps), /adults/);
  let e = await C.enrol(db, { uid: "host", emailVerified: true }, T0, deps);
  assert.equal(e.status, "enrolled");

  // Views (all-time, across what they publish) and new followers.
  await db.doc("ownerViews/host_20261201").set({ uid: "host", count: 6 });
  await db.doc("mediaPosts/m1").set({ ownerUid: "host", viewCount: 5 });
  const follower = async (id: string, created: Date, followed: Date, viaLink: boolean, extra: Record<string, unknown> = {}) => {
    await db.doc(`users/${id}`).set({ username: id, displayName: id, createdAt: created.toISOString(), ...extra });
    await db.doc(`follows/${id}_host`).set({ followerUid: id, username: "host", followedAt: followed.toISOString() });
    if (viaLink) await db.doc(`referrals/${id}`).set({ uid: id, referredBy: "host", referredAt: created.toISOString() });
  };
  await follower("f1", at(0.1), at(0.2), true);
  await follower("f2", at(0.1), at(0.15), false); // followed within 24 hours of signing up
  await follower("f3", at(0.1), at(3), false); // followed days later, not through the link: not new
  await db.doc("users/oldmember").set({ username: "oldmember", createdAt: old });
  await db.doc("follows/oldmember_host").set({ followerUid: "oldmember", username: "host", followedAt: at(0.3).toISOString() });
  await follower("throw1", at(0.1), at(0.2), true); // a throwaway email: held out
  e = await C.recountEntry(db, "host", at(1), deps);
  assert.equal(e.views, 11); assert.equal(e.followers, 0, "too new to count yet"); assert.equal(e.followersPending, 3);
  e = await C.recountEntry(db, "host", at(8), deps);
  assert.equal(e.followers, 2); assert.equal(e.followersHeld, 1); assert.equal(e.status, "unlocked", "both bars passed");
  const dash0 = await C.dashboard(db, "host", at(8));
  assert.equal(dash0.notCounted, 1); assert.equal(JSON.stringify(dash0).includes("throw1"), false, "the dashboard never names who wasn't counted");

  // A live, counted while it's on.
  const L = at(9);
  const room = { cid: "", communityName: "", title: "My challenge live", hostUid: "host", hostName: "Host", speakers: [], hands: {}, joined: {}, status: "live", mode: "relay", createdAt: L.toISOString(), profile: { audience: "everyone", hostUsername: "host", gifts: true, notified: false } };
  await db.doc("communityRooms/live1").set(room);
  for (const v of ["v1", "v2", "v3", "v4"]) {
    await db.doc(`users/${v}`).set({ username: v, displayName: v, createdAt: old });
    await db.doc(`follows/${v}_host`).set({ followerUid: v, username: "host", followedAt: old });
  }
  await db.doc("users/vteen").set({ username: "vteen", createdAt: old, teen: true });
  await db.doc("users/vshort").set({ username: "vshort", createdAt: old });
  const watch = async (uid: string, ms: number) => db.doc(`communityRooms/live1/watchTime/${uid}`).set({ ms });
  await watch("v1", 6 * 60_000); await watch("v2", 7 * 60_000); await watch("vteen", 9 * 60_000); await watch("vshort", 60_000);
  await db.doc("communityRooms/live1/people/v3").set({ name: "v3", at: L.toISOString(), seen: L.toISOString(), watchMs: 5 * 60_000 });
  await C.maybeCheckLive(db, "live1", room as never, new Date(L.getTime() + 10 * 60_000), deps);
  let r = (await db.doc("communityRooms/live1").get()).data()!;
  assert.equal(r.challenge, true); assert.equal(r.challengeCount, 3, "v1, v2 and v3 (not the teen, not the one who watched a minute)");
  let w = (await db.doc("challengeWins/live1").get()).data()!;
  assert.equal(w.status, "open"); assert.equal(w.slot, 1); assert.equal(w.counted, 3);
  assert.equal((await db.doc("challengeEntries/host").get()).data()!.status, "won");
  let prizes = (await db.collection("challengePrizes").where("uid", "==", "host").get()).docs.map((d) => d.data());
  assert.deepEqual(prizes.map((p) => p.kind).sort(), ["cash", "credit"]);
  assert.ok(prizes.every((p) => p.status === "waiting_identity"), "nothing moves before the identity check");

  // The end: comments kept, then the final count by the cron, with the pick list.
  const end = new Date(L.getTime() + 30 * 60_000);
  await db.doc("communityRooms/live1/chat/c1").set({ from: "v2", text: "hello", at: new Date(end.getTime() - 60_000).toISOString() });
  await db.doc("communityRooms/live1/marks/share_v1").set({ at: new Date(end.getTime() - 60_000).toISOString() });
  await db.doc("communityRooms/live1").update({ status: "ended", endedAt: end.toISOString() });
  await C.keepAtEnd(db, "live1", { ...room, challenge: true } as never, end);
  await C.sweepChallenge(db, new Date(end.getTime() + 60_000), deps);
  w = (await db.doc("challengeWins/live1").get()).data()!;
  assert.equal(w.final, true);
  const picks = await C.pickList(db, "host", "live1");
  assert.deepEqual(picks.map((p) => p.uid), ["v1", "v2", "v3"], "shares first, then comments");
  await assert.rejects(C.savePicks(db, "host", "live1", [{ uid: "vteen", kobo: 5_000_00 }], end), /can't be picked/);
  await assert.rejects(C.savePicks(db, "host", "live1", [{ uid: "v1", kobo: 30_000_00 }], end), /between/);
  await assert.rejects(C.savePicks(db, "v1", "live1", [{ uid: "v2", kobo: 5_000_00 }], end), /not found/);
  assert.deepEqual(await C.savePicks(db, "host", "live1", [{ uid: "v1", kobo: 25_000_00 }, { uid: "v2", kobo: 5_000_00 }], end), { picked: 2, kobo: 30_000_00 });
  await assert.rejects(C.savePicks(db, "host", "live1", [{ uid: "v3", kobo: 5_000_00 }], end), /already picked/);

  // A follower: identity first, then granted once (autoGrant is off: a person grants it).
  await assert.rejects(C.grantPrize(db, "fin1", "live1_f_v1", end), /identity/);
  await db.doc("badgeRequests/v1").set({ kind: "identity", track: "personal", dojah: { passed: true, terminal: true } });
  await C.onIdentityPassed(db, "v1", end);
  assert.equal((await db.doc("challengePrizes/live1_f_v1").get()).data()!.status, "ready");
  // Good standing is checked again at payout: a suspension or an open report holds the prize until it's cleared.
  await db.doc("users/v1").update({ suspended: true });
  await assert.rejects(C.grantPrize(db, "fin1", "live1_f_v1", end), /good standing.*suspended/);
  await db.doc("users/v1").update({ suspended: false });
  await db.doc("contentReports/r1").set({ targetUid: "v1", status: "open" });
  await assert.rejects(C.grantPrize(db, "fin1", "live1_f_v1", end), /open report/);
  await db.doc("contentReports/r1").update({ status: "resolved" });
  await C.grantPrize(db, "fin1", "live1_f_v1", end);
  await C.grantPrize(db, "fin1", "live1_f_v1", end); // twice: still once
  const wv1 = (await db.doc("wallets/v1").get()).data()!;
  assert.equal(wv1.bonusLots.reduce((n: number, l: { kobo: number }) => n + l.kobo, 0), 25_000_00);
  assert.ok((await db.doc("users/v1").get()).data()!.badgeUntil, "a free maroon month");

  // The influencer: a challenge identity check (no gold application), then the credit, then the cash after the hold.
  await assert.rejects(C.approveCash(db, "fin1", "live1_cash", end), /identity/);
  assert.equal(await C.recordChallengeIdentity(db, "host", { passed: true, terminal: true }), false, "no check started: ignored");
  await db.doc("challengeIdentity/host").set({ uid: "host", startedAt: end.toISOString() });
  assert.equal(await C.recordChallengeIdentity(db, "host", { passed: true, terminal: true }), true);
  await C.onIdentityPassed(db, "host", end);
  await C.grantPrize(db, "fin1", "live1_credit", end);
  assert.equal((await db.doc("wallets/host").get()).data()!.creditKobo, 250_000_00);
  const hu = (await db.doc("users/host").get()).data()!;
  assert.equal(hu.goldBadge.kind, "identity"); assert.ok(hu.goldUntil);
  await assert.rejects(C.grantPrize(db, "fin1", "live1_cash", end), /ledger/);
  await assert.rejects(C.approveCash(db, "fin1", "live1_cash", end), /hold/);
  await db.doc("challengeEntries/host").update({ status: "paused" });
  await assert.rejects(C.approveCash(db, "fin1", "live1_cash", new Date(end.getTime() + 8 * day)), /paused in the challenge/);
  await db.doc("challengeEntries/host").update({ status: "won" });
  await C.approveCash(db, "fin1", "live1_cash", new Date(end.getTime() + 8 * day));
  const led = (await db.doc("ledger/challenge_live1_cash").get()).data()!;
  assert.deepEqual([led.kind, led.status, led.netKobo, led.vatKobo, led.needsApproval], ["challenge", "held", 462_500_00, 37_500_00, true], "₦500,000 less 7.5% VAT, held for Finance to release; nothing sent");

  // The month's places: a second winner this month is recorded but not paid (one place a month in this test).
  await db.doc("users/host2").set({ username: "host2", createdAt: old });
  await db.doc("challengeEntries/host2").set({ uid: "host2", username: "host2", enrolledAt: T0.toISOString(), status: "unlocked", views: 99, followers: 9, followersFlagged: 0, followersHeld: 0, followersPending: 0 });
  const room2 = { ...room, hostUid: "host2", profile: { ...room.profile, hostUsername: "host2" } };
  await db.doc("communityRooms/live2").set(room2);
  for (const v of ["v1", "v2", "v3"]) await db.doc(`communityRooms/live2/watchTime/${v}`).set({ ms: 10 * 60_000 });
  await C.maybeCheckLive(db, "live2", room2 as never, new Date(L.getTime() + 10 * 60_000), deps);
  assert.equal((await db.doc("challengeWins/live2").get()).data()!.status, "waitlisted");
  assert.equal((await db.doc("challengeEntries/host2").get()).data()!.status, "unlocked", "their one win isn't used");

  // Fail closed: a winning live whose content check can't run goes to review, and its prizes wait.
  await C.saveChallengeSettings(db, "admin1", { monthlySlots: 5 }, end);
  await db.doc("users/host3").set({ username: "host3", createdAt: old });
  await db.doc("challengeEntries/host3").set({ uid: "host3", username: "host3", enrolledAt: T0.toISOString(), status: "unlocked", views: 99, followers: 9, followersFlagged: 0, followersHeld: 0, followersPending: 0 });
  const room3 = { ...room, hostUid: "host3", title: "Live three", profile: { ...room.profile, hostUsername: "host3" } };
  await db.doc("communityRooms/live3").set(room3);
  for (const v of ["v1", "v2", "v3"]) await db.doc(`communityRooms/live3/watchTime/${v}`).set({ ms: 10 * 60_000 });
  checkerDown = true;
  await C.maybeCheckLive(db, "live3", room3 as never, new Date(L.getTime() + 10 * 60_000), deps);
  const w3 = (await db.doc("challengeWins/live3").get()).data()!;
  assert.equal(w3.status, "review"); assert.match(w3.holdReasons.join(" "), /couldn't run/);
  assert.equal((await db.collection("challengePrizes").where("winId", "==", "live3").get()).size, 0, "no prizes until a person clears it");
  checkerDown = false;
  await C.decideWin(db, "mod1", "live3", "clear", "looked at it", end);
  assert.equal((await db.collection("challengePrizes").where("winId", "==", "live3").get()).size, 2, "cleared: the prizes open");
  // An end by Trust & safety holds a win too.
  assert.deepEqual(await C.winHoldReasons(db, "live2", room2 as never), []);
  await db.collection("liveSafetyLog").add({ op: "end", roomId: "live2", hostUid: "host2", byUid: "mod1", at: end.toISOString() });
  assert.match((await C.winHoldReasons(db, "live2", room2 as never)).join(" "), /Trust & safety ended/);

  // Review decisions: cancelling a win cancels its unclaimed prizes and frees the place.
  await C.decideWin(db, "mod1", "live1", "review", "a report came in", end);
  await assert.rejects(C.grantPrize(db, "fin1", "live1_f_v2", end), /review/);
  await assert.rejects(C.decideWin(db, "mod1", "live1", "cancel", "", end), /why/);
  await C.decideWin(db, "mod1", "live1", "cancel", "bought viewers", end);
  assert.equal((await db.doc("challengePrizes/live1_f_v2").get()).data()!.status, "cancelled");
  assert.equal((await db.doc("challengeMonths/" + w.month).get()).data()!.taken, 1, "live1's place is freed; live3 keeps its own");

  // Linked accounts (lib/account-signals-server.ts): a device shared with the host means not counted; a device on more than 3 accounts
  // and more than 5 sign-ups from one network range the same day add points. Only scrambled values are stored.
  const S = await import("../../lib/account-signals-server");
  const key = S.signalsKey("test-secret")!;
  const T4 = new Date(L.getTime() + 10 * 60_000);
  const dev = (n: string) => `0b9e7f2c-5b9e-4c8e-9a51-${n.padStart(12, "0")}`;
  await S.recordSeen(db, "host4", { deviceId: dev("1") }, T4, key);
  await S.recordSeen(db, "v1", { deviceId: dev("1") }, T4, key); // the host's phone
  for (const u of ["v2", "x1", "x2", "x3", "x4"]) await S.recordSeen(db, u, { deviceId: dev("2") }, T4, key);
  const devDoc = (await db.doc("accountDevices/v2").get()).data()!;
  assert.equal(JSON.stringify(devDoc).includes(dev("2")), false, "the device id itself is never stored");
  for (const u of ["v3", "n1", "n2", "n3", "n4", "n5"]) await db.doc(`signupNetworks/${u}`).set({ h: S.hashNetwork(key, "2027-01-14", "4:102.89.34"), at: T4.toISOString(), expireAt: T4 });
  await db.doc("users/host4").set({ username: "host4", createdAt: old });
  await db.doc("users/staff1").set({ username: "staff1", displayName: "staff1", createdAt: old, role: "staff" });
  await assert.rejects(C.enrol(db, { uid: "staff1", emailVerified: true }, end, deps), /staff/);
  await db.doc("challengeEntries/host4").set({ uid: "host4", username: "host4", enrolledAt: T0.toISOString(), status: "unlocked", views: 99, followers: 9, followersFlagged: 0, followersHeld: 0, followersPending: 0 });
  const room4 = { ...room, hostUid: "host4", title: "Live four", profile: { ...room.profile, hostUsername: "host4" } };
  await db.doc("communityRooms/live4").set(room4);
  for (const v of ["v1", "v2", "v3", "v4", "staff1"]) await db.doc(`communityRooms/live4/watchTime/${v}`).set({ ms: 10 * 60_000 });
  await C.maybeCheckLive(db, "live4", room4 as never, T4, deps);
  const rows4 = Object.fromEntries((await db.collection("challengeWins/live4/viewers").get()).docs.map((d) => [d.id, d.data()]));
  assert.equal(rows4.v1.excluded, "linked", "shares a device with the host");
  assert.equal(rows4.staff1.excluded, "staff");
  assert.ok(rows4.v2.signals.includes("sharedDevice")); assert.equal(rows4.v2.verdict, "flagged");
  assert.ok(rows4.v3.signals.includes("networkBurst"));
  assert.deepEqual(rows4.v4.signals, []);
  // The sign-up network is kept only for an account made in the last day, once, and everything goes with the account.
  await db.doc("users/newbie").set({ username: "newbie", createdAt: new Date(T4.getTime() - 3_600_000).toISOString() });
  assert.deepEqual(await S.recordSeen(db, "newbie", { deviceId: dev("3"), ip: "102.89.34.7" }, T4, key), { device: true, network: true });
  const net = (await db.doc("signupNetworks/newbie").get()).data()!;
  assert.equal(net.h, S.hashNetwork(key, T4.toISOString().slice(0, 10), "4:102.89.34")); assert.equal(JSON.stringify(net).includes("102.89"), false);
  assert.deepEqual(await S.recordSeen(db, "v4", { deviceId: "nope", ip: "102.89.34.7" }, T4, key), { device: false, network: false }, "an old account: no network kept");
  assert.deepEqual(await S.recordSeen(db, "fresh2", { ip: "102.89.34.8" }, T4, key, async () => new Date(T4.getTime() - 60_000).toISOString()), { device: false, network: true }, "no profile yet: the sign-in record says it's new");
  assert.equal((await S.recordSeen(db, "newbie", { ip: "102.89.34.7" }, T4, null)).device, false, "no secret: nothing kept");
  assert.equal(await S.eraseSeen(db, "v2"), 1);
  assert.equal((await db.doc("accountDevices/v2").get()).exists, false);
  const shared = (await db.doc(`deviceAccounts/${S.hashDevice(key, dev("2"))}`).get()).data()!;
  assert.equal("v2" in shared.uids, false); assert.equal(Object.keys(shared.uids).length, 4);

  // Gifts toward the win, once switched on: ₦500 or more to the host in the live counts one viewer, a watcher counts once, the cap holds.
  await C.saveChallengeSettings(db, "admin1", { giftsCount: true, giftViewersMax: 1 }, end);
  await db.doc("users/host5").set({ username: "host5", createdAt: old });
  await db.doc("challengeEntries/host5").set({ uid: "host5", username: "host5", enrolledAt: T0.toISOString(), status: "unlocked", views: 99, followers: 9, followersFlagged: 0, followersHeld: 0, followersPending: 0 });
  const room5 = { ...room, hostUid: "host5", title: "Live five", profile: { ...room.profile, hostUsername: "host5" } };
  await db.doc("communityRooms/live5").set(room5);
  for (const v of ["v2", "v3"]) await db.doc(`communityRooms/live5/watchTime/${v}`).set({ ms: 10 * 60_000 });
  const gift = (ref: string, from: string, kobo: number, to = "host5") => db.doc(`gifts/${ref}`).set({ reference: ref, liveId: "live5", fromUid: from, toUid: to, amountKobo: kobo, createdAt: T4.toISOString() });
  await gift("g1", "v4", 500_00); // gift only, but after v1 (the bigger giver) the cap of 1 is reached
  await gift("g2", "v2", 1_000_00); // already watching: still one
  await gift("g3", "v1", 600_00); // gift only, the biggest: counts
  await gift("g4", "x1", 400_00); // under ₦500
  await C.maybeCheckLive(db, "live5", room5 as never, T4, deps);
  const r5 = (await db.doc("communityRooms/live5").get()).data()!;
  assert.equal(r5.challengeCount, 3, "two watchers and one gifter"); assert.equal(r5.challengeByGift, 1);
  const rows5 = Object.fromEntries((await db.collection("challengeWins/live5/viewers").get()).docs.map((d) => [d.id, d.data()]));
  assert.equal(rows5.v1.via, "gift"); assert.equal(rows5.v4.excluded, "gift_cap"); assert.equal(rows5.v2.via, undefined); assert.equal(rows5.x1, undefined, "under ₦500");
  assert.equal(Object.values(rows5).filter((x) => x.via === "gift" && x.verdict !== "excluded").length, 1, "the cap holds");
  await C.saveChallengeSettings(db, "admin1", { giftsCount: false }, end);

  // Closed again: lives aren't counted.
  await C.saveChallengeSettings(db, "admin1", { open: false }, end);
  assert.equal(await C.challengeLiveFor(db, { hostUid: "host2" }), false);
  console.log("CHALLENGE SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
