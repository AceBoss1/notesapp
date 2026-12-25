// "Needs you" bells on the server (lib/email.ts notifyBell, lib/notice-pins-server.ts) against the Firestore emulator: written with what the
// box shows, and taken down once what they asked for is done elsewhere. Run: npm run test:notices-server → prints "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getAdminDb } from "../../lib/firebase-admin";
import { notifyBell } from "../../lib/email";
import { arrivedPin, needsYou, pinFields, SUSPENSION_PIN } from "../../lib/notice-groups";
import { clearPins } from "../../lib/notice-pins-server";
import { confirmOrder } from "../../lib/orders-server";
import { liftExpiredSuspensions } from "../../lib/reports-server";
import type { AppNotification } from "../../lib/notifications";

initializeApp({ projectId: "demo-notesapp" });
const db = getAdminDb();
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
const needs = async (uid: string) => needsYou(await bells(uid)).map((n) => n.pinKey);

(async () => {
  // Written whole, with the face when there is one.
  await notifyBell({ uid: "ada", type: "event", linkHref: "/events/1?requests=1", message: "Tobi asked to join Meetup.", actor: { username: "tobi", name: "Tobi", avatar: "/t.png" } });
  await notifyBell({ uid: "ada", type: "order", linkHref: "/orders", message: "Delivered? Please confirm: Bag", pin: arrivedPin("r1", "Bag") });
  await notifyBell({ uid: "ada", type: "order", linkHref: "/orders", message: "Delivered? Please confirm: Cap", pin: arrivedPin("r2", "Cap") });
  const mine = await bells("ada");
  const face = mine.find((n) => n.type === "event")!;
  assert.deepEqual([face.actorUsername, face.actorDisplayName, face.actorAvatar, face.pin], ["tobi", "Tobi", "/t.png", undefined]);
  const bag = mine.find((n) => n.pinKey === "order_r1")!;
  assert.deepEqual([bag.pin, bag.pinTitle, bag.pinAct, bag.read], [true, "Has your Bag arrived?", "Confirm", false]);
  assert.deepEqual((await needs("ada")).sort(), ["order_r1", "order_r2"]);

  // The bell's own query for them: equality filters only.
  const open = await db.collection("notifications").where("recipientUid", "==", "ada").where("pin", "==", true).where("read", "==", false).limit(5).get();
  assert.equal(open.size, 2);

  // Taken down: that one only, that member's only, and once.
  await notifyBell({ uid: "bola", type: "order", linkHref: "/orders", message: "x", pin: arrivedPin("r1", "Bag") });
  assert.equal(await clearPins(db, "ada", "order_r1"), 1);
  assert.equal(await clearPins(db, "ada", "order_r1"), 0);
  assert.equal(await clearPins(db, null, "order_r1"), 0);
  assert.deepEqual(await needs("ada"), ["order_r2"]); assert.deepEqual(await needs("bola"), ["order_r1"]);

  // An order confirmed anywhere (the buyer, the 7 days, an admin) settles both sides.
  await db.doc("storeOrders/r2").set({ reference: "r2", status: "delivered", buyerUid: "ada", sellerUid: "shop", itemTitle: "Cap", parcelId: "P2", amountKobo: 1000, sellerUsername: "shop" });
  await db.doc("parcels/P2").set({ status: "delivered" });
  await notifyBell({ uid: "shop", type: "order", linkHref: "/orders", message: "A buyer reported a problem with an order", pin: { key: "problem_r2", title: "A buyer reported a problem", act: "Open" } });
  assert.deepEqual(await needs("shop"), ["problem_r2"]);
  await confirmOrder("r2", "buyer");
  assert.deepEqual(await needs("ada"), []); assert.deepEqual(await needs("shop"), []);

  // A suspension that runs out.
  await db.doc("users/kemi").set({ username: "kemi", suspended: true });
  await db.doc("suspensions/kemi").set({ reason: "x", until: "2026-01-01T00:00:00.000Z" });
  await db.collection("notifications").add({ recipientUid: "kemi", type: "suspended", message: "Your account was suspended", ...pinFields(SUSPENSION_PIN), read: false, createdAt: new Date(Date.now() - 1000).toISOString() });
  assert.deepEqual(await needs("kemi"), ["suspension"]);
  assert.equal(await liftExpiredSuspensions(db), 1);
  assert.deepEqual(await needs("kemi"), []);
  assert.equal((await bells("kemi")).filter((n) => !n.read).map((n) => n.type).join(), "unsuspended");

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
