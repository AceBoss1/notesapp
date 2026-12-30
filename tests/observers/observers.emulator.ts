// The observers' portal (lib/election-observers-server.ts) against the Firestore emulator, with a stand-in identity check and notifications,
// and the studio's real volunteer links: closed until opened, every step in order, one person's tag never given twice, a full practice time
// refused, joining the show's team, and everything deleted after the last vote. Run: npm run test:observers-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as S from "../../lib/election-observers-server";
import { CONFIRMS, OBSERVERS_DELETE_AT, type Observer } from "../../lib/election-observers";
import { LESSONS, QUIZ } from "../../lib/election-training";
import { INEC_GROUPS } from "../../lib/inec-observer-groups";
import { joinCrew, makeLink, readInvite, setMember } from "../../lib/studio-crew-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number, re?: RegExp) => { await assert.rejects(p, (e: unknown) => (e as { status: number }).status === status && (!re || re.test((e as Error).message)), `expected ${status} ${re ?? ""}`); };
const user = (uid: string, extra: Record<string, unknown> = {}) => db.doc(`users/${uid}`).set({ uid, username: uid.replace(/-/g, "_"), displayName: uid.toUpperCase(), ...extra });
const got = async (uid: string) => (await db.doc(`electionObservers/${uid}`).get()).data() as Observer;
const passed = new Set<string>(), bells: string[] = [];
const deps: S.ObserverDeps = {
  bell: (async (n: { uid: string }) => { bells.push(n.uid); }) as unknown as S.ObserverDeps["bell"], join: joinCrew, invite: readInvite,
  passed: async (_d, uid) => passed.has(uid), startId: async (_d, uid) => `https://identity.test/${uid}`,
};
const boss: S.Staff = { uid: "ob-boss", email: "boss@example.test", super: true }, editor: S.Staff = { ...boss, uid: "ob-ed", super: false };
const form = { groupId: INEC_GROUPS[0].id, contactName: "A Person", contactEmail: "desk@example.org", phone: "0800 000 0000", state: "Lagos", lga: "Mushin", votes: ["jan"], languages: ["English"], moving: true, onAir: "yes", confirms: CONFIRMS.map((c) => c.id) };
const RIGHT: Record<string, number> = { q1: 1, q2: 1, q3: 1, q4: 2, q5: 1, q6: 0, q7: 1, q8: 0, q9: 2, q10: 1 };

