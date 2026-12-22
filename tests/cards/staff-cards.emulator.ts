// Organisation staff cards against the Firestore emulator (lib/staff-cards-server.ts, lib/contact-card-server.ts): only the owner and
// admins set the design, on Business and Enterprise; a member turns their own card on; the card then carries the organisation's logo,
// accent, tagline and the job title from People & duties; and it goes back to their own card when they leave, the plan lapses or they
// turn it off. Run: npm run test:cards-server → "STAFF CARDS OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HubError } from "../../lib/org-hub";
import { saveProfile } from "../../lib/org-hub-server";
import { contactCardFor } from "../../lib/contact-card-server";
import { DESIGNS, STAFF_CARDS, saveCardDesign, setStaffCard, staffBrandFor, staffCardsView } from "../../lib/staff-cards-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const O = "https://www.naapp.tech";
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof HubError && e.status === status && (!re || re.test(e.message)));

(async () => {
  await db.doc("users/acme").set({ username: "acme", displayName: "Acme Logistics", accountKind: "organisation", accountTier: "business", avatar: "https://cdn.example/acme.webp" });
  await db.doc("users/tiny").set({ username: "tiny", displayName: "Tiny Shop", accountKind: "organisation", accountTier: "pro" });
  await db.doc("users/ada").set({ username: "ada", displayName: "Ada Okafor", avatar: "https://cdn.example/ada.webp", jobTitle: "Founder", workplace: "Okafor Labs", social: { linkedin: "in/ada" } });
  await db.doc("users/bola").set({ username: "bola", displayName: "Bola", jobTitle: "Rider" });
  await db.doc("users/eve").set({ username: "eve", displayName: "Eve" });
  await db.doc("orgMembers/acme_ada").set({ orgUid: "acme", memberUid: "ada", memberName: "Ada Okafor", memberUsername: "ada", role: "admin" });
  await db.doc("orgMembers/acme_bola").set({ orgUid: "acme", memberUid: "bola", memberName: "Bola", memberUsername: "bola", role: "staff" });
  await db.doc("orgMembers/tiny_bola").set({ orgUid: "tiny", memberUid: "bola", memberName: "Bola", memberUsername: "bola", role: "staff" });
  const t = new Date("2026-12-21T10:00:00Z");

  // The design: the owner and admins only, from the palette only, Business and Enterprise only.
  await rejects(saveCardDesign(db, "acme", "bola", { accent: "navy" }), 403);
  await rejects(saveCardDesign(db, "acme", "eve", { accent: "navy" }), 403);
  await rejects(saveCardDesign(db, "acme", "ada", { accent: "#ff00ff" }), 400, /colours/);
  await rejects(saveCardDesign(db, "tiny", "tiny", { accent: "navy" }), 403, /Business and Enterprise/);
  assert.equal((await db.doc(`${DESIGNS}/tiny`).get()).exists, false);
  assert.deepEqual(await saveCardDesign(db, "acme", "ada", { accent: "navy", tagline: " Moving Lagos ", showLogo: true }, t), { accent: "navy", tagline: "Moving Lagos", showLogo: true });
  const stored = (await db.doc(`${DESIGNS}/acme`).get()).data()!;
  assert.equal(stored.updatedBy, "ada"); assert.equal(stored.orgUid, "acme");
  await saveProfile(db, "acme", "acme", "bola", { title: "Head of Riders", duties: [] });

  // Before anyone turns theirs on, cards are their own.
  assert.equal((await contactCardFor(db, "bola", O))!.brand, undefined);
  assert.equal(await staffBrandFor(db, "bola"), null);

  // Turning it on: people on the team only, not the organisation account, and not on a plan without staff cards.
  await rejects(setStaffCard(db, "acme", "eve", true), 403);
  await rejects(setStaffCard(db, "acme", "acme", true), 400, /own card/);
  await rejects(setStaffCard(db, "tiny", "bola", true), 403, /Business and Enterprise/);
  assert.equal(await setStaffCard(db, "acme", "bola", true, t), true);
  assert.deepEqual((await db.doc(`${STAFF_CARDS}/bola`).get()).data(), { memberUid: "bola", orgUid: "acme", updatedAt: t.toISOString() });

  let card = (await contactCardFor(db, "bola", O))!;
  assert.deepEqual(card.brand, { orgUid: "acme", orgName: "Acme Logistics", orgUsername: "acme", logo: "https://cdn.example/acme.webp", accent: "navy", tagline: "Moving Lagos" });
  assert.equal(card.title, "Head of Riders", "the role the organisation gave them");
  assert.equal(card.org, "Acme Logistics");
  assert.equal(card.username, "bola"); assert.equal(card.cardPath, "/cc/bola", "still their own card's address and links");
  // No job title on People & duties: their own title, with the organisation.
  await setStaffCard(db, "acme", "ada", true);
  card = (await contactCardFor(db, "ada", O))!;
  assert.equal(card.title, "Founder"); assert.equal(card.org, "Acme Logistics"); assert.deepEqual(card.links.map((l) => l.key), ["notesapp", "linkedin"]);
  // The logo turned off in the design.
  await saveCardDesign(db, "acme", "acme", { accent: "forest", tagline: "", showLogo: false });
  card = (await contactCardFor(db, "ada", O))!;
  assert.equal(card.brand!.logo, ""); assert.equal(card.brand!.accent, "forest"); assert.equal(card.brand!.tagline, "");

  // The Team hub's view: managers see who has theirs on; staff see only their own.
  const mgr = await staffCardsView(db, "acme", "acme", O);
  assert.equal(mgr.manage, true); assert.equal(mgr.allowed, true); assert.equal(mgr.saved, true); assert.equal(mgr.mine, null);
  assert.deepEqual(mgr.people.map((p) => [p.uid, p.on, p.title]), [["ada", true, ""], ["bola", true, "Head of Riders"]]);
  assert.equal(mgr.brand.logo, "https://cdn.example/acme.webp", "the form's preview has the logo to show when it's turned back on");
  assert.equal(mgr.preview!.brand!.accent, "forest");
  const mine = await staffCardsView(db, "acme", "bola", O);
  assert.equal(mine.manage, false); assert.deepEqual(mine.people, []); assert.deepEqual(mine.mine, { on: true });
  assert.equal(mine.preview!.title, "Head of Riders"); assert.equal(mine.previewTitle, "Head of Riders");
  await rejects(staffCardsView(db, "acme", "eve", O), 403);
  const small = await staffCardsView(db, "tiny", "tiny", O);
  assert.equal(small.allowed, false); assert.equal(small.saved, false); assert.equal(small.design.accent, "crimson");

  // Off again, a lapsed plan, leaving the team: their own card each time, with nothing to undo.
  await db.doc("users/acme").update({ accountTier: "pro" });
  assert.equal((await contactCardFor(db, "bola", O))!.brand, undefined, "the plan lapsed");
  assert.equal((await contactCardFor(db, "bola", O))!.title, "Rider");
  await db.doc("users/acme").update({ accountTier: "enterprise" });
  assert.equal((await contactCardFor(db, "bola", O))!.brand?.orgUid, "acme", "back with the plan");
  await db.doc("orgMembers/acme_bola").delete();
  assert.equal((await contactCardFor(db, "bola", O))!.brand, undefined, "left the team");
  await db.doc("orgMembers/acme_bola").set({ orgUid: "acme", memberUid: "bola", role: "staff" });
  await setStaffCard(db, "tiny", "bola", false); // another organisation's off leaves acme's on
  assert.equal((await db.doc(`${STAFF_CARDS}/bola`).get()).data()!.orgUid, "acme");
  assert.equal(await setStaffCard(db, "acme", "bola", false), false);
  assert.equal((await db.doc(`${STAFF_CARDS}/bola`).get()).exists, false);
  assert.equal((await contactCardFor(db, "bola", O))!.brand, undefined);
  await db.doc("users/acme").update({ suspended: true });
  assert.equal((await contactCardFor(db, "ada", O))!.brand, undefined, "a suspended organisation's card isn't shown");
  console.log("STAFF CARDS OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
