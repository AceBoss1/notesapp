// Team seat packs against the emulator: a paid pack lands on the organisation's own record (renewing runs on, a bigger pack carries the
// days left over), Free Basic gets a team of staff and admins (no writers), Business counts the pack's seats when inviting, a lapsed pack
// stops new invitations without removing anyone, and the pack's seats reach the Business books. Run: npm run test:seat-packs-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const DAY = 86_400_000;

(async () => {
  const { fulfillPayment } = await import("../../lib/payments");
  const { inviteToTeam, OrgInviteError } = await import("../../lib/org-invites-server");
  const { booksRoleOf } = await import("../../lib/books-server");
  const { activePack } = await import("../../lib/seat-packs");
  const refused = async (p: Promise<unknown>, code: string) => assert.rejects(p, (e: unknown) => e instanceof OrgInviteError && e.code === code);
  const org = { accountKind: "organisation", org: { rcStatus: "verified", rcNumber: "RC1" } };
  await db.doc("users/org_basic").set({ username: "tiny", displayName: "Tiny Ltd", accountTier: "basic", ...org });
  await db.doc("users/org_biz").set({ username: "acme", displayName: "Acme Ltd", accountTier: "business", ...org });
  for (const u of ["ada", "bola", "chi", "dayo", "eze", "femi", "gbenga", "hauwa"]) await db.doc(`users/u_${u}`).set({ username: u, displayName: u });
  const pay = async (reference: string, uid: string, pack: "small" | "medium" | "large", period: "monthly" | "yearly", amountKobo: number) => {
    await db.doc(`payments/${reference}`).set({
      reference, kind: "seat_pack", uid, email: `${uid}@x.ng`, amountKobo, status: "pending", publisherUid: uid, publisherUsername: "", commissionRate: 0,
      seatPack: { pack, period, seats: { small: 3, medium: 5, large: 9 }[pack] }, payWith: "wallet", createdAt: new Date().toISOString(),
    });
    assert.equal((await fulfillPayment(reference)).status, "paid");
    return (await db.doc(`users/${uid}`).get()).data()?.seatPack;
  };

  // Free Basic: no team until a pack; then staff and admins, 4 seats in all, no writers.
  await refused(inviteToTeam(db, { orgUid: "org_basic", inviteeUid: "u_ada", role: "staff", invitedByUid: "org_basic" }), "plan");
  const small = await pay("SP1", "org_basic", "small", "monthly", 4_500_00);
  assert.equal(small.pack, "small");
  assert.ok(Math.abs(Date.parse(small.until) - (Date.now() + 31 * DAY)) < 60_000);
  await refused(inviteToTeam(db, { orgUid: "org_basic", inviteeUid: "u_ada", role: "writer", invitedByUid: "org_basic" }), "plan");
  for (const u of ["ada", "bola", "chi"]) await inviteToTeam(db, { orgUid: "org_basic", inviteeUid: `u_${u}`, role: "staff", invitedByUid: "org_basic" });
  await refused(inviteToTeam(db, { orgUid: "org_basic", inviteeUid: "u_dayo", role: "staff", invitedByUid: "org_basic" }), "seats");

  // Renewing the same pack runs on from its end.
  const renewed = await pay("SP2", "org_basic", "small", "monthly", 4_500_00);
  assert.ok(Math.abs(Date.parse(renewed.until) - (Date.parse(small.until) + 31 * DAY)) < 1000);

  // Business: 4 seats, 13 with the large pack, moving up from medium carries the days left at their value.
  for (const u of ["ada", "bola", "chi"]) await inviteToTeam(db, { orgUid: "org_biz", inviteeUid: `u_${u}`, role: "writer", invitedByUid: "org_biz" });
  await refused(inviteToTeam(db, { orgUid: "org_biz", inviteeUid: "u_dayo", role: "writer", invitedByUid: "org_biz" }), "seats");
  const medium = await pay("SP3", "org_biz", "medium", "monthly", 6_000_00);
  for (const u of ["dayo", "eze", "femi", "gbenga", "hauwa"]) await inviteToTeam(db, { orgUid: "org_biz", inviteeUid: `u_${u}`, role: "staff", invitedByUid: "org_biz" });
  await db.doc("users/u_ike").set({ username: "ike", displayName: "ike" });
  await refused(inviteToTeam(db, { orgUid: "org_biz", inviteeUid: "u_ike", role: "staff", invitedByUid: "org_biz" }), "seats"); // 9 of 9
  const large = await pay("SP4", "org_biz", "large", "yearly", 90_000_00);
  assert.equal(large.pack, "large");
  const left = Date.parse(medium.until) - Date.now();
  assert.ok(Math.abs(Date.parse(large.until) - (Date.now() + left * (6_000 / 9_000) + 365 * DAY)) < 60_000);
  assert.equal(activePack(large)?.seats, 9);
  await inviteToTeam(db, { orgUid: "org_biz", inviteeUid: "u_ike", role: "staff", invitedByUid: "org_biz" }); // 10 of 13

  // The pack's seats on the Business books: a cashier on Free Basic counts while the pack runs.
  await db.doc("bookStaff/org_basic_u_ada").set({ ownerUid: "org_basic", uid: "u_ada", role: "cashier" });
  assert.equal(await booksRoleOf(db, "u_ada", "org_basic"), "cashier");

  // A lapsed pack: nobody is removed, but no new invitations, and the books staff seats go with it.
  await db.doc("orgMembers/org_basic_u_bola").set({ orgUid: "org_basic", memberUid: "u_bola", role: "staff" });
  await db.doc("users/org_basic").update({ "seatPack.until": new Date(Date.now() - DAY).toISOString() });
  await refused(inviteToTeam(db, { orgUid: "org_basic", inviteeUid: "u_eze", role: "staff", invitedByUid: "org_basic" }), "plan");
  assert.ok((await db.doc("orgMembers/org_basic_u_bola").get()).exists);
  assert.equal(await booksRoleOf(db, "u_ada", "org_basic"), null);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
