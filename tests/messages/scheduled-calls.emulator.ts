// Scheduled calls in Messages (lib/scheduled-calls-server.ts) against the Firestore emulator: the card goes in as a message with the
// usual checks, answers and cancelling change both the card and the index, and the reminder goes out once, to the right people.
// Part of npm run test:messages → "SCHEDULED CALLS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { MessageError } from "../../lib/messages-server";
import { changeMessage } from "../../lib/message-edits";
import { forwardMessage } from "../../lib/message-forward";
import { answerCall, cancelCall, scheduleCall, sendScheduledCallReminders, type ScheduleDeps } from "../../lib/scheduled-calls-server";
import type { PushPayload } from "../../lib/push-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, status: number, re: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof MessageError && e.status === status && re.test(e.message) ? true : (console.error(e), false));

const pushes: [string, PushPayload][] = [];
const bells: { uid: string; message: string }[] = [];
const deps: ScheduleDeps = {
  push: async (uid, p) => { pushes.push([uid, p]); return 1; },
  bell: async (n) => { bells.push({ uid: n.uid, message: n.message }); },
  alerts: { email: async () => {}, push: async () => 0 },
  group: { isAdmin: async () => false, push: async () => 0 },
};
const reset = () => { pushes.length = 0; bells.length = 0; };

