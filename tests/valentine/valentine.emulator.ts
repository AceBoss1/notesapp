<<<<<<< HEAD
// The Valentine creator challenge end to end (lib/valentine-server.ts): hidden until switched on; entering; what counts and what doesn't;
=======
// The Valentine creator challenge end to end (lib/valentine-server.ts): only what's coming until the details are switched on; entering; what counts and what doesn't;
>>>>>>> push/valentine-visible
// new members who stay; a live and a NotesCube entry; "This story is about me"; the judges; the show; winners named once, announced and
// given once; what's kept is deleted. Run: npm run test:valentine-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const V = await import("../../lib/valentine-server");
  const deps = { auth: async (uids: string[]) => new Map(uids.map((u) => [u, { emailVerified: !u.startsWith("unv"), emailDomain: "gmail.com" }])) };
  const old = "2026-06-01T00:00:00Z", yes = { own: true, consent: true, rules: true };
  const t = (d: string) => new Date(`2027-02-${d}`);
  const get = async (p: string) => (await db.doc(p).get()).data();
  const user = (id: string, x: Record<string, unknown> = {}) => db.doc(`users/${id}`).set({ username: id, displayName: id, createdAt: old, accountTier: "basic", role: "publisher", ...x });
  for (const u of ["ada", "bisi", "judy", "fan1", "fan2", "fan3", "someone"]) await user(u);
  await user("teen", { teen: true }); await user("team", { role: "staff" });
  const clip = (id: string, owner: string, x: Record<string, unknown> = {}) => db.doc(`mediaPosts/${id}`).set({ ownerUid: owner, kind: "video", audience: "everyone", status: "ready", title: "He forgot his wife", caption: "true story #NaLoveDoAm", createdAt: "2027-02-06T09:00:00Z", ...x });
  await clip("m1", "ada");
  const ada = { uid: "ada", emailVerified: true };

<<<<<<< HEAD
  // Hidden: nothing public, nothing can be entered, the cron does nothing.
  assert.equal((await V.publicValentine(db, t("06T10:00:00Z"))).phase, "hidden");
  await assert.rejects(V.enter(db, ada, { kind: "clockit", ref: "m1", promises: yes }, t("06T10:00:00Z")), /Not found/);
  await assert.rejects(V.myValentine(db, "ada", t("06T10:00:00Z")), /Not found/);
  await assert.rejects(V.askAbout(db, { entry: "clockit_m1", name: "X", contact: "x@y.zz", why: "that is me in it" }, null, t("06T10:00:00Z")), /Not found/);
  assert.equal(await V.sweepValentine(db, t("06T10:00:00Z"), deps), 0);
  await assert.rejects(V.saveValentineSettings(db, "boss", { open: true }), /Show the pages/);
  await V.saveValentineSettings(db, "boss", { shown: true, open: true, minMembers: 1, judges: ["judy"] });
