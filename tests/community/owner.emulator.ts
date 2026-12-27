// Handing a community over and deleting it (lib/community-owner-server.ts) against the emulators. Part of npm run test:community-server →
// "COMMUNITY OWNER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import * as C from "../../lib/community-server";
import * as E from "../../lib/events-server";
import * as O from "../../lib/community-owner-server";
import { deletionBlockers } from "../../lib/account-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = (p: Promise<unknown>, status: number, re?: RegExp) => assert.rejects(p, (e: unknown) => e instanceof C.CommunityError && e.status === status && (!re || re.test(e.message)) ? true : (console.error(e), false));
const user = async (uid: string, extra = {}) => { await db.doc(`users/${uid}`).set({ uid, username: uid, displayName: `${uid} P`, role: "publisher", accountTier: "business", ...extra }); await db.doc(`usernames/${uid}`).set({ uid }); };
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => String(d.data().message));
const count = async (col: string, field: string, v: string) => (await db.collection(col).where(field, "==", v).get()).size;
const role = async (cid: string, uid: string) => (await C.memberOf(db, cid, uid))?.role;
const DAY = 86_400_000;

(async () => {
  await Promise.all([user("coada", { verified: true }), user("cotunde"), user("cozainab"), user("cokofi"), user("cokid", { teen: true }), user("cofull")]);
  const cid = (await C.createCommunity(db, "coada", { name: "Lekki Book Club" })).id;
  for (const u of ["cotunde", "cozainab", "cokid", "cofull"]) await C.join(db, u, cid, {});
  await C.setRole(db, "coada", cid, "cozainab", "admin");
  assert.equal((await C.readCommunity(db, cid)).verified, true);

  // Offering: the owner, to an active adult member with room for one more.
  await fails(O.offerCommunity(db, "cozainab", cid, "cotunde"), 403, /owner/);
  await fails(O.offerCommunity(db, "coada", cid, "cokofi"), 404, /isn't a member/);
  await fails(O.offerCommunity(db, "coada", cid, "nobody"), 404);
  await fails(O.offerCommunity(db, "coada", cid, "@coada"), 400, /already yours/);
  await fails(O.offerCommunity(db, "coada", cid, "cokid"), 400, /can't take over/);
  for (let i = 0; i < 5; i++) await C.createCommunity(db, "cofull", { name: `Full house ${i}` });
  await fails(O.offerCommunity(db, "coada", cid, "cofull"), 409, /most one account/);
  await O.offerCommunity(db, "coada", cid, "@CoTunde");
  await fails(O.offerCommunity(db, "coada", cid, "cozainab"), 409, /already offered to @cotunde/);
  assert.ok((await bells("cotunde")).some((m) => /wants to hand the community Lekki Book Club over to you/.test(m)));
  assert.equal((await O.ownerCard(db, "coada", cid)).offer?.toUsername, "cotunde");
  assert.ok("offered" in (await C.viewCommunity(db, cid, "cotunde")), "they see the offer");
  assert.ok(!("offered" in (await C.viewCommunity(db, cid, "cozainab"))) && !("offered" in (await C.viewCommunity(db, cid, null))), "nobody else does");
  assert.equal(await role(cid, "coada"), "owner", "nothing moves until they accept");

  // Only they answer. A no, a taken-back offer and one that ran out all leave it with the owner.
  await fails(O.answerCommunityOffer(db, "cozainab", cid, true), 404);
  await O.answerCommunityOffer(db, "cotunde", cid, false);
  assert.ok((await bells("coada")).some((m) => /said no/.test(m)));
  await O.offerCommunity(db, "coada", cid, "cotunde");
  await fails(O.cancelCommunityOffer(db, "cotunde", cid), 403);
  await O.cancelCommunityOffer(db, "coada", cid);
  await fails(O.answerCommunityOffer(db, "cotunde", cid, true), 404, /taken back/);
  await O.offerCommunity(db, "coada", cid, "cotunde", new Date(Date.now() - 15 * DAY));
  await fails(O.answerCommunityOffer(db, "cotunde", cid, true), 410, /ran out/);
  assert.equal((await C.readCommunity(db, cid)).ownerUid, "coada");

  // Accepting: it's theirs, the old owner is an admin who can't delete it, and the verified tick follows the new owner's account.
  await O.offerCommunity(db, "coada", cid, "cotunde");
  assert.deepEqual(await O.answerCommunityOffer(db, "cotunde", cid, true), { accepted: true });
  const c = await C.readCommunity(db, cid);
  assert.equal(c.ownerUid, "cotunde"); assert.equal(c.verified, false);
  assert.equal(await role(cid, "cotunde"), "owner"); assert.equal(await role(cid, "coada"), "admin");
  await fails(O.deleteCommunity(db, "coada", cid, "Lekki Book Club"), 403, /owner/);
  await fails(O.offerCommunity(db, "coada", cid, "coada"), 403);
  await fails(C.leave(db, "cotunde", cid), 409, /Hand it to another member or delete it/);
  assert.ok((await deletionBlockers(db, "cotunde")).some((x) => /You own the community Lekki Book Club/.test(x)));
  assert.ok(!(await deletionBlockers(db, "coada")).some((x) => /You own/.test(x)));

  // What's in it, and what stops it being deleted: a coming event with tickets sold, a live room.
  const post = await C.createPost(db, "cotunde", cid, "general", { text: "First meeting on Sunday." });
  await C.addComment(db, "cozainab", post.id, "Lovely"); await C.like(db, "cozainab", post.id, true);
  const circle = await C.createCircle(db, "cotunde", cid, { title: "Planning", memberUids: ["cozainab"] });
  await db.doc(`conversations/${circle.id}/messages/m1`).set({ from: "cozainab", text: "", createdAt: "x", attachments: [{ key: "messages/cozainab/f.pdf", name: "f.pdf" }] });
  await db.doc("communityGifts/cog1").set({ cid, giverUid: "cozainab", status: "paid", giftKobo: 100000, createdAt: "x" });
  const at = (d: number, h = 0) => new Date(Date.now() + d * DAY + h * 3_600_000).toISOString();
  const event = (title: string) => E.createEvent(db, "cotunde", { cid, title, description: "", place: "Lekki", state: "Lagos", city: "Lekki", startsAt: at(5), endsAt: at(5, 2), visibility: "members" } as never);
  const free = await event("Book swap"), paid = await event("Author evening");
  await E.rsvp(db, "cozainab", free.id, "going");
  await db.doc(`eventTickets/${paid.id}`).set({ eventId: paid.id, hostUid: "cotunde", types: [{ id: "t", name: "Entry", priceKobo: 100000, quantity: 10, sold: 2 }] });
  await db.doc("communityRooms/coroom").set({ cid, communityName: c.name, title: "Sunday chat", hostUid: "cotunde", hostName: "T", status: "live", mode: "p2p", speakers: ["cotunde"], joined: { cotunde: { name: "T", avatar: "", at: at(0), seen: at(0) } }, createdAt: at(0) });
  let p = await O.deletePreview(db, "cotunde", cid);
  assert.deepEqual([p.members, p.posts, p.circles, p.events, p.blockers.length], [5, 1, 1, 2, 2]);
  await fails(O.deletePreview(db, "cozainab", cid), 403);
  await fails(O.deleteCommunity(db, "cotunde", cid, "Lekki Book Club"), 409, /Sunday chat is live/);
  await db.doc("communityRooms/coroom").update({ status: "ended", joined: {} });
  await fails(O.deleteCommunity(db, "cotunde", cid, "Lekki Book Club"), 409, /tickets to Author evening/);
  await db.doc(`events/${paid.id}`).update({ startsAt: at(-5), endsAt: at(-5, 2) }); // it has happened
  p = await O.deletePreview(db, "cotunde", cid);
  assert.deepEqual([p.events, p.blockers], [1, []]);
  await fails(O.deleteCommunity(db, "cotunde", cid, "Lekki"), 400, /Lekki Book Club/);
  assert.equal((await C.readCommunity(db, cid)).id, cid, "a wrong name deletes nothing");

  // Deleting.
  const files: string[] = [];
  await O.offerCommunity(db, "cotunde", cid, "cozainab");
  await O.deleteCommunity(db, "cotunde", cid, "lekki book club", async (k) => { files.push(k); });
  await fails(C.viewCommunity(db, cid, "cozainab"), 404);
  for (const col of ["communityMembers", "communityPosts", "communityComments", "communityLikes"]) assert.equal(await count(col, "cid", cid), 0, col);
  assert.equal(await count("conversations", "communityId", cid), 0);
  assert.equal((await db.collection(`conversations/${circle.id}/messages`).get()).size, 0);
  assert.deepEqual(files, ["messages/cozainab/f.pdf"]);
  assert.equal((await db.doc(`communityHandovers/${cid}`).get()).exists, false);
  assert.equal((await db.doc(`events/${free.id}`).get()).data()!.cancelled, true);
  assert.ok((await db.doc("communityGifts/cog1").get()).exists, "gift receipts are kept");
  for (const u of ["coada", "cozainab"]) assert.equal((await bells(u)).filter((m) => m === "cotunde P deleted the community Lekki Book Club.").length, 1, u);
  assert.ok(!(await bells("cotunde")).some((m) => /deleted the community/.test(m)));

  // Its address: only its last owner's to use again. One closed for breaking the rules is nobody's.
  await fails(C.createCommunity(db, "coada", { name: "Lekki Book Club" }), 409, /taken/);
  assert.equal((await C.createCommunity(db, "cotunde", { name: "Lekki Book Club" })).memberCount, 1);
  await db.doc(`communities/${cid}`).update({ closedForRules: true });
  await fails(O.offerCommunity(db, "cotunde", cid, "coada"), 409, /closed/);
  await O.deleteCommunity(db, "cotunde", cid, "Lekki Book Club");
  await fails(C.createCommunity(db, "cotunde", { name: "Lekki Book Club" }), 409, /taken/);

  // A clearing cut short is finished by the cron, and one that's still there is never touched.
  await db.doc("deletedCommunities/cut-short").set({ ownerUid: "coada", name: "Cut Short", by: { name: "Ada", username: "coada", avatar: "" }, at: at(0), done: false });
  await db.doc("communityMembers/cut-short_cokofi").set({ cid: "cut-short", uid: "cokofi", role: "member", status: "active" });
  assert.equal(await O.sweepDeletedCommunities(db), 0);
  await O.eraseCommunity(db, "cut-short", undefined, new Date(), Date.now() - 1); // out of time: nothing lost, the cron goes on
  assert.equal(await count("communityMembers", "cid", "cut-short"), 1);
  assert.equal(await O.sweepDeletedCommunities(db, undefined, new Date(Date.now() + 15 * 60_000)), 1);
  assert.ok((await bells("cokofi")).includes("Ada deleted the community Cut Short."));
  assert.deepEqual(Object.keys((await db.doc("deletedCommunities/cut-short").get()).data()!).sort(), ["at", "done", "ownerUid"]);
  const kept = await C.createCommunity(db, "coada", { name: "Still here" });
  await db.doc(`deletedCommunities/${kept.id}`).set({ ownerUid: "coada", name: "x", by: {}, at: "2026-01-01", done: false });
  await O.eraseCommunity(db, kept.id);
  assert.equal(await count("communityMembers", "cid", kept.id), 1);

  console.log("COMMUNITY OWNER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
