// Disappearing messages on the server (lib/disappearing-server.ts, and the writers in lib/messages-server.ts and lib/groups-server.ts)
// against the Firestore emulator: who may set the timer, the line in the chat, messages written with expireAt only while it's on, and
// the clean-up taking each one out with its files, kept copies, pins, quotes and inbox preview.
// Part of npm run test:messages → "DISAPPEARING SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { MessageError, sendMessage } from "../../lib/messages-server";
import { sendGroupMessage } from "../../lib/groups-server";
import { setDisappear, sweepDisappeared } from "../../lib/disappearing-server";
import { DISAPPEARED_TEXT } from "../../lib/disappearing";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, status: number) =>
  assert.rejects(p, (e: unknown) => e instanceof MessageError && e.status === status ? true : (console.error(e), false));
const quiet = async () => {};
const noAlerts = { email: async () => {}, push: async () => 0 };
const groupDeps = { isAdmin: async () => false, push: async () => 0 };

(async () => {
  for (const u of ["da", "db", "dc"]) await db.doc(`users/${u}`).set({ username: u, displayName: u.toUpperCase() + " Person" });
  for (const [a, b] of [["da", "db"], ["db", "da"]]) await db.doc(`follows/${a}_${b}`).set({ at: "2026-12-01T00:00:00Z" });
  const cid = "da_db";
  const t0 = new Date("2026-12-19T10:00:00Z");

  // before the timer: no expireAt
  const before = await sendMessage(db, "da", "db", { text: "Before the timer" }, t0, quiet, noAlerts);
  assert.equal((await db.doc(`conversations/${cid}/messages/${before.messageId}`).get()).data()?.expireAt, undefined);

  // either person in a one-to-one chat turns it on; a line tells both
  await setDisappear(db, "db", cid, "24h", new Date("2026-12-19T10:01:00Z"));
  const conv = (await db.doc(`conversations/${cid}`).get()).data()!;
  assert.deepEqual(conv.disappear, { after: "24h", by: "db", at: "2026-12-19T10:01:00.000Z" });
  const notices = (await db.collection(`conversations/${cid}/messages`).where("notice.kind", "==", "disappear").get()).docs.map((d) => d.data());
  assert.equal(notices.length, 1); assert.equal(notices[0].from, "db"); assert.equal(notices[0].notice.after, "24h"); assert.equal(notices[0].expireAt, undefined, "the line itself stays");
  // setting the same again adds nothing
  await setDisappear(db, "db", cid, "24h", new Date("2026-12-19T10:02:00Z"));
  assert.equal((await db.collection(`conversations/${cid}/messages`).where("notice.kind", "==", "disappear").get()).size, 1);
  // bad values, people outside the chat, child profiles
  await rejects(setDisappear(db, "da", cid, "1h"), 400);
  await rejects(setDisappear(db, "dc", cid, "7d"), 404);
  await rejects(setDisappear(db, "kid_x", cid, "7d"), 403);

  // while it's on, new messages carry expireAt = sent + 24 hours
  const t1 = new Date("2026-12-19T11:00:00Z");
  const timed = await sendMessage(db, "da", "db", { text: "Gone tomorrow" }, t1, quiet, noAlerts);
  const reply = await sendMessage(db, "db", "da", { text: "Noted", replyToId: timed.messageId }, new Date("2026-12-19T11:05:00Z"), quiet, noAlerts);
  const tm = (await db.doc(`conversations/${cid}/messages/${timed.messageId}`).get()).data()!;
  assert.ok(tm.expireAt instanceof Timestamp);
  assert.equal(tm.expireAt.toDate().toISOString(), "2026-12-20T11:00:00.000Z");
  // kept and pinned, to check they go with it
  await db.doc(`keptMessages/da_${timed.messageId}`).set({ uid: "da", cid, messageId: timed.messageId, text: "Gone tomorrow", keptAt: "x" });
  await db.doc(`conversations/${cid}`).update({ pinned: [{ id: timed.messageId, by: "da", at: "x" }] });

  // turned off: later messages stay, the timed one still goes
  await setDisappear(db, "da", cid, null, new Date("2026-12-19T12:00:00Z"));
  assert.equal((await db.doc(`conversations/${cid}`).get()).data()?.disappear, undefined);
  const after = await sendMessage(db, "da", "db", { text: "After the timer" }, new Date("2026-12-19T12:30:00Z"), quiet, noAlerts);
  assert.equal((await db.doc(`conversations/${cid}/messages/${after.messageId}`).get()).data()?.expireAt, undefined);

  // the clean-up: nothing before its time
  assert.equal((await sweepDisappeared(db, new Date("2026-12-20T10:59:00Z"))).deleted, 0);
  const removed: string[] = [];
  const r = await sweepDisappeared(db, new Date("2026-12-20T11:30:00Z"), async (k) => { removed.push(k); });
  assert.equal(r.deleted, 2, "the timed message and the reply sent while the timer was on");
  assert.equal((await db.doc(`conversations/${cid}/messages/${timed.messageId}`).get()).exists, false);
  assert.equal((await db.doc(`conversations/${cid}/messages/${reply.messageId}`).get()).exists, false);
  assert.equal((await db.doc(`conversations/${cid}/messages/${before.messageId}`).get()).exists, true);
  assert.equal((await db.doc(`conversations/${cid}/messages/${after.messageId}`).get()).exists, true);
  assert.equal((await db.doc(`keptMessages/da_${timed.messageId}`).get()).exists, false, "kept copies go too");
  assert.deepEqual((await db.doc(`conversations/${cid}`).get()).data()?.pinned, []);
  assert.equal((await sweepDisappeared(db, new Date("2026-12-21T00:00:00Z"))).deleted, 0, "nothing left to take");

  // the inbox preview, when the last message disappears
  await setDisappear(db, "da", cid, "7d", new Date("2026-12-21T00:00:00Z"));
  await sendMessage(db, "da", "db", { text: "Last words" }, new Date("2026-12-21T01:00:00Z"), quiet, noAlerts);
  await sweepDisappeared(db, new Date("2026-12-28T02:00:00Z"));
  assert.equal((await db.doc(`conversations/${cid}`).get()).data()?.lastMessage.text, DISAPPEARED_TEXT);

  // groups: only an admin, never a team room; group messages are timed too
  await db.doc("conversations/g_dis").set({ kind: "group", scope: "public", title: "Book club", participants: ["da", "db", "dc"], adminUids: ["da"], createdAt: "2026-12-01T00:00:00Z", unread: {} });
  await rejects(setDisappear(db, "db", "g_dis", "7d"), 403);
  await setDisappear(db, "da", "g_dis", "90d", new Date("2026-12-19T10:00:00Z"));
  const g = await sendGroupMessage(db, "db", "g_dis", { text: "Hello all" }, new Date("2026-12-19T10:10:00Z"), quiet, groupDeps);
  assert.equal((await db.doc(`conversations/g_dis/messages/${g.messageId}`).get()).data()?.expireAt.toDate().toISOString(), "2027-03-19T10:10:00.000Z");
  await db.doc("conversations/team_x").set({ kind: "group", scope: "team", title: "Staff", participants: ["da"], adminUids: ["da"], createdAt: "2026-12-01T00:00:00Z" });
  await rejects(setDisappear(db, "da", "team_x", "7d"), 400);

  console.log("DISAPPEARING SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
