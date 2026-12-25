// The NotesChat button against the Firestore emulator (lib/chat-button-server.ts): who has one, on by default, settings, the brand
// colour, a guest's message reaching the account's NotesChat inbox from #NotesApp (and kept in chatLeads), and a team member's reply
// as the organisation keeping their uid in sentBy. Run: npm run test:chat-button-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { chatButtonView, getChatSettings, sendGuestMessage, setChatSettings } from "../../lib/chat-button-server";
import { getThread, sendMessage } from "../../lib/messages-server";
import { OFFICIAL_UID } from "../../lib/official-account";
import { conversationId } from "../../lib/messages-rules";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const quiet = async () => {};

(async () => {
  const users: [string, Record<string, unknown>][] = [
    ["cb_shop", { username: "reiluxe", displayName: "Rei Luxe", accountTier: "business", avatar: "https://x/a.jpg" }],
    ["cb_free", { username: "freeone", displayName: "Free One", accountTier: "standard" }],
    ["cb_org", { username: "precheksx", displayName: "Precheks", accountTier: "business", accountKind: "organisation" }],
    ["cb_ada", { username: "adax", displayName: "Ada" }],
  ];
  for (const [uid, u] of users) {
    await db.doc(`users/${uid}`).set({ role: "member", ...u });
    await db.doc(`usernames/${u.username}`).set({ uid });
  }
  // On by default for a site owner; none on Free Standard.
  const v = await chatButtonView(db, "reiluxe");
  assert.ok(v && v.on && v.colourHex === "#7a0026" && v.name === "Rei Luxe" && v.onProfile);
  assert.match(v!.greeting, /^Hi, welcome to Rei Luxe/);
  assert.equal(await chatButtonView(db, "freeone"), null);
  assert.equal(await chatButtonView(db, "nobody"), null);
  assert.ok((await chatButtonView(db, "precheksx"))?.onProfile, "organisation page");

  // Settings: greeting, side, the site's colour, and off.
  await setChatSettings(db, "cb_shop", { greeting: "Welcome to Rei Luxe 🛍️", side: "left", colour: "brand" });
  const v2 = await chatButtonView(db, "reiluxe");
  assert.equal(v2?.greeting, "Welcome to Rei Luxe 🛍️"); assert.equal(v2?.side, "left"); assert.match(String(v2?.colourHex), /^#[0-9a-f]{6}$/);
  await assert.rejects(setChatSettings(db, "cb_free", { on: true }), /comes with a site/);
  assert.equal((await getChatSettings(db, "cb_free")).allowed, false);
  console.log("settings ok");

  // A guest: checks, then the message in Rei Luxe's NotesChat from #NotesApp, with a WhatsApp link.
  await assert.rejects(sendGuestMessage(db, "reiluxe", { name: "A", phone: "08031234567", text: "hi" }, new Date(), quiet), /Add your name/);
  await assert.rejects(sendGuestMessage(db, "reiluxe", { name: "Tolu", phone: "nope", text: "hi" }, new Date(), quiet), /phone number/);
  await assert.rejects(sendGuestMessage(db, "freeone", { name: "Tolu", phone: "08031234567", text: "hi" }, new Date(), quiet), /isn't available/);
  await sendGuestMessage(db, "reiluxe", { name: "Tolu Ade", phone: "0803 123 4567", text: "Do you have the black tote?", page: "https://reiluxe.com/bags?x=1" }, new Date(), quiet);
  const t = await getThread(db, "cb_shop", conversationId("cb_shop", OFFICIAL_UID));
  const last = t.messages.at(-1)!;
  assert.equal(last.from, OFFICIAL_UID);
  assert.match(last.text, /Tolu Ade · 08031234567/); assert.match(last.text, /Do you have the black tote\?/);
  assert.match(last.text, /https:\/\/wa\.me\/2348031234567/); assert.match(last.text, /on reiluxe\.com\/bags/);
  const leads = await db.collection("chatLeads").where("ownerUid", "==", "cb_shop").get();
  assert.equal(leads.size, 1);
  console.log("guest ok");

  // Turned off: no button, no guest messages.
  await setChatSettings(db, "cb_shop", { on: false });
  assert.equal(await chatButtonView(db, "reiluxe"), null);
  await assert.rejects(sendGuestMessage(db, "reiluxe", { name: "Tolu", phone: "08031234567", text: "again" }, new Date(), quiet), /isn't available/);

  // The team answers as the organisation: the message is from the organisation, with who wrote it.
  await sendMessage(db, "cb_ada", "cb_org", { text: "Hello Precheks" }, new Date(), quiet);
  await sendMessage(db, "cb_org", "cb_ada", { text: "Hi Ada, how can we help?", sentBy: "cb_team1" }, new Date(), quiet);
  const th = await getThread(db, "cb_ada", conversationId("cb_ada", "cb_org"));
  assert.equal(th.messages.at(-1)?.from, "cb_org"); assert.equal(th.messages.at(-1)?.sentBy, "cb_team1");
  assert.equal(th.messages[0].sentBy, undefined);
  console.log("team ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
