// The digital card's Exchange contacts, People I've met, scan counts and Book a call (lib/card-contacts-server.ts,
// lib/contact-card-server.ts), against the Firestore emulator. Part of npm run test:messages → "CARD CONTACTS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { contactCardFor } from "../../lib/contact-card-server";
import { cardStatsFor, countCardEvent, eraseCardContacts, exchangeContacts, forgetPerson, haveMet, noteOn, peopleMet } from "../../lib/card-contacts-server";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const quiet = async () => {};
const alerts = { email: async () => {}, push: async () => 0 };
(async () => {
  const users: [string, string, Record<string, unknown>][] = [
    ["xa", "ama", { displayName: "Ama Mensah", jobTitle: "Founder", workplace: "Mensah Labs" }],
    ["xb", "bisi", { displayName: "Bisi" }],
    ["xc", "chidi", { displayName: "Chidi" }],
    ["xd", "dayo", { displayName: "Dayo", teen: true }],
    ["xs", "susi", { displayName: "Susi", suspended: true }],
    ["xn", "", { displayName: "No username" }],
    ["xe", "ese", { displayName: "Ese" }],
  ];
  for (const [uid, username, rest] of users) {
    await db.doc(`users/${uid}`).set({ username, accountTier: "standard", ...rest });
    if (username) await db.doc(`usernames/${username}`).set({ uid });
  }
  const t0 = new Date("2026-12-21T10:00:00Z");

  // Book a call on the card: only while the link is on
  assert.equal((await contactCardFor(db, "xa", ""))!.bookPath, undefined);
  await db.doc("bookingLinks/xa").set({ uid: "xa", username: "ama", enabled: false });
  assert.equal((await contactCardFor(db, "xa", ""))!.bookPath, undefined);
  await db.doc("bookingLinks/xa").set({ uid: "xa", username: "ama", enabled: true });
  assert.equal((await contactCardFor(db, "xa", ""))!.bookPath, "/book/ama");
  await db.doc("bookingLinks/xs").set({ uid: "xs", username: "susi", enabled: true });
  assert.equal(await contactCardFor(db, "xs", ""), null, "a suspended member's card isn't shown, Book a call or not");

  // Exchange: Bisi opens Ama's card from its QR code
  const r = await exchangeContacts(db, "xb", "@Ama", "qr", t0, quiet, alerts);
  assert.equal(r.sent, true); assert.equal(r.already, false);
  const msgs = (await db.collection(`conversations/${r.conversationId}/messages`).get()).docs.map((d) => d.data());
  assert.equal(msgs.length, 1); assert.equal(msgs[0].contactCard, "xb", "Bisi's own card"); assert.equal(msgs[0].from, "xb");
  assert.deepEqual((await db.doc("cardContacts/xa/met/xb").get()).data(), { uid: "xb", at: t0.toISOString(), where: "qr" });
  assert.deepEqual((await db.doc("cardContacts/xb/met/xa").get()).data(), { uid: "xa", at: t0.toISOString(), where: "qr" });
  assert.equal(await haveMet(db, "xb", "ama"), true); assert.equal(await haveMet(db, "xa", "bisi"), true); assert.equal(await haveMet(db, "xc", "ama"), false);

  // dedupe: again, either way round, sends nothing more
  assert.deepEqual(await exchangeContacts(db, "xb", "ama", "link", new Date("2026-12-21T11:00:00Z"), quiet, alerts), { sent: false, already: true });
  assert.deepEqual(await exchangeContacts(db, "xa", "bisi", "nfc", new Date("2026-12-21T11:00:00Z"), quiet, alerts), { sent: false, already: true });
  assert.equal((await db.collection(`conversations/${r.conversationId}/messages`).get()).size, 1);

  // the other direction: Ama on Chidi's card by NFC (Chidi has a link from Ama's side only after this)
  const r2 = await exchangeContacts(db, "xa", "chidi", "nfc", new Date("2026-12-21T12:00:00Z"), quiet, alerts);
  assert.equal(r2.sent, true);
  assert.equal((await db.doc("cardContacts/xc/met/xa").get()).data()!.where, "nfc");
  // one side removed: exchanging again puts it back (and sends the card again), the other side keeps its first date
  await forgetPerson(db, "xc", "xa");
  const r3 = await exchangeContacts(db, "xa", "chidi", "link", new Date("2026-12-22T09:00:00Z"), quiet, alerts);
  assert.equal(r3.sent, true);
  assert.equal((await db.doc("cardContacts/xc/met/xa").get()).data()!.where, "card");
  assert.equal((await db.doc("cardContacts/xa/met/xc").get()).data()!.at, "2026-12-21T12:00:00.000Z");

  // refused: own card, unknown card, suspended owner or visitor, no username, blocked either way, teen who doesn't follow, and nothing written
  await assert.rejects(exchangeContacts(db, "xa", "ama", "link", t0, quiet, alerts), /your own card/);
  await assert.rejects(exchangeContacts(db, "xa", "nobody", "link", t0, quiet, alerts), /wasn't found/);
  await assert.rejects(exchangeContacts(db, "xa", "susi", "link", t0, quiet, alerts), /wasn't found/);
  await assert.rejects(exchangeContacts(db, "xs", "ama", "link", t0, quiet, alerts), /can't do that/);
  await assert.rejects(exchangeContacts(db, "xn", "ama", "link", t0, quiet, alerts), /Finish your profile/);
  await db.doc("dmBlocks/xe_xa").set({ at: "x" }); // Ese blocked Ama
  await assert.rejects(exchangeContacts(db, "xa", "ese", "qr", t0, quiet, alerts), /wasn't found/);
  await assert.rejects(exchangeContacts(db, "xe", "ama", "qr", t0, quiet, alerts), /blocked this member/);
  await assert.rejects(exchangeContacts(db, "xa", "dayo", "qr", t0, quiet, alerts), /only gets messages from people they follow/);
  for (const [a, b] of [["xa", "xe"], ["xe", "xa"], ["xa", "xd"], ["xd", "xa"], ["xs", "xa"], ["xa", "xs"]]) assert.equal((await db.doc(`cardContacts/${a}/met/${b}`).get()).exists, false, `${a}→${b}`);

  // People I've met: newest first, with their card; a note; delete takes them off your list only
  const list = await peopleMet(db, "xa", "https://www.notesapp.name.ng");
  assert.deepEqual(list.map((p) => p.uid), ["xc", "xb"]);
  assert.equal(list[1].card!.name, "Bisi"); assert.equal(list[1].where, "qr");
  assert.equal(await noteOn(db, "xa", "xb", "  met at\nthe summit "), "met at the summit");
  assert.equal((await peopleMet(db, "xa")).find((p) => p.uid === "xb")!.note, "met at the summit");
  assert.equal(await noteOn(db, "xa", "xb", ""), "");
  assert.equal((await db.doc("cardContacts/xa/met/xb").get()).data()!.note, undefined);
  await assert.rejects(noteOn(db, "xa", "xe", "hi"), /aren't on your list/);
  await assert.rejects(forgetPerson(db, "xa", "../x"), /Pick someone/);
  await forgetPerson(db, "xa", "xb");
  assert.deepEqual((await peopleMet(db, "xa")).map((p) => p.uid), ["xc"]);
  assert.equal((await db.doc("cardContacts/xb/met/xa").get()).exists, true, "Bisi keeps Ama");
  await db.doc("users/xc").update({ suspended: true });
  assert.equal((await peopleMet(db, "xa"))[0].card, null, "a card no longer shown is null, still listed so it can be deleted");
  await db.doc("users/xc").update({ suspended: false });

  // scan counts: by source, once a day per visitor, never the owner, exchanges counted where they happen
  const seen = new Set<string>();
  const once = async (k: string) => (seen.has(k) ? false : (seen.add(k), true));
  const day = new Date("2026-12-21T15:00:00Z");
  assert.equal(await countCardEvent(db, "xe", "open", "qr", { visitor: "v1", once, now: day }), true);
  assert.equal(await countCardEvent(db, "xe", "open", "qr", { visitor: "v1", once, now: day }), false, "same visitor, same day");
  assert.equal(await countCardEvent(db, "xe", "open", "nfc", { visitor: "v2", once, now: day }), true);
  assert.equal(await countCardEvent(db, "xe", "open", "link", { visitor: "v3", once, now: day }), true);
  assert.equal(await countCardEvent(db, "xe", "save", "link", { visitor: "v1", once, now: day }), true, "a save is its own count");
  assert.equal(await countCardEvent(db, "xe", "open", "link", { visitor: "xe", viewerUid: "xe", once, now: day }), false, "the owner's own visit");
  assert.equal(await countCardEvent(db, "", "open", "link", { now: day }), false);
  await countCardEvent(db, "xe", "open", "qr", { visitor: "v1", once: async () => true, now: new Date("2026-12-22T09:00:00Z") });
  await countCardEvent(db, "xe", "open", "qr", { now: new Date("2026-10-01T09:00:00Z") }); // outside 30 days
  const stats = await cardStatsFor(db, "xe", new Date("2026-12-22T20:00:00Z"));
  assert.deepEqual(stats, { days: 30, opens: 4, open: { qr: 2, nfc: 1, link: 1 }, saves: 1, exchanges: 0 });
  const doc = (await db.doc("cardStats/xe_20261221").get()).data()!;
  assert.deepEqual(Object.keys(doc).sort(), ["day", "open", "save", "uid"], "no visitor, no address");
  const amaStats = await cardStatsFor(db, "xa", new Date("2026-12-22T20:00:00Z"));
  assert.equal(amaStats.exchanges, 1, "Bisi's exchange on Ama's card (Ama's own exchanges count on the other cards)");
  assert.equal((await cardStatsFor(db, "xc", new Date("2026-12-22T20:00:00Z"))).exchanges, 2);

  // a deleted account: its list, its counts and its place on others' lists
  await eraseCardContacts(db, "xa");
  assert.equal((await db.collection("cardContacts/xa/met").get()).size, 0);
  assert.equal((await db.doc("cardContacts/xc/met/xa").get()).exists, false);
  assert.equal((await db.collection("cardStats").where("uid", "==", "xa").get()).size, 0);

  console.log("CARD CONTACTS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
