// Firebase Cloud Messaging against the Firestore emulator (lib/fcm-server.ts, lib/push-server.ts), with FCM itself stood in for: a device
// signs up and lands on the all-members topic, a new sign-in on the same browser takes the token over, sends go out in multicasts of at
// most 500 tokens, a token FCM says is gone is forgotten, only its owner can turn a device off, topics for a group, and a member on both
// kinds of sign-up hears once from each. Run: npm run test:push-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FCM_BATCH, TOPIC_ALL, fcmTokenId, removeFcmToken, saveFcmToken, sendFcmToMembers, sendToTopic, setTopic, topicName, validFcmToken, type FcmDeps } from "../../lib/fcm-server";
import { sendPush, sendPushToMany } from "../../lib/push-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const tok = (n: string | number) => `fcm${String(n).padStart(6, "0")}:${"A".repeat(140)}`;
const subs: string[] = [], unsubs: string[] = [], batches: number[] = [], topicSends: { topic: string; p: unknown }[] = [];
let gone = new Set<string>();
const sent: { token: string; p: Record<string, unknown>; headers: Record<string, string> }[] = [];
const fcm: FcmDeps = {
  multicast: async (tokens, data, headers) => {
    batches.push(tokens.length);
    return tokens.map((t) => {
      if (gone.has(t)) return { ok: false, code: "messaging/registration-token-not-registered" };
      sent.push({ token: t, p: JSON.parse(data.p), headers });
      return { ok: true };
    });
  },
  topic: async (topic, data) => { topicSends.push({ topic, p: JSON.parse(data.p) }); return "msg-1"; },
  subscribe: async (tokens, topic) => { subs.push(...tokens.map((t) => `${topic}:${t}`)); },
  unsubscribe: async (tokens, topic) => { unsubs.push(...tokens.map((t) => `${topic}:${t}`)); },
};
const now = new Date("2026-12-14T16:00:00Z");

(async () => {
  assert.ok(validFcmToken(tok(1)));
  assert.ok(!validFcmToken("short"));
  assert.ok(!validFcmToken(`${tok(1)}<script>`));
  assert.equal(topicName("city", "Port Harcourt"), "city-port-harcourt");
  assert.equal(topicName("interest", "Afrobeats & Fújì!"), "interest-afrobeats-fuji");

  // Signing up: saved, and on the all-members topic once.
  await saveFcmToken(db, "ada", tok(1), "Chrome", now, fcm);
  await saveFcmToken(db, "ada", tok(1), "Chrome", now, fcm);
  assert.deepEqual(subs, [`${TOPIC_ALL}:${tok(1)}`]);
  const d1 = (await db.doc(`fcmTokens/${fcmTokenId(tok(1))}`).get()).data()!;
  assert.equal(d1.uid, "ada"); assert.deepEqual(d1.topics, [TOPIC_ALL]);
  // Someone else signs in on that browser: the device is theirs now.
  await saveFcmToken(db, "bayo", tok(1), "Chrome", now, fcm);
  assert.equal((await db.doc(`fcmTokens/${fcmTokenId(tok(1))}`).get()).data()!.uid, "bayo");
  // Only the member a device belongs to can turn it off.
  await removeFcmToken(db, "ada", tok(1), fcm);
  assert.ok((await db.doc(`fcmTokens/${fcmTokenId(tok(1))}`).get()).exists);
  await removeFcmToken(db, "bayo", tok(1), fcm);
  assert.ok(!(await db.doc(`fcmTokens/${fcmTokenId(tok(1))}`).get()).exists);
  assert.deepEqual(unsubs, [`${TOPIC_ALL}:${tok(1)}`]);

  // 1,200 members with one device each: three multicasts (500, 500, 200), each device once.
  const many = Array.from({ length: 1200 }, (_, i) => `m${i}`);
  for (let i = 0; i < many.length; i += 400) {
    const b = db.batch();
    many.slice(i, i + 400).forEach((u, j) => b.set(db.doc(`fcmTokens/${fcmTokenId(tok(i + j + 10))}`), { uid: u, token: tok(i + j + 10), platform: "web", topics: [TOPIC_ALL] }));
    await b.commit();
  }
  batches.length = 0; sent.length = 0;
  gone = new Set([tok(10), tok(11)]);
  const n = await sendFcmToMembers(db, [...many, "m0"], { title: "Hi", body: "There", url: "/x", urgency: "high", ttl: 60 }, fcm);
  assert.equal(n, 1198);
  assert.deepEqual([...batches].sort((a, b) => b - a), [500, 500, 200]);
  assert.ok(batches.every((b) => b <= FCM_BATCH));
  assert.equal(new Set(sent.map((s) => s.token)).size, 1198);
  assert.deepEqual(sent[0].headers, { TTL: "60", Urgency: "high" });
  assert.equal(sent[0].p.title, "Hi");
  assert.ok(!(await db.doc(`fcmTokens/${fcmTokenId(tok(10))}`).get()).exists, "a gone token is forgotten");
  assert.ok((await db.doc(`fcmTokens/${fcmTokenId(tok(12))}`).get()).exists);
  gone = new Set();

  // A group topic: every device of these members on it, then off.
  subs.length = 0;
  assert.equal(await setTopic(db, ["m5", "m6", "nobody"], topicName("city", "Lagos"), true, fcm), 2);
  assert.equal(subs.length, 2);
  assert.deepEqual((await db.doc(`fcmTokens/${fcmTokenId(tok(15))}`).get()).data()!.topics, [TOPIC_ALL, "city-lagos"]);
  await setTopic(db, ["m5"], "city-lagos", false, fcm);
  assert.deepEqual((await db.doc(`fcmTokens/${fcmTokenId(tok(15))}`).get()).data()!.topics, [TOPIC_ALL]);
  assert.equal(await sendToTopic(TOPIC_ALL, { title: "News", body: "Hello everyone", url: "/" }, fcm), "msg-1");
  assert.equal(topicSends[0].topic, TOPIC_ALL);

  // sendPush: a member with a web push sign-up and a Firebase token hears from both (different devices), and the link carries ?r=push.
  await db.doc("pushSubscriptions/w1").set({ uid: "m7", endpoint: "https://push.example/1", keys: { p256dh: "x", auth: "y" } });
  const web: string[] = [];
  sent.length = 0;
  const both = await sendPush(db, "m7", { title: "New message", body: "From Ada", url: "/messages/c1" }, async (s) => { web.push(s.endpoint); }, fcm);
  assert.equal(both, 2);
  assert.deepEqual(web, ["https://push.example/1"]);
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].p.url), /^\/messages\/c1\?r=push/);
  // Many at once: one multicast for the Firebase devices.
  batches.length = 0;
  assert.equal(await sendPushToMany(db, ["m2", "m3", "m4", "m7"], { title: "Live", body: "Now", url: "/live/1" }, async () => {}, fcm), 5);
  assert.deepEqual(batches, [4]);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
