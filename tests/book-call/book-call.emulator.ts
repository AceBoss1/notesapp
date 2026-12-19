// "Book a call with me" links on the server (lib/book-call-server.ts) against the Firestore emulator: saving a link, the public view,
// open times, booking (the lock, the call card in Messages, the member down as going), a time taken twice, the limit per visitor,
// a declined call freeing its time, and calling around the booked time without following each other (lib/calls-server.ts).
// Part of npm run test:messages → "BOOK CALL SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { MessageError } from "../../lib/messages-server";
import { bookCall, myLink, openSlots, publicLink, saveLink, type BookDeps } from "../../lib/book-call-server";
import { answerCall, cancelCall } from "../../lib/scheduled-calls-server";
import { bookedCallNow } from "../../lib/calls-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, status: number, re: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof MessageError && e.status === status && re.test(e.message) ? true : (console.error(e), false));
const bells: { uid: string; message: string }[] = [];
const deps: BookDeps = { bell: async (n) => { bells.push({ uid: n.uid, message: n.message }); }, alerts: { email: async () => {}, push: async () => 0 } };
const quiet = { push: async () => 0, bell: async () => {}, alerts: { email: async () => {}, push: async () => 0 } };

(async () => {
  const people: [string, Record<string, unknown>][] = [
    ["bkhost", { username: "bkhost", displayName: "Chidi Host", avatar: "https://example.com/a.jpg", jobTitle: "Product designer", workplace: "ABC Studio" }],
    ["bkv1", { username: "bkv1", displayName: "Ada Visitor" }],
    ["bkv2", { username: "bkv2", displayName: "Bola Visitor" }],
    ["bkteen", { username: "bkteen", displayName: "Teen Person", teen: true }],
  ];
  for (const [uid, u] of people) { await db.doc(`users/${uid}`).set(u); await db.doc(`usernames/${u.username}`).set({ uid }); }
  const now = new Date("2026-12-21T08:00:00Z"); // Monday, 9:00 in Lagos

  // a fresh link is off, with the default title
  const fresh = await myLink(db, "bkhost");
  assert.equal(fresh.enabled, false); assert.equal(fresh.username, "bkhost");
  assert.equal(await publicLink(db, "bkhost", now.getTime()), null, "nobody sees a link that's off");

  // saving: checked, and teen-mode accounts can't switch one on
  await rejects(saveLink(db, "bkhost", { enabled: true, title: "Hi", minutes: 25, kind: "video", availability: {}, noticeHours: 4, aheadDays: 14 }, now), 400, /how long/);
  await rejects(saveLink(db, "bkteen", { enabled: true, title: "Hi", minutes: 30, kind: "video", availability: { "1": ["10:00"] }, noticeHours: 4, aheadDays: 14 }, now), 403, /18 and over/);
  const saved = await saveLink(db, "bkhost", { enabled: true, title: "Book a Strategy call", about: "Idea to launch in 4 weeks.", minutes: 30, kind: "video", availability: { "1": ["10:00", "14:00"], "2": ["09:00"] }, noticeHours: 4, aheadDays: 14, uid: "someone-else" }, now);
  assert.equal(saved.uid, "bkhost", "the uid is always the caller's");
  const pub = await publicLink(db, "BKHOST", now.getTime());
  assert.ok(pub);
  assert.equal(pub!.title, "Book a Strategy call"); assert.equal(pub!.displayName, "Chidi Host"); assert.equal(pub!.headline, "Product designer · ABC Studio");
  assert.deepEqual(pub!.dates.slice(0, 2), ["2026-12-21", "2026-12-22"]);
  assert.ok(!("uid" in pub!), "the public view has no uid");

  // open times
  assert.deepEqual(await openSlots(db, "bkhost", "2026-12-21", now.getTime()), { slots: ["2026-12-21T13:00:00.000Z"] });
  await rejects(openSlots(db, "nobody", "2026-12-21", now.getTime()), 404, /isn't open/);

  // booking
  await rejects(bookCall(db, "bkhost", { username: "bkhost", startsAt: "2026-12-21T13:00:00Z" }, now, deps), 400, /your own booking link/);
  await rejects(bookCall(db, "bkv1", { username: "bkhost", startsAt: "2026-12-21T13:30:00Z" }, now, deps), 409, /isn't open/);
  bells.length = 0;
  const b = await bookCall(db, "bkv1", { username: "bkhost", startsAt: "2026-12-21T13:00:00Z", note: "About our launch" }, now, deps);
  assert.equal(b.conversationId, "bkhost_bkv1");
  const card = (await db.doc(`conversations/bkhost_bkv1/messages/${b.messageId}`).get()).data()!;
  assert.equal(card.from, "bkv1");
  assert.equal(card.scheduledCall.booked, true); assert.equal(card.scheduledCall.by, "bkv1"); assert.deepEqual(card.scheduledCall.rsvp, { bkhost: "yes" });
  assert.equal(card.scheduledCall.topic, "Book a Strategy call"); assert.equal(card.scheduledCall.minutes, 30); assert.equal(card.scheduledCall.kind, "video");
  const idx = (await db.doc(`scheduledCalls/${b.id}`).get()).data()!;
  assert.equal(idx.booked, true); assert.equal(idx.cid, "bkhost_bkv1"); assert.equal(idx.hostUid, "bkhost");
  const msgs = await db.collection("conversations/bkhost_bkv1/messages").get();
  assert.ok(msgs.docs.some((d) => d.data().text === "About our launch"), "the note goes in as a message");
  assert.ok(bells.some((x) => x.uid === "bkhost" && /Ada Visitor booked a video call with you/.test(x.message)));
  assert.deepEqual(await openSlots(db, "bkhost", "2026-12-21", now.getTime()), { slots: [] }, "the time is taken");
  await rejects(bookCall(db, "bkv2", { username: "bkhost", startsAt: "2026-12-21T13:00:00Z" }, now, deps), 409, /just booked/);

  // the two may call around the booked time only
  assert.equal(await bookedCallNow(db, "bkv1", "bkhost", new Date("2026-12-21T12:50:00Z")), true);
  assert.equal(await bookedCallNow(db, "bkhost", "bkv1", new Date("2026-12-21T13:40:00Z")), true);
  assert.equal(await bookedCallNow(db, "bkv1", "bkhost", new Date("2026-12-21T11:00:00Z")), false);
  assert.equal(await bookedCallNow(db, "bkv2", "bkhost", new Date("2026-12-21T13:00:00Z")), false);

  // at most two upcoming bookings with the same member
  await bookCall(db, "bkv1", { username: "bkhost", startsAt: "2026-12-22T08:00:00Z" }, now, deps);
  await rejects(bookCall(db, "bkv1", { username: "bkhost", startsAt: "2026-12-28T09:00:00Z" }, now, deps), 429, /already have 2 calls booked/);

  // the member declines: the time opens again and they can't call around it
  await answerCall(db, "bkhost", b.id, "no", now, quiet);
  assert.deepEqual(await openSlots(db, "bkhost", "2026-12-21", now.getTime()), { slots: ["2026-12-21T13:00:00.000Z"] });
  assert.equal(await bookedCallNow(db, "bkv1", "bkhost", new Date("2026-12-21T13:00:00Z")), false);
  const again = await bookCall(db, "bkv2", { username: "bkhost", startsAt: "2026-12-21T13:00:00Z" }, now, deps);
  // the visitor cancels: open again
  await cancelCall(db, "bkv2", again.id, now, quiet);
  assert.deepEqual(await openSlots(db, "bkhost", "2026-12-21", now.getTime()), { slots: ["2026-12-21T13:00:00.000Z"] });

  // a block stops a booking like a message
  await db.doc("dmBlocks/bkhost_bkv2").set({ blocker: "bkhost", blocked: "bkv2" });
  await rejects(bookCall(db, "bkv2", { username: "bkhost", startsAt: "2026-12-21T13:00:00Z" }, now, deps), 404, /wasn't found/);
  assert.deepEqual(await openSlots(db, "bkhost", "2026-12-21", now.getTime()), { slots: ["2026-12-21T13:00:00.000Z"] }, "the hold is let go when the send fails");

  // switched off: gone from the public
  await saveLink(db, "bkhost", { ...saved, enabled: false }, now);
  assert.equal(await publicLink(db, "bkhost", now.getTime()), null);
  await rejects(bookCall(db, "bkv1", { username: "bkhost", startsAt: "2026-12-28T09:00:00Z" }, now, deps), 404, /isn't open/);

  console.log("BOOK CALL SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