=======
  // Only saying what's coming (as it starts), then hidden: on any day nothing can be entered, read or asked, and the cron does nothing.
  for (const phase of ["teaser", "hidden"] as const) {
    if (phase === "hidden") await V.saveValentineSettings(db, "boss", { shown: false });
    assert.equal((await V.publicValentine(db, t("06T10:00:00Z"))).phase, phase);
    await assert.rejects(V.enter(db, ada, { kind: "clockit", ref: "m1", promises: yes }, t("06T10:00:00Z")), phase === "teaser" ? /aren't open yet/ : /Not found/);
    assert.equal((await db.collection("valentineEntries").get()).size, 0); assert.equal((await db.collection("valentineEntrants").get()).size, 0);
    await assert.rejects(V.myValentine(db, "ada", t("06T10:00:00Z")), /Not found/); await assert.rejects(V.remindMe(db, "ada", t("06T10:00:00Z")), /Not found/);
    await assert.rejects(V.askAbout(db, { entry: "clockit_m1", name: "X", contact: "x@y.zz", why: "that is me in it" }, null, t("06T10:00:00Z")), /Not found/);
    assert.equal(await V.sweepValentine(db, t("06T10:00:00Z"), deps), 0);
  }
  await assert.rejects(V.saveValentineSettings(db, "boss", { shown: true, open: true }), /prizes, dates and rules before/);
  await V.saveValentineSettings(db, "boss", { shown: true, details: true, open: true, minMembers: 1, judges: ["judy"] });
>>>>>>> push/valentine-visible

  // Entering.
  const go = (me: { uid: string; emailVerified: boolean }, ref: string, promises: unknown = yes, kind = "clockit") => V.enter(db, me, { kind, ref, promises }, t("06T12:00:00Z"));
  await assert.rejects(go(ada, "m1", { own: true }), /three boxes/);
  await assert.rejects(go({ uid: "ada", emailVerified: false }, "m1"), /Confirm your email/);
  await assert.rejects(go({ uid: "bisi", emailVerified: true }, "m1"), /isn't one of your/);
  for (const [who, why] of [["teen", /adults/], ["team", /staff/], ["judy", /Judges/]] as const) { await clip(`x${who}`, who); await assert.rejects(go({ uid: who, emailVerified: true }, `x${who}`), why); }
  await clip("private", "ada", { audience: "me" }); await assert.rejects(go(ada, "private"), /everyone can see/);
  await clip("early", "ada", { createdAt: "2027-02-01T09:00:00Z" }); await assert.rejects(go(ada, "early"), /after the challenge opened/);
  await clip("notag", "ada", { caption: "no tag" }); await assert.rejects(go(ada, "notag"), /Add #NaLoveDoAm/);
  let mine = await V.myValentine(db, "ada", t("06T12:00:00Z"));
  assert.deepEqual(mine.enterable.map((e) => e.ref), ["m1"], "only the tagged, public ones from after opening"); assert.equal(mine.entrant, null);
  for (let i = 0; i < 500; i++) await db.doc(`follows/z${i}_ada`).set({ followerUid: `z${i}`, username: "ada", followedAt: old });
  await go(ada, "m1"); await go(ada, "m1");
  assert.equal((await get("mediaPosts/m1"))!.valentine, true); assert.equal((await get("valentineEntrants/ada"))!.rising, false, "500 followers at entry");
  await db.doc("cubeVideos/c1").set({ channelUid: "ada", title: "Day ones", description: "", tags: ["ForMyDayOnes"], visibility: "public", status: "ready", publishedAt: "2027-02-06T10:00:00Z" });
  await go(ada, "c1", yes, "cube");
  await db.doc("communityRooms/l1").set({ hostUid: "ada", title: "Live love #NaMyPersonBeThis", status: "live", profile: { audience: "everyone" }, createdAt: "2027-02-06T11:00:00Z" });
  await go(ada, "l1", yes, "live"); await clip("m4", "ada"); await assert.rejects(go(ada, "m4"), /up to 3/);

  // What people did. fan1 on all three entries still counts once; Ada herself, a teen and someone on her bank account don't count.
  const p = db.doc("mediaPosts/m1"), at = "2027-02-07T10:00:00Z";
  for (const u of ["fan1", "fan2", "ada", "teen", "linked"]) await p.collection("views").doc(u).set({ at });
  await user("linked"); await db.doc("payoutAccounts/ada").set({ bankCode: "1", accountLast4: "1111", accountName: "A" }); await db.doc("payoutAccounts/linked").set({ bankCode: "1", accountLast4: "1111", accountName: "a" });
  await p.collection("reactions").doc("fan1").set({ at }); await p.collection("mediaComments").doc("k1").set({ uid: "fan1", createdAt: at }); await p.collection("mediaComments").doc("k2").set({ uid: "fan2", createdAt: at, removed: true });
  await V.keepCubeViewer(db, "c1", "fan1", t("07T10:00:00Z")); await V.keepCubeViewer(db, "c1", "fan3", t("07T10:00:00Z"));
  await db.doc("cubeLikes/fan3_c1").set({ uid: "fan3", videoId: "c1", value: 1, at }); await db.doc("cubeLikes/fan1_c1").set({ uid: "fan1", videoId: "c1", value: -1, at });
  const room = db.doc("communityRooms/l1");
  await room.collection("watchTime").doc("fan2").set({ ms: 6 * 60_000 }); await room.collection("watchTime").doc("someone").set({ ms: 60_000 }); await room.collection("chat").doc("q1").set({ from: "fan2", text: "hi" }); await room.collection("chat").doc("q2").set({ from: "someone", ev: "join" });
  await room.collection("marks").doc("like_fan2").set({ at }); await V.keepLive(db, "l1", t("07T12:00:00Z"));
  let e = await V.recount(db, "ada", t("07T13:00:00Z"), deps);
  assert.deepEqual([e.watched, e.liked, e.commented, e.members], [3, 3, 2, 0], "fan1, fan2 and fan3, once each"); assert.equal(e.points, 3 + 3 + 4);

  // New members. new1 did everything; unv hasn't confirmed; back hasn't come back; was made before; self follows nobody.
  const join = async (id: string, days: string[], x: Record<string, unknown> = {}) => { await user(id, { createdAt: "2027-02-08T09:00:00Z", ...x }); await db.doc(`referrals/${id}`).set({ referredBy: "ada", referredAt: "2027-02-08T09:00:00Z" }); await db.doc(`growthMembers/${id}`).set({ seenDays: days }); };
  await join("new1", ["2027-02-08", "2027-02-09", "2027-02-10"]); await db.doc("follows/new1_ada").set({ followerUid: "new1", username: "ada", followedAt: "2027-02-08T09:01:00Z" });
  await join("unvera", ["2027-02-09", "2027-02-10"]); await db.doc("follows/unvera_ada").set({ followerUid: "unvera", username: "ada", followedAt: "2027-02-08T09:01:00Z" });
  await join("goner", ["2027-02-08"]); await join("oldie", ["2027-02-09", "2027-02-10"], { createdAt: old });
  e = await V.recount(db, "ada", t("11T10:00:00Z"), deps);
  assert.equal(e.members, 1); assert.equal(e.waiting, 2); assert.equal(e.points, 10 + 25); assert.ok(e.fiveAt);
  const rows = new Map((await V.adminMembers(db, "ada")).map((r) => [r.uid, r]));
  assert.equal(rows.get("new1")!.status, "counted"); assert.deepEqual(rows.get("unvera")!.missing, ["email"]); assert.deepEqual(rows.get("goner")!.missing, ["back", "acted"]); assert.equal(rows.get("oldie")!.why, "existing_member");
  mine = await V.myValentine(db, "ada", t("11T10:00:00Z")); assert.equal(mine.entrant!.points, 35); assert.ok(!JSON.stringify(mine).includes("linked") && !JSON.stringify(mine).includes("oldie"), "never who wasn't counted");
  assert.match((await V.recountMine(db, "ada", t("11T10:05:00Z"), deps)).note!, /10 minutes/);

  // "This story is about me": hidden while we look, then back up; then another taken down, and its points go.
  await assert.rejects(V.askAbout(db, { entry: "clockit_m1", name: "Sade", contact: "no", why: "I am the wife in it" }, null, t("11T11:00:00Z")), /email or phone/);
  const ask = (entry: string) => V.askAbout(db, { entry, name: "Sade", contact: "sade@example.com", why: "I am the wife in it" }, null, t("11T11:00:00Z"));
  const q1 = await ask("clockit_m1");
  await V.decideRequest(db, "mod", q1.id, "hidden", "", t("11T12:00:00Z"));
  assert.equal((await get("mediaPosts/m1"))!.status, "rejected"); assert.equal((await get("valentineEntries/clockit_m1"))!.status, "hidden");
  await V.decideRequest(db, "mod", q1.id, "kept", "Nobody can tell who it is", t("11T13:00:00Z"));
  assert.equal((await get("mediaPosts/m1"))!.status, "ready"); assert.equal((await get("mediaPosts/m1"))!.rejectedReason, undefined); assert.equal((await get("valentineEntries/clockit_m1"))!.status, "in");
  await assert.rejects(V.decideRequest(db, "mod", q1.id, "removed", "", t("11T13:00:00Z")), /already decided/);
  const q2 = await ask("cube_c1"); await V.decideRequest(db, "mod", q2.id, "removed", "Not agreed", t("11T14:00:00Z"));
  assert.equal((await get("cubeVideos/c1"))!.visibility, "private");
  e = await V.recount(db, "ada", t("11T15:00:00Z"), deps); assert.equal(e.watched, 2, "fan3 only watched the one taken down");

  // Bisi, a rising creator, and the judges.
  await clip("b1", "bisi", { caption: "#NaLoveDoAm #ForMyDayOnes #NaMyPersonBeThis" }); await V.enter(db, { uid: "bisi", emailVerified: true }, { kind: "clockit", ref: "b1", promises: yes }, t("12T10:00:00Z"));
  await db.doc("mediaPosts/b1/views/fan1").set({ at: "2027-02-12T11:00:00Z" });
  await assert.rejects(V.judgeList(db, "fan1"), /judges/);
  assert.equal((await V.judgeList(db, "judy")).length, 3, "the one taken down isn't judged");
  await assert.rejects(V.judgeMark(db, "judy", "clockit_b1", { story: 50, honesty: 1, use: 1 }, t("12T12:00:00Z")), /0 to 40/);
  await V.judgeMark(db, "judy", "clockit_b1", { story: 38, honesty: 28, use: 25 }, t("12T12:00:00Z"));

  // The show: reminders once, contenders, the crown moved when it's corrected.
  await V.remindMe(db, "fan1", t("13T10:00:00Z")); await V.remindMe(db, "fan1", t("13T10:00:00Z"));
  await V.sweepValentine(db, t("21T19:10:00Z"), deps); assert.equal((await get("valentineReminders/fan1"))!.sent, true);
  await V.saveValentineSettings(db, "mod", { show: { contenders: ["ada", "bisi"], champion: "ada" } }); assert.equal((await get("users/ada"))!.fansChampion, "Valentine 2027");
  await V.saveValentineSettings(db, "mod", { show: { champion: "bisi" } }); assert.equal((await get("users/ada"))!.fansChampion, undefined); assert.equal((await get("users/bisi"))!.fansChampion, "Valentine 2027");
  const pub = await V.publicValentine(db, t("21T20:00:00Z")); assert.equal(pub.champion!.username, "bisi"); assert.deepEqual(pub.contenders.map((c) => c.group), ["top", "top"], "the first two named are the Top creators"); assert.ok(!("judges" in pub.settings) && !("holdAt" in pub.settings));
  await assert.rejects(V.enter(db, ada, { kind: "clockit", ref: "m4", promises: yes }, t("22T10:00:00Z")), /closed/);

  // Winners: only after the final counts; named once; credit and plan once; nothing to someone who isn't in good standing.
  await assert.rejects(V.nameWinners(db, "boss", t("23T10:00:00Z")), /Counting hasn't ended/);
  const end = new Date("2027-03-01T09:00:00Z");
  await V.sweepValentine(db, end, deps); assert.equal((await get("valentineEntrants/ada"))!.final, true);
  await db.doc("mediaPosts/m1/views/late").set({ at: "2027-02-20T10:00:00Z" }); assert.equal((await V.recount(db, "ada", end, deps)).watched, 2, "the final count stays");
  const won = await V.nameWinners(db, "boss", end);
  assert.deepEqual(won.map((x) => `${x.prize}:${x.uid}`), ["top1:ada", "story:bisi"], "Bisi brought nobody, so wins only for the story");
  await assert.rejects(V.nameWinners(db, "boss", end), /named already/); assert.equal((await V.publicValentine(db, end)).winners.length, 0, "not public until announced");
  assert.equal(await V.announceWinners(db, "boss", end), 2); assert.equal((await V.publicValentine(db, end)).winners.length, 2);
  await db.doc("users/ada").update({ suspended: true }); await assert.rejects(V.giveCredit(db, "fin", "top1_ada", end), /suspended/); await db.doc("users/ada").update({ suspended: false });
  await V.giveCredit(db, "fin", "top1_ada", end); await assert.rejects(V.giveCredit(db, "fin", "top1_ada", end), /Given already/);
  assert.equal((await get("wallets/ada"))!.bonusLots.reduce((n: number, l: { kobo: number }) => n + l.kobo, 0), 50_000_00);
  await V.givePlan(db, "fin", "top1_ada", end); const u = (await get("users/ada"))!; assert.equal(u.accountTier, "business"); assert.equal(u.trialSource, "promo:valentine-2027"); assert.equal(u.trialUntil.slice(0, 10), "2027-06-01");
  await db.doc("tierSubscriptions/bisi").set({ status: "active", tier: "business" }); await assert.rejects(V.givePlan(db, "fin", "story_bisi", end), /already pay/);
  await assert.rejects(V.markGiven(db, "fin", "story_bisi", "plan", "", end), /what you agreed/); await V.markGiven(db, "fin", "story_bisi", "plan", "Three months added to hers", end);
  await V.markGiven(db, "mod", "top1_ada", "kit", "", end); assert.equal((await V.markGiven(db, "mod", "top1_ada", "hailna", "", end)).status, "done");
  await assert.rejects(V.cancelPrize(db, "fin", "top1_ada", "x", end), /given already/);

  // Two weeks after the winners, who watched is gone; the result stays. A deleted account takes its entries along.
  await V.sweepValentine(db, new Date("2027-03-20T13:00:00Z"), deps);
  assert.equal((await db.collection("valentineEntries/live_l1/kept").get()).size, 0); assert.equal((await get("valentineEntrants/ada"))!.points > 0, true);
  await V.dropValentine(db, "ada"); assert.equal((await db.collection("valentineEntries").where("uid", "==", "ada").get()).size, 0); assert.equal(await get("valentineEntrants/ada"), undefined);
  console.log("VALENTINE SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