(async () => {
  for (const u of ["sa", "sb", "sc", "sd"]) await db.doc(`users/${u}`).set({ username: u, displayName: u.toUpperCase() + " Person" });
  // sa and sb follow each other; sa follows sc, but sc doesn't follow back
  for (const [a, b] of [["sa", "sb"], ["sb", "sa"], ["sa", "sc"]]) await db.doc(`follows/${a}_${b}`).set({ at: "2026-12-01T00:00:00Z" });
  await db.doc("conversations/g_sched").set({ kind: "group", title: "Book club", participants: ["sa", "sc", "sd"], adminUids: ["sa"], createdAt: "2026-12-01T00:00:00Z", unread: {} });
  const now = new Date("2026-12-18T21:30:00Z");
  const start = "2026-12-22T14:00:00.000Z";

  // one-to-one: a card message from sa to sb, and the index
  const r = await scheduleCall(db, "sa", { toUid: "sb", kind: "video", startsAt: start, minutes: 30, topic: "Budget review" }, now, deps);
  assert.equal(r.conversationId, "sa_sb");
  const msg = (await db.doc(`conversations/sa_sb/messages/${r.messageId}`).get()).data()!;
  assert.equal(msg.from, "sa");
  assert.equal(msg.text, "📅 Video call · Tue 22 Dec, 3:00 pm (WAT) · Budget review");
  assert.deepEqual(msg.scheduledCall, { id: r.id, kind: "video", startsAt: start, minutes: 30, topic: "Budget review", by: "sa", byName: "SA Person", group: false, status: "scheduled", rsvp: {} });
  const idx = (await db.doc(`scheduledCalls/${r.id}`).get()).data()!;
  assert.equal(idx.cid, "sa_sb"); assert.equal(idx.messageId, r.messageId); assert.deepEqual(idx.memberUids.sort(), ["sa", "sb"]);
  const conv = (await db.doc("conversations/sa_sb").get()).data()!;
  assert.equal(conv.lastMessage.text, msg.text, "the inbox shows the call's words"); assert.equal(conv.unread.sb, 1);

  // the checks of a message and of a call
  await rejects(scheduleCall(db, "sa", { toUid: "sc", kind: "audio", startsAt: start, minutes: 30 }, now, deps), 403, /follow each other/);
  await rejects(scheduleCall(db, "sa", { toUid: "sb", kind: "audio", startsAt: "2026-12-18T21:00:00Z", minutes: 30 }, now, deps), 400, /hasn't passed/);
  await rejects(scheduleCall(db, "sa", { toUid: "sa", kind: "audio", startsAt: start, minutes: 30 }, now, deps), 400, /who the call is with/);
  await db.doc("dmBlocks/sb_sa").set({ blocker: "sb", blocked: "sa" });
  await rejects(scheduleCall(db, "sa", { toUid: "sb", kind: "audio", startsAt: start, minutes: 30 }, now, deps), 404, /wasn't found/);
  await db.doc("dmBlocks/sb_sa").delete();
  await rejects(scheduleCall(db, "sb", { conversationId: "g_sched", kind: "audio", startsAt: start, minutes: 30 }, now, deps), 404, /group wasn't found/);

  // the card can't be edited or forwarded (it can still be deleted)
  await rejects(changeMessage(db, "sa", "sa_sb", r.messageId, "edit", "new words"), 409, /can't be edited/);
  await rejects(forwardMessage(db, "sa", "sa_sb", r.messageId, ["g_sched"], undefined, now, async () => {}), 400, /can't be forwarded/);

  // answers: the other person, not the organiser; the organiser hears about it
  reset();
  await rejects(answerCall(db, "sa", r.id, "yes", now, deps), 400, /you're going/);
  await rejects(answerCall(db, "sc", r.id, "yes", now, deps), 404, /wasn't found/);
  await rejects(answerCall(db, "sb", r.id, "maybe", now, deps), 400, /yes or no/);
  assert.deepEqual(await answerCall(db, "sb", r.id, "yes", now, deps), { rsvp: "yes" });
  assert.equal((await db.doc(`conversations/sa_sb/messages/${r.messageId}`).get()).data()!.scheduledCall.rsvp.sb, "yes");
  assert.equal((await db.doc(`scheduledCalls/${r.id}`).get()).data()!.rsvp.sb, "yes");
  assert.deepEqual(bells, [{ uid: "sa", message: "SB Person accepted your video call" }]);
  assert.equal(pushes.length, 1); assert.equal(pushes[0][0], "sa");
  reset();
  await answerCall(db, "sb", r.id, "yes", now, deps);
  assert.equal(bells.length, 0, "the same answer again says nothing");

  // the reminder: not yet, then once in the 15 minutes before, to both (the organiser too), never twice
  reset();
  assert.equal(await sendScheduledCallReminders(db, new Date("2026-12-22T13:40:00Z"), deps), 0);
  assert.equal(await sendScheduledCallReminders(db, new Date("2026-12-22T13:48:00Z"), deps), 1);
  assert.deepEqual(pushes.map(([u]) => u).sort(), ["sa", "sb"]);
  const toSb = pushes.find(([u]) => u === "sb")![1];
  assert.equal(toSb.body, "Video call with SA Person starts in 12 minutes · Budget review"); assert.equal(toSb.url, "/messages/sa_sb");
  assert.equal(pushes.find(([u]) => u === "sa")![1].body, "Video call with SB Person starts in 12 minutes · Budget review");
  reset();
  assert.equal(await sendScheduledCallReminders(db, new Date("2026-12-22T13:58:00Z"), deps), 0, "once only");
  assert.equal(pushes.length, 0);

  // a group call: everyone in the group may answer; someone who said no isn't reminded; someone who muted the chat is only if they said yes
  const g = await scheduleCall(db, "sc", { conversationId: "g_sched", kind: "audio", startsAt: "2026-12-23T09:00:00.000Z", minutes: 60 }, now, deps);
  const gm = (await db.doc(`conversations/g_sched/messages/${g.messageId}`).get()).data()!;
  assert.equal(gm.scheduledCall.group, true); assert.equal(gm.text, "📅 Voice call · Wed 23 Dec, 10:00 am (WAT)");
  await answerCall(db, "sa", g.id, "no", now, deps);
  await db.doc("convMutes/sd_g_sched").set({ uid: "sd", cid: "g_sched" });
  reset();
  await sendScheduledCallReminders(db, new Date("2026-12-23T08:50:00Z"), deps);
  assert.deepEqual(pushes.map(([u]) => u), ["sc"], "sa said no and sd muted the chat without answering");
  assert.equal(pushes[0][1].body, "Voice call with Book club starts in 10 minutes");

  // group sending locked to admins: a member who isn't an admin can't post the card
  await db.doc("conversations/g_sched").update({ sendLocked: true });
  await rejects(scheduleCall(db, "sd", { conversationId: "g_sched", kind: "audio", startsAt: start, minutes: 30 }, now, deps), 403, /Only group admins/);
  await db.doc("conversations/g_sched").update({ sendLocked: false });

  // cancelling: only the organiser; everyone who hadn't said no is told; then no reminder and no answers
  const c = await scheduleCall(db, "sa", { conversationId: "g_sched", kind: "video", startsAt: "2026-12-24T09:00:00.000Z", minutes: 30, topic: "Chapter 4" }, now, deps);
  await answerCall(db, "sc", c.id, "no", now, deps);
  await rejects(cancelCall(db, "sd", c.id, now, deps), 403, /Only the person who scheduled/);
  reset();
  assert.deepEqual(await cancelCall(db, "sa", c.id, now, deps), { ok: true });
  const cm = (await db.doc(`conversations/g_sched/messages/${c.messageId}`).get()).data()!;
  assert.equal(cm.scheduledCall.status, "cancelled"); assert.ok(cm.scheduledCall.cancelledAt);
  assert.deepEqual(bells.map((b) => b.uid), ["sd"], "sc said no, so only sd is told");
  assert.equal(bells[0].message, "SA Person cancelled the video call: Chapter 4");
  assert.equal(pushes.length, 0, "sd muted the chat: a bell, no push");
  await rejects(answerCall(db, "sd", c.id, "yes", now, deps), 409, /cancelled/);
  reset();
  assert.equal(await sendScheduledCallReminders(db, new Date("2026-12-24T08:50:00Z"), deps), 0);
  assert.deepEqual(await cancelCall(db, "sa", c.id, now, deps), { ok: true }, "cancelling twice is fine");

  // a card deleted from the chat: no reminder, no answers
  const d = await scheduleCall(db, "sa", { toUid: "sb", kind: "audio", startsAt: "2026-12-25T09:00:00.000Z", minutes: 15 }, now, deps);
  await db.doc(`conversations/sa_sb/messages/${d.messageId}`).update({ deleted: { at: now.toISOString() }, text: "" });
  await rejects(answerCall(db, "sb", d.id, "yes", now, deps), 404, /taken out of the chat/);
  reset();
  assert.equal(await sendScheduledCallReminders(db, new Date("2026-12-25T08:50:00Z"), deps), 0);
  assert.equal(pushes.length, 0);

  // after it ends, answers are refused
  await rejects(answerCall(db, "sb", r.id, "no", new Date("2026-12-22T15:00:00Z"), deps), 409, /finished/);

  console.log("SCHEDULED CALLS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
