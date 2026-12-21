// Contact cards in chats (lib/contact-card.ts, lib/contact-card-server.ts, lib/messages-server.ts, lib/groups-server.ts): sending one,
// what's stored, the chat list's line, replies, forwarding, keeping, deleting and the card drawn from the profile, against the Firestore
// emulator. Part of npm run test:messages → "CONTACT CARD OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { sendMessage, quoteOf, getThread } from "../../lib/messages-server";
import { sendGroupMessage } from "../../lib/groups-server";
import { forwardMessage, keepMessage } from "../../lib/message-forward";
import { changeMessage } from "../../lib/message-edits";
import { contactCardFor, findContactCard } from "../../lib/contact-card-server";
import { OFFICIAL_UID } from "../../lib/official-account";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const quiet = async () => {};
const alerts = { email: async () => {}, push: async () => 0 };
const noGroupPush = { push: async () => 0 } as never;
(async () => {
  await db.doc("users/ca").set({ username: "ada", displayName: "Ada Okafor", accountTier: "pro", avatar: "https://x/a.webp", jobTitle: "Founder", workplace: "Okafor Labs",
    social: { linkedin: "in/ada", facebook: "ada.okafor", whatsapp: "08031234567", website: "javascript:alert(1)" } });
  await db.doc("users/cb").set({ username: "bayo", displayName: "Bayo", accountTier: "standard", experience: [{ title: "Teacher", org: "Unilag", from: "2020-01", current: true }] });
  await db.doc("users/cc").set({ username: "chi", displayName: "Chi", accountTier: "standard" });
  await db.doc("users/cs").set({ username: "sus", displayName: "Suspended", suspended: true });
  for (const [n, uid] of [["ada", "ca"], ["bayo", "cb"], ["chi", "cc"], ["sus", "cs"]]) await db.doc(`usernames/${n}`).set({ uid });
  await db.doc("conversations/g_cards").set({ kind: "group", title: "Cards", participants: ["ca", "cb", "cc"], adminUids: ["ca"], createdAt: "2026-12-21T09:00:00Z" });

  // the card drawn from the profile: main role, links (#NotesApp first, unreadable ones left out), never stored in the message
  const card = (await contactCardFor(db, "ca", "https://www.notesapp.name.ng"))!;
  assert.equal(card.name, "Ada Okafor"); assert.equal(card.title, "Founder"); assert.equal(card.org, "Okafor Labs"); assert.equal(card.profilePath, "/u/ada");
  assert.deepEqual(card.links.map((l) => l.key), ["notesapp", "facebook", "linkedin", "whatsapp"]);
  assert.equal(card.links[0].href, "https://www.notesapp.name.ng/u/ada");
  assert.equal(card.links.find((l) => l.key === "whatsapp")!.href, "https://wa.me/2348031234567");
  assert.equal((await contactCardFor(db, "cb", ""))!.title, "Teacher", "no main role: the latest current one");
  assert.equal(await contactCardFor(db, "cs", ""), null, "suspended: no card");
  assert.equal(await contactCardFor(db, "nobody", ""), null);
  assert.equal(await contactCardFor(db, "../users/ca", ""), null);
  assert.deepEqual(await findContactCard(db, { username: "@Bayo" }), { uid: "cb", name: "Bayo" });

  // send your own card to someone; then someone else's by username
  const t0 = new Date("2026-12-21T10:00:00Z");
  const r = await sendMessage(db, "ca", "cb", { text: "", contactCard: { uid: "ca" } }, t0, quiet, alerts);
  const m = (await db.doc(`conversations/${r.conversationId}/messages/${r.messageId}`).get()).data()!;
  assert.equal(m.contactCard, "ca"); assert.equal(m.text, ""); assert.equal(m.title, undefined);
  assert.deepEqual(Object.keys(m).sort(), ["contactCard", "createdAt", "from", "text"], "only whose card it is: nothing copied from the profile");
  assert.equal((await db.doc(`conversations/${r.conversationId}`).get()).data()!.lastMessage.text, "👤 Contact card: Ada Okafor");
  const r2 = await sendMessage(db, "ca", "cb", { text: "", contactCard: { username: "chi" } }, new Date("2026-12-21T10:01:00Z"), quiet, alerts);
  assert.equal((await db.doc(`conversations/${r2.conversationId}/messages/${r2.messageId}`).get()).data()!.contactCard, "cc");
  const thread = await getThread(db, "cb", r.conversationId);
  assert.equal(thread.messages[0].contactCard, "ca");
  assert.equal((await quoteOf(db, r.conversationId, r.messageId)).text, "👤 Contact card");

  // refused: a suspended or unknown person, a card with words, a card to #NotesApp's account
  await assert.rejects(sendMessage(db, "ca", "cb", { text: "", contactCard: { uid: "cs" } }, t0, quiet, alerts), /can't be shared/);
  await assert.rejects(sendMessage(db, "ca", "cb", { text: "", contactCard: { username: "nobody" } }, t0, quiet, alerts), /can't be shared/);
  await assert.rejects(sendMessage(db, "ca", "cb", { text: "", contactCard: "ca" }, t0, quiet, alerts), /can't be shared/);
  await assert.rejects(sendMessage(db, "ca", "cb", { text: "hi", contactCard: { uid: "ca" } }, t0, quiet, alerts), /on its own/);
  await db.doc(`conversations/ca_${OFFICIAL_UID}`).set({ participants: ["ca", OFFICIAL_UID].sort(), createdAt: "2026-12-21T09:00:00Z", unread: {} });
  await assert.rejects(sendMessage(db, "ca", OFFICIAL_UID, { text: "", contactCard: { uid: "ca" } }, t0, quiet, alerts), /written replies/);

  // in a group
  const g = await sendGroupMessage(db, "cb", "g_cards", { text: "", contactCard: { uid: "cb" } }, new Date("2026-12-21T10:02:00Z"), quiet, noGroupPush);
  assert.equal((await db.doc(`conversations/g_cards/messages/${g.messageId}`).get()).data()!.contactCard, "cb");
  assert.equal((await db.doc("conversations/g_cards").get()).data()!.lastMessage.text, "👤 Contact card: Bayo");

  // forwarded as a card; kept with whose card it is; deleting it takes the card off
  const f = await forwardMessage(db, "cb", r.conversationId, r.messageId, ["g_cards"], undefined, new Date("2026-12-21T10:03:00Z"), quiet);
  assert.deepEqual(f, { sent: ["g_cards"], failed: [] });
  const fwd = (await db.collection("conversations/g_cards/messages").where("forwarded", "==", true).get()).docs[0].data();
  assert.equal(fwd.contactCard, "ca"); assert.equal(fwd.from, "cb");
  await keepMessage(db, "cb", r.conversationId, r.messageId, true);
  assert.equal((await db.doc(`keptMessages/cb_${r.messageId}`).get()).data()!.contactCard, "ca");
  const r3 = await sendMessage(db, "ca", "cb", { text: "", contactCard: { uid: "ca" } }, new Date("2026-12-21T10:04:00Z"), quiet, alerts); // not read yet: deleted at once
  await changeMessage(db, "ca", r3.conversationId, r3.messageId, "delete", null, quiet, new Date("2026-12-21T10:05:00Z"), quiet);
  const gone = (await db.doc(`conversations/${r3.conversationId}/messages/${r3.messageId}`).get()).data()!;
  assert.ok(gone.deleted); assert.equal(gone.contactCard, undefined);

  console.log("CONTACT CARD OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