(async () => {
  const T = new Date("2027-01-03T09:00:00Z");
  for (const c of ["electionObservers", "electionObserversLog", "electionReporters"]) for (const d of (await db.collection(c).get()).docs) await d.ref.delete();
  await db.doc("serverConfig/electionObservers").delete(); await db.doc("serverConfig/electionObserverTags").delete();
  await Promise.all([user("ob-a"), user("ob-b"), user("ob-c"), user("ob-host"), user("ob-teen", { teen: true }), user("ob-off", { suspended: true })]);

  // ── closed until a super admin opens it ──
  assert.equal((await S.observerView(db, null, T, deps)).open, false);
  await fails(S.enrol(db, "ob-a", form, T), 409, /isn't open yet/);
  await fails(S.saveObserverSettings(db, editor, { open: true }, T), 403);
  await S.saveObserverSettings(db, boss, { open: true, slots: [{ at: "2027-01-09T09:00:00Z", most: 1 }, { at: "2027-01-09T09:20:00Z", most: 5 }] }, T);
  await fails(S.enrol(db, "ob-teen", form, T), 403); await fails(S.enrol(db, "ob-off", form, T), 403); await fails(S.enrol(db, "ob-a", { ...form, phone: "" }, T), 400);
  await fails(S.enrol(db, "ob-a", form, new Date("2027-01-09T00:00:00Z")), 409, /closed/);
  await S.enrol(db, "ob-a", form, T); await S.enrol(db, "ob-b", form, T); await S.enrol(db, "ob-c", { ...form, groupId: "other", groupName: "Not listed" }, T);
  await S.saveEquipment(db, "ob-a", { camera: 720, sound: true, mbps: 3, power: true, sim: true }, T); await S.saveEquipment(db, "ob-b", { camera: 0, sound: true, mbps: 1 }, T);

  // ── nothing after the test opens before they're chosen ──
  for (const step of [() => S.startId(db, "ob-a", T, deps), () => S.lessonDone(db, "ob-a", "film"), () => S.takeQuiz(db, "ob-a", RIGHT, T), () => S.pickPractice(db, "ob-a", "2027-01-09T09:00:00.000Z", T), () => S.saveKit(db, "ob-a", {}), () => S.joinTeam(db, "ob-a", T, deps)]) await fails(step(), 403);

  // ── choosing ──
  const dec = (uid: string, b: Record<string, unknown>, at = T) => S.decide(db, editor, { uid, ...b }, at, deps);
  await fails(dec("ob-a", { do: "choose", access: "reporter" }), 409, /hasn't confirmed/);
  await dec("ob-a", { do: "group", yes: true, onAir: true }); await dec("ob-b", { do: "group", yes: true, onAir: false });
  await fails(dec("ob-b", { do: "choose", access: "reporter" }), 409, /Updates only/); await fails(dec("ob-c", { do: "choose", access: "updates" }), 409, /INEC's list/);
  // A new group needs its own yes.
  await S.enrol(db, "ob-a", { ...form, groupId: INEC_GROUPS[1].id }, T); assert.equal((await got("ob-a")).groupYes, undefined);
  await S.enrol(db, "ob-a", form, T); await dec("ob-a", { do: "group", yes: true, onAir: true });
  await Promise.all([dec("ob-a", { do: "choose", access: "reporter" }), dec("ob-b", { do: "choose", access: "updates" })]);
  assert.deepEqual([(await got("ob-a")).tag, (await got("ob-b")).tag].sort(), ["LA-001", "LA-002"], "two chosen at once get different tags"); assert.ok(bells.includes("ob-a"));
  // Once chosen, the state and group stay as chosen; the phone number can change.
  await S.enrol(db, "ob-a", { ...form, state: "Kano", phone: "0800 000 0001" }, T); assert.equal((await got("ob-a")).state, "Lagos"); assert.equal((await got("ob-a")).phone, "0800 000 0001");

  // ── identity: off until switched on, and only passed or not passed is kept ──
  await fails(S.startId(db, "ob-a", T, deps), 409, /haven't started/);
  await S.saveObserverSettings(db, boss, { idCheck: true }, T);
  assert.equal((await S.startId(db, "ob-a", T, deps)).url, "https://identity.test/ob-a");
  await db.doc("electionReporters/ob-a").set({ dojah: { terminal: true, passed: false, receivedAt: "2027-01-01T00:00:00.000Z" } }); assert.equal((await S.observerView(db, "ob-a", T, deps)).me?.idFailedAt, undefined, "an older result says nothing about this try");
  await db.doc("electionReporters/ob-a").set({ dojah: { terminal: true, passed: false, receivedAt: "2027-01-03T10:00:00.000Z" } }); assert.equal((await S.observerView(db, "ob-a", T, deps)).me?.idFailedAt, "2027-01-03T10:00:00.000Z");
  // The real start uses the badge's own record, so its limit on tries counts here too (each check costs money).
  await db.doc("electionReporters/ob-b").set({ uid: "ob-b", starts: 3 }); await fails(S.startCheck(db, "ob-b", T), 429);
  passed.add("ob-a"); const v = await S.observerView(db, "ob-a", T, deps); assert.ok(v.me?.idPassedAt); assert.equal((await got("ob-a")).idFailedAt, undefined);

  // ── training, then the practice call ──
  await fails(S.takeQuiz(db, "ob-a", RIGHT, T), 409); await fails(S.pickPractice(db, "ob-a", "2027-01-09T09:00:00.000Z", T), 409, /training/);
  for (const uid of ["ob-a", "ob-b"]) for (const l of LESSONS) await S.lessonDone(db, uid, l.id);
  const bad = await S.takeQuiz(db, "ob-a", { ...RIGHT, q1: 0, q2: 0, q3: 0 }, T); assert.equal(bad.passed, false); assert.deepEqual(bad.wrong, ["q1", "q2", "q3"]);
  assert.equal(Object.keys(RIGHT).length, QUIZ.length); assert.equal((await S.takeQuiz(db, "ob-a", { ...RIGHT, q1: 0, q2: 0 }, T)).passed, true); await S.takeQuiz(db, "ob-b", RIGHT, T);
  const slot = "2027-01-09T09:00:00.000Z";
  const both = await Promise.allSettled([S.pickPractice(db, "ob-a", slot, T), S.pickPractice(db, "ob-b", slot, T)]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1, "one place, one person"); assert.equal((await S.observerView(db, "ob-a", T, deps)).slots[0].left, 0);
  await fails(dec("ob-a", { do: "practised" }), 400, /tag/); await dec("ob-a", { do: "practised", tagSeen: true });
  await fails(S.joinTeam(db, "ob-a", T, deps), 409, /devices/);
  await S.saveKit(db, "ob-a", { devices: [{ name: "Tecno" }, { name: "Spare", use: "sound" }], stops: [{ vote: "jan", time: "08:00", place: "Unit 019" }], emergency: { name: "A Friend", phone: "0800 000 0009" } });

  // ── into the show's team by the studio's own link ──
  await fails(S.joinTeam(db, "ob-a", T, deps), 409, /link isn't ready/);
  const rep = await makeLink(db, "ob-host", { access: "reporter", max: 10, days: 14 }, T), upd = await makeLink(db, "ob-host", { access: "updates", max: 10, days: 14 }, T);
  await fails(S.saveObserverSettings(db, boss, { links: { reporter: upd.url } }, T), 400); await S.saveObserverSettings(db, boss, { links: { reporter: rep.url, updates: upd.url } }, T);
  assert.equal((await S.observerView(db, "ob-a", T, deps)).canJoin, true); assert.equal((await S.joinTeam(db, "ob-a", T, deps)).status, "asked");
  const m = (await db.doc("studioCrew/ob-host_ob-a").get()).data()!;
  assert.equal(m.device, "LA-001-A Tecno, LA-001-B Spare".replace(/LA-001/g, (await got("ob-a")).tag!)); assert.equal(m.stops, "08:00 Unit 019"); assert.equal(m.place, "Mushin", "the local government, never the unit"); assert.equal(m.access, "reporter");
  await setMember(db, "ob-host", { uid: "ob-a", do: "approve" }, T, { push: async () => 0, bell: deps.bell, say: (async () => {}) as never });
  assert.equal((await S.observerView(db, "ob-a", T, deps)).me?.joined?.status, "in");
  await fails(dec("ob-a", { do: "decline" }), 409, /team/);

  // ── asking, turning down, leaving, and the end ──
  await dec("ob-b", { do: "ask", what: "practice" }); await fails(dec("ob-b", { do: "ask", what: "practice" }), 429);
  await dec("ob-c", { do: "decline" }); await fails(S.enrol(db, "ob-c", form, T), 409);
  const page = await S.staffView(db, T, deps); assert.equal(page.people.length, 3); assert.ok(page.log.some((l) => /chose them/.test(l.what)));
  await S.forget(db, "ob-b"); assert.equal((await db.doc("electionObservers/ob-b").get()).exists, false); assert.equal((await db.collection("electionObserversLog").where("uid", "==", "ob-b").get()).size, 0);
  assert.equal(await S.sweepObservers(db, new Date(Date.parse(OBSERVERS_DELETE_AT) - 1000)), 0); assert.ok((await S.sweepObservers(db, new Date(OBSERVERS_DELETE_AT))) > 2);
  assert.equal((await db.collection("electionObservers").get()).size + (await db.collection("electionObserversLog").get()).size, 0);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
