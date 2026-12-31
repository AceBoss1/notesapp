// Run with:  npm run test:rules   (starts the Firestore emulator; needs Java)
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, deleteField, collection, query, where, orderBy, limit, serverTimestamp } from "firebase/firestore";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-notesapp",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/alice"), { uid: "alice", username: "alice", displayName: "Alice", bio: "", avatar: "", social: {}, role: "reader", email: "a@x.com", createdAt: "x", accountTier: "standard", suspended: false });
    await setDoc(doc(db, "users/pub"), { uid: "pub", username: "pub", displayName: "Pub", bio: "", avatar: "", social: {}, role: "reader", email: "p@x.com", createdAt: "x", accountTier: "basic", suspended: false });
    await setDoc(doc(db, "bookings/ref1"), { clientUid: "alice", publisherUid: "pub", status: "confirmed" });
    await setDoc(doc(db, "payments/ref1"), { uid: "alice", publisherUid: "pub", status: "paid" });
    await setDoc(doc(db, "ledger/ref1"), { publisherUid: "pub", payerUid: "alice", netKobo: 100 });
    await setDoc(doc(db, "payoutAccounts/pub"), { uid: "pub", recipientCode: "RCP_x" });
    await setDoc(doc(db, "publisherSettings/pub"), { uid: "pub" });
    await setDoc(doc(db, "tierSubscriptions/pub"), { uid: "pub", tier: "pro", status: "active" });
    await setDoc(doc(db, "boosts/b1"), { publisherUid: "pub", impressionsPurchased: 1000 });
    await setDoc(doc(db, "gifts/g1"), { toUid: "pub", fromUid: "alice", amountKobo: 100 });
    await setDoc(doc(db, "subscriptions/alice_pub"), { subscriberUid: "alice", username: "pub", status: "active" });
    // AI content checks off for the older tests; the content-checks tests below switch them on (lib/content-checks-server.ts).
    await setDoc(doc(db, "contentCheckSettings/current"), { enabled: false });
  });
});

const as = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test("users can edit their own bio but not role, tier, suspension or consent", async () => {
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { bio: "hi" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { role: "admin" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { accountTier: "enterprise" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { suspended: false, consent: { version: "x" } }));
});

test("profile work lines: optional, short, and only on your own profile", async () => {
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { industry: "tech", jobTitle: "CEO", workplace: "Acme Ltd" }));
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { industry: "", jobTitle: "", workplace: "" })); // clearing them is fine
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { jobTitle: "x".repeat(61) }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { workplace: "x".repeat(81) }));
  // Other roles, now and past: at most ten, each short and in shape.
  const role = { title: "Lecturer", org: "Unilag", from: "2015-01", to: "2019-06", current: false };
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { experience: [role, { ...role, to: "", current: true }] }));
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { experience: Array(10).fill(role) }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { experience: Array(11).fill(role) }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { experience: [{ ...role, title: "x".repeat(61) }] }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { experience: [role, { ...role, extra: 1 }] }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { experience: "CEO" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { industry: "x".repeat(31) }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { jobTitle: 42 }));
  await assertFails(updateDoc(doc(as("pub"), "users/alice"), { jobTitle: "CEO" })); // not someone else's
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { jobTitle: "CEO", role: "admin" })); // and nothing else rides along
  // At sign-up the same keys are allowed alongside the ordinary fields, with the same limits.
  const base = { uid: "newbie", username: "newbie", displayName: "N", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false, consent: { version: "v", acceptedAt: "x" } };
  await assertSucceeds(setDoc(doc(as("newbie"), "users/newbie"), { ...base, industry: "coaching", jobTitle: "CEO", workplace: "Acme" }));
  await assertFails(setDoc(doc(as("newbie2"), "users/newbie2"), { ...base, uid: "newbie2", username: "newbie2", jobTitle: "x".repeat(200) }));
  // A new profile starts with no bio, and links only a LinkedIn sign-up's own profile link (the rest goes through the checked edit).
  await assertFails(setDoc(doc(as("newbie3"), "users/newbie3"), { ...base, uid: "newbie3", username: "newbie3", bio: "Pay me here" }));
  await assertFails(setDoc(doc(as("newbie3"), "users/newbie3"), { ...base, uid: "newbie3", username: "newbie3", social: { x: "https://scam.example" } }));
  await assertFails(setDoc(doc(as("newbie3"), "users/newbie3"), { ...base, uid: "newbie3", username: "newbie3", social: { linkedin: "https://scam.example/linkedin.com" } }));
  await assertSucceeds(setDoc(doc(as("newbie3"), "users/newbie3"), { ...base, uid: "newbie3", username: "newbie3", social: { linkedin: "https://www.linkedin.com/in/newbie3" } }));
  await assertFails(setDoc(doc(as("newbie3"), "users/newbie3"), { ...base, uid: "newbie3", username: "newbie3", notAllowed: "x" }));
});

test("users cannot edit someone else's profile", async () => {
  await assertFails(updateDoc(doc(as("pub"), "users/alice"), { bio: "hacked" }));
});

test("money collections are never client-writable", async () => {
  for (const [path, data] of [
    ["bookings/new", { clientUid: "alice" }],
    ["payments/new", { uid: "alice" }],
    ["ledger/new", { publisherUid: "alice" }],
    ["slotLocks/new", {}],
    ["tierSubscriptions/alice", { uid: "alice", tier: "business", status: "active" }],
    ["platformPlans/pro_monthly", { planCode: "x" }],
    ["badgeSubscriptions/alice", { uid: "alice", status: "active" }],
    ["goldSubscriptions/alice", { uid: "alice", status: "active" }],
    ["merchOrders/ref1", { uid: "alice", status: "delivered" }],
    ["tierCharges/x", {}],
    ["webhookEvents/paystack_charge.success_1", { status: "done" }],
    ["boosts/new", { publisherUid: "alice", impressionsPurchased: 999999 }],
    ["gifts/new", { toUid: "alice", fromUid: "alice" }],
    ["pageViews/note_x_20260930", { count: 999999 }],
    ["payoutAccounts/alice", { recipientCode: "mine" }],
    ["publisherSettings/alice", { uid: "alice" }],
    ["subscriptions/alice_other", { subscriberUid: "alice" }],
  ]) {
    await assertFails(setDoc(doc(as("alice"), path), data));
  }
  await assertFails(updateDoc(doc(as("pub"), "ledger/ref1"), { netKobo: 999999 }));
  await assertFails(deleteDoc(doc(as("alice"), "bookings/ref1")));
});

test("booking readable by its client and publisher only", async () => {
  await assertSucceeds(getDoc(doc(as("alice"), "bookings/ref1")));
  await assertSucceeds(getDoc(doc(as("pub"), "bookings/ref1")));
  await assertFails(getDoc(doc(as("mallory"), "bookings/ref1")));
  await assertFails(getDoc(doc(anon(), "bookings/ref1")));
});

test("ledger readable by its publisher, not the payer or strangers", async () => {
  await assertSucceeds(getDoc(doc(as("pub"), "ledger/ref1")));
  await assertFails(getDoc(doc(as("alice"), "ledger/ref1")));
  await assertFails(getDoc(doc(as("mallory"), "ledger/ref1")));
});

test("payout account readable only by its owner (and admins)", async () => {
  await assertSucceeds(getDoc(doc(as("pub"), "payoutAccounts/pub")));
  await assertFails(getDoc(doc(as("alice"), "payoutAccounts/pub")));
  await assertFails(getDoc(doc(anon(), "payoutAccounts/pub")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "payoutAccounts/pub")));
});

test("publisher settings are public to read", async () => {
  await assertSucceeds(getDoc(doc(anon(), "publisherSettings/pub")));
});

test("a creator subscription is readable only by its subscriber and finance/support (it holds their email)", async () => {
  await assertSucceeds(getDoc(doc(as("alice"), "subscriptions/alice_pub")));
  await assertSucceeds(getDoc(doc(as("alice"), "subscriptions/alice_nobody"))); // their own, not there yet: reads as missing
  await assertFails(getDoc(doc(anon(), "subscriptions/alice_pub")));
  await assertFails(getDoc(doc(as("mallory"), "subscriptions/alice_pub")));
  await assertFails(getDoc(doc(as("pub"), "subscriptions/alice_pub"))); // not the creator either: counts come from the server
  // a uid that starts like someone else's id doesn't reach their record
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "subscriptions/alice_x_pub"), { subscriberUid: "alice_x", username: "pub", status: "active" }));
  await assertFails(getDoc(doc(as("alice"), "subscriptions/alice_x_pub")));
  await assertFails(getDocs(query(collection(as("alice"), "subscriptions"), where("username", "==", "pub"))));
  await assertFails(getDocs(collection(anon(), "subscriptions")));
  await assertSucceeds(getDoc(doc(as("fin", { admin: true }), "subscriptions/alice_pub")));
  await assertSucceeds(getDocs(query(collection(as("fin", { admin: true }), "subscriptions"), where("username", "==", "pub"))));
});

test("subscriber can delete their own subscription, others cannot", async () => {
  await assertFails(deleteDoc(doc(as("mallory"), "subscriptions/alice_pub")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "subscriptions/alice_pub")));
});

test("admin custom claim grants access; a plain user with an admin-like claim name does not", async () => {
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "ledger/ref1")));
  await assertFails(getDoc(doc(as("boss", { admin: false }), "ledger/ref1")));
  await assertFails(getDoc(doc(as("boss", { isAdmin: true }), "ledger/ref1")));
});

test("throwaway emails: no profile with a sign-in email at a blocked domain or its subdomains", async () => {
  const base = { username: "x", displayName: "N", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false, consent: { version: "v", acceptedAt: "x" } };
  const make = (uid, email) => setDoc(doc(as(uid, { email }), `users/${uid}`), { ...base, uid, username: uid });
  // Before the list exists, nothing is refused by the rules (the sign-up forms still check the built-in list).
  await assertSucceeds(make("t0", "a@petchi.uk"));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "settings/emailBlocklist"), { added: ["kuku.lu"], domains: ["petchi.uk", "kuku.lu"] }));
  await assertFails(make("t1", "a@petchi.uk"));
  await assertFails(make("t2", "b@MAIL.Petchi.UK"));
  await assertFails(make("t3", "c@x.y.z.kuku.lu"));
  await assertSucceeds(make("t4", "d@gmail.com"));
  await assertSucceeds(make("t5", "e@notpetchi.uk")); // not a subdomain
  await assertSucceeds(make("t6")); // no email (phone sign-in)
  // Members can't change the list.
  await assertFails(setDoc(doc(as("alice"), "settings/emailBlocklist"), { domains: [] }));
});

test("campus: the team and its tasks are server-only (lib/campus-server.ts)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "campusTeam/alice"), { uid: "alice", role: "ambassador", country: "NG" });
    await setDoc(doc(db, "campusTasks/t1"), { assignees: ["alice"], coordinatorUid: "pub" });
  });
  await assertFails(getDoc(doc(as("alice"), "campusTeam/alice")));
  await assertFails(setDoc(doc(as("alice"), "campusTeam/alice"), { role: "coordinator" }));
  await assertFails(getDoc(doc(as("alice"), "campusTasks/t1")));
  await assertFails(updateDoc(doc(as("pub"), "campusTasks/t1"), { assignees: [] }));
  await assertFails(getDoc(doc(as("alice"), "campusRewards/r1")));
  await assertFails(setDoc(doc(as("alice"), "campusRewardClaims/r1_alice"), { status: "approved" }));
  // The campus badge is the server's to give.
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { campusBadge: "coordinator" }));
  const base = { uid: "cb", username: "cb", displayName: "N", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false, consent: { version: "v", acceptedAt: "x" } };
  await assertFails(setDoc(doc(as("cb"), "users/cb"), { ...base, campusBadge: "ambassador" }));
});

test("admin users: staff notes, change history and duplicate marks are server-only (lib/admin-members-server.ts)", async () => {
  for (const path of ["adminMemberNotes/n1", "adminMemberHistory/h1", "adminUserFlags/alice"]) {
    await assertFails(getDoc(doc(as("alice"), path)));
    await assertFails(setDoc(doc(as("alice"), path), { uid: "alice", text: "x" }));
    await assertFails(getDoc(doc(as("boss", { admin: true }), path)), "even staff go through the server");
  }
});

test("a founder email without the admin claim is no longer an admin", async () => {
  await assertFails(getDoc(doc(as("f", { email: "precheks.info@gmail.com" }), "ledger/ref1")));
  await assertFails(getDoc(doc(as("x", { email: "someone@else.com" }), "ledger/ref1")));
});

test("a standard-tier user cannot create a note; a basic-tier publisher can (own authorUid only)", async () => {
  await assertFails(setDoc(doc(as("alice"), "notes/n1"), { authorUid: "alice", title: "t" }));
  await assertSucceeds(setDoc(doc(as("pub"), "notes/n2"), { authorUid: "pub", title: "t" }));
  await assertFails(setDoc(doc(as("pub"), "notes/n3"), { authorUid: "alice", title: "t" }));
});

test("boost stats readable by the buyer only; gifts by recipient and sender only", async () => {
  await assertSucceeds(getDoc(doc(as("pub"), "boosts/b1")));
  await assertFails(getDoc(doc(as("alice"), "boosts/b1")));
  await assertFails(updateDoc(doc(as("pub"), "boosts/b1"), { impressionsDelivered: 1000 }));
  await assertFails(getDoc(doc(anon(), "boosts/b1")));
  await assertSucceeds(getDoc(doc(as("pub"), "gifts/g1")));
  await assertSucceeds(getDoc(doc(as("alice"), "gifts/g1")));
  await assertFails(getDoc(doc(as("mallory"), "gifts/g1")));
});

test("animated gifts: daily totals are server-only; the last gift shown on a page is read by signed-in visitors only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "giftDaily/2026-11-03_pub"), { day: "2026-11-03", uid: "pub", grossKobo: 5_000_000, netKobo: 4_000_000, count: 3, senders: ["alice", "b", "c"], lastAt: "x" });
    await setDoc(doc(d, "giftShows/pub"), { reference: "r1", giftId: "kente", name: "Kente Crown", priceKobo: 5_000_000, senderName: "Alice", at: "x" });
  });
  for (const who of ["pub", "alice"]) {
    await assertFails(getDoc(doc(as(who), "giftDaily/2026-11-03_pub")));
    await assertFails(setDoc(doc(as(who), "giftDaily/2026-11-03_pub"), { grossKobo: 999_999_999 }));
  }
  await assertFails(getDocs(query(collection(as("pub"), "giftDaily"), where("day", "==", "2026-11-03"))));
  await assertFails(getDoc(doc(anon(), "giftDaily/2026-11-03_pub")));
  await assertSucceeds(getDoc(doc(as("alice"), "giftShows/pub")));
  await assertSucceeds(getDoc(doc(as("pub"), "giftShows/pub")));
  await assertFails(getDoc(doc(anon(), "giftShows/pub")));
  await assertFails(setDoc(doc(as("alice"), "giftShows/pub"), { giftId: "sunrise", senderName: "fake", at: "y" }));
  await assertFails(setDoc(doc(as("pub"), "giftShows/pub"), { giftId: "sunrise", senderName: "me", at: "y" }));
  await assertFails(getDoc(doc(as("alice"), "statCache/giftShelf_2026-11-03")));
});

test("grand gifts: the sitewide announcement is public to read and server-written only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "giftBursts/latest"), { reference: "r2", giftId: "kente", name: "Kente Crown", priceKobo: 5_000_000, senderName: "Alice", toName: "Pub", toUsername: "pub", href: "/u/pub", live: false, at: "x" });
  });
  await assertSucceeds(getDoc(doc(anon(), "giftBursts/latest")));
  await assertSucceeds(getDoc(doc(as("alice"), "giftBursts/latest")));
  await assertFails(setDoc(doc(as("alice"), "giftBursts/latest"), { giftId: "sunrise", href: "https://evil.example" }));
  await assertFails(setDoc(doc(anon(), "giftBursts/latest"), { giftId: "sunrise" }));
  await assertFails(setDoc(doc(as("pub"), "giftBursts/other"), { giftId: "sunrise" }));
});

test("gifting everywhere: weekly boards, gift points, received gifts and withdrawals are server-only", async () => {
  const docs = {
    "giftWeekly/2026-11-02_pub": { week: "2026-11-02", uid: "pub", grossKobo: 500_000, count: 25, senders: ["alice"], lastAt: "x" },
    "gifterWeekly/2026-11-02_pub_alice": { week: "2026-11-02", toUid: "pub", fromUid: "alice", kobo: 500_000, count: 25, lastAt: "x" },
    "giftPoints/alice": { uid: "alice", total: 50, week: "2026-11-02", thisWeek: 50, lastWeek: 0, updatedAt: "x" },
    "giftReceived/pub_gardenegg": { uid: "pub", key: "gardenegg", animId: "gardenegg", name: "Garden Egg", count: 25, valueKobo: 500_000, archived: false, lastAt: "x" },
    "giftWithdrawals/gw_pub_1": { id: "gw_pub_1", uid: "pub", amountKobo: 450_000, count: 1, entries: ["r1"], route: "auto", createdAt: "x" },
  };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(d, path), data);
  });
  for (const path of Object.keys(docs)) {
    for (const who of ["pub", "alice", "mallory"]) {
      await assertFails(getDoc(doc(as(who), path)));
      await assertFails(setDoc(doc(as(who), path), { archived: true, total: 999_999 }));
      await assertFails(deleteDoc(doc(as(who), path)));
    }
    await assertFails(getDoc(doc(anon(), path)));
  }
  await assertFails(getDocs(query(collection(as("pub"), "giftReceived"), where("uid", "==", "pub"))));
  await assertFails(getDocs(query(collection(as("alice"), "giftWeekly"), where("week", "==", "2026-11-02"))));
  // A member can't mark their own gift ledger entry withdrawn or make a payout entry for themselves.
  await assertFails(setDoc(doc(as("pub"), "ledger/gw_pub_2"), { kind: "gift_payout", publisherUid: "pub", netKobo: 999_999, status: "held" }));
});

test("plan records: owner reads their own, others cannot; users can't self-upgrade their tier", async () => {
  await assertSucceeds(getDoc(doc(as("pub"), "tierSubscriptions/pub")));
  await assertFails(getDoc(doc(as("alice"), "tierSubscriptions/pub")));
  await assertFails(getDoc(doc(as("alice"), "platformPlans/pro_monthly")));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { accountTier: "business" }));
});

test("users can't grant themselves the verified badge or extend it", async () => {
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { badgeUntil: "2099-01-01T00:00:00.000Z" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { verified: true }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { tierRequest: { status: "approved", message: "x", requestedAt: "x" } }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { goldBadge: { kind: "identity", grantedAt: "x" } }));
  await assertSucceeds(updateDoc(doc(as("boss", { admin: true }), "users/alice"), { goldBadge: { kind: "endorsement", grantedAt: "x" } }));
});

test("public user documents can't be created with an email field", async () => {
  const base = { uid: "newbie", username: "newbie", displayName: "N", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false };
  await assertFails(setDoc(doc(as("newbie"), "users/newbie"), { ...base, email: "n@x.com" }));
  await assertSucceeds(setDoc(doc(as("newbie"), "users/newbie"), base));
});

test("a new profile can't self-assign a tier, badge, organisation or trial", async () => {
  const base = { uid: "n2", username: "n2", displayName: "N", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false };
  await assertFails(setDoc(doc(as("n2"), "users/n2"), { ...base, accountTier: "enterprise" }));
  await assertFails(setDoc(doc(as("n2"), "users/n2"), { ...base, role: "admin" }));
  await assertFails(setDoc(doc(as("n2"), "users/n2"), { ...base, verified: true }));
  await assertFails(setDoc(doc(as("n2"), "users/n2"), { ...base, accountKind: "organisation", org: { rcStatus: "verified" } }));
  await assertFails(setDoc(doc(as("n2"), "users/n2"), { ...base, trialUntil: "2099-01-01T00:00:00.000Z" }));
  await assertSucceeds(setDoc(doc(as("n2"), "users/n2"), { ...base, consent: { version: "v", acceptedAt: "x" } }));
});

test("organisation fields can't be edited by the owner", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "users/orgx"), { uid: "orgx", username: "orgx", displayName: "Org", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "business", suspended: false, accountKind: "organisation", org: { rcNumber: "RC123", rcStatus: "unverified" } });
  });
  await assertSucceeds(updateDoc(doc(as("orgx"), "users/orgx"), { bio: "We build things", social: { website: "https://x.com" } }));
  await assertFails(updateDoc(doc(as("orgx"), "users/orgx"), { "org.rcStatus": "verified" }));
  await assertFails(updateDoc(doc(as("orgx"), "users/orgx"), { trialUntil: "2099-01-01T00:00:00.000Z" }));
  await assertFails(updateDoc(doc(as("orgx"), "users/orgx"), { accountKind: "personal" }));
});

test("site theme, sections and About/Contact pages are server-only on a member's profile", async () => {
  await assertFails(updateDoc(doc(as("pub"), "users/pub"), { siteTheme: "maroon" }));
  await assertFails(updateDoc(doc(as("pub"), "users/pub"), { siteSections: { journals: false, shop: true, courses: true } }));
  await assertFails(updateDoc(doc(as("pub"), "users/pub"), { sitePages: { about: "Hi", updatedAt: "x" } }));
  await assertFails(updateDoc(doc(as("pub"), "users/pub"), { bio: "ok", "sitePages.contact": "Call me" })); // not alongside an allowed field either
  await assertSucceeds(updateDoc(doc(as("pub"), "users/pub"), { bio: "ok" }));
});

test("a publisher can edit and delete their own entries, not other people's", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, "notes/mine"), { authorUid: "pub", title: "t", status: "draft" });
    await setDoc(doc(adminDb, "notes/theirs"), { authorUid: "someone", title: "t", status: "published" });
  });
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/mine"), { title: "edited", status: "published" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/theirs"), { title: "hijacked" }));
  await assertFails(deleteDoc(doc(as("pub"), "notes/theirs")));
  await assertSucceeds(deleteDoc(doc(as("pub"), "notes/mine")));
});

test("draft notes are private to their author and admins", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, "notes/draft1"), { authorUid: "pub", title: "t", status: "draft" });
    await setDoc(doc(adminDb, "notes/live1"), { authorUid: "pub", title: "t", status: "published" });
  });
  await assertSucceeds(getDoc(doc(anon(), "notes/live1")));
  await assertFails(getDoc(doc(anon(), "notes/draft1")));
  await assertFails(getDoc(doc(as("alice"), "notes/draft1")));
  await assertSucceeds(getDoc(doc(as("pub"), "notes/draft1")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "notes/draft1")));
});

// My journal and the editor's address check list a writer's own entries with queries, not single reads (lib/firestore-notes.ts).
test("a writer can list their own drafts, and nobody else's", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, "notes/d1"), { authorUid: "pub", slug: "one", title: "t", status: "draft" });
    await setDoc(doc(adminDb, "notes/d2"), { authorUid: "alice", slug: "two", title: "t", status: "draft" });
    await setDoc(doc(adminDb, "notes/t1"), { authorUid: "org1", writerUid: "pub", slug: "three", title: "t", status: "draft" });
  });
  const mine = await assertSucceeds(getDocs(query(collection(as("pub"), "notes"), where("authorUid", "==", "pub"))));
  assert.deepEqual(mine.docs.map((d) => d.id), ["d1"]);
  const team = await assertSucceeds(getDocs(query(collection(as("pub"), "notes"), where("writerUid", "==", "pub"))));
  assert.deepEqual(team.docs.map((d) => d.id), ["t1"]);
  await assertSucceeds(getDocs(query(collection(as("pub"), "notes"), where("slug", "==", "one"), where("authorUid", "==", "pub"))));
  await assertFails(getDocs(query(collection(as("pub"), "notes"), where("authorUid", "==", "alice"))));
  await assertFails(getDocs(query(collection(as("pub"), "notes"), where("status", "==", "draft"))));
});

test("an admin's edit keeps the writer's byline fields; the publish log is admin-only and in the admin's own name", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "notes/m1"), { authorUid: "pub", authorUsername: "pub", author: "Pub", title: "t", status: "draft" });
  });
  const boss = as("boss", { admin: true });
  await assertSucceeds(updateDoc(doc(boss, "notes/m1"), { title: "fixed", status: "published" }));
  const row = { noteId: "m1", byUid: "boss", byName: "Boss", at: "2026-12-18T21:00:00.000Z" };
  await assertSucceeds(setDoc(doc(boss, "notePublishLog/m1"), row));
  await assertSucceeds(getDoc(doc(boss, "notePublishLog/m1")));
  await assertFails(setDoc(doc(boss, "notePublishLog/m1"), { ...row, byUid: "someone-else" }));
  await assertFails(setDoc(doc(boss, "notePublishLog/m2"), row));
  await assertFails(getDoc(doc(as("pub"), "notePublishLog/m1")));
  await assertFails(setDoc(doc(as("pub"), "notePublishLog/m1"), { ...row, byUid: "pub" }));
  await assertFails(deleteDoc(doc(boss, "notePublishLog/m1")));
});

test("suspension details are private; the member can only file an appeal", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/alice"), { uid: "alice", username: "alice", suspended: true, accountTier: "standard", role: "reader" });
    await setDoc(doc(d, "suspensions/alice"), { reason: "spam", suspendedAt: "x", suspendedByUid: "boss", appealStatus: "none" });
  });
  await assertFails(getDoc(doc(anon(), "suspensions/alice")));
  await assertFails(getDoc(doc(as("pub"), "suspensions/alice")));
  await assertSucceeds(getDoc(doc(as("alice"), "suspensions/alice")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "suspensions/alice")));
  await assertFails(updateDoc(doc(as("alice"), "suspensions/alice"), { reason: "none" }));
  await assertSucceeds(updateDoc(doc(as("alice"), "suspensions/alice"), { appealStatus: "pending", appealText: "sorry", appealedAt: "y" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { suspension: { reason: "x" } }));
  await assertSucceeds(updateDoc(doc(as("boss", { admin: true }), "suspensions/alice"), { appealStatus: "rejected" }));
});

test("replies on job applications are server-only (lib/app-replies-server.ts)", async () => {
  await assertFails(getDoc(doc(as("pub"), "appReplies/r1")));
  await assertFails(setDoc(doc(as("pub"), "appReplies/r1"), { kind: "job", applicationId: "a", text: "x" }));
  await assertFails(getDoc(doc(as("pub"), "interviews/i1")));
  await assertFails(setDoc(doc(as("pub"), "interviews/i1"), { status: "scheduled" }));
});

test("global subscriptions are server-only: rates, prices, payout details, payments, earnings and pools (lib/global-pay-server.ts)", async () => {
  for (const path of ["globalConfig/rates", "publisherGlobal/pub", "globalPayoutAccounts/pub", "globalPayoutSecrets/pub", "globalPayments/gp_1", "globalEarnings/gp_1", "treasuryPools/USD", "treasuryConversions/cv_1", "treasuryPayouts/po_1"]) {
    await assertFails(getDoc(doc(as("pub"), path)));
    await assertFails(setDoc(doc(as("pub"), path), { x: 1 }));
  }
});

test("the Nana tutor's settings are server-only (lib/tutor-server.ts)", async () => {
  await assertFails(getDoc(doc(as("pub"), "courseTutor/c1")));
  await assertFails(setDoc(doc(as("pub"), "courseTutor/c1"), { on: true, notes: "x" }));
  await assertFails(getDoc(doc(anon(), "courseTutor/c1")));
});

test("the shop refuses crypto and stablecoins themselves, not books or courses about them (CBN rules, lib/money-rules.ts)", async () => {
  const item = { ownerUid: "pub", title: "Book", price: "₦1,000", link: "https://www.notesapp.name.ng", image: "/x.png", cta: "Buy now", sellable: true, priceKobo: 100000, deliveryKobo: 0, stock: 4 };
  let n = 0;
  for (const title of ["USDT for sale", "Buy USDT at the best rate", "Instant USDT to Naira", "Bitcoin P2P exchange", "BTC OTC desk"])
    await assertFails(setDoc(doc(as("pub"), `storeItems/c${n++}`), { ...item, title }));
  for (const title of ["Crypto basics: a beginner's guide", "How to buy Bitcoin safely (ebook)", "Ethiopian coffee beans, available now", "A token of love gift box", "Leather wallet for sale", "Cryptography textbook"])
    await assertSucceeds(setDoc(doc(as("pub"), `storeItems/ok${n++}`), { ...item, title }));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/u1"), item));
  await assertFails(updateDoc(doc(as("pub"), "storeItems/u1"), { title: "Sell your crypto here" })); // nor by editing the title later
});

test("publishers manage only their own valid store items", async () => {
  const item = { ownerUid: "pub", title: "Book", price: "₦1,000", link: "https://www.notesapp.name.ng", image: "/x.png", cta: "Buy now", sellable: true, priceKobo: 100000, deliveryKobo: 0, stock: 4 };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/i1"), item));
  await assertSucceeds(getDoc(doc(anon(), "storeItems/i1")));
  await assertFails(setDoc(doc(as("alice"), "storeItems/i2"), { ...item, ownerUid: "alice" })); // standard tier can't publish
  await assertFails(setDoc(doc(as("pub"), "storeItems/i3"), { ...item, ownerUid: "alice" }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/i4"), { ...item, link: "javascript:alert(1)" }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/i5"), { ...item, extra: "x" }));
  // Priced in the seller's own currency (lib/global-sales.ts): a known currency, from its smallest unit; naira keeps its ₦100 floor.
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/k1"), { ...item, currency: "USD", price: "$5", priceKobo: 500 }));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/k2"), { ...item, currency: "KES", price: "KSh 650", priceKobo: 65000 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/k3"), { ...item, currency: "BTC", priceKobo: 500 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/k4"), { ...item, priceKobo: 500 })); // ₦5 in naira: below the floor
  await assertFails(setDoc(doc(as("pub"), "storeItems/k5"), { ...item, currency: "USD", priceKobo: 0 }));
  await assertSucceeds(updateDoc(doc(as("pub"), "storeItems/i1"), { featured: true })); // the owner features an item
  await assertFails(updateDoc(doc(as("pub"), "storeItems/i1"), { featured: "yes" }));
  await assertFails(updateDoc(doc(as("alice"), "storeItems/i1"), { featured: true })); // not someone else
  await assertFails(updateDoc(doc(as("alice"), "storeItems/i1"), { title: "hijack" }));
  await assertFails(deleteDoc(doc(as("alice"), "storeItems/i1")));
  await assertSucceeds(deleteDoc(doc(as("pub"), "storeItems/i1")));
});

test("store items: several photos and up to two options of up to twenty choices, stock per saved combination", async () => {
  const item = { ownerUid: "pub", title: "Gown", price: "₦9,000", link: "https://www.notesapp.name.ng", image: "/a.png", cta: "Buy now", sellable: true, priceKobo: 900000, deliveryKobo: 0, stock: 3 };
  const withOptions = { ...item, images: ["/a.png", "/b.png"], options: [{ name: "Size", choices: ["S", "M", "L"] }, { name: "Colour", choices: ["Red", "Blue"] }], variantStock: { "S|Red": 1, "S|Blue": 2 } };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/v1"), withOptions));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/v2"), { ...item, images: ["/a.png", "/b.png", "/c.png"] })); // photos only
  await assertFails(setDoc(doc(as("pub"), "storeItems/v3"), { ...item, images: ["1", "2", "3", "4", "5", "6"] })); // too many photos
  await assertFails(setDoc(doc(as("pub"), "storeItems/v4"), { ...withOptions, options: [...withOptions.options, { name: "Style", choices: ["A"] }] })); // three options
  await assertFails(setDoc(doc(as("pub"), "storeItems/v5"), { ...withOptions, options: [{ name: "Size", choices: Array.from({ length: 21 }, (_, n) => `S${n}`) }] })); // twenty-one choices
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/v5b"), { ...withOptions, options: [{ name: "Size", choices: Array.from({ length: 12 }, (_, n) => `S${n}`) }], variantStock: Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`S${n}`, 2])) })); // twelve sizes
  await assertFails(setDoc(doc(as("pub"), "storeItems/v6"), { ...item, options: withOptions.options })); // options need stock per combination
  await assertFails(setDoc(doc(as("pub"), "storeItems/v7"), { ...item, variantStock: { "S|Red": 1 } })); // stock per combination needs options
  await assertFails(setDoc(doc(as("pub"), "storeItems/v8"), { ...withOptions, kind: "digital", stock: 0, deliveryKobo: 0 })); // downloads have no options
});

test("store items: category from the list, ships-from 2 to 60 characters; saves and store numbers are server-only", async () => {
  const item = { ownerUid: "pub", title: "Gown", price: "₦9,000", link: "https://www.notesapp.name.ng", image: "/a.png", cta: "Buy now", sellable: true, priceKobo: 900000, deliveryKobo: 0, stock: 3 };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/c1"), { ...item, category: "Fashion & clothing", shipsFrom: "Lekki, Lagos" }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/c2"), { ...item, category: "Stolen goods" })); // not on the list
  await assertFails(setDoc(doc(as("pub"), "storeItems/c3"), { ...item, shipsFrom: "x" })); // too short
  await assertFails(setDoc(doc(as("pub"), "storeItems/c4"), { ...item, shipsFrom: "x".repeat(61) })); // too long
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/c5"), { ...item, subtitle: "x".repeat(1200) })); // description: up to 1,200 characters
  await assertFails(setDoc(doc(as("pub"), "storeItems/c6"), { ...item, subtitle: "x".repeat(1201) }));
  // weight, for delivery partners' prices: more than 0, up to 500 kg; delivery providers are server-only
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/w1"), { ...item, weightKg: 2.5 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/w2"), { ...item, weightKg: 0 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/w3"), { ...item, weightKg: 501 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/w4"), { ...item, weightKg: "2" }));
  await assertFails(getDoc(doc(anon(), "logisticsProviders/pub")));
  await assertFails(setDoc(doc(as("pub"), "logisticsProviders/pub"), { listed: true }));
  // numbers: anyone reads, nobody writes
  await env.withSecurityRulesDisabled(async (ctx) => {
    const sdb = ctx.firestore();
    await setDoc(doc(sdb, "storeStats/c1"), { ownerUid: "pub", views: 4, favs: 1 });
    await setDoc(doc(sdb, "storeFavorites/alice_c1"), { uid: "alice", itemId: "c1", ownerUid: "pub", createdAt: "2026-10-10T00:00:00Z" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "storeStats/c1")));
  await assertSucceeds(getDoc(doc(anon(), "storeStats/c1")));
  await assertFails(setDoc(doc(as("pub"), "storeStats/c1"), { ownerUid: "pub", views: 999, favs: 999 }));
  // saves: only the member's own, never written from a browser
  await assertSucceeds(getDoc(doc(as("alice"), "storeFavorites/alice_c1")));
  await assertFails(getDoc(doc(as("pub"), "storeFavorites/alice_c1"))); // not even the seller
  await assertFails(setDoc(doc(as("alice"), "storeFavorites/alice_c9"), { uid: "alice", itemId: "c1", ownerUid: "pub", createdAt: "x" }));
  await assertFails(deleteDoc(doc(as("alice"), "storeFavorites/alice_c1")));
});

test("past profile pictures: anyone can see them, only the server writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "profilePictures/p1"), { uid: "alice", url: "/images/headshots/a.jpg", createdAt: "2026-10-17T00:00:00Z" });
  });
  await assertSucceeds(getDoc(doc(anon(), "profilePictures/p1")));
  await assertFails(setDoc(doc(as("alice"), "profilePictures/p2"), { uid: "alice", url: "/images/x.jpg", createdAt: "x" }));
  await assertFails(deleteDoc(doc(as("alice"), "profilePictures/p1")));
});

test("saved journals: a member reads only their own, and only the server writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "savedJournals/alice_n1"), { uid: "alice", noteId: "n1", savedAt: "2026-10-17T00:00:00Z" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "savedJournals/alice_n1")));
  await assertFails(getDoc(doc(as("bob"), "savedJournals/alice_n1")));
  await assertFails(getDoc(doc(anon(), "savedJournals/alice_n1")));
  await assertFails(setDoc(doc(as("alice"), "savedJournals/alice_n2"), { uid: "alice", noteId: "n2", savedAt: "x" }));
  await assertFails(deleteDoc(doc(as("alice"), "savedJournals/alice_n1")));
});

test("kept messages: a member reads only their own, and only the server writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "keptMessages/alice_m1"), { uid: "alice", cid: "alice_bob", messageId: "m1", text: "Lunch at 1?" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "keptMessages/alice_m1")));
  await assertSucceeds(getDocs(query(collection(as("alice"), "keptMessages"), where("uid", "==", "alice"))));
  await assertFails(getDoc(doc(as("bob"), "keptMessages/alice_m1")));
  await assertFails(getDocs(collection(as("bob"), "keptMessages")));
  await assertFails(setDoc(doc(as("alice"), "keptMessages/alice_m2"), { uid: "alice", messageId: "m2", text: "x" }));
  await assertFails(deleteDoc(doc(as("alice"), "keptMessages/alice_m1")));
});

test("courses: published ones and their lessons are public, drafts and every write stay with the server", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "courses/live"), { ownerUid: "pub", title: "Excel", slug: "excel", status: "published" });
    await setDoc(doc(db, "courses/live/lessons/l1"), { order: 0, title: "Intro", kind: "youtube", youtubeId: "abcdefghijk" });
    await setDoc(doc(db, "courses/draft"), { ownerUid: "pub", title: "Soon", slug: "soon", status: "draft" });
    await setDoc(doc(db, "courses/draft/lessons/l1"), { order: 0, title: "Secret", kind: "text", body: "x" });
    await setDoc(doc(db, "courseSlugs/excel"), { courseId: "live" });
  });
  await assertSucceeds(getDoc(doc(anon(), "courses/live")));
  await assertSucceeds(getDoc(doc(anon(), "courses/live/lessons/l1")));
  await assertSucceeds(getDocs(query(collection(anon(), "courses/live/lessons"), orderBy("order"))));
  await assertSucceeds(getDocs(query(collection(anon(), "courses"), where("slug", "==", "excel"), where("status", "==", "published"))));
  await assertFails(getDocs(query(collection(anon(), "courses"), where("slug", "==", "soon")))); // a query that could return a draft
  await assertFails(getDoc(doc(anon(), "courses/draft")));
  await assertFails(getDoc(doc(as("pub"), "courses/draft"))); // even the teacher reads drafts through the server
  await assertFails(getDoc(doc(as("alice"), "courses/draft/lessons/l1")));
  await assertFails(getDocs(collection(as("alice"), "courses/draft/lessons")));
  await assertFails(getDoc(doc(as("alice"), "courseSlugs/excel")));
  // nobody writes a course, a lesson or a slug from a browser, not even the teacher
  await assertFails(setDoc(doc(as("pub"), "courses/new"), { ownerUid: "pub", title: "Mine", slug: "mine", status: "published" }));
  await assertFails(updateDoc(doc(as("pub"), "courses/live"), { enrolCount: 9999 }));
  await assertFails(updateDoc(doc(as("pub"), "courses/draft"), { status: "published" }));
  await assertFails(setDoc(doc(as("pub"), "courses/live/lessons/l2"), { order: 1, title: "More", kind: "text", body: "x" }));
  await assertFails(deleteDoc(doc(as("pub"), "courses/live/lessons/l1")));
  await assertFails(deleteDoc(doc(as("pub"), "courses/live")));
  await assertFails(setDoc(doc(as("pub"), "courseSlugs/taken"), { courseId: "x" }));
});

test("co-authors: invites are read by the lead and the invitee only; drafts, agreements and co-edit marks stay with the server", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "notes/shared1"), { authorUid: "pub", title: "t", content: "x", status: "draft", coAuthorUids: ["alice"] });
    await setDoc(doc(db, "coAuthorInvites/shared1_alice"), { noteId: "shared1", leadUid: "pub", inviteeUid: "alice", percent: 20, access: "edit", status: "accepted", agreedAt: "2026-11-01T10:00:00.000Z" });
    await setDoc(doc(db, "inviteAgreements/a1"), { kind: "journal", inviteId: "shared1_alice", uid: "alice", userAgent: "x" });
  });
  // A co-author (even one who can edit) never reads or writes the draft from a browser: /api/coauthors/draft does it.
  await assertFails(getDoc(doc(as("alice"), "notes/shared1")));
  await assertFails(updateDoc(doc(as("alice"), "notes/shared1"), { content: "mine now" }));
  // The invite (with the agreement snapshot) is the lead's and the invitee's to read; nobody writes it from a browser.
  await assertSucceeds(getDoc(doc(as("alice"), "coAuthorInvites/shared1_alice")));
  await assertSucceeds(getDoc(doc(as("pub"), "coAuthorInvites/shared1_alice")));
  await assertFails(getDoc(doc(as("stranger"), "coAuthorInvites/shared1_alice")));
  await assertFails(updateDoc(doc(as("alice"), "coAuthorInvites/shared1_alice"), { access: "edit", percent: 80 }));
  await assertFails(updateDoc(doc(as("pub"), "coAuthorInvites/shared1_alice"), { agreedAt: "2026-01-01T00:00:00.000Z" }));
  // The full agreement records (with the browser) are server-only, for both people.
  await assertFails(getDoc(doc(as("alice"), "inviteAgreements/a1")));
  await assertFails(getDoc(doc(as("pub"), "inviteAgreements/a1")));
  await assertFails(setDoc(doc(as("alice"), "inviteAgreements/a2"), { kind: "journal", uid: "alice" }));
  await assertFails(setDoc(doc(as("alice"), "coAuthorEditPings/shared1_alice"), { at: "x" }));
  // The lead can't fake a co-author's save mark.
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/shared1"), { content: "lead edit" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/shared1"), { coEditedBy: "alice", coEditedAt: "2026-11-01T10:00:00.000Z" }));
});

test("paid courses: the course is public, its lessons never are; links, invitations and purchases stay private", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "courses/paid"), { ownerUid: "pub", title: "Support", slug: "support", status: "published", priceKobo: 4000000, outline: [{ id: "l1", title: "Intro", kind: "video" }] });
    await setDoc(doc(db, "courses/paid/lessons/l1"), { order: 0, title: "Intro", kind: "video", streamUid: "a".repeat(32), preview: true });
    await setDoc(doc(db, "courseLinks/paid"), { classUrl: "https://zoom.us/j/1", communityUrl: "" });
    await setDoc(doc(db, "courseTutorInvites/paid_bob"), { courseId: "paid", uid: "bob", percent: 30, status: "accepted" });
    await setDoc(doc(db, "coursePurchases/ref1"), { buyerUid: "alice", courseId: "paid", status: "active" });
  });
  await assertSucceeds(getDoc(doc(anon(), "courses/paid")));
  await assertFails(getDoc(doc(anon(), "courses/paid/lessons/l1"))); // even a free preview opens through /api/academy/lesson
  await assertFails(getDoc(doc(as("alice"), "courses/paid/lessons/l1")));
  await assertFails(getDocs(collection(as("alice"), "courses/paid/lessons")));
  await assertFails(getDoc(doc(as("alice"), "courseLinks/paid")));
  await assertFails(getDoc(doc(as("bob"), "courseTutorInvites/paid_bob")));
  await assertSucceeds(getDoc(doc(as("alice"), "coursePurchases/ref1")));
  await assertFails(getDoc(doc(as("bob"), "coursePurchases/ref1")));
  await assertFails(setDoc(doc(as("alice"), "coursePurchases/ref2"), { buyerUid: "alice", courseId: "paid", status: "active" }));
});

test("enrolments: a learner reads only their own progress, and only the server writes it", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "enrolments/live_alice"), { courseId: "live", uid: "alice", enrolledAt: "2026-10-17T00:00:00Z", done: { l1: "2026-10-17T01:00:00Z" } });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "enrolments/live_alice")));
  await assertSucceeds(getDocs(query(collection(as("alice"), "enrolments"), where("uid", "==", "alice"), where("courseId", "==", "live"))));
  await assertFails(getDoc(doc(as("pub"), "enrolments/live_alice")));
  await assertFails(getDoc(doc(anon(), "enrolments/live_alice")));
  await assertFails(getDocs(query(collection(as("pub"), "enrolments"), where("courseId", "==", "live"))));
  await assertFails(setDoc(doc(as("alice"), "enrolments/live2_alice"), { courseId: "live2", uid: "alice", enrolledAt: "x", done: {} }));
  await assertFails(updateDoc(doc(as("alice"), "enrolments/live_alice"), { completedAt: "2026-10-17T02:00:00Z" }));
  await assertFails(deleteDoc(doc(as("alice"), "enrolments/live_alice")));
});

test("digital store items: no delivery/stock, kind is fixed, files and purchases are server-only", async () => {
  const base = { ownerUid: "pub", title: "Guide", price: "₦2,000", link: "https://www.notesapp.name.ng", image: "/x.png", cta: "Buy & download", sellable: true, priceKobo: 200000, deliveryKobo: 0, stock: 0 };
  const digital = { ...base, kind: "digital", fileName: "guide.pdf", fileSize: 1234 };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/d1"), digital));
  await assertSucceeds(updateDoc(doc(as("pub"), "storeItems/d1"), { priceKobo: 300000, price: "₦3,000" }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/d2"), { ...digital, deliveryKobo: 500000 })); // digital has no delivery fee
  await assertFails(setDoc(doc(as("pub"), "storeItems/d3"), { ...digital, stock: 5 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/d4"), { ...base, kind: "physical", fileName: "x.pdf" })); // physical carries no file
  await assertFails(setDoc(doc(as("pub"), "storeItems/d5"), { ...digital, kind: "download" }));
  // physical <-> digital switching is refused
  await assertFails(updateDoc(doc(as("pub"), "storeItems/d1"), { kind: "physical", fileName: null }));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/p1"), { ...base, deliveryKobo: 100000, stock: 3 }));
  await assertFails(updateDoc(doc(as("pub"), "storeItems/p1"), { kind: "digital", deliveryKobo: 0, stock: 0 }));
  // the private file record and purchases can't be read or written from a client
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, "storeFiles/d1"), { key: "digital/d1/guide.pdf" });
    await setDoc(doc(adminDb, "digitalPurchases/r1"), { buyerUid: "alice", sellerUid: "pub", itemId: "d1" });
  });
  await assertFails(getDoc(doc(as("pub"), "storeFiles/d1")));
  await assertFails(setDoc(doc(as("pub"), "storeFiles/d9"), { key: "x" }));
  await assertSucceeds(getDoc(doc(as("alice"), "digitalPurchases/r1"))); // buyer
  await assertSucceeds(getDoc(doc(as("pub"), "digitalPurchases/r1"))); // seller
  await assertFails(getDoc(doc(as("other"), "digitalPurchases/r1")));
  await assertFails(setDoc(doc(as("alice"), "digitalPurchases/r2"), { buyerUid: "alice", sellerUid: "pub" }));
});

test("payout secrets are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "payoutSecrets/alice"), { accountNumberEnc: "x" });
  });
  await assertFails(getDoc(doc(as("alice"), "payoutSecrets/alice"))); // not even the owner
  await assertFails(setDoc(doc(as("alice"), "payoutSecrets/alice"), { accountNumberEnc: "y" }));
});

test("Paylony webhook events are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "paylonyEvents/e1"), { event: "collection", amount: "5000" });
  });
  await assertFails(getDoc(doc(as("alice"), "paylonyEvents/e1")));
  await assertFails(setDoc(doc(as("alice"), "paylonyEvents/e2"), { event: "collection" }));
});

test("view-only items: access/lessons only on digital items, device records are server-only", async () => {
  const base = { ownerUid: "pub", title: "Course", price: "₦9,000", link: "https://www.notesapp.name.ng", image: "/x.png", cta: "Buy & view", sellable: true, priceKobo: 900000, deliveryKobo: 0, stock: 0 };
  const view = { ...base, kind: "digital", access: "view" };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/v1"), view));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/v2"), { ...view, lessons: [{ id: "a1", title: "Intro", kind: "video" }], lessonCount: 1 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/v3"), { ...view, access: "stream" })); // only download | view
  await assertFails(setDoc(doc(as("pub"), "storeItems/v4"), { ...base, access: "view" })); // physical items have no access mode
  await assertFails(setDoc(doc(as("pub"), "storeItems/v5"), { ...view, lessonCount: 99 }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/v6"), { ...view, lessons: "x" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "viewAccess/r1"), { buyerUid: "alice", devices: [] });
  });
  await assertFails(getDoc(doc(as("alice"), "viewAccess/r1")));
  await assertFails(setDoc(doc(as("alice"), "viewAccess/r2"), { buyerUid: "alice", devices: [] }));
});

test("error logs are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "errorLogs/e1"), { message: "x", count: 1 });
  });
  await assertFails(getDoc(doc(as("pub"), "errorLogs/e1")));
  await assertFails(getDoc(doc(as("boss", { admin: true }), "errorLogs/e1"))); // even admins go through the server route
  await assertFails(setDoc(doc(anon(), "errorLogs/e2"), { message: "spam" }));
});

test("API keys, webhooks, deliveries and domains are server-only; members can't grant themselves API access", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "apiKeys/k1"), { uid: "pub", hash: "x" });
    await setDoc(doc(db, "webhookEndpoints/w1"), { uid: "pub", secret: "whsec_x" });
    await setDoc(doc(db, "webhookDeliveries/d1"), { uid: "pub" });
    await setDoc(doc(db, "customDomains/notes.brand.com"), { uid: "pub", status: "active" });
  });
  for (const path of ["apiKeys/k1", "webhookEndpoints/w1", "webhookDeliveries/d1", "customDomains/notes.brand.com"]) {
    await assertFails(getDoc(doc(as("pub"), path)));
    await assertFails(getDoc(doc(as("boss", { admin: true }), path)));
    await assertFails(setDoc(doc(as("pub"), path), { uid: "pub" }));
  }
  await assertFails(updateDoc(doc(as("pub"), "users/pub"), { apiAccess: true }));
});

test("a post can only carry a video the same member uploaded and the server verified", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "videoUploads/v_ok"), { uid: "pub", key: "videos/pub/v_ok.mp4", verified: true });
    await setDoc(doc(db, "videoUploads/v_pending"), { uid: "pub", key: "videos/pub/v_pending.mp4", verified: false });
    await setDoc(doc(db, "videoUploads/v_other"), { uid: "someone", key: "videos/someone/v_other.mp4", verified: true });
    await setDoc(doc(db, "notes/withvideo"), { authorUid: "pub", title: "t", status: "published", videoId: "v_ok", videoKey: "videos/pub/v_ok.mp4" });
  });
  const note = (extra) => ({ authorUid: "pub", title: "t", ...extra });
  // verified, own, matching key → fine
  await assertSucceeds(setDoc(doc(as("pub"), "notes/a"), note({ videoId: "v_ok", videoKey: "videos/pub/v_ok.mp4", videoDuration: 30 })));
  // not verified yet, someone else's, wrong key, made-up id, no key → all refused
  await assertFails(setDoc(doc(as("pub"), "notes/b"), note({ videoId: "v_pending", videoKey: "videos/pub/v_pending.mp4" })));
  await assertFails(setDoc(doc(as("pub"), "notes/c"), note({ videoId: "v_other", videoKey: "videos/someone/v_other.mp4" })));
  await assertFails(setDoc(doc(as("pub"), "notes/d"), note({ videoId: "v_ok", videoKey: "videos/pub/other-file.mp4" })));
  await assertFails(setDoc(doc(as("pub"), "notes/e"), note({ videoId: "nope", videoKey: "videos/pub/nope.mp4" })));
  await assertFails(setDoc(doc(as("pub"), "notes/f"), note({ videoId: "v_ok" })));
  // a post without video is unaffected; editing other fields keeps the video; removing it is allowed; swapping in a bad one is not
  await assertSucceeds(setDoc(doc(as("pub"), "notes/g"), note({})));
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/withvideo"), { title: "edited" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/withvideo"), { videoId: "v_pending", videoKey: "videos/pub/v_pending.mp4" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/g"), { videoId: "v_other", videoKey: "videos/someone/v_other.mp4" }));
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/withvideo"), { videoId: deleteField(), videoKey: deleteField() }));
  // the upload records themselves are server-only
  await assertFails(getDoc(doc(as("pub"), "videoUploads/v_ok")));
  await assertFails(setDoc(doc(as("pub"), "videoUploads/mine"), { uid: "pub", key: "videos/pub/mine.mp4", verified: true }));
  await assertFails(setDoc(doc(as("pub"), "videoUsage/pub_2026-W41"), { uid: "pub", count: 0 }));
});

test("badge endorsement requests are private and server-created", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "badgeRequests/alice"), { status: "pending", message: "hello there", requestedAt: "x" });
  });
  await assertFails(getDoc(doc(anon(), "badgeRequests/alice")));
  await assertFails(getDoc(doc(as("pub"), "badgeRequests/alice")));
  await assertSucceeds(getDoc(doc(as("alice"), "badgeRequests/alice")));
  await assertFails(setDoc(doc(as("pub"), "badgeRequests/pub"), { status: "approved" }));
  await assertFails(updateDoc(doc(as("alice"), "badgeRequests/alice"), { status: "approved" }));
  await assertSucceeds(updateDoc(doc(as("boss", { admin: true }), "badgeRequests/alice"), { status: "approved" }));
});

test("merch orders are readable by the buyer and admins only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "merchOrders/ref1"), { uid: "alice", status: "preordered" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "merchOrders/ref1")));
  await assertFails(getDoc(doc(as("pub"), "merchOrders/ref1")));
  await assertFails(getDoc(doc(anon(), "merchOrders/ref1")));
  await assertFails(getDoc(doc(as("boss", { admin: true }), "merchOrders/ref1"))); // staff go through /api/admin/merch (masked)
});

test("ad campaigns are readable by the advertiser and admins, never writable", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "adCampaigns/ref1"), { uid: "alice", status: "in_review" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "adCampaigns/ref1")));
  await assertFails(getDoc(doc(as("pub"), "adCampaigns/ref1")));
  await assertFails(getDoc(doc(anon(), "adCampaigns/ref1")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "adCampaigns/ref1")));
  await assertFails(updateDoc(doc(as("alice"), "adCampaigns/ref1"), { status: "live" }));
  await assertFails(setDoc(doc(as("alice"), "adCampaigns/new"), { uid: "alice", status: "live" }));
});

test("organisation team members write for the organisation, within limits", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    const base = { role: "reader", social: {}, bio: "", avatar: "", createdAt: "x", suspended: false };
    await setDoc(doc(d, "users/org1"), { ...base, uid: "org1", username: "org1", displayName: "Org One", accountKind: "organisation", accountTier: "business" });
    await setDoc(doc(d, "users/org2"), { ...base, uid: "org2", username: "org2", displayName: "Org Two", accountKind: "organisation", accountTier: "basic" });
    await setDoc(doc(d, "users/wri"), { ...base, uid: "wri", username: "wri", displayName: "Writer", accountTier: "standard" });
    await setDoc(doc(d, "users/adm"), { ...base, uid: "adm", username: "adm", displayName: "Admin", accountTier: "standard" });
    await setDoc(doc(d, "orgMembers/org1_wri"), { orgUid: "org1", memberUid: "wri", role: "writer" });
    await setDoc(doc(d, "orgMembers/org1_adm"), { orgUid: "org1", memberUid: "adm", role: "admin" });
    await setDoc(doc(d, "orgMembers/org2_wri"), { orgUid: "org2", memberUid: "wri", role: "writer" });
    await setDoc(doc(d, "notes/orgnote"), { authorUid: "org1", writerUid: "adm", title: "t", status: "draft" });
  });
  const note = (org, writer) => ({ authorUid: org, writerUid: writer, title: "t", status: "draft", slug: "s" });
  // a writer publishes as the organisation
  await assertSucceeds(setDoc(doc(as("wri"), "notes/n1"), note("org1", "wri")));
  // ...but not for an organisation they're not on, one that isn't on Business, or as someone else
  await assertFails(setDoc(doc(as("wri"), "notes/n2"), note("org3", "wri")));
  await assertFails(setDoc(doc(as("wri"), "notes/n3"), note("org2", "wri")));
  await assertFails(setDoc(doc(as("wri"), "notes/n4"), note("org1", "adm")));
  // a plain member can't use writerUid on their own post, or claim another author
  await assertFails(setDoc(doc(as("alice"), "notes/n5"), { authorUid: "alice", writerUid: "alice", title: "t", status: "draft" }));
  await assertFails(setDoc(doc(as("alice"), "notes/n6"), note("org1", "alice")));
  // writer edits only their own org posts; an org admin edits any; nobody changes the author
  await assertSucceeds(setDoc(doc(as("wri"), "notes/mine"), note("org1", "wri")).then(() => updateDoc(doc(as("wri"), "notes/mine"), { title: "edited" })));
  await assertFails(updateDoc(doc(as("wri"), "notes/orgnote"), { title: "nope" }));
  await assertSucceeds(updateDoc(doc(as("adm"), "notes/orgnote"), { title: "edited by admin" }));
  await assertFails(updateDoc(doc(as("adm"), "notes/orgnote"), { authorUid: "org2" }));
  await assertFails(updateDoc(doc(as("wri"), "notes/mine"), { writerUid: "adm" }));
  // drafts: the writer and org admins can read them, other members can't
  await assertSucceeds(getDoc(doc(as("adm"), "notes/orgnote")));
  await assertFails(getDoc(doc(as("pub"), "notes/orgnote")));
  // delete: own post yes, someone else's no, admin yes
  await assertFails(deleteDoc(doc(as("wri"), "notes/orgnote")));
  await assertSucceeds(deleteDoc(doc(as("adm"), "notes/orgnote")));
  // the team tables are server-only
  await assertFails(setDoc(doc(as("wri"), "orgMembers/org1_pub"), { orgUid: "org1", memberUid: "pub", role: "admin" }));
  await assertFails(getDoc(doc(as("wri"), "orgMembers/org1_wri")));
});

test("store orders, parcels and handoff links are server-controlled", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "storeOrders/o1"), { buyerUid: "alice", sellerUid: "pub", status: "paid" });
    await setDoc(doc(d, "parcels/NA-AAAAAAAA"), { buyerUid: "alice", sellerUid: "pub", custody: [] });
    await setDoc(doc(d, "parcelLinks/h"), { parcelId: "NA-AAAAAAAA", active: true });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "storeOrders/o1"))); // buyer
  await assertSucceeds(getDoc(doc(as("pub"), "storeOrders/o1"))); // seller
  await assertFails(getDoc(doc(as("stranger"), "storeOrders/o1")));
  await assertFails(getDoc(doc(anon(), "storeOrders/o1")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "storeOrders/o1")));
  await assertFails(updateDoc(doc(as("alice"), "storeOrders/o1"), { status: "confirmed" }));
  await assertFails(updateDoc(doc(as("pub"), "storeOrders/o1"), { status: "delivered" }));
  await assertFails(getDoc(doc(as("alice"), "parcels/NA-AAAAAAAA")));
  await assertFails(updateDoc(doc(as("pub"), "parcels/NA-AAAAAAAA"), { custody: [{ holderName: "x" }] }));
  await assertFails(getDoc(doc(as("boss", { admin: true }), "parcelLinks/h")));
});

test("a seller can list a physical item for sale: managed stock, no link-outs", async () => {
  const item = { ownerUid: "pub", title: "Laptop stand", price: "₦9,500", link: "https://www.notesapp.name.ng", image: "x", cta: "Buy now", sellable: true, priceKobo: 950000, deliveryKobo: 150000, stock: 5 };
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/s1"), item));
  await assertSucceeds(setDoc(doc(as("pub"), "storeItems/s1b"), { ...item, stock: 0 })); // sold out is fine
  await assertFails(setDoc(doc(as("pub"), "storeItems/s2"), { ...item, priceKobo: 50 })); // below ₦100
  await assertFails(setDoc(doc(as("pub"), "storeItems/s3"), { ...item, sellable: false }));
  await assertFails(setDoc(doc(as("pub"), "storeItems/s4"), { ...item, deliveryKobo: 99999999 }));
  const { stock, ...noStock } = item;
  await assertFails(setDoc(doc(as("pub"), "storeItems/s5"), noStock)); // stock is required
  await assertFails(setDoc(doc(as("pub"), "storeItems/s5b"), { ...item, stock: -1 }));
  const { sellable, priceKobo, deliveryKobo, ...linkOut } = item;
  await assertFails(setDoc(doc(as("pub"), "storeItems/s5c"), { ...linkOut, link: "https://selar.com/x" })); // no link-out items
  await assertFails(setDoc(doc(as("alice"), "storeItems/s6"), { ...item, ownerUid: "alice" })); // Free Standard can't publish
  await assertFails(setDoc(doc(as("alice"), "storeItems/s7"), { ...item, ownerUid: "pub" })); // not someone else's store
});

test("an organisation's store can be run by team members the owner permitted", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    const base = { role: "reader", social: {}, bio: "", avatar: "", createdAt: "x", suspended: false };
    await setDoc(doc(d, "users/orgs"), { ...base, uid: "orgs", username: "orgs", displayName: "Org S", accountKind: "organisation", accountTier: "business" });
    await setDoc(doc(d, "users/orgb"), { ...base, uid: "orgb", username: "orgb", displayName: "Org B", accountKind: "organisation", accountTier: "basic" });
    await setDoc(doc(d, "users/seller"), { ...base, uid: "seller", username: "seller", displayName: "S", accountTier: "standard" });
    await setDoc(doc(d, "users/plain"), { ...base, uid: "plain", username: "plain", displayName: "P", accountTier: "standard" });
    await setDoc(doc(d, "orgMembers/orgs_seller"), { orgUid: "orgs", memberUid: "seller", role: "writer", store: true });
    await setDoc(doc(d, "orgMembers/orgs_plain"), { orgUid: "orgs", memberUid: "plain", role: "admin" });
    await setDoc(doc(d, "users/wr"), { ...base, uid: "wr", username: "wr", displayName: "W", accountTier: "standard" });
    await setDoc(doc(d, "orgMembers/orgs_wr"), { orgUid: "orgs", memberUid: "wr", role: "writer" });
    await setDoc(doc(d, "orgMembers/orgb_seller"), { orgUid: "orgb", memberUid: "seller", role: "writer", store: true });
    await setDoc(doc(d, "storeItems/orgitem"), { ownerUid: "orgs", title: "t", price: "p", link: "https://www.notesapp.name.ng", image: "x", cta: "Buy now", sellable: true, priceKobo: 100000, deliveryKobo: 0, stock: 3 });
  });
  const item = (owner) => ({ ownerUid: owner, title: "Bag", price: "₦5,000", link: "https://www.notesapp.name.ng", image: "x", cta: "Buy now", sellable: true, priceKobo: 500000, deliveryKobo: 0, stock: 2 });
  // a member with store access lists, edits and removes the organisation's items
  await assertSucceeds(setDoc(doc(as("seller"), "storeItems/o1"), item("orgs")));
  await assertSucceeds(updateDoc(doc(as("seller"), "storeItems/orgitem"), { stock: 9 }));
  await assertFails(updateDoc(doc(as("seller"), "storeItems/orgitem"), { ownerUid: "seller" }));
  await assertSucceeds(deleteDoc(doc(as("seller"), "storeItems/o1")));
  // an organisation admin (no separate store switch) can add and edit items to help the owner, but not delete them
  await assertSucceeds(setDoc(doc(as("plain"), "storeItems/o2"), item("orgs")));
  await assertSucceeds(updateDoc(doc(as("plain"), "storeItems/o2"), { stock: 5 }));
  await assertFails(updateDoc(doc(as("plain"), "storeItems/o2"), { ownerUid: "plain" }));
  await assertFails(deleteDoc(doc(as("plain"), "storeItems/o2")));
  // a plain writer without store access, or a stranger, can't
  await assertFails(setDoc(doc(as("wr"), "storeItems/o2w"), item("orgs")));
  await assertFails(setDoc(doc(as("pub"), "storeItems/o3"), item("orgs")));
  // the organisation has to be on a team plan
  await assertFails(setDoc(doc(as("seller"), "storeItems/o4"), item("orgb")));
  // "notify me" watches are server-only
  await assertFails(setDoc(doc(as("alice"), "stockWatches/orgitem_alice"), { itemId: "orgitem", uid: "alice" }));
  await assertFails(getDoc(doc(as("alice"), "stockWatches/orgitem_alice")));
});

test("co-author fields and invites are server-controlled", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "notes/co1"), { authorUid: "pub", title: "t", status: "draft" });
    await setDoc(doc(d, "coAuthorInvites/co1_alice"), { noteId: "co1", leadUid: "pub", inviteeUid: "alice", percent: 20, status: "pending" });
  });
  // a lead can't grant co-authorship by writing the note directly
  await assertFails(updateDoc(doc(as("pub"), "notes/co1"), { coAuthorUids: ["alice"], coAuthors: ["Alice"] }));
  await assertFails(setDoc(doc(as("pub"), "notes/co2"), { authorUid: "pub", title: "t", status: "draft", coAuthorUids: ["alice"] }));
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/co1"), { title: "edited" }));
  // invites: lead + invitee read, others don't, nobody writes
  await assertSucceeds(getDoc(doc(as("pub"), "coAuthorInvites/co1_alice")));
  await assertSucceeds(getDoc(doc(as("alice"), "coAuthorInvites/co1_alice")));
  await assertFails(getDoc(doc(anon(), "coAuthorInvites/co1_alice")));
  await assertFails(updateDoc(doc(as("alice"), "coAuthorInvites/co1_alice"), { status: "accepted", percent: 90 }));
});

test("ad creatives are admin-only", async () => {
  await assertFails(setDoc(doc(as("pub"), "adCreatives/a1"), { title: "x", active: true }));
  await assertFails(getDoc(doc(anon(), "adCreatives/a1")));
  await assertSucceeds(setDoc(doc(as("boss", { admin: true }), "adCreatives/a1"), { title: "x", active: true }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { adsOptIn: true }));
});

test("ad stats are server-written; publishers read only their own totals", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "adPublisherStats/pub_20261001"), { publisherUid: "pub", day: "20261001", impressions: 3 });
    await setDoc(doc(d, "adStats/a_20261001"), { adId: "a", impressions: 3 });
  });
  await assertSucceeds(getDoc(doc(as("pub"), "adPublisherStats/pub_20261001")));
  await assertFails(getDoc(doc(as("alice"), "adPublisherStats/pub_20261001")));
  await assertFails(setDoc(doc(as("pub"), "adPublisherStats/pub_20261002"), { publisherUid: "pub", impressions: 999999 }));
  await assertFails(getDoc(doc(as("pub"), "adStats/a_20261001")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "adStats/a_20261001")));
});

test("per-item ad counts are server-only (read through /api/ad-earnings and /api/admin/ad-items)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "adItemStats/cube_v1"), { kind: "cube", itemId: "v1", ownerUid: "pub", impressions: 3 });
  });
  await assertFails(getDoc(doc(as("pub"), "adItemStats/cube_v1")));
  await assertFails(setDoc(doc(as("pub"), "adItemStats/cube_v2"), { kind: "cube", itemId: "v2", ownerUid: "pub", impressions: 999 }));
});

test("ad revenue is admin-only; publishers read only their own ad-share statements", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "adRevenue/r1"), { month: "2026-10", amountKobo: 100000 });
    await setDoc(doc(d, "adShareStatements/2026-10_pub"), { uid: "pub", month: "2026-10", shareKobo: 5000, status: "pending_review" });
  });
  await assertFails(getDoc(doc(as("pub"), "adRevenue/r1")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "adRevenue/r1")));
  await assertSucceeds(getDoc(doc(as("pub"), "adShareStatements/2026-10_pub")));
  await assertFails(getDoc(doc(as("alice"), "adShareStatements/2026-10_pub")));
  await assertFails(updateDoc(doc(as("pub"), "adShareStatements/2026-10_pub"), { shareKobo: 9999999, status: "approved" }));
});

test("Media is API-only: posts, uploads, usage and settings are never read or written by clients, not even the owner", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "mediaPosts/p1"), { ownerUid: "pub", ownerUsername: "pub", kind: "pictures", audience: "everyone", status: "ready", pinned: false });
    await setDoc(doc(d, "mediaPosts/p1/views/alice"), { uid: "alice" });
    await setDoc(doc(d, "mediaUploads/u1"), { uid: "pub", streamUid: "s1", used: false });
    await setDoc(doc(d, "mediaUsage/pub"), { uid: "pub", videos: 1, bytes: 10 });
    await setDoc(doc(d, "mediaSettings/pub"), { uid: "pub", hideAllSite: false, hiddenSite: [] });
    await setDoc(doc(d, "clockitPrefs/pub"), { uid: "pub", hidden: ["p1"] });
    await setDoc(doc(d, "mediaPosts/p1/mediaComments/c1"), { uid: "alice", postId: "p1", text: "hi" });
    await setDoc(doc(d, "mediaCommentLikes/c1_alice"), { uid: "alice", postId: "p1", commentId: "c1", on: true });
  });
  for (const ctx of [as("pub"), as("alice"), anon()]) {
    for (const path of ["mediaPosts/p1", "mediaPosts/p1/views/alice", "mediaUploads/u1", "mediaUsage/pub", "mediaSettings/pub", "mediaWatermarks/pub", "markedFiles/abc", "clockitPrefs/pub", "mediaPosts/p1/mediaComments/c1", "mediaCommentLikes/c1_alice"]) await assertFails(getDoc(doc(ctx, path)));
    await assertFails(getDocs(query(collection(ctx, "mediaPosts"), where("ownerUid", "==", "pub"))));
  }
  await assertFails(setDoc(doc(as("pub"), "mediaPosts/p2"), { ownerUid: "pub", kind: "pictures", audience: "everyone", status: "ready" }));
  await assertFails(updateDoc(doc(as("pub"), "mediaPosts/p1"), { pinned: true, viewCount: 1000000 }));
  await assertFails(deleteDoc(doc(as("pub"), "mediaPosts/p1")));
  await assertFails(setDoc(doc(as("pub"), "mediaUsage/pub"), { videos: 0, bytes: 0 }));
  await assertFails(setDoc(doc(as("pub"), "markedFiles/abc"), { from: "journals/x.webp", to: "journals/x-na.webp" })); // the re-marking record: server only
  await assertFails(setDoc(doc(as("pub"), "mediaSettings/pub"), { hideAllSite: true }));
  await assertFails(setDoc(doc(as("pub"), "clockitPrefs/pub"), { hidden: [] })); // 👌 ClockIt-Na's Not interested list: server only
  await assertFails(setDoc(doc(as("alice"), "mediaPosts/p1/mediaComments/c2"), { uid: "alice", postId: "p1", text: "hi" })); // comments: server only (content checks)
  await assertFails(updateDoc(doc(as("pub"), "mediaPosts/p1/mediaComments/c1"), { removed: true }));
  await assertFails(updateDoc(doc(as("pub"), "mediaUploads/u1"), { used: false }));
});

test("moments are API-only; conversations are readable only by their two members and never writable", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "moments/m1"), { ownerUid: "pub", ownerUsername: "pub", expiresAt: "2099-01-01T00:00:00.000Z" });
    await setDoc(doc(d, "moments/m1/likes/alice"), { uid: "alice" });
    await setDoc(doc(d, "momentUsage/pub_2026-10-07"), { count: 1 });
    await setDoc(doc(d, "dmBlocks/pub_alice"), { at: "x" });
    await setDoc(doc(d, "momentAudio/a1"), { uid: "pub", key: "moments/pub/a1.webm" });
    await setDoc(doc(d, "serverConfig/limits"), { overrides: {} });
    await setDoc(doc(d, "teamItems/t1"), { title: "x", status: "todo" });
    await setDoc(doc(d, "teamMilestones/m1"), { title: "x" });
    await setDoc(doc(d, "teamItems/t1/discussion/c1"), { byUid: "boss", text: "x" });
    await setDoc(doc(d, "teamMeetings/mt1"), { title: "x" });
    await setDoc(doc(d, "teamReviews/2026-10-05"), { wins: "x" });
    await setDoc(doc(d, "teamDigests/2026-10-09"), { sent: 1 });
    await setDoc(doc(d, "socialConnections/alice_x"), { uid: "alice", accessToken: "enc" });
    await setDoc(doc(d, "socialStates/s1"), { uid: "alice" });
    await setDoc(doc(d, "socialPosts/n1_x"), { uid: "alice" });
    await setDoc(doc(d, "messageUploads/u1"), { uid: "alice", key: "messages/alice/u1-a.png", used: false });
    await setDoc(doc(d, "contentReports/r1"), { reporterUid: "alice", targetUid: "pub", kind: "moment", evidence: { text: "x" } });
    await setDoc(doc(d, "conversations/alice_pub"), { participants: ["alice", "pub"], unread: {} });
    await setDoc(doc(d, "conversations/alice_pub/messages/1"), { from: "alice", text: "hi", createdAt: "x" });
    await setDoc(doc(d, "conversations/boss_pub"), { participants: ["boss", "pub"], unread: {} });
    await setDoc(doc(d, "conversations/g_crew"), { kind: "group", scope: "public", title: "Crew", participants: ["alice", "pub", "boss"], adminUids: ["alice"], unread: {} });
    await setDoc(doc(d, "conversations/g_crew/messages/1"), { from: "alice", text: "hi all", createdAt: "x" });
    // A conversation #NotesApp's official account (@na-notesapp, stand-in id "na-notesapp") started; the team member who answered is
    // in officialReplies, server-only (lib/official-inbox-server.ts).
    await setDoc(doc(d, "conversations/alice_na-notesapp"), { participants: ["alice", "na-notesapp"], unread: { "na-notesapp": 1 } });
    await setDoc(doc(d, "conversations/alice_na-notesapp/messages/1"), { from: "na-notesapp", text: "You won!", createdAt: "x" });
    await setDoc(doc(d, "officialReplies/1"), { cid: "alice_na-notesapp", messageId: "1", sentByAdmin: "boss" });
  });
  // The official account's conversations: the member reads their own; nobody else, and nobody writes, not as the member, not as
  // "na-notesapp" (no one signs in as it; even a token claiming that uid can't write) and not staff. The answering admin stays hidden.
  await assertSucceeds(getDoc(doc(as("alice"), "conversations/alice_na-notesapp")));
  await assertSucceeds(getDoc(doc(as("alice"), "conversations/alice_na-notesapp/messages/1")));
  await assertSucceeds(getDocs(query(collection(as("alice"), "conversations"), where("participants", "array-contains", "alice"))));
  await assertFails(getDoc(doc(as("pub"), "conversations/alice_na-notesapp")));
  await assertFails(getDoc(doc(as("pub"), "conversations/alice_na-notesapp/messages/1")));
  await assertFails(getDoc(doc(as("boss", { admin: true }), "conversations/alice_na-notesapp/messages/1")));
  await assertFails(setDoc(doc(as("alice"), "conversations/alice_na-notesapp/messages/2"), { from: "alice", text: "forged", createdAt: "y" }));
  await assertFails(setDoc(doc(as("na-notesapp"), "conversations/alice_na-notesapp/messages/2"), { from: "na-notesapp", text: "forged", createdAt: "y" }));
  await assertFails(setDoc(doc(as("boss", { admin: true }), "conversations/alice_na-notesapp/messages/2"), { from: "na-notesapp", text: "forged", createdAt: "y" }));
  await assertFails(updateDoc(doc(as("alice"), "conversations/alice_na-notesapp"), { unread: {} }));
  await assertFails(setDoc(doc(as("pub"), "conversations/na-notesapp_pub"), { participants: ["na-notesapp", "pub"] }));
  for (const ctx of [as("alice"), as("boss", { admin: true }), as("na-notesapp"), anon()]) {
    await assertFails(getDoc(doc(ctx, "officialReplies/1")));
    await assertFails(setDoc(doc(ctx, "officialReplies/2"), { sentByAdmin: "x" }));
  }
  // Moments: not even the owner, and not signed out.
  for (const ctx of [as("pub"), as("alice"), anon()]) {
    await assertFails(getDoc(doc(ctx, "moments/m1")));
    await assertFails(getDoc(doc(ctx, "moments/m1/likes/alice")));
  }
  await assertFails(setDoc(doc(as("pub"), "moments/m2"), { ownerUid: "pub", expiresAt: "2099-01-01T00:00:00.000Z" }));
  await assertFails(deleteDoc(doc(as("pub"), "moments/m1")));
  await assertFails(setDoc(doc(as("pub"), "momentUsage/pub_2026-10-07"), { count: 0 }));
  await assertFails(getDoc(doc(as("alice"), "dmBlocks/pub_alice")));
  // Recordings and reports (which hold a copy of what was reported): server-only, not even for the reporter or the owner.
  for (const path of ["momentAudio/a1", "contentReports/r1", "serverConfig/limits", "messageUploads/u1"]) {
    for (const ctx of [as("pub"), as("alice"), as("boss", { admin: true }), anon()]) await assertFails(getDoc(doc(ctx, path)));
  }
  // The team hub is read and written by the admin API only: not even an admin from the browser.
  for (const path of ["teamItems/t1", "teamItems/t1/discussion/c1", "teamMilestones/m1", "teamMeetings/mt1", "teamReviews/2026-10-05", "teamDigests/2026-10-09"]) {
    for (const ctx of [as("alice"), as("boss", { admin: true }), anon()]) await assertFails(getDoc(doc(ctx, path)));
  }
  await assertFails(setDoc(doc(as("boss", { admin: true }), "teamItems/new"), { title: "x" }));
  // Connected social accounts hold encrypted tokens: not even the owner can read or change them from the browser.
  for (const path of ["socialConnections/alice_x", "socialStates/s1", "socialPosts/n1_x"]) {
    for (const ctx of [as("alice"), as("boss", { admin: true }), anon()]) await assertFails(getDoc(doc(ctx, path)));
  }
  await assertFails(setDoc(doc(as("alice"), "socialConnections/alice_x"), { uid: "alice", accessToken: "mine" }));
  await assertFails(deleteDoc(doc(as("alice"), "socialConnections/alice_x")));
  await assertFails(deleteDoc(doc(as("boss", { admin: true }), "teamItems/t1")));
  await assertFails(setDoc(doc(as("boss", { admin: true }), "teamItems/t1/discussion/new"), { byUid: "boss", text: "x" }));
  await assertFails(setDoc(doc(as("boss", { admin: true }), "teamMeetings/new"), { title: "x" }));
  await assertFails(setDoc(doc(as("alice"), "contentReports/new"), { reporterUid: "alice" }));
  await assertFails(setDoc(doc(as("pub"), "momentAudio/new"), { uid: "pub" }));
  await assertFails(setDoc(doc(as("boss", { admin: true }), "serverConfig/limits"), { overrides: {} })); // limits are saved through the admin API, never from the browser
  await assertFails(setDoc(doc(as("alice"), "messageUploads/new"), { uid: "alice" }));
  await assertFails(setDoc(doc(as("alice"), "dmBlocks/alice_pub"), { at: "x" }));
  // Conversations: both members read; a third member and signed-out visitors can't.
  await assertSucceeds(getDoc(doc(as("alice"), "conversations/alice_pub")));
  await assertSucceeds(getDoc(doc(as("pub"), "conversations/alice_pub")));
  await assertSucceeds(getDoc(doc(as("alice"), "conversations/alice_pub/messages/1")));
  await assertFails(getDoc(doc(as("boss"), "conversations/alice_pub")));
  await assertFails(getDoc(doc(as("boss"), "conversations/alice_pub/messages/1")));
  await assertFails(getDoc(doc(anon(), "conversations/alice_pub")));
  await assertFails(getDoc(doc(as("alice"), "conversations/boss_pub")));
  // Group chats: every member reads; someone outside (or signed out) can't; nobody writes from the browser, not even a group admin.
  for (const who of ["alice", "pub", "boss"]) {
    await assertSucceeds(getDoc(doc(as(who), "conversations/g_crew")));
    await assertSucceeds(getDoc(doc(as(who), "conversations/g_crew/messages/1")));
  }
  await assertFails(getDoc(doc(as("stranger"), "conversations/g_crew")));
  await assertFails(getDoc(doc(as("stranger"), "conversations/g_crew/messages/1")));
  await assertFails(getDoc(doc(anon(), "conversations/g_crew")));
  await assertFails(setDoc(doc(as("alice"), "conversations/g_crew/messages/2"), { from: "alice", text: "forged", createdAt: "x" }));
  await assertFails(updateDoc(doc(as("alice"), "conversations/g_crew"), { participants: ["alice", "stranger"] }));
  await assertFails(updateDoc(doc(as("alice"), "conversations/g_crew"), { adminUids: ["alice", "boss"] }));
  await assertFails(deleteDoc(doc(as("alice"), "conversations/g_crew")));
  // The live views list a member's own conversations and one conversation's messages: allowed only with the constraint that proves it.
  await assertSucceeds(getDocs(query(collection(as("alice"), "conversations"), where("participants", "array-contains", "alice"))));
  await assertFails(getDocs(query(collection(as("alice"), "conversations"), where("participants", "array-contains", "pub"))));
  await assertFails(getDocs(collection(as("alice"), "conversations")));
  await assertSucceeds(getDocs(query(collection(as("pub"), "conversations/alice_pub/messages"), orderBy("createdAt", "desc"), limit(100))));
  await assertFails(getDocs(query(collection(as("boss"), "conversations/alice_pub/messages"), orderBy("createdAt", "desc"), limit(100))));
  // Preferences, push subscriptions and the scrambled device and sign-up network records: server-only.
  for (const path of ["userPrefs/alice", "pushSubscriptions/p1", "fcmTokens/t1", "accountDevices/alice", "deviceAccounts/h1", "signupNetworks/alice"]) {
    await assertFails(getDoc(doc(as("alice"), path)));
    await assertFails(setDoc(doc(as("alice"), path), { uid: "alice", emailMessages: false }));
  }
  // Never written from a browser, not even by a member of the conversation.
  await assertFails(setDoc(doc(as("alice"), "conversations/alice_pub/messages/2"), { from: "alice", text: "forged", createdAt: "x" }));
  await assertFails(updateDoc(doc(as("alice"), "conversations/alice_pub"), { unread: {} }));
  await assertFails(deleteDoc(doc(as("alice"), "conversations/alice_pub/messages/1")));
  await assertFails(setDoc(doc(as("alice"), "conversations/alice_zed"), { participants: ["alice", "zed"] }));
});

// ---- Staff roles: a super admin (or an account with only the old `admin` claim) sees everything; an admin sees only their departments.
const staff = (...depts) => as("staff", { admin: true, adminRole: "admin", depts });
const superAdmin = () => as("boss", { admin: true, adminRole: "super" });
const legacyAdmin = () => as("boss2", { admin: true });

test("staff roles: each department reaches its own collections and not the others'", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "notes/draft1"), { slug: "d", title: "x", status: "draft", authorUid: "pub" });
    await setDoc(doc(d, "notes/pub1"), { slug: "p", title: "x", status: "published", authorUid: "pub" });
    await setDoc(doc(d, "notes/pub1/comments/c1"), { authorUid: "alice", text: "x", likeCount: 0 });
    await setDoc(doc(d, "leads/l1"), { name: "n", email: "e", category: "other", message: "m", status: "new", createdAt: "x" });
    await setDoc(doc(d, "suspensions/alice"), { reason: "x", appealStatus: "none" });
    await setDoc(doc(d, "merchOrders/m1"), { uid: "alice", status: "preordered" });
    await setDoc(doc(d, "storeOrders/o1"), { buyerUid: "alice", sellerUid: "pub", status: "paid" });
    await setDoc(doc(d, "adRevenue/r1"), { month: "2026-10" });
    await setDoc(doc(d, "adCampaigns/a1"), { uid: "alice", status: "live" });
    await setDoc(doc(d, "adCreatives/c1"), { title: "x" });
    await setDoc(doc(d, "orgMembers/o_p"), { orgUid: "o", memberUid: "pub" });
    await setDoc(doc(d, "badgeRequests/alice"), { status: "pending" });
    await setDoc(doc(d, "settings/site"), { email: "x" });
  });
  const reads = { // path → the departments allowed to read it (a super admin always can)
    "notes/draft1": ["content", "moderation"], "suspensions/alice": ["support", "moderation"],
    "storeOrders/o1": ["finance", "support"], "adRevenue/r1": ["finance"], "adCampaigns/a1": ["marketing", "growth", "finance"],
    "adCreatives/c1": ["marketing", "growth"], "orgMembers/o_p": ["support", "growth"], "badgeRequests/alice": ["support", "moderation"],
    "ledger/ref1": ["finance"], "payoutAccounts/pub": ["finance"], "bookings/ref1": ["support", "finance"], "gifts/g1": ["finance", "support"],
    "boosts/b1": ["marketing", "growth", "finance"], "tierSubscriptions/pub": ["finance", "support"],
  };
  const all = ["support", "moderation", "finance", "growth", "marketing", "content", "product"];
  for (const [path, allowed] of Object.entries(reads)) {
    for (const dept of all) {
      const run = allowed.includes(dept) ? assertSucceeds : assertFails;
      await run(getDoc(doc(staff(dept), path))).catch((e) => { throw new Error(`${dept} reading ${path} (allowed: ${allowed.includes(dept)}): ${e.message}`); });
    }
    await assertSucceeds(getDoc(doc(superAdmin(), path))).catch((e) => { throw new Error(`super reading ${path}: ${e.message}`); });
    await assertSucceeds(getDoc(doc(legacyAdmin(), path))).catch((e) => { throw new Error(`legacy reading ${path}: ${e.message}`); }); // accounts set up before roles existed stay super admins
    await assertFails(getDoc(doc(staff(), path))).catch((e) => { throw new Error(`no-department reading ${path}: ${e.message}`); }); // an admin with no department sees none of it
    await assertFails(getDoc(doc(as("nobody", { adminRole: "super" }), path))).catch((e) => { throw new Error(`role-only reading ${path}: ${e.message}`); }); // a role claim without `admin` is nothing
    await assertFails(getDoc(doc(as("odd", { admin: true, adminRole: "weird", depts: ["finance"] }), path.replace(/.*/, "suspensions/alice")))); // an unknown role is the safe reading (depts, not super)
  }
  // Writing: each department only where it belongs.
  await assertSucceeds(updateDoc(doc(staff("content"), "notes/pub1"), { title: "edited" }));
  await assertFails(updateDoc(doc(staff("finance"), "notes/pub1"), { title: "finance edit" }));
  await assertSucceeds(deleteDoc(doc(staff("moderation"), "notes/pub1/comments/c1")));
  await assertSucceeds(setDoc(doc(staff("content"), "notes/new1"), { slug: "n", title: "x", status: "draft", authorUid: "staff" }));
  await assertFails(setDoc(doc(staff("support"), "notes/new2"), { slug: "n", title: "x", status: "draft", authorUid: "staff" }));
  await assertSucceeds(setDoc(doc(staff("product"), "settings/site"), { email: "y" }));
  await assertFails(setDoc(doc(staff("support"), "settings/site"), { email: "y" }));
  await assertSucceeds(setDoc(doc(staff("growth"), "adCreatives/c2"), { title: "y" }));
  await assertSucceeds(setDoc(doc(staff("marketing"), "adCreatives/c4"), { title: "house ad" })); // Marketing runs house ads too
  await assertFails(setDoc(doc(staff("finance"), "adCreatives/c3"), { title: "y" }));
  // Members' contact details reach staff only through admin APIs, masked (lib/pii.ts): no department, not even a super admin,
  // reads leads, payments or merch orders from the browser.
  for (const path of ["leads/l1", "payments/ref1", "merchOrders/m1"]) {
    for (const who of [staff("support"), staff("growth"), staff("finance"), superAdmin(), legacyAdmin()]) await assertFails(getDoc(doc(who, path)));
  }
  await assertFails(updateDoc(doc(staff("support"), "leads/l1"), { status: "read" }));
  await assertFails(deleteDoc(doc(superAdmin(), "leads/l1")));
  await assertSucceeds(updateDoc(doc(staff("moderation"), "badgeRequests/alice"), { status: "approved" }));
  await assertFails(updateDoc(doc(staff("growth"), "badgeRequests/alice"), { status: "approved" }));
  // Members' profiles: customer care and trust & safety can suspend and reinstate, nothing else; finance and super admins can change tiers.
  await assertSucceeds(updateDoc(doc(staff("support"), "users/alice"), { suspended: true }));
  await assertSucceeds(updateDoc(doc(staff("moderation"), "users/alice"), { suspended: false }));
  await assertFails(updateDoc(doc(staff("support"), "users/alice"), { accountTier: "enterprise" }));
  await assertFails(updateDoc(doc(staff("moderation"), "users/alice"), { suspended: true, role: "staff" }));
  await assertFails(updateDoc(doc(staff("content"), "users/alice"), { suspended: true }));
  await assertSucceeds(updateDoc(doc(staff("finance"), "users/alice"), { accountTier: "pro" }));
  await assertSucceeds(updateDoc(doc(superAdmin(), "users/alice"), { accountTier: "business" }));
  await assertSucceeds(setDoc(doc(staff("support"), "suspensions/pub"), { reason: "x", appealStatus: "none" }));
  await assertFails(setDoc(doc(staff("finance"), "suspensions/pub2"), { reason: "x", appealStatus: "none" }));
  // The money ledger is server-only: not even a super admin or finance reads it from a browser (payroll lines must not leak).
  for (const who of [superAdmin(), staff("finance"), staff("product"), legacyAdmin()]) {
    await assertFails(getDoc(doc(who, "financeEntries/e1")));
    await assertFails(setDoc(doc(who, "financeEntries/e2"), { kind: "expense" }));
    await assertFails(getDoc(doc(who, "financeLog/l1")));
    // Nana AI's chats hold visitors' names and emails; the knowledge base and the daily counter are written by the server too.
    for (const c of ["nanaChats", "kbArticles", "nanaUsage", "nanaAccounts", "nanaSpend", "nanaBank", "creditTopups", "academies", "certificates", "aiConnections", "grants", "financeDues", "granolaConnections", "granolaStates", "integrationClients", "platformSettings", "pricingLog", "staffPassLog", "electionCoverageLog", "electionObservers", "electionObserversLog", "viewingCentres", "viewingGuests", "viewingTurns", "viewingCentresLog", "storeReviews", "recommendations", "referralReports", "referralReportRuns", "cycleProfiles", "cycleLogs", "cycleNotes", "cycleChats", "aiProviderKeys", "nanaJobsProfiles", "nanaJobsRuns", "nanaJobsSeen", "nanaJobsStatuses", "nanaJobsCv", "nanaJobsBoards", "nanaJobsMeta", "jobPool"]) {
      await assertFails(getDoc(doc(who, `${c}/x1`)));
      await assertFails(setDoc(doc(who, `${c}/x2`), { a: 1 }));
    }
    await assertFails(setDoc(doc(who, "financeLog/l2"), { at: "x" }));
  }
  // Nobody gives themselves staff access from the browser.
  await assertFails(setDoc(doc(as("alice"), "adminAccessLog/x"), { at: "x" }));
});

test("online visibility and list privacy: your own switches only, true or false", async () => {
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { showOnline: false, showLists: false }));
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { showOnline: true }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { showOnline: "no" }));
  await assertFails(updateDoc(doc(as("pub"), "users/alice"), { showOnline: false })); // not someone else's
});

test("presence: write only your own heartbeat, nobody reads it from the client", async () => {
  await assertSucceeds(setDoc(doc(as("alice"), "presence/alice"), { lastSeen: serverTimestamp() }));
  await assertFails(setDoc(doc(as("alice"), "presence/pub"), { lastSeen: serverTimestamp() })); // not as someone else
  await assertFails(setDoc(doc(as("alice"), "presence/alice"), { lastSeen: new Date("2020-01-01") })); // the clock is the server's
  await assertFails(setDoc(doc(as("alice"), "presence/alice"), { lastSeen: serverTimestamp(), extra: 1 }));
  await assertFails(getDoc(doc(as("alice"), "presence/alice")));
  await assertFails(getDoc(doc(anon(), "presence/alice")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "presence/alice"))); // switching online visibility off removes it
  await assertFails(deleteDoc(doc(as("pub"), "presence/alice")));
});

test("follows made in @na-notesapp's name can't be made or removed from a client", async () => {
  await assertFails(setDoc(doc(as("alice"), "follows/na-notesapp_pub"), { followerUid: "na-notesapp", username: "pub", followedAt: "x", mandatory: false }));
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "follows/na-notesapp_pub"), { followerUid: "na-notesapp", username: "pub", followedAt: "x", mandatory: false }));
  await assertFails(deleteDoc(doc(as("alice"), "follows/na-notesapp_pub")));
});

test("follow records: you can read your own, nobody can list someone else's or a journal's followers", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adb = ctx.firestore();
    await setDoc(doc(adb, "follows/alice_pub"), { followerUid: "alice", username: "pub", followedAt: "x", mandatory: false });
    await setDoc(doc(adb, "follows/pub_alice"), { followerUid: "pub", username: "alice", followedAt: "x", mandatory: false });
  });
  const a = as("alice");
  await assertSucceeds(getDoc(doc(a, "follows/alice_pub")));
  await assertSucceeds(getDocs(query(collection(a, "follows"), where("followerUid", "==", "alice"))));
  await assertFails(getDoc(doc(a, "follows/pub_alice")));
  await assertFails(getDocs(query(collection(a, "follows"), where("username", "==", "pub"))));
  await assertFails(getDocs(query(collection(a, "follows"), where("followerUid", "==", "pub"))));
  await assertFails(getDocs(query(collection(anon(), "follows"), where("followerUid", "==", "alice"))));
});

test("maintenance runs, their before-images and the admin view log are server-only, even for super admins", async () => {
  for (const path of ["maintenance/topics", "maintenanceRuns/r1", "maintenanceRuns/r1/changes/n1", "adminViewLog/v1"]) {
    await assertFails(getDoc(doc(superAdmin(), path)));
    await assertFails(setDoc(doc(superAdmin(), path), { a: 1 }));
    await assertFails(getDoc(doc(anon(), path)));
  }
});

test("payroll, staff library and message hub collections are server-only", async () => {
  for (const path of ["payrollStaff/x", "payrollRuns/2026-10", "payrollSecrets/x", "staffDocs/x", "hubMessages/x", "convMutes/a_b", "opsDaily/2026-10-24", "backupLog/x"]) {
    await assertFails(getDoc(doc(as("alice", { admin: true }), path)));
    await assertFails(setDoc(doc(as("alice", { admin: true }), path), { a: 1 }));
    await assertFails(getDoc(doc(anon(), path)));
  }
});

test("a child profile can't make itself public: no profile edits, username or follows", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "users/kid_abc"), { uid: "kid_abc", displayName: "Ada-Star", kid: true, teen: true });
  });
  const kid = env.authenticatedContext("kid_abc", { kid: true }).firestore();
  await assertFails(updateDoc(doc(kid, "users/kid_abc"), { bio: "hi" }));
  await assertFails(setDoc(doc(kid, "usernames/adastar"), { uid: "kid_abc" }));
  await assertFails(setDoc(doc(kid, "follows/kid_abc_pub"), { followerUid: "kid_abc", username: "pub", followedAt: "x" }));
  // Nor publish, sell or comment from the browser (security audit NA-SEC-12).
  await assertFails(setDoc(doc(kid, "notes/kidnote"), { authorUid: "kid_abc", title: "Hi", content: "x", status: "draft" }));
  await assertFails(setDoc(doc(kid, "storeItems/kiditem"), { ownerUid: "kid_abc", title: "Hi", price: "₦100", link: "https://x.ng", image: "/x.png", cta: "Buy", sellable: true, priceKobo: 10000, deliveryKobo: 0, stock: 1 }));
  await assertFails(setDoc(doc(kid, "notes/n1/comments/kc"), { authorUid: "kid_abc", content: "hi" }));
  for (const path of ["kidProfiles/abc", "kidPlay/kid_abc_2026-10-23", "kidReports/x"]) await assertFails(getDoc(doc(kid, path)));
});

test("team time collections are server-only, even for super admins", async () => {
  for (const path of ["timeTimers/alice", "timeEntries/x", "timeSheets/alice_2026-10-12", "timeLeave/x", "timeProjects/x", "timeLeads/alice", "timeNudges/2026-10-12", "invoices/x", "invoiceCounters/2026", "invoicePays/x", "invoiceSettings/main"]) {
    await assertFails(getDoc(doc(as("alice", { admin: true }), path)));
    await assertFails(setDoc(doc(as("alice", { admin: true }), path), { a: 1 }));
    await assertFails(getDoc(doc(anon(), path)));
  }
});

test("calls: only the two people read it; caller writes the offer, callee answers; nobody else", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "calls/c1"), { callerUid: "alice", calleeUid: "pub", kind: "audio", status: "ringing", cid: "alice_pub", createdAt: "x" });
  });
  const a = as("alice"), p = as("pub"), x = as("stranger");
  await assertSucceeds(getDoc(doc(a, "calls/c1")));
  await assertSucceeds(getDocs(query(collection(p, "calls"), where("calleeUid", "==", "pub"), where("status", "==", "ringing"))));
  await assertFails(getDoc(doc(x, "calls/c1")));
  await assertFails(setDoc(doc(a, "calls/c2"), { callerUid: "alice", calleeUid: "pub", status: "ringing" })); // only the server starts calls
  await assertSucceeds(updateDoc(doc(a, "calls/c1"), { offer: { type: "offer", sdp: "v=0" } }));
  await assertFails(updateDoc(doc(a, "calls/c1"), { status: "ended" })); // ending goes through the server
  await assertFails(updateDoc(doc(p, "calls/c1"), { offer: { type: "offer", sdp: "x" } }));
  await assertFails(updateDoc(doc(x, "calls/c1"), { answer: { type: "answer", sdp: "x" }, status: "accepted", acceptedAt: "t" }));
  await assertSucceeds(addDoc(collection(a, "calls/c1/callerCandidates"), { candidate: "c" }));
  await assertFails(addDoc(collection(p, "calls/c1/callerCandidates"), { candidate: "c" }));
  await assertSucceeds(updateDoc(doc(p, "calls/c1"), { answer: { type: "answer", sdp: "v=0" }, status: "accepted", acceptedAt: "2026-10-13T10:00:00Z" }));
  await assertSucceeds(addDoc(collection(p, "calls/c1/calleeCandidates"), { candidate: "c" }));
  await assertFails(getDocs(collection(x, "calls/c1/calleeCandidates")));
  // A mid-call ICE restart (lib/ice-recovery.ts): the caller sends the new offer, the person called answers it; nobody else.
  const restart = { n: 1, by: "alice", offer: { type: "offer", sdp: "v=0 restart" } };
  await assertFails(updateDoc(doc(p, "calls/c1"), { restart: { ...restart, by: "pub" } })); // only the caller restarts
  await assertFails(updateDoc(doc(x, "calls/c1"), { restart: { ...restart, by: "stranger" } }));
  await assertFails(updateDoc(doc(a, "calls/c1"), { restart: { ...restart, by: "pub" } })); // only as yourself
  await assertFails(updateDoc(doc(a, "calls/c1"), { restart, status: "ended" })); // nothing else with it
  await assertSucceeds(updateDoc(doc(a, "calls/c1"), { restart }));
  await assertFails(updateDoc(doc(a, "calls/c1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "x" } } })); // the caller doesn't answer
  await assertFails(updateDoc(doc(x, "calls/c1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "x" } } }));
  await assertSucceeds(updateDoc(doc(p, "calls/c1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "v=0 restart" } } }));
  await assertSucceeds(addDoc(collection(a, "calls/c1/callerCandidates"), { candidate: "after the restart" }));
  // A dropping call moved onto our relay: the move, the public keys and each Cloudflare session are the server's alone.
  await assertFails(updateDoc(doc(a, "calls/c1"), { mode: "relay" }));
  await assertFails(updateDoc(doc(a, "calls/c1"), { "e2ee.alice": { pub: "x", at: "t" } }));
  await assertFails(updateDoc(doc(p, "calls/c1"), { "relayed.pub": "t" }));
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "calls/c1/relay/alice"), { sessionId: "s1", at: "t" }));
  await assertFails(getDoc(doc(a, "calls/c1/relay/alice"))); // not even their own
  await assertFails(getDoc(doc(p, "calls/c1/relay/alice")));
  await assertFails(setDoc(doc(p, "calls/c1/relay/pub"), { sessionId: "mine", at: "t" }));
  await env.withSecurityRulesDisabled(async (ctx) => updateDoc(doc(ctx.firestore(), "calls/c1"), { status: "ended" }));
  await assertFails(addDoc(collection(a, "calls/c1/callerCandidates"), { candidate: "late" })); // nothing after it ends
  await assertFails(updateDoc(doc(a, "calls/c1"), { restart: { ...restart, n: 2 } })); // no restarts after it ends either
});

test("group calls: members read the call; a connection is written by the newcomer and answered by the other; nobody else", async () => {
  const seen = { name: "x", avatar: "", at: "2026-10-19T10:00:00Z", seen: "2026-10-19T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "groupCalls/g1"), { cid: "g_1", kind: "audio", title: "Choir", startedBy: "alice", memberUids: ["alice", "pub", "bob"], joined: { alice: seen, pub: seen }, status: "live", createdAt: "2026-10-19T10:00:00Z" });
  });
  const a = as("alice"), p = as("pub"), b = as("bob"), x = as("stranger");
  await assertSucceeds(getDoc(doc(b, "groupCalls/g1"))); // a member not yet in it (to see Join)
  await assertSucceeds(getDocs(query(collection(b, "groupCalls"), where("memberUids", "array-contains", "bob"), where("status", "==", "live"))));
  await assertFails(getDoc(doc(x, "groupCalls/g1")));
  await assertFails(updateDoc(doc(a, "groupCalls/g1"), { status: "ended" })); // the server starts, joins and ends calls
  const offer = { type: "offer", sdp: "v=0" };
  await assertSucceeds(setDoc(doc(p, "groupCalls/g1/links/l1"), { from: "pub", to: "alice", at: "t", offer }));
  await assertFails(setDoc(doc(b, "groupCalls/g1/links/l2"), { from: "bob", to: "alice", at: "t", offer })); // bob hasn't joined
  await assertFails(setDoc(doc(p, "groupCalls/g1/links/l3"), { from: "alice", to: "pub", at: "t", offer })); // only as yourself
  await assertFails(setDoc(doc(p, "groupCalls/g1/links/l4"), { from: "pub", to: "bob", at: "t", offer })); // only to someone in the call
  await assertFails(setDoc(doc(p, "groupCalls/g1/links/l5"), { from: "pub", to: "alice", at: "t", offer, answer: offer }));
  await assertSucceeds(getDoc(doc(a, "groupCalls/g1/links/l1")));
  await assertFails(getDoc(doc(b, "groupCalls/g1/links/l1"))); // a member, but not on this connection
  await assertFails(updateDoc(doc(p, "groupCalls/g1/links/l1"), { answer: { type: "answer", sdp: "x" } })); // the offerer can't answer
  await assertSucceeds(updateDoc(doc(a, "groupCalls/g1/links/l1"), { answer: { type: "answer", sdp: "v=0" } }));
  await assertSucceeds(addDoc(collection(p, "groupCalls/g1/links/l1/fromCandidates"), { candidate: "c" }));
  await assertFails(addDoc(collection(a, "groupCalls/g1/links/l1/fromCandidates"), { candidate: "c" }));
  await assertSucceeds(addDoc(collection(a, "groupCalls/g1/links/l1/toCandidates"), { candidate: "c" }));
  await assertSucceeds(getDocs(collection(p, "groupCalls/g1/links/l1/toCandidates")));
  await assertFails(getDocs(collection(b, "groupCalls/g1/links/l1/toCandidates")));
  // A mid-call ICE restart (lib/ice-recovery.ts): of the pair, the smaller uid ("alice", here the one answered) sends the new offer, the
  // other answers it; nobody else.
  const restart = { n: 1, by: "alice", offer: { type: "offer", sdp: "v=0 restart" } };
  await assertFails(updateDoc(doc(p, "groupCalls/g1/links/l1"), { restart: { ...restart, by: "pub" } })); // the larger uid doesn't restart
  await assertFails(updateDoc(doc(b, "groupCalls/g1/links/l1"), { restart: { ...restart, by: "bob" } }));
  await assertFails(updateDoc(doc(a, "groupCalls/g1/links/l1"), { restart: { ...restart, by: "pub" } })); // only as yourself
  await assertFails(updateDoc(doc(p, "groupCalls/g1/links/l1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "x" } } })); // nothing to answer yet
  await assertSucceeds(updateDoc(doc(a, "groupCalls/g1/links/l1"), { restart }));
  await assertFails(updateDoc(doc(a, "groupCalls/g1/links/l1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "x" } } })); // not your own
  await assertFails(updateDoc(doc(b, "groupCalls/g1/links/l1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "x" } } }));
  await assertSucceeds(updateDoc(doc(p, "groupCalls/g1/links/l1"), { restartAnswer: { n: 1, answer: { type: "answer", sdp: "v=0 restart" } } }));
  // Calls on the relay: each person's Cloudflare session is server-only, their own included.
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "groupCalls/g1/relay/alice"), { sessionId: "s1", at: "t" }));
  await assertFails(getDoc(doc(a, "groupCalls/g1/relay/alice")));
  await assertFails(getDoc(doc(p, "groupCalls/g1/relay/alice")));
  await assertFails(setDoc(doc(p, "groupCalls/g1/relay/pub"), { sessionId: "mine", at: "t" }));
  await assertFails(updateDoc(doc(a, "groupCalls/g1"), { mode: "relay" })); // the server moves a call onto the relay
  // End-to-end encryption on the relay: each person reads only the key wrapped for them; nobody writes keys or public keys.
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "groupCalls/g1/keys/pub"), { epoch: 1, by: "alice", wrapped: "w", iv: "i", at: "t" }));
  await assertSucceeds(getDoc(doc(p, "groupCalls/g1/keys/pub")));
  await assertSucceeds(getDoc(doc(a, "groupCalls/g1/keys/alice"))); // their own, not written yet
  await assertFails(getDoc(doc(a, "groupCalls/g1/keys/pub"))); // someone else's
  await assertFails(getDoc(doc(x, "groupCalls/g1/keys/stranger"))); // not in the group
  await assertFails(setDoc(doc(a, "groupCalls/g1/keys/pub"), { epoch: 2, by: "alice", wrapped: "w", iv: "i", at: "t" }));
  await assertFails(setDoc(doc(p, "groupCalls/g1/keys/pub"), { epoch: 2, by: "pub", wrapped: "w", iv: "i", at: "t" }));
  await assertFails(updateDoc(doc(a, "groupCalls/g1"), { "e2ee.alice": { pub: "x", at: "t" } }));
  await env.withSecurityRulesDisabled(async (ctx) => updateDoc(doc(ctx.firestore(), "groupCalls/g1"), { status: "ended" }));
  await assertFails(addDoc(collection(p, "groupCalls/g1/links/l1/fromCandidates"), { candidate: "late" })); // nothing after it ends
  await assertFails(updateDoc(doc(a, "groupCalls/g1/links/l1"), { restart: { ...restart, n: 2 } })); // no restarts after it ends either
});

test("audio rooms: people in the room read it; a connection is written by its two people only, with a stage or listen kind", async () => {
  const seen = { name: "x", avatar: "", at: "2026-10-22T10:00:00Z", seen: "2026-10-22T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "communityRooms/r1"), { cid: "grace", communityName: "Grace", title: "Q&A", hostUid: "host", hostName: "H", speakers: [], hands: {}, joined: { host: seen, lis: seen }, status: "live", mode: "p2p", createdAt: seen.at });
  });
  const h = as("host"), l = as("lis"), x = as("stranger");
  await assertSucceeds(getDoc(doc(l, "communityRooms/r1")));
  await assertFails(getDoc(doc(x, "communityRooms/r1")));
  await assertFails(updateDoc(doc(h, "communityRooms/r1"), { speakers: ["lis"] })); // the server decides who speaks
  const offer = { type: "offer", sdp: "v=0" };
  await assertSucceeds(setDoc(doc(h, "communityRooms/r1/links/k1"), { from: "host", to: "lis", at: "t", kind: "listen", offer }));
  await assertFails(setDoc(doc(h, "communityRooms/r1/links/k2"), { from: "host", to: "lis", at: "t", kind: "video", offer }));
  await assertFails(setDoc(doc(h, "communityRooms/r1/links/k3"), { from: "host", to: "stranger", at: "t", kind: "listen", offer }));
  await assertFails(setDoc(doc(x, "communityRooms/r1/links/k4"), { from: "stranger", to: "host", at: "t", kind: "stage", offer }));
  await assertFails(getDoc(doc(x, "communityRooms/r1/links/k1")));
  await assertFails(updateDoc(doc(h, "communityRooms/r1/links/k1"), { answer: offer })); // the offerer can't answer
  await assertSucceeds(updateDoc(doc(l, "communityRooms/r1/links/k1"), { answer: { type: "answer", sdp: "v=0" } }));
  await assertSucceeds(addDoc(collection(h, "communityRooms/r1/links/k1/fromCandidates"), { candidate: "c" }));
  await assertFails(addDoc(collection(l, "communityRooms/r1/links/k1/fromCandidates"), { candidate: "c" }));
  await assertSucceeds(addDoc(collection(l, "communityRooms/r1/links/k1/toCandidates"), { candidate: "c" }));
  // The room's chat: everyone in it reads and writes, as themselves (their own name and picture from the room), nobody edits or deletes.
  const msg = (from, extra = {}) => ({ from, name: "x", avatar: "", text: "Amen", at: "2026-10-22T10:01:00Z", ...extra });
  await assertSucceeds(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis")));
  await assertSucceeds(getDocs(collection(h, "communityRooms/r1/chat")));
  await assertFails(getDocs(collection(x, "communityRooms/r1/chat")));
  await assertFails(addDoc(collection(x, "communityRooms/r1/chat"), msg("stranger")));
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("host"))); // not as someone else
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis", { name: "Pastor" }))); // not under another name
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis", { text: "" })));
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis", { text: "a".repeat(501) })));
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis", { pinned: true })));
  await assertFails(setDoc(doc(l, "communityRooms/r1/chat/m1"), msg("lis")).then(() => updateDoc(doc(l, "communityRooms/r1/chat/m1"), { text: "edited" })));
  await env.withSecurityRulesDisabled(async (ctx) => updateDoc(doc(ctx.firestore(), "communityRooms/r1"), { status: "ended" }));
  await assertFails(addDoc(collection(h, "communityRooms/r1/links/k1/fromCandidates"), { candidate: "late" }));
  await assertFails(addDoc(collection(l, "communityRooms/r1/chat"), msg("lis"))); // the room is over
});

test("audio rooms on the relay: Cloudflare sessions, the room settings and the relay's health are server-only", async () => {
  const seen = { name: "x", avatar: "", at: "2026-10-22T10:00:00Z", seen: "2026-10-22T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "communityRooms/r2"), { cid: "grace", communityName: "Grace", title: "Town hall", hostUid: "host", hostName: "H", speakers: ["spk"], hands: {}, joined: { host: seen, spk: seen, lis: seen }, status: "live", mode: "relay", createdAt: seen.at, published: { host: seen.at } });
    await setDoc(doc(f, "communityRooms/r2/relay/host"), { sessionId: "cf-session-host", at: seen.at, push: { trackName: "host-mic", mid: "0" } });
    await setDoc(doc(f, "serverConfig/rooms"), { overrides: { relayListeners: 300 } });
    await setDoc(doc(f, "serverConfig/roomsRelay"), { ok: false, why: "x", at: seen.at });
  });
  const h = as("host"), s = as("spk"), l = as("lis"), x = as("stranger"), boss = as("boss", { admin: true });
  await assertSucceeds(getDoc(doc(l, "communityRooms/r2"))); // who is sending is in the room (published), never their session
  for (const db of [h, s, l, x, boss]) {
    await assertFails(getDoc(doc(db, "communityRooms/r2/relay/host"))); // not even the host reads their own session
    await assertFails(getDocs(collection(db, "communityRooms/r2/relay")));
  }
  await assertFails(setDoc(doc(s, "communityRooms/r2/relay/spk"), { sessionId: "mine", at: "t", push: { trackName: "spk-mic", mid: "0" } })); // nobody claims a track
  await assertFails(updateDoc(doc(h, "communityRooms/r2/relay/host"), { push: null }));
  await assertFails(deleteDoc(doc(h, "communityRooms/r2/relay/host")));
  await assertFails(updateDoc(doc(s, "communityRooms/r2"), { [`published.spk`]: "t" })); // only the server marks someone as sending
  await assertFails(updateDoc(doc(h, "communityRooms/r2"), { mode: "p2p" }));
  // emailDaily: today's Resend count; emailMonthly: this month's Cloudflare count; emailHeld: single emails kept for a later day (lib/email.ts)
  for (const path of ["serverConfig/rooms", "serverConfig/roomsRelay", "serverConfig/staffPass", "serverConfig/emailDaily", "serverConfig/emailMonthly", "emailHeld/h1"]) {
    await assertFails(getDoc(doc(boss, path)));
    await assertFails(setDoc(doc(boss, path), { overrides: {} }));
  }
});

test("audio rooms, Live mode: the video minutes and prompts are server-only, and only the server says whose camera is up or sets the poster", async () => {
  const seen = { name: "x", avatar: "", at: "2026-11-02T10:00:00Z", seen: "2026-11-02T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "communityRooms/r4"), { cid: "grace", communityName: "Grace", title: "Live", hostUid: "host", hostName: "H", speakers: ["spk"], hands: {}, joined: { host: seen, spk: seen }, status: "live", mode: "relay", createdAt: seen.at, videoOn: { host: seen.at }, stageVideo: false, poster: "/images/challenge/challenge-banner.webp" });
    await setDoc(doc(f, "communityRooms/r4/people/lis"), seen);
    await setDoc(doc(f, "communityRooms/r4/live/state"), { usedMs: 60000, open: { host: seen.at }, samples: [{ at: seen.at, n: 10 }], prompted: {} });
    await setDoc(doc(f, "communityRooms/r4/relay/host"), { sessionId: "cf", at: seen.at, push: { trackName: "host-mic", mid: "0" }, video: { trackName: "host-cam", mid: "1" } });
  });
  const h = as("host"), s = as("spk"), l = as("lis"), x = as("stranger"), boss = as("boss", { admin: true });
  await assertSucceeds(getDoc(doc(l, "communityRooms/r4"))); // a listener sees whose camera is up and the poster
  for (const db of [h, s, l, x, boss]) {
    await assertFails(getDoc(doc(db, "communityRooms/r4/live/state"))); // the minutes go to the host through the server
    await assertFails(getDocs(collection(db, "communityRooms/r4/live")));
    await assertFails(getDoc(doc(db, "communityRooms/r4/relay/host"))); // nor the camera's track
  }
  await assertFails(setDoc(doc(h, "communityRooms/r4/live/state"), { usedMs: 0, open: {}, samples: [] })); // nobody resets the clock
  await assertFails(updateDoc(doc(h, "communityRooms/r4/live/state"), { usedMs: 0 }));
  await assertFails(deleteDoc(doc(h, "communityRooms/r4/live/state")));
  await assertFails(updateDoc(doc(s, "communityRooms/r4"), { "videoOn.spk": "t" })); // a speaker can't mark their camera up
  await assertFails(updateDoc(doc(s, "communityRooms/r4"), { stageVideo: true })); // nor allow themselves video
  await assertFails(updateDoc(doc(h, "communityRooms/r4"), { poster: "https://elsewhere.test/x.png" })); // the poster is set through the server
  await assertFails(updateDoc(doc(h, "communityRooms/r4"), { videoOn: {} }));
});

test("audio rooms on the live-rooms worker: edge state (bans, hands, the exact count) and listening time are server-only; edgeIn is the server's", async () => {
  const seen = { name: "x", avatar: "", at: "2026-11-02T10:00:00Z", seen: "2026-11-02T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "communityRooms/r5"), { cid: "grace", communityName: "Grace", title: "Edge", hostUid: "host", hostName: "H", speakers: [], hands: {}, joined: { host: seen }, status: "live", mode: "relay", createdAt: seen.at, edge: true, edgeAt: seen.at });
    await setDoc(doc(f, "communityRooms/r5/people/lis"), { ...seen, edgeIn: true });
    await setDoc(doc(f, "communityRooms/r5/edge/state"), { banned: { bad: seen.at }, count: 9, countAt: seen.at, hands: { lis: { name: "x", avatar: "", at: seen.at } } });
    await setDoc(doc(f, "communityRooms/r5/listenTime/lis"), { ms: 60000, sessions: 1, open: true, openAt: 1, first: 1, last: 0, role: "listener" });
  });
  const h = as("host"), l = as("lis"), x = as("stranger"), boss = as("boss", { admin: true });
  await assertSucceeds(getDoc(doc(l, "communityRooms/r5"))); // the listener still reads the room (people/ exists, no heartbeat needed)
  await assertSucceeds(getDoc(doc(l, "communityRooms/r5/people/lis")));
  for (const db of [h, l, x, boss]) {
    await assertFails(getDoc(doc(db, "communityRooms/r5/edge/state")));
    await assertFails(getDoc(doc(db, "communityRooms/r5/listenTime/lis")));
    await assertFails(getDocs(collection(db, "communityRooms/r5/listenTime")));
  }
  await assertFails(setDoc(doc(l, "communityRooms/r5/listenTime/lis"), { ms: 99999999 })); // nobody adds to their own time
  await assertFails(updateDoc(doc(l, "communityRooms/r5/people/lis"), { edgeIn: true }));
  await assertFails(updateDoc(doc(h, "communityRooms/r5/edge/state"), { banned: {} })); // nor lifts a ban
  await assertFails(updateDoc(doc(h, "communityRooms/r5"), { edgeAt: "t", listening: 0 }));
});

test("audio rooms on the relay: listeners live in people/ (server-written, each reads their own), and the chat goes through the server", async () => {
  const seen = { name: "x", avatar: "", at: "2026-10-22T10:00:00Z", seen: "2026-10-22T10:00:00Z" };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    // The stage is on the room doc; the listener "lis" is only in people/.
    await setDoc(doc(f, "communityRooms/r3"), { cid: "grace", communityName: "Grace", title: "Big talk", hostUid: "host", hostName: "H", speakers: [], hands: {}, joined: { host: seen }, status: "live", mode: "relay", createdAt: seen.at, listening: 1, countedAt: seen.at, chatSlow: 0 });
    await setDoc(doc(f, "communityRooms/r3/people/lis"), { ...seen, name: "Lis" });
  });
  const h = as("host"), l = as("lis"), x = as("stranger");
  await assertSucceeds(getDoc(doc(l, "communityRooms/r3"))); // a listener reads the stage and the count
  await assertSucceeds(getDoc(doc(h, "communityRooms/r3")));
  await assertFails(getDoc(doc(x, "communityRooms/r3")));
  await assertSucceeds(getDoc(doc(l, "communityRooms/r3/people/lis"))); // their own presence
  await assertFails(getDoc(doc(h, "communityRooms/r3/people/lis"))); // nobody else's (the host pages through the server)
  await assertFails(getDocs(collection(l, "communityRooms/r3/people")));
  await assertFails(setDoc(doc(x, "communityRooms/r3/people/stranger"), seen)); // nobody lets themselves in
  await assertFails(updateDoc(doc(l, "communityRooms/r3/people/lis"), { seen: "2030-01-01T00:00:00Z" })); // heartbeats go through the server
  await assertFails(updateDoc(doc(l, "communityRooms/r3/people/lis"), { chatAt: "" })); // nor does anyone reset their slow mode
  await assertFails(deleteDoc(doc(l, "communityRooms/r3/people/lis")));
  // chat: everyone here reads; nobody writes from the browser (the server holds slow mode)
  await assertSucceeds(getDocs(collection(l, "communityRooms/r3/chat")));
  await assertFails(getDocs(collection(x, "communityRooms/r3/chat")));
  await assertFails(addDoc(collection(l, "communityRooms/r3/chat"), { from: "lis", name: "Lis", avatar: "", text: "Amen", at: "t" }));
  await assertFails(addDoc(collection(h, "communityRooms/r3/chat"), { from: "host", name: "x", avatar: "", text: "Hi", at: "t" }));
  await assertFails(updateDoc(doc(l, "communityRooms/r3"), { listening: 0 })); // the count is the server's
});

test("wallet: a member reads only their own balance and statement; nobody writes from a browser", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "wallets/alice"), { creditKobo: 100000, bonusLots: [] });
    await setDoc(doc(f, "walletTx/t1"), { uid: "alice", type: "topup", creditKobo: 100000, bonusKobo: 0, label: "Top-up", at: "2026-10-14T00:00:00Z" });
  });
  const a = as("alice"), x = as("stranger");
  await assertSucceeds(getDoc(doc(a, "wallets/alice")));
  await assertFails(getDoc(doc(x, "wallets/alice")));
  await assertFails(setDoc(doc(a, "wallets/alice"), { creditKobo: 99999999, bonusLots: [] }));
  await assertFails(updateDoc(doc(a, "wallets/alice"), { creditKobo: 99999999 }));
  await assertSucceeds(getDocs(query(collection(a, "walletTx"), where("uid", "==", "alice"))));
  await assertFails(getDocs(query(collection(x, "walletTx"), where("uid", "==", "alice"))));
  await assertFails(setDoc(doc(a, "walletTx/t2"), { uid: "alice", type: "topup", creditKobo: 5, bonusKobo: 0, label: "x", at: "x" }));
  await assertFails(getDoc(doc(a, "groupCreates/alice")));
});

test("Notes Life: the player, statement and bonus cap are server-only; saves and restore points are the player's own", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "lifePlayers/alice"), { naira: 100000 });
    await setDoc(doc(db, "lifeTx/t1"), { uid: "alice", n: 1 });
    await setDoc(doc(db, "lifeBonus/2026-10"), { kobo: 50000 });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "lifePlayers/alice")));
  await assertFails(getDoc(doc(as("pub"), "lifePlayers/alice")));
  await assertFails(setDoc(doc(as("alice"), "lifePlayers/alice"), { naira: 9e12 }));
  await assertSucceeds(getDocs(query(collection(as("alice"), "lifeTx"), where("uid", "==", "alice"))));
  await assertFails(getDocs(query(collection(as("pub"), "lifeTx"), where("uid", "==", "alice"))));
  await assertFails(getDoc(doc(as("alice"), "lifeBonus/2026-10")));
  await assertFails(setDoc(doc(as("alice"), "lifeBonus/2026-10"), { kobo: 0 }));
  const save = { state: "{}", v: 1, savedAt: Date.now() };
  await assertSucceeds(setDoc(doc(as("alice"), "lifeSaves/alice"), save));
  await assertFails(setDoc(doc(as("alice"), "lifeSaves/alice"), { ...save, naira: 1 }));
  await assertFails(setDoc(doc(as("pub"), "lifeSaves/alice"), save));
  await assertFails(getDoc(doc(as("pub"), "lifeSaves/alice")));
  await assertSucceeds(setDoc(doc(as("alice"), "lifeSavePoints/alice_h7"), { uid: "alice", ...save, slot: "h7" }));
  await assertFails(setDoc(doc(as("alice"), "lifeSavePoints/pub_h7"), { uid: "alice", ...save, slot: "h7" }));
  await assertFails(setDoc(doc(as("alice"), "lifeSavePoints/alice_x1"), { uid: "alice", ...save, slot: "x1" }));
  await assertSucceeds(getDocs(query(collection(as("alice"), "lifeSavePoints"), where("uid", "==", "alice"))));
  await assertFails(deleteDoc(doc(as("alice"), "lifeSavePoints/alice_h7")));
});

test("Notes Life presence: you write only your own place, outfit and time; signed-in players can read it", async () => {
  const pres = { place: "chef", outfit: "#f59e0b", at: Date.now() };
  await assertSucceeds(setDoc(doc(as("alice"), "lifePresence/alice"), pres));
  await assertFails(setDoc(doc(as("alice"), "lifePresence/pub"), pres));
  await assertFails(setDoc(doc(as("alice"), "lifePresence/alice"), { ...pres, username: "pub" }));
  await assertFails(setDoc(doc(as("alice"), "lifePresence/alice"), { ...pres, place: "moon" }));
  await assertSucceeds(getDoc(doc(as("pub"), "lifePresence/alice")));
  await assertFails(getDoc(doc(anon(), "lifePresence/alice")));
  await assertFails(deleteDoc(doc(as("pub"), "lifePresence/alice")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "lifePresence/alice")));
});

test("Notes Life presence: teen mode keeps a player out of it both ways", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/teen1"), { uid: "teen1", username: "teen1", displayName: "Teen", teen: true });
    await setDoc(doc(db, "lifePresence/alice"), { place: "chef", outfit: "#f59e0b", at: Date.now() });
    await setDoc(doc(db, "lifePresence/teen1"), { place: "chef", outfit: "#f59e0b", at: Date.now() });
  });
  const pres = { place: "chef", outfit: "#f59e0b", at: Date.now() };
  await assertFails(setDoc(doc(as("teen1"), "lifePresence/teen1"), pres));
  await assertFails(getDoc(doc(as("teen1"), "lifePresence/alice")));
  await assertFails(getDocs(query(collection(as("teen1"), "lifePresence"), where("place", "==", "chef"))));
  await assertSucceeds(deleteDoc(doc(as("teen1"), "lifePresence/teen1")));
  await assertSucceeds(getDoc(doc(as("pub"), "lifePresence/alice")));
});

test("Messages: typing is written only by yourself in your own conversations; chat pins are yours to read and only the server writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "conversations/alice_pub"), { participants: ["alice", "pub"] });
    await setDoc(doc(db, "chatPins/alice"), { uid: "alice", list: ["alice_pub"] });
  });
  await assertSucceeds(setDoc(doc(as("alice"), "conversations/alice_pub/typing/alice"), { at: Date.now() }));
  await assertFails(setDoc(doc(as("alice"), "conversations/alice_pub/typing/pub"), { at: Date.now() }));
  await assertFails(setDoc(doc(as("alice"), "conversations/alice_pub/typing/alice"), { at: Date.now(), text: "secret" }));
  await assertFails(setDoc(doc(as("bob"), "conversations/alice_pub/typing/bob"), { at: Date.now() }));
  await assertSucceeds(getDocs(collection(as("pub"), "conversations/alice_pub/typing")));
  await assertFails(getDocs(collection(as("bob"), "conversations/alice_pub/typing")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "conversations/alice_pub/typing/alice")));
  await assertSucceeds(getDoc(doc(as("alice"), "chatPins/alice")));
  await assertFails(getDoc(doc(as("pub"), "chatPins/alice")));
  await assertFails(setDoc(doc(as("alice"), "chatPins/alice"), { list: [] }));
});

test("notifications and comments: only the server creates them; members read and mark their own bells, delete their own comments", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "notes/pub1"), { slug: "p", title: "x", status: "published", authorUid: "pub" });
    await setDoc(doc(db, "notes/pub1/comments/c1"), { authorUid: "alice", content: "x", likeCount: 0 });
    await setDoc(doc(db, "notifications/n1"), { recipientUid: "alice", type: "like", message: "m", read: false, createdAt: "x" });
  });
  // nobody, not even the person it would be for, can create a bell or a comment from a browser
  const fake = { recipientUid: "pub", type: "like", message: "Fake", read: false, createdAt: "x" };
  await assertFails(setDoc(doc(as("alice"), "notifications/fake1"), fake));
  await assertFails(setDoc(doc(as("pub"), "notifications/fake2"), fake));
  await assertFails(setDoc(doc(as("alice"), "notes/pub1/comments/c2"), { authorUid: "alice", authorDisplayName: "Emmanuel Adams", content: "x", likeCount: 0 }));
  // reading and marking your own bell still work; someone else's don't
  await assertSucceeds(getDoc(doc(as("alice"), "notifications/n1")));
  await assertFails(getDoc(doc(as("bob"), "notifications/n1")));
  await assertSucceeds(updateDoc(doc(as("alice"), "notifications/n1"), { read: true }));
  await assertFails(updateDoc(doc(as("alice"), "notifications/n1"), { message: "changed" }));
  // the bell's own lists (lib/notifications.ts): the newest, and the unopened "Needs you" ones; pinning is the server's alone
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "notifications/n2"), { recipientUid: "alice", type: "order", message: "m", read: false, pin: true, pinKey: "order_1", createdAt: "y" }));
  const pinsOf = (who, uid) => getDocs(query(collection(as(who), "notifications"), where("recipientUid", "==", uid), where("pin", "==", true), where("read", "==", false), limit(5)));
  assert.equal((await assertSucceeds(pinsOf("alice", "alice"))).size, 1);
  await assertSucceeds(getDocs(query(collection(as("alice"), "notifications"), where("recipientUid", "==", "alice"), orderBy("createdAt", "desc"), limit(20))));
  await assertFails(pinsOf("bob", "alice"));
  await assertFails(updateDoc(doc(as("alice"), "notifications/n1"), { pin: true }));
  // comments stay public to read; their author (or moderation) can delete
  await assertSucceeds(getDoc(doc(as("bob"), "notes/pub1/comments/c1")));
  await assertFails(deleteDoc(doc(as("bob"), "notes/pub1/comments/c1")));
  await assertSucceeds(deleteDoc(doc(as("alice"), "notes/pub1/comments/c1")));
});

test("sites: a member's site content is public to read; only the server writes it", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "sites/pub"), { uid: "pub", kit: "food", blocks: {}, order: [] });
  });
  await assertSucceeds(getDoc(doc(anon(), "sites/pub")));
  await assertSucceeds(getDoc(doc(as("bob"), "sites/pub")));
  await assertFails(setDoc(doc(as("pub"), "sites/pub"), { uid: "pub", kit: "school" })); // not even the owner: plans are checked on the server
  await assertFails(updateDoc(doc(as("pub"), "sites/pub"), { kit: "school" }));
  await assertFails(setDoc(doc(as("alice"), "sites/alice"), { uid: "alice" }));
});

test("free trials: a member can't give themselves a trial, a trial history or a payment date", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "users/tri"), { uid: "tri", username: "tri", displayName: "Tri", role: "publisher", accountTier: "basic", suspended: false });
  });
  const me = env.authenticatedContext("tri").firestore();
  await assertFails(updateDoc(doc(me, "users/tri"), { trials: [] }));
  await assertFails(updateDoc(doc(me, "users/tri"), { lastPaidAt: "2026-10-21T00:00:00Z" }));
  await assertFails(updateDoc(doc(me, "users/tri"), { trialTier: "business", trialUntil: "2099-01-01T00:00:00Z", accountTier: "business" }));
  await assertSucceeds(updateDoc(doc(me, "users/tri"), { bio: "still fine" }));
});

test("inventory: SKUs, cost prices and the stock history are private; only the server reads and writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "inventory/bag"), { ownerUid: "pub", sku: "TOTE", costKobo: 600000, lowAt: 3 });
    await setDoc(doc(f, "inventoryMoves/m1"), { ownerUid: "pub", itemId: "bag", delta: 5, after: 5, reason: "restock" });
  });
  const owner = as("pub");
  await assertFails(getDoc(doc(owner, "inventory/bag"))); // even the owner reads them through /api/inventory
  await assertFails(getDoc(doc(env.authenticatedContext("bob").firestore(), "inventory/bag")));
  await assertFails(setDoc(doc(owner, "inventory/bag"), { ownerUid: "pub", costKobo: 1 }));
  await assertFails(setDoc(doc(owner, "inventoryMoves/m2"), { ownerUid: "pub", itemId: "bag", delta: 100, after: 100, reason: "restock" }));
  await assertFails(getDoc(doc(owner, "inventoryMoves/m1")));
});

test("communities and events: read and written only through the server, which checks each person's role", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "communities/grace"), { name: "Grace", ownerUid: "pub", memberCount: 1 });
    await setDoc(doc(f, "communityMembers/grace_pub"), { cid: "grace", uid: "pub", role: "owner", status: "active" });
    await setDoc(doc(f, "communityPosts/p1"), { cid: "grace", channel: "members", text: "members only" });
    await setDoc(doc(f, "events/e1"), { title: "Service", visibility: "members", cid: "grace" });
    await setDoc(doc(f, "communityHandovers/grace"), { cid: "grace", fromUid: "pub", toUid: "alice" });
    await setDoc(doc(f, "deletedCommunities/old"), { ownerUid: "pub", done: true });
    await setDoc(doc(f, "deletedGroups/g_old"), { at: "x" });
  });
  const owner = as("pub");
  await assertFails(deleteDoc(doc(owner, "communities/grace")));
  await assertFails(getDoc(doc(as("alice"), "communityHandovers/grace")));
  for (const path of ["communities/grace", "communityMembers/grace_pub", "communityPosts/p1", "events/e1", "communityHandovers/grace", "deletedCommunities/old", "deletedGroups/g_old"]) {
    await assertFails(getDoc(doc(owner, path)));
    await assertFails(getDoc(doc(anon(), path)));
  }
  await assertFails(setDoc(doc(as("alice"), "communityMembers/grace_alice"), { cid: "grace", uid: "alice", role: "owner", status: "active" }));
  await assertFails(updateDoc(doc(owner, "communities/grace"), { memberCount: 9999 }));
  await assertFails(setDoc(doc(as("bob"), "eventRsvps/e1_bob"), { eventId: "e1", uid: "bob", status: "going" }));
});

test("business books: entries, customers, receipts, imports and settings are private; only the server reads and writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "bookEntries/e1"), { ownerUid: "pub", kind: "sale", source: "walkin", totalKobo: 4500000, lines: [] });
    await setDoc(doc(f, "bookParties/p1"), { ownerUid: "pub", kind: "customer", name: "Chinedu", phone: "2348031234417", balanceKobo: 3850000 });
    await setDoc(doc(f, "bookReceipts/ABCDEFGHJK"), { ownerUid: "pub", shopName: "Pub", totalKobo: 4500000 });
    await setDoc(doc(f, "bookSettings/pub"), { usage: { month: "2026-11", entries: 3 } });
    await setDoc(doc(f, "bookInvoices/v1"), { ownerUid: "pub", kind: "invoice", status: "sent", code: "ABCDEFGHJK", totalKobo: 4500000 });
    await setDoc(doc(f, "bookCrm/pub_p-p1"), { ownerUid: "pub", key: "p:p1", tags: ["VIP"], notes: [{ id: "n1", text: "private" }] });
  });
  const owner = as("pub");
  // Even the seller goes through /api/books (which checks the owner and the organisation's admins), so no one can change a balance
  // or the month's count from the browser.
  for (const path of ["bookEntries/e1", "bookParties/p1", "bookReceipts/ABCDEFGHJK", "bookSettings/pub", "bookInvoices/v1", "bookCrm/pub_p-p1"]) {
    await assertFails(getDoc(doc(owner, path)));
    await assertFails(getDoc(doc(as("alice"), path)));
    await assertFails(getDoc(doc(anon(), path)));
  }
  await assertFails(setDoc(doc(owner, "bookEntries/e2"), { ownerUid: "pub", kind: "sale", totalKobo: 1 }));
  await assertFails(updateDoc(doc(owner, "bookParties/p1"), { balanceKobo: 0 }));
  await assertFails(setDoc(doc(owner, "bookSettings/pub"), { usage: { month: "2026-11", entries: 0 } }));
  await assertFails(setDoc(doc(owner, "bookItems/i1"), { ownerUid: "pub", name: "Rice", stock: 9 }));
  await assertFails(setDoc(doc(owner, "bookReminders/r1"), { ownerUid: "pub", partyId: "p1", channel: "whatsapp_link" }));
  await assertFails(setDoc(doc(owner, "bookImports/i1"), { ownerUid: "pub", status: "done" }));
  await assertFails(setDoc(doc(owner, "bookInvoices/v2"), { ownerUid: "pub", kind: "invoice", status: "draft" }));
  await assertFails(updateDoc(doc(owner, "bookInvoices/v1"), { status: "void" }));
  await assertFails(setDoc(doc(owner, "bookCrm/pub_m-x"), { ownerUid: "pub", key: "m:x", tags: [] }));
  await assertFails(getDocs(query(collection(owner, "bookEntries"), where("ownerUid", "==", "pub"))));
  // Staff roles are written by the server only: nobody can make themselves a cashier or a manager, or accept an invitation, from the
  // browser; nor read or write the monthly summary's markers.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "bookStaff/pub_alice"), { ownerUid: "pub", uid: "alice", role: "cashier" });
    await setDoc(doc(f, "bookStaffInvites/pub_bob"), { ownerUid: "pub", inviteeUid: "bob", role: "manager", status: "pending" });
  });
  for (const who of [owner, as("alice"), as("bob"), anon()]) {
    await assertFails(getDoc(doc(who, "bookStaff/pub_alice")));
    await assertFails(getDoc(doc(who, "bookStaffInvites/pub_bob")));
    await assertFails(getDoc(doc(who, "bookReports/pub_2026-10")));
  }
  await assertFails(updateDoc(doc(as("alice"), "bookStaff/pub_alice"), { role: "manager" }));
  await assertFails(setDoc(doc(as("bob"), "bookStaff/pub_bob"), { ownerUid: "pub", uid: "bob", role: "manager" }));
  await assertFails(updateDoc(doc(as("bob"), "bookStaffInvites/pub_bob"), { status: "accepted" }));
  await assertFails(setDoc(doc(owner, "bookReports/pub_2026-10"), { status: "sent" }));
  await assertFails(setDoc(doc(owner, "bookReportRuns/2026-10"), { done: true }));
});

test("one-month feedback, reviewer sign-ups and announcements: only through the server", async () => {
  // The contact form still writes its own leads from the browser…
  await assertSucceeds(setDoc(doc(anon(), "leads/c1"), { name: "n", email: "e@x.com", category: "support", message: "m", status: "new", createdAt: "x" }));
  // …but feedback and volunteer sign-ups come only through their rate-limited routes, with their scores.
  await assertFails(setDoc(doc(anon(), "leads/f1"), { name: "n", email: "e@x.com", category: "feedback", message: "5/5", status: "new", createdAt: "x" }));
  await assertFails(setDoc(doc(as("alice"), "leads/v1"), { name: "n", email: "e@x.com", category: "volunteer", message: "m", status: "new", createdAt: "x" }));
  await assertFails(setDoc(doc(anon(), "leads/w1"), { name: "n", email: "e@x.com", category: "books-waitlist", message: "m", status: "new", createdAt: "x" }));
  await assertFails(setDoc(doc(anon(), "leads/d1"), { name: "n", email: "e@x.com", category: "device-reservation", message: "m", status: "new", createdAt: "x" }));
  await assertFails(setDoc(doc(anon(), "leads/f2"), { name: "n", email: "e@x.com", category: "support", message: "m", status: "new", createdAt: "x", feedback: { mood: 5 } }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "announcements/a1"), { title: "x", status: "draft" });
    await setDoc(doc(f, "announcementSends/a1_alice"), { uid: "alice" });
  });
  for (const who of [anon(), as("alice"), superAdmin(), staff("growth")]) {
    await assertFails(getDoc(doc(who, "announcements/a1")));
    await assertFails(getDoc(doc(who, "announcementSends/a1_alice")));
    await assertFails(setDoc(doc(who, "announcements/a2"), { title: "y", status: "sending" }));
  }
  await assertFails(getDoc(doc(as("alice"), "emailPrefs/alice")));
});

test("the agent layer's collections are server-only: no member reads or writes grants, proposals, the log or Nana's settings", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "agentGrants/g1"), { uid: "pub", hash: "x", status: "active" });
    await setDoc(doc(db, "agentProposals/p1"), { uid: "pub", status: "pending" });
    await setDoc(doc(db, "agentActions/a1"), { uid: "pub", tool: "my_posts" });
    await setDoc(doc(db, "nanaOps/pub"), { paused: false });
  });
  for (const path of ["agentGrants/g1", "agentProposals/p1", "agentActions/a1", "nanaOps/pub", "agentAuthRequests/r1", "agentCodes/K7QM4F2D", "agentClients/c1", "agentUsage/g1_2026-11-02", "agentEvents/e1"]) {
    await assertFails(getDoc(doc(as("pub"), path)));
    await assertFails(setDoc(doc(as("pub"), path), { uid: "pub", status: "active" }));
    await assertFails(getDoc(doc(anon(), path)));
  }
  await assertFails(getDocs(query(collection(as("pub"), "agentProposals"), where("uid", "==", "pub"))));
  await assertFails(updateDoc(doc(as("pub"), "agentProposals/p1"), { status: "done" }));
  await assertFails(deleteDoc(doc(as("pub"), "agentActions/a1")));
});

// Live recordings and replays (lib/live-recording.ts, v0.128.0): server-only; a journal post's replayId comes only from the server.
test("live recordings and replays are server-only, and a post's replay can't be added or changed from a browser", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "roomRecordings/rec1"), { hostUid: "pub", roomId: "r1", status: "ready", published: false, files: {} });
    await setDoc(doc(db, "replays/rp1"), { hostUid: "pub", rid: "rec1", audience: "public", listed: true, status: "ready", streamUid: "s1" });
    await setDoc(doc(db, "notes/replaypost"), { authorUid: "pub", title: "t", status: "draft", replayId: "rp1" });
  });
  for (const who of [as("pub"), as("alice"), anon()]) {
    await assertFails(getDoc(doc(who, "roomRecordings/rec1"))); // even the host: through /api/replays (a 15-minute link)
    await assertFails(getDoc(doc(who, "replays/rp1"))); // through the replay's page, which checks the audience
    await assertFails(getDocs(query(collection(who, "roomRecordings"), where("hostUid", "==", "pub"))));
  }
  await assertFails(updateDoc(doc(as("pub"), "roomRecordings/rec1"), { published: true }));
  await assertFails(setDoc(doc(as("pub"), "roomRecordings/rec2"), { hostUid: "pub", status: "ready" }));
  await assertFails(updateDoc(doc(as("pub"), "replays/rp1"), { audience: "public", listed: true }));
  await assertFails(deleteDoc(doc(as("pub"), "replays/rp1")));
  // A browser can't make a post that points at a replay, nor repoint or drop the one the server set; editing the rest still works.
  await assertFails(setDoc(doc(as("pub"), "notes/n9"), { authorUid: "pub", title: "t", replayId: "rp1" }));
  await assertSucceeds(updateDoc(doc(as("pub"), "notes/replaypost"), { title: "edited", status: "published" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/replaypost"), { replayId: "someone-elses" }));
  await assertFails(updateDoc(doc(as("pub"), "notes/replaypost"), { replayId: deleteField() }));
});

test("careers, applications, Nana-HR drafts and seed markers are server-only, even for staff", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "careerRoles/r1"), { title: "CMO", status: "open" });
    await setDoc(doc(db, "careerApplications/r1_alice"), { uid: "alice", roleId: "r1", coverNote: "x" });
    await setDoc(doc(db, "hrDrafts/d1"), { drafts: [] });
    await setDoc(doc(db, "staffMeta/librarySeed"), { version: "x" });
  });
  for (const db of [as("alice"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "careerRoles/r1")));
    await assertFails(setDoc(doc(db, "careerRoles/r2"), { title: "x", status: "open" }));
    await assertFails(getDoc(doc(db, "careerApplications/r1_alice")));
    await assertFails(setDoc(doc(db, "careerApplications/r1_bob"), { uid: "bob" }));
    await assertFails(getDoc(doc(db, "hrDrafts/d1")));
    await assertFails(getDoc(doc(db, "staffMeta/librarySeed")));
  }
});

test("Nana Jobs: the profile, shortlist, statuses, CV, pool and AI keys are server-only, even for the member they're about", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const p of ["nanaJobsProfiles/alice", "nanaJobsRuns/alice", "nanaJobsSeen/alice", "nanaJobsStatuses/alice", "nanaJobsCv/alice", "aiProviderKeys/alice_gemini", "jobPool/2026-11-12-0", "nanaJobsMeta/pool", "nanaJobsBoards/greenhouse_paystack"]) await setDoc(doc(db, p), { uid: "alice" });
  });
  for (const db of [as("alice"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of ["nanaJobsProfiles/alice", "nanaJobsRuns/alice", "nanaJobsSeen/alice", "nanaJobsStatuses/alice", "nanaJobsCv/alice", "aiProviderKeys/alice_gemini", "jobPool/2026-11-12-0", "nanaJobsMeta/pool", "nanaJobsBoards/greenhouse_paystack"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice", x: 1 }));
    }
  }
});

test("Notes Jobs collections are server-only, even for the member they're about and staff", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "jobs/j1"), { title: "Driver", orgUid: "org", status: "open" });
    // with the firm's #Nana-HR inbox read stamp, which stays with the firm (the applicant, alice, can't read it either)
    await setDoc(doc(db, "jobApplications/j1_alice"), { uid: "alice", jobId: "j1", orgUid: "org", hrReadAt: "2026-11-26T12:00:00Z", hrReadBy: "org" });
    await setDoc(doc(db, "jobSeekers/alice"), { openToWork: true, city: "Lagos" });
    await setDoc(doc(db, "jobScores/j1_alice_org"), { applicationId: "j1_alice", orgUid: "org", byUid: "org", overall: 4, recommendation: "yes" });
    await setDoc(doc(db, "jobOffers/j1_alice"), { applicationId: "j1_alice", orgUid: "org", uid: "alice", status: "sent" });
  });
  for (const db of [as("alice"), as("org"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "jobs/j1")));
    await assertFails(setDoc(doc(db, "jobs/j2"), { title: "x", orgUid: "org", status: "open" }));
    await assertFails(getDoc(doc(db, "jobApplications/j1_alice")));
    await assertFails(setDoc(doc(db, "jobApplications/j1_bob"), { uid: "bob" }));
    await assertFails(getDoc(doc(db, "jobSeekers/alice")));
    await assertFails(setDoc(doc(db, "jobSeekers/alice"), { openToWork: false }));
    await assertFails(setDoc(doc(db, "jobInvites/j1_alice"), { uid: "alice" }));
    await assertFails(setDoc(doc(db, "jobBells/alice_2026-11-05"), { n: 0 }));
    // interview scorecards: never the applicant's (alice) to read, and written only by the server
    await assertFails(getDoc(doc(db, "jobScores/j1_alice_org")));
    await assertFails(getDoc(doc(db, "jobOffers/j1_alice")));
    await assertFails(setDoc(doc(db, "jobOffers/j1_alice"), { status: "accepted" }));
    await assertFails(setDoc(doc(db, "jobScores/j1_alice_org"), { overall: 5 }));
  }
});

test("hotel kit: hotels, bookings, orders, tills, payments and chats are server-only; staff screens may only read the pulse", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "hotels/pub"), { ownerUid: "pub", name: "Osun Suites", staff: {} });
    await setDoc(doc(f, "hotelBookings/b1"), { hotelId: "pub", ownerUid: "pub", status: "held", totalKobo: 9000000, code: "ABCDEFGH" });
    await setDoc(doc(f, "hotelOrders/o1"), { hotelId: "pub", ownerUid: "pub", status: "awaiting_payment", totalKobo: 2050000 });
    await setDoc(doc(f, "hotelTills/t1"), { hotelId: "pub", pinHash: "salt:hash" });
    await setDoc(doc(f, "hotelPulse/pub"), { rev: 3, at: "x" });
  });
  const owner = as("pub");
  for (const path of ["hotels/pub", "hotelBookings/b1", "hotelOrders/o1", "hotelTills/t1", "hotelMenu/m1", "hotelStays/s1", "hotelChats/c1", "hotelPayments/p1", "hotelPosEvents/e1", "hotelTillSessions/x", "hotelCashups/c1", "hotelIssues/i1", "hotelRooms/r1", "hotelWaMessages/w1"]) {
    await assertFails(getDoc(doc(owner, path)));
    await assertFails(getDoc(doc(anon(), path)));
  }
  // Nobody marks an order paid, a booking confirmed or prices anything from a browser.
  await assertFails(updateDoc(doc(owner, "hotelOrders/o1"), { status: "paid" }));
  await assertFails(updateDoc(doc(as("alice"), "hotelBookings/b1"), { status: "confirmed" }));
  await assertFails(setDoc(doc(owner, "hotelMenu/m2"), { hotelId: "pub", priceKobo: 1 }));
  await assertFails(setDoc(doc(owner, "hotelPayments/paystack_x"), { kind: "order", id: "o1" }));
  // The pulse: signed-in staff screens read it to know when to fetch; nobody writes it, and signed-out visitors can't read it.
  await assertSucceeds(getDoc(doc(owner, "hotelPulse/pub")));
  await assertFails(getDoc(doc(anon(), "hotelPulse/pub")));
  await assertFails(setDoc(doc(owner, "hotelPulse/pub"), { rev: 99 }));
  await assertFails(getDocs(query(collection(owner, "hotelOrders"), where("hotelId", "==", "pub"))));
});

test("passkeys and their challenges are server-only, even for the passkey's owner and staff", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "passkeys/cred1"), { uid: "alice", publicKey: "x", counter: 0, rpID: "naapp.tech" });
    await setDoc(doc(db, "passkeyChallenges/c1"), { kind: "login", challenge: "x", rpID: "naapp.tech" });
  });
  for (const db of [as("alice"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "passkeys/cred1")));
    await assertFails(getDocs(query(collection(db, "passkeys"), where("uid", "==", "alice"))));
    await assertFails(setDoc(doc(db, "passkeys/cred2"), { uid: "alice", publicKey: "y", counter: 0 }));
    await assertFails(updateDoc(doc(db, "passkeys/cred1"), { counter: 99 }));
    await assertFails(deleteDoc(doc(db, "passkeys/cred1")));
    await assertFails(getDoc(doc(db, "passkeyChallenges/c1")));
    await assertFails(setDoc(doc(db, "passkeyChallenges/c2"), { kind: "login", challenge: "y" }));
  }
});

test("My Cycle is server-only, even for her and for staff: her answer, check-ins, notes and private chat", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "cycleProfiles/alice"), { uid: "alice", answer: "female", data: "x" });
    await setDoc(doc(db, "cycleLogs/alice_2026-11-12"), { uid: "alice", day: "2026-11-12", data: "x" });
    await setDoc(doc(db, "cycleNotes/alice"), { uid: "alice", data: "x" });
    await setDoc(doc(db, "cycleChats/alice"), { uid: "alice", data: "x" });
  });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of ["cycleProfiles/alice", "cycleLogs/alice_2026-11-12", "cycleNotes/alice", "cycleChats/alice", "cycleChats/alice/messages/m1"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice", answer: "no" }));
    }
    await assertFails(getDocs(query(collection(db, "cycleLogs"), where("uid", "==", "alice"))));
    await assertFails(deleteDoc(doc(db, "cycleProfiles/alice")));
  }
});

test("My Calendar is server-only, even for her and for staff: her choices, the private link's hash and the bells sent", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "myCalendar/alice"), { uid: "alice", feedHash: "h1", prefs: { feed: { money: false } } });
    await setDoc(doc(db, "calendarFeeds/h1"), { uid: "alice", createdAt: "x" });
    await setDoc(doc(db, "calendarBells/bk_A1_alice"), { at: "x" });
  });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of ["myCalendar/alice", "calendarFeeds/h1", "calendarBells/bk_A1_alice"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice" }));
      await assertFails(deleteDoc(doc(db, p)));
    }
    await assertFails(getDocs(query(collection(db, "calendarFeeds"), where("uid", "==", "alice"))));
    await assertFails(setDoc(doc(db, "calendarFeeds/mine"), { uid: "bob" }));
  }
});

test("Notes Planner is server-only, even for her and for staff: her interview and plan, the moves she ticked and her reviews", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "plannerPlans/alice"), { uid: "alice", has: true, data: "x" });
    await setDoc(doc(db, "plannerDays/alice_2027-01-12"), { uid: "alice", day: "2027-01-12", data: "x" });
    await setDoc(doc(db, "plannerReviews/alice_2027-01-17"), { uid: "alice", week: "2027-01-17", data: "x" });
  });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of ["plannerPlans/alice", "plannerDays/alice_2027-01-12", "plannerReviews/alice_2027-01-17"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice" }));
      await assertFails(deleteDoc(doc(db, p)));
    }
    await assertFails(getDocs(query(collection(db, "plannerDays"), where("uid", "==", "alice"))));
    await assertFails(getDocs(query(collection(db, "plannerPlans"), where("has", "==", true))));
  }
});

test("Moment captions: the count of sound written down per member per day is server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "momentCaptionUse/alice_2026-11-16"), { uid: "alice", day: "2026-11-16", count: 3 }); });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "momentCaptionUse/alice_2026-11-16")));
    await assertFails(setDoc(doc(db, "momentCaptionUse/alice_2026-11-16"), { count: 0 }));
    await assertFails(deleteDoc(doc(db, "momentCaptionUse/alice_2026-11-16")));
  }
});

test("Guests watching a live without an account: their seats and the daily figures are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, "communityRooms/r1/guests/g_abcdefgh12"), { at: "2026-11-19T10:00:00Z", seen: "2026-11-19T10:00:00Z" });
    await setDoc(doc(fs, "liveGuestStats/2026-11-19"), { views: 3 });
  });
  for (const db of [as("alice"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of ["communityRooms/r1/guests/g_abcdefgh12", "liveGuestStats/2026-11-19"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { views: 0 }));
    }
  }
});

test("Events, meetings, sessions' places and invitations: server-only, even for their owners (docs/EVENTS_DISCOVER.md)", async () => {
  const paths = ["eventAnnouncements/e1", "meetings/m1", "meetingSeats/m1_alice", "meetingReminders/m1_day", "sessionPlaces/alice", "inviteWeeks/alice_2026-11-23", "inviteJobs/j1", "invitePacks/alice"];
  await env.withSecurityRulesDisabled(async (ctx) => { const fs = ctx.firestore(); for (const p of paths) await setDoc(doc(fs, p), { uid: "alice", hostUid: "alice" }); });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    for (const p of paths) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice" }));
    }
  }
});

test("What a free trial kept you: trial results are server-only, even for their owner (lib/trial-earnings-server.ts)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "trialResults/alice_2026-11-16"), { uid: "alice", tier: "pro" }); });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "trialResults/alice_2026-11-16")));
    await assertFails(setDoc(doc(db, "trialResults/alice_2026-11-16"), { uid: "alice", tier: "business" }));
  }
});

test("Nana sets up your site: answers, draft and the site before are server-only (lib/site-nana-server.ts)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), "siteSetups/alice"), { uid: "alice", answers: { what: "Cakes" } }); });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "siteSetups/alice")));
    await assertFails(setDoc(doc(db, "siteSetups/alice"), { uid: "alice" }));
    await assertFails(deleteDoc(doc(db, "siteSetups/alice")));
  }
});

test("Google and LinkedIn sign-in links, states, tickets and their log are server-only, even for the account's owner and staff", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "authLinks/linkedin_abc"), { uid: "alice", provider: "linkedin", sub: "abc" });
    await setDoc(doc(db, "authStates/s1"), { provider: "linkedin", mode: "signin", nonce: "n", bind: "b" });
    await setDoc(doc(db, "authTickets/t1"), { provider: "linkedin", mode: "signin", identity: { sub: "abc" } });
    await setDoc(doc(db, "authAudit/a1"), { uid: "alice", action: "link", provider: "google" });
  });
  for (const db of [as("alice"), as("bob"), as("staff", { admin: true, adminRole: "super" }), anon()]) {
    await assertFails(getDoc(doc(db, "authLinks/linkedin_abc")));
    await assertFails(getDocs(query(collection(db, "authLinks"), where("uid", "==", "alice"))));
    // Nobody can point someone's LinkedIn or Google at their own account from the browser.
    await assertFails(setDoc(doc(db, "authLinks/linkedin_evil"), { uid: "bob", provider: "linkedin", sub: "evil" }));
    await assertFails(updateDoc(doc(db, "authLinks/linkedin_abc"), { uid: "bob" }));
    await assertFails(deleteDoc(doc(db, "authLinks/linkedin_abc")));
    await assertFails(getDoc(doc(db, "authStates/s1")));
    await assertFails(setDoc(doc(db, "authStates/s2"), { provider: "linkedin", mode: "link", uid: "bob" }));
    await assertFails(getDoc(doc(db, "authTickets/t1")));
    await assertFails(setDoc(doc(db, "authTickets/t2"), { provider: "linkedin", mode: "signin" }));
    await assertFails(deleteDoc(doc(db, "authTickets/t1")));
    await assertFails(getDoc(doc(db, "authAudit/a1")));
    await assertFails(setDoc(doc(db, "authAudit/a2"), { uid: "alice", action: "unlink" }));
    // CardTap payer phones (paymentContacts): server-only, not even the member can read or write theirs from the browser.
    await assertFails(getDoc(doc(db, "paymentContacts/alice")));
    await assertFails(setDoc(doc(db, "paymentContacts/alice"), { phone: "08030000000" }));
  }
});

test("fan levels: points and vehicle picks are server-only; a subscription's tier can't be set from the browser", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "fanScores/pub_alice"), { creatorUid: "pub", fanUid: "alice", points: 250, day: "2026-11-03", dayCounts: {} });
    await setDoc(doc(d, "fanPrefs/alice"), { vehicles: { 1: "jet" } });
  });
  for (const who of ["alice", "pub"]) {
    await assertFails(getDoc(doc(as(who), "fanScores/pub_alice")));
    await assertFails(setDoc(doc(as(who), "fanScores/pub_alice"), { points: 999999 }));
    await assertFails(getDoc(doc(as(who), "fanPrefs/alice")));
    await assertFails(setDoc(doc(as(who), "fanPrefs/alice"), { vehicles: { 1: "yacht" } }));
  }
  await assertFails(getDocs(query(collection(as("pub"), "fanScores"), where("creatorUid", "==", "pub"))));
  await assertFails(setDoc(doc(as("alice"), "subscriptions/alice_pub"), { subscriberUid: "alice", username: "pub", status: "active", tier: "vvip" }));
  await assertFails(getDoc(doc(anon(), "fanScores/pub_alice")));
});

test("paid lives: lives and reminders are server-only; a ticket is read only by its holder and the host, and nobody writes one", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "liveEvents/L1"), { hostUid: "pub", title: "Q&A", status: "scheduled", sold: 1, prices: { earlyKobo: 200000, normalKobo: 300000, lateKobo: 400000 } });
    await setDoc(doc(d, "liveTickets/L1_alice"), { eventId: "L1", uid: "alice", hostUid: "pub", status: "valid", paidKobo: 200000, code: "ABCDE23456" });
    await setDoc(doc(d, "liveEventReminders/L1_day"), { at: "x" });
  });
  // The holder and the host read the ticket; anyone else (or signed out) can't.
  await assertSucceeds(getDoc(doc(as("alice"), "liveTickets/L1_alice")));
  await assertSucceeds(getDoc(doc(as("pub"), "liveTickets/L1_alice")));
  await assertFails(getDoc(doc(as("mallory"), "liveTickets/L1_alice")));
  await assertFails(getDoc(doc(anon(), "liveTickets/L1_alice")));
  for (const who of ["alice", "pub", "mallory"]) {
    const db = as(who);
    // Nobody makes, changes or refunds a ticket from a browser (the door is checked by the server).
    await assertFails(setDoc(doc(db, `liveTickets/L1_${who}`), { eventId: "L1", uid: who, hostUid: "pub", status: "valid", paidKobo: 0 }));
    await assertFails(updateDoc(doc(db, "liveTickets/L1_alice"), { status: "valid", checkedInAt: "now" }));
    await assertFails(deleteDoc(doc(db, "liveTickets/L1_alice")));
    // The live itself (prices, status, sold count) and the reminders are the server's.
    await assertFails(getDoc(doc(db, "liveEvents/L1")));
    await assertFails(updateDoc(doc(db, "liveEvents/L1"), { status: "live" }));
    await assertFails(setDoc(doc(db, "liveEvents/L2"), { hostUid: who, title: "Mine", status: "scheduled" }));
    await assertFails(getDoc(doc(db, "liveEventReminders/L1_day")));
    await assertFails(setDoc(doc(db, "liveEventReminders/L1_hour"), { at: "x" }));
  }
  await assertFails(getDocs(query(collection(as("mallory"), "liveTickets"), where("eventId", "==", "L1"))));
});

test("pay-per-minute: offers are server-only; a session and its hold are read only by their people, and nobody writes them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "ppmOffers/pub"), { uid: "pub", username: "pub", enabled: true, voiceKobo: 15000, videoKobo: 30000, audience: "premium" });
    await setDoc(doc(d, "ppmSessions/S1"), { viewerUid: "alice", hostUid: "pub", kind: "voice", perMinuteKobo: 15000, holdMinutes: 30, holdKobo: 450000, status: "live", startedAt: "x", beats: { viewer: "x", host: "x" } });
    await setDoc(doc(d, "walletHolds/S1"), { uid: "alice", kobo: 450000, status: "held", kind: "ppm", label: "x", createdAt: "x" });
    await setDoc(doc(d, "calls/pc1"), { callerUid: "alice", calleeUid: "pub", kind: "audio", status: "accepted", cid: "alice_pub", createdAt: "x", ppm: "S1" });
  });
  // The viewer and the publisher read the session; anyone else (or signed out) can't. The hold is the viewer's alone.
  await assertSucceeds(getDoc(doc(as("alice"), "ppmSessions/S1")));
  await assertSucceeds(getDoc(doc(as("pub"), "ppmSessions/S1")));
  await assertFails(getDoc(doc(as("mallory"), "ppmSessions/S1")));
  await assertFails(getDoc(doc(anon(), "ppmSessions/S1")));
  await assertSucceeds(getDoc(doc(as("alice"), "walletHolds/S1")));
  await assertSucceeds(getDocs(query(collection(as("alice"), "walletHolds"), where("uid", "==", "alice"))));
  await assertFails(getDoc(doc(as("pub"), "walletHolds/S1")));
  await assertFails(getDocs(query(collection(as("mallory"), "ppmSessions"), where("hostUid", "==", "pub"))));
  for (const who of ["alice", "pub", "mallory"]) {
    const db = as(who);
    // The offer (prices, who may book) is read and written only by the server.
    await assertFails(getDoc(doc(db, "ppmOffers/pub")));
    await assertFails(setDoc(doc(db, `ppmOffers/${who}`), { uid: who, enabled: true, voiceKobo: 1, videoKobo: 1, audience: "everyone" }));
    // Nobody moves the meter, the hold or the bill from a browser: the server's clock and both phones' beats are the meter.
    await assertFails(updateDoc(doc(db, "ppmSessions/S1"), { startedAt: "later" }));
    await assertFails(updateDoc(doc(db, "ppmSessions/S1"), { beats: { viewer: "x", host: "x" } }));
    await assertFails(updateDoc(doc(db, "ppmSessions/S1"), { status: "ended", billedMinutes: 0 }));
    await assertFails(setDoc(doc(db, "ppmSessions/S2"), { viewerUid: who, hostUid: "pub", status: "live" }));
    await assertFails(deleteDoc(doc(db, "ppmSessions/S1")));
    await assertFails(updateDoc(doc(db, "walletHolds/S1"), { kobo: 0 }));
    await assertFails(setDoc(doc(db, `walletHolds/H_${who}`), { uid: who, kobo: 1, status: "held" }));
    // A session's call can't be pointed at another session, or started, from a browser.
    await assertFails(updateDoc(doc(db, "calls/pc1"), { ppm: "S9" }));
  }
});

test("growth measurement is server-only: sources, first values, returns and daily counts, even for the member and for staff (lib/growth-server.ts)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "growthMembers/alice"), { uid: "alice", joinedAt: "2026-11-01T00:00:00Z", channel: "creators", detail: "pub", weeks: [1] });
    await setDoc(doc(d, "growthFirst/alice_read"), { uid: "alice", kind: "read", at: "x" });
    await setDoc(doc(d, "growthDaily/20261115"), { day: "2026-11-15", visits: { search: 3 } });
    await setDoc(doc(d, "growthCreators/pub_202611"), { username: "pub", month: "202611", opens: 4 });
  });
  for (const db of [as("alice"), as("pub"), as("staff", { admin: true }), anon()]) {
    await assertFails(getDoc(doc(db, "growthMembers/alice")));
    await assertFails(getDocs(query(collection(db, "growthMembers"), where("detail", "==", "pub"))));
    await assertFails(getDoc(doc(db, "growthFirst/alice_read")));
    await assertFails(getDoc(doc(db, "growthDaily/20261115")));
    await assertFails(getDoc(doc(db, "growthCreators/pub_202611")));
    await assertFails(setDoc(doc(db, "growthMembers/alice"), { uid: "alice", channel: "ads" }));
    await assertFails(updateDoc(doc(db, "growthMembers/alice"), { weeks: [1, 2, 3, 4] }));
    await assertFails(setDoc(doc(db, "growthFirst/alice_exam"), { uid: "alice", kind: "exam", at: "x" }));
    await assertFails(setDoc(doc(db, "growthDaily/20261116"), { day: "2026-11-16", installs: { ads: 99 } }));
    await assertFails(setDoc(doc(db, "growthCreators/alice_202611"), { opens: 1000 }));
    await assertFails(deleteDoc(doc(db, "growthMembers/alice")));
  }
});

test("AI content checks: publishing a journal, or changing a shop item's or profile's words or pictures, needs a check pass", async () => {
  const hour = (h) => new Date(Date.now() + h * 3_600_000);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await deleteDoc(doc(d, "contentCheckSettings/current")); // on by default
    await setDoc(doc(d, "contentPasses/jp"), { uid: "pub", kind: "journal", title: "Hello", content: "Words", image: "", poster: "", expiresAt: hour(1) });
    await setDoc(doc(d, "contentPasses/old"), { uid: "pub", kind: "journal", title: "Hello", content: "Words", image: "", poster: "", expiresAt: hour(-1) });
    await setDoc(doc(d, "contentPasses/alicep"), { uid: "alice", kind: "journal", title: "Hello", content: "Words", image: "", poster: "", expiresAt: hour(1) });
    await setDoc(doc(d, "contentPasses/sp"), { uid: "pub", kind: "store_item", title: "Book", subtitle: "", image: "/x.png", images: [], expiresAt: hour(1) });
    await setDoc(doc(d, "contentPasses/pp"), { uid: "alice", kind: "profile", displayName: "Alice", bio: "New bio", avatar: "", expiresAt: hour(1) });
    await setDoc(doc(d, "notes/live"), { authorUid: "pub", title: "Live", content: "Old words", status: "published", viewCount: 0 });
    // Passes as issued since 19 Dec 2026: everything a buyer or visitor reads (security audit NA-SEC-06).
    await setDoc(doc(d, "contentPasses/sp2"), { uid: "pub", kind: "store_item", title: "Book", subtitle: "", image: "/x.png", images: [], price: "₦1,000", badge: "", cta: "Buy now", link: "https://www.notesapp.name.ng", shipsFrom: "", options: [], expiresAt: hour(1) });
    await setDoc(doc(d, "contentPasses/pp2"), { uid: "alice", kind: "profile", displayName: "Alice", bio: "", avatar: "", social: { x: "https://x.com/alice" }, industry: "", jobTitle: "Editor", workplace: "", experience: [], expiresAt: hour(1) });
  });
  const pub = as("pub");
  const note = { authorUid: "pub", title: "Hello", content: "Words", featured_image: "" };
  // Journals: drafts need nothing; publishing needs this member's own, unexpired pass for exactly this title, text and pictures.
  await assertSucceeds(setDoc(doc(pub, "notes/d1"), { ...note, status: "draft" }));
  await assertFails(setDoc(doc(pub, "notes/p0"), { ...note, status: "published" }));
  await assertSucceeds(setDoc(doc(pub, "notes/p1"), { ...note, status: "published", checkPass: "jp" }));
  await assertFails(setDoc(doc(pub, "notes/p2"), { ...note, title: "Something else", status: "published", checkPass: "jp" }));
  await assertFails(setDoc(doc(pub, "notes/p3"), { ...note, status: "published", checkPass: "old" }), "an expired pass");
  await assertFails(setDoc(doc(pub, "notes/p4"), { ...note, status: "published", checkPass: "alicep" }), "someone else's pass");
  await assertFails(setDoc(doc(pub, "notes/p5"), { ...note, status: "published", checkPass: "sp" }), "a pass for another kind");
  await assertSucceeds(updateDoc(doc(pub, "notes/d1"), { status: "published", checkPass: "jp" }));
  // A published journal: new words need a pass; anything else (counts, topics) doesn't; unpublishing never does.
  await assertFails(updateDoc(doc(pub, "notes/live"), { content: "New words" }));
  await assertSucceeds(updateDoc(doc(pub, "notes/live"), { topics: ["tech"] }));
  await assertSucceeds(updateDoc(doc(anon(), "notes/live"), { viewCount: 1 }));
  await assertSucceeds(updateDoc(doc(pub, "notes/live"), { content: "New words", status: "draft" }));
  // Shop items.
  const item = { ownerUid: "pub", title: "Book", price: "₦1,000", link: "https://www.notesapp.name.ng", image: "/x.png", cta: "Buy now", sellable: true, priceKobo: 100000, deliveryKobo: 0, stock: 4 };
  await assertFails(setDoc(doc(pub, "storeItems/s0"), item));
  await assertSucceeds(setDoc(doc(pub, "storeItems/s1"), { ...item, checkPass: "sp" }));
  await assertFails(setDoc(doc(pub, "storeItems/s2"), { ...item, image: "/other.png", checkPass: "sp" }));
  await assertSucceeds(updateDoc(doc(pub, "storeItems/s1"), { stock: 9 }), "stock doesn't need a check");
  await assertFails(updateDoc(doc(pub, "storeItems/s1"), { title: "Book two" }));
  // The price as shown, the badge, the button and where it goes, where it ships from and the options are checked too.
  await assertSucceeds(setDoc(doc(pub, "storeItems/s3"), { ...item, checkPass: "sp2" }));
  await assertFails(setDoc(doc(pub, "storeItems/s4"), { ...item, link: "https://scam.example/pay", checkPass: "sp2" }));
  await assertFails(setDoc(doc(pub, "storeItems/s5"), { ...item, price: "₦1,000 — pay to 0123456789", checkPass: "sp2" }));
  await assertFails(setDoc(doc(pub, "storeItems/s6"), { ...item, badge: "WhatsApp me", checkPass: "sp2" }));
  await assertFails(updateDoc(doc(pub, "storeItems/s3"), { link: "https://scam.example/pay" }));
  await assertFails(updateDoc(doc(pub, "storeItems/s3"), { cta: "Pay on WhatsApp" }));
  await assertFails(updateDoc(doc(pub, "storeItems/s3"), { price: "₦500" }), "a new price as shown needs a check");
  // Profiles: a new name, bio or picture needs a pass; other settings don't.
  const alice = as("alice");
  await assertFails(updateDoc(doc(alice, "users/alice"), { bio: "New bio" }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { bio: "New bio", checkPass: "pp" }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { avatar: "https://x/y.jpg", checkPass: "pp" }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { showOnline: false }));
  // Links and work lines shown on the profile need a pass too, for exactly what is saved.
  // (Without a pass: the one saved above is an older kind that predates these fields, which the rules accept for its last hour.)
  await assertFails(updateDoc(doc(alice, "users/alice"), { social: { x: "https://x.com/alice" }, checkPass: deleteField() }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { jobTitle: "Editor", checkPass: deleteField() }));
  await assertFails(updateDoc(doc(alice, "users/alice"), { social: { x: "https://scam.example" }, jobTitle: "Editor", bio: "", checkPass: "pp2" }));
  await assertSucceeds(updateDoc(doc(alice, "users/alice"), { social: { x: "https://x.com/alice" }, jobTitle: "Editor", bio: "", checkPass: "pp2" }));
  // Switched off in Admin: no pass is asked for.
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "contentCheckSettings/current"), { enabled: false }));
  await assertSucceeds(setDoc(doc(pub, "notes/p6"), { ...note, status: "published" }));
});

test("AI content checks: settings, flags, strikes, the cache, numbers, passes, community steps and the Legal queue are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (const p of ["contentFlags/f1", "contentStanding/pub", "contentCheckCache/h1", "contentCheckStats/2026-11-15", "contentPasses/x", "communityChecks/c1", "legalQueue/f1"]) await setDoc(doc(d, p), { uid: "pub" });
  });
  for (const db of [as("pub"), as("boss", { admin: true }), anon()]) {
    for (const p of ["contentCheckSettings/current", "contentFlags/f1", "contentStanding/pub", "contentCheckCache/h1", "contentCheckStats/2026-11-15", "contentPasses/x", "communityChecks/c1", "legalQueue/f1"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "pub", enabled: false }));
    }
  }
});

test("Notes Arcade progress is server-only: not even the member reads or writes it from the browser (/api/arcade/progress does)", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), "arcadeProgress/alice"), { kv: { "arcade-ncho-wins": "3" } }));
  for (const db of [as("alice"), as("bob"), as("boss", { admin: true }), anon()]) {
    await assertFails(getDoc(doc(db, "arcadeProgress/alice")));
    await assertFails(setDoc(doc(db, "arcadeProgress/alice"), { kv: { "arcade-ncho-wins": "99" } }));
  }
});

test("Notes Arcade leaderboards are server-only, reads too: /api/arcade/boards applies the young-member rules before any name is shown", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "arcadeBoards/ludo"), { npcWins: { coral: 3 } });
    await setDoc(doc(d, "arcadeBoards/ludo/people/alice"), { uid: "alice", value: 4 });
  });
  for (const db of [as("alice"), as("bob"), as("boss", { admin: true }), anon()]) {
    for (const p of ["arcadeBoards/ludo", "arcadeBoards/ludo/people/alice"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { value: 999 }));
    }
    await assertFails(getDocs(collection(db, "arcadeBoards/ludo/people")));
  }
});

test("Notes Arcade tournaments are server-only, reads too: the seed and every try go through /api/arcade/tournaments", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "tournaments/whot-weekend"), { game: "whot", seed: 12345, status: "open" });
    await setDoc(doc(d, "tournaments/whot-weekend/entries/alice"), { uid: "alice", tries: 1 });
    await setDoc(doc(d, "tournaments/whot-weekend/runs/r1"), { uid: "alice", status: "open" });
  });
  for (const db of [as("alice"), as("bob"), as("boss", { admin: true }), anon()]) {
    for (const p of ["tournaments/whot-weekend", "tournaments/whot-weekend/entries/alice", "tournaments/whot-weekend/runs/r1"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { uid: "alice", tries: 0, best: { score: 999 } }));
    }
  }
});

// Comments live in cubeComments, not comments: the open collection-group rule for journals' comments (match /{path=**}/comments) would
// otherwise let any browser read comments on private, 18+ or teen videos.
test("NotesCube is server-only, reads too: channels, videos, comments, subscriptions, likes, history, Watch later and view keys go through /api/cube", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "cubeChannels/alice"), { uid: "alice", username: "alice", name: "Alice", subscribers: 3, videos: 1 });
    await setDoc(doc(d, "cubeVideos/v1"), { id: "v1", channelUid: "alice", title: "Hello", visibility: "public", status: "ready", views: 1, likes: 0, dislikes: 2 });
    await setDoc(doc(d, "cubeVideos/v1/cubeComments/c1"), { id: "c1", uid: "bob", text: "nice" });
    await setDoc(doc(d, "cubeSubs/bob_alice"), { subscriberUid: "bob", channelUid: "alice", bell: true });
    await setDoc(doc(d, "cubeLikes/bob_v1"), { uid: "bob", videoId: "v1", value: 1 });
    await setDoc(doc(d, "cubeCommentLikes/bob_c1"), { uid: "bob", videoId: "v1", commentId: "c1", value: 1 });
    await setDoc(doc(d, "cubeHistory/bob"), { paused: false });
    await setDoc(doc(d, "cubeHistory/bob/items/v1"), { videoId: "v1", positionSec: 30 });
    await setDoc(doc(d, "cubeWatchLater/bob/items/v1"), { videoId: "v1" });
    await setDoc(doc(d, "cubePlaylists/bob/lists/p1"), { title: "Mine", videoIds: ["v1"] });
    await setDoc(doc(d, "cubeViews/v1_abc_20261202"), { videoId: "v1" });
    await setDoc(doc(d, "cubeGifters/v1_bob"), { videoId: "v1", fromUid: "bob", kobo: 50000, count: 1 });
  });
  const paths = ["cubeChannels/alice", "cubeVideos/v1", "cubeVideos/v1/cubeComments/c1", "cubeSubs/bob_alice", "cubeLikes/bob_v1", "cubeCommentLikes/bob_c1", "cubeHistory/bob", "cubeHistory/bob/items/v1", "cubeWatchLater/bob/items/v1", "cubePlaylists/bob/lists/p1", "cubeViews/v1_abc_20261202", "cubeGifters/v1_bob"];
  for (const db of [as("alice"), as("bob"), as("boss", { admin: true }), anon()]) {
    for (const p of paths) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { views: 1000000 }));
      await assertFails(deleteDoc(doc(db, p)));
    }
    await assertFails(getDocs(query(collection(db, "cubeVideos"), where("visibility", "==", "public"))));
    await assertFails(getDocs(collection(db, "cubeVideos/v1/cubeComments")));
    await assertFails(getDocs(collection(db, "cubeHistory/bob/items")));
    await assertFails(getDocs(collection(db, "cubePlaylists/bob/lists")));
  }
  // Not even the owner: Alice can't bump her own counters or publish by hand; Bob can't read or rewrite his own history from a browser.
  await assertFails(updateDoc(doc(as("alice"), "cubeVideos/v1"), { views: 999 }));
  await assertFails(addDoc(collection(as("bob"), "cubeVideos/v1/cubeComments"), { uid: "bob", text: "sneaky" }));
  await assertFails(setDoc(doc(as("bob"), "cubeHistory/bob/items/v2"), { videoId: "v2" }));
});

test("team hub for organisations: duties, policies, attendance, reviews and compliance are server-only, even for the organisation", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "users/acme"), { username: "acme", accountKind: "organisation", accountTier: "business" });
    await setDoc(doc(f, "orgMembers/acme_alice"), { orgUid: "acme", memberUid: "alice", role: "admin" });
    await setDoc(doc(f, "orgMembers/acme_bob"), { orgUid: "acme", memberUid: "bob", role: "staff" });
    await setDoc(doc(f, "orgHubProfiles/acme_bob"), { orgUid: "acme", memberUid: "bob", title: "Rider", duties: ["Deliveries"] });
    await setDoc(doc(f, "orgHubDocs/d1"), { orgUid: "acme", kind: "policy", title: "Leave", body: "Ask a week ahead.", version: 1, acks: {} });
    await setDoc(doc(f, "orgHubAttendance/acme_bob_2026-12-10"), { orgUid: "acme", memberUid: "bob", day: "2026-12-10", inAt: "2026-12-10T08:00:00.000Z" });
    await setDoc(doc(f, "orgHubReviews/r1"), { orgUid: "acme", memberUid: "bob", status: "draft", goals: [{ text: "On time", rating: 2 }] });
    await setDoc(doc(f, "orgHubCompliance/c1"), { orgUid: "acme", title: "CAC annual return", dueOn: "2026-12-31", repeat: "yearly" });
  });
  const paths = ["orgHubProfiles/acme_bob", "orgHubDocs/d1", "orgHubAttendance/acme_bob_2026-12-10", "orgHubReviews/r1", "orgHubCompliance/c1"];
  for (const db of [as("acme"), as("alice"), as("bob"), as("eve"), anon()]) {
    for (const p of paths) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { orgUid: "acme" }));
      await assertFails(deleteDoc(doc(db, p)));
    }
  }
  // Bob can't clock himself in from the browser, mark his own draft review acknowledged, or acknowledge a policy for himself.
  await assertFails(setDoc(doc(as("bob"), "orgHubAttendance/acme_bob_2026-12-11"), { orgUid: "acme", memberUid: "bob", day: "2026-12-11", inAt: "2026-12-11T08:00:00.000Z" }));
  await assertFails(updateDoc(doc(as("bob"), "orgHubReviews/r1"), { status: "acknowledged" }));
  await assertFails(updateDoc(doc(as("bob"), "orgHubDocs/d1"), { "acks.bob": { version: 1 } }));
  await assertFails(getDocs(query(collection(as("alice"), "orgHubReviews"), where("orgUid", "==", "acme"))));
});

test("staff cards: the organisation's card design and each member's staff card are server-only", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "users/acme"), { username: "acme", accountKind: "organisation", accountTier: "business" });
    await setDoc(doc(f, "orgMembers/acme_alice"), { orgUid: "acme", memberUid: "alice", role: "admin" });
    await setDoc(doc(f, "orgMembers/acme_bob"), { orgUid: "acme", memberUid: "bob", role: "staff" });
    await setDoc(doc(f, "orgCardDesigns/acme"), { orgUid: "acme", accent: "navy", tagline: "Deliveries", showLogo: true });
    await setDoc(doc(f, "staffCards/bob"), { orgUid: "acme", memberUid: "bob" });
  });
  for (const db of [as("acme"), as("alice"), as("bob"), as("eve"), anon()]) {
    for (const p of ["orgCardDesigns/acme", "staffCards/bob"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { orgUid: "acme" }));
      await assertFails(deleteDoc(doc(db, p)));
    }
  }
  // Nobody can give themselves a staff card of an organisation, or recolour one, from the browser; not even the organisation or its admin.
  await assertFails(setDoc(doc(as("eve"), "staffCards/eve"), { orgUid: "acme", memberUid: "eve" }));
  await assertFails(updateDoc(doc(as("alice"), "orgCardDesigns/acme"), { accent: "#ff00ff" }));
  await assertFails(setDoc(doc(as("acme"), "orgCardDesigns/acme"), { accent: "plum" }));
  await assertFails(getDocs(query(collection(as("alice"), "staffCards"), where("orgUid", "==", "acme"))));
});

test("payroll on the team hub: pay setups and monthly runs are server-only, even for the organisation and the person paid", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, "users/acme"), { username: "acme", accountKind: "organisation", accountTier: "business" });
    await setDoc(doc(f, "orgMembers/acme_bob"), { orgUid: "acme", memberUid: "bob", role: "staff" });
    await setDoc(doc(f, "orgPaySetups/acme_bob"), { orgUid: "acme", memberUid: "bob", basicKobo: 20000000, pension: true });
    await setDoc(doc(f, "orgPayRuns/acme_2026-11"), { orgUid: "acme", period: "2026-11", status: "approved", lines: [{ memberUid: "bob", netKobo: 18000000 }] });
  });
  for (const db of [as("acme"), as("bob"), as("eve"), anon()]) {
    for (const p of ["orgPaySetups/acme_bob", "orgPayRuns/acme_2026-11"]) {
      await assertFails(getDoc(doc(db, p)));
      await assertFails(setDoc(doc(db, p), { orgUid: "acme" }));
      await assertFails(deleteDoc(doc(db, p)));
    }
  }
  // Bob can't raise his own pay or mark his own line paid from the browser.
  await assertFails(updateDoc(doc(as("bob"), "orgPaySetups/acme_bob"), { basicKobo: 99900000 }));
  await assertFails(updateDoc(doc(as("bob"), "orgPayRuns/acme_2026-11"), { lines: [{ memberUid: "bob", status: "paid" }] }));
  await assertFails(getDocs(query(collection(as("acme"), "orgPayRuns"), where("orgUid", "==", "acme"))));
});

test("team seat packs: an organisation can't give itself a pack or stretch its end date from the browser", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "users/tiny"), { username: "tiny", accountKind: "organisation", accountTier: "basic", seatPack: { pack: "small", seats: 3, until: "2026-12-01T00:00:00.000Z" } });
  });
  await assertFails(updateDoc(doc(as("tiny"), "users/tiny"), { seatPack: { pack: "large", seats: 9, until: "2030-01-01T00:00:00.000Z" } }));
  await assertFails(updateDoc(doc(as("tiny"), "users/tiny"), { "seatPack.until": "2030-01-01T00:00:00.000Z" }));
  await assertFails(setDoc(doc(as("newco"), "users/newco"), { uid: "newco", username: "newco", role: "reader", accountTier: "standard", suspended: false, seatPack: { pack: "large", seats: 9, until: "2030-01-01T00:00:00.000Z" } }));
  await assertSucceeds(updateDoc(doc(as("tiny"), "users/tiny"), { bio: "We make small things." }));
});

// Likes and comments on profile pictures go through /api/media/pictures (teen, block and owner's-switch rules), so browsers can't read or
// write them, and can't bump a picture's counters.
test("profile picture likes and comments are server-only; nobody can change a picture's counters from the browser", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "profilePictures/pp1"), { uid: "alice", url: "/images/headshots/a.jpg", createdAt: "2026-12-11T00:00:00Z", likes: 1, commentsCount: 1 });
    await setDoc(doc(d, "profilePictures/pp1/pictureLikes/bob"), { uid: "bob", createdAt: "2026-12-11T00:00:00Z" });
    await setDoc(doc(d, "profilePictures/pp1/pictureComments/c1"), { id: "c1", uid: "bob", text: "lovely" });
  });
  for (const db of [as("alice"), as("bob"), anon()]) {
    await assertFails(getDoc(doc(db, "profilePictures/pp1/pictureLikes/bob")));
    await assertFails(getDoc(doc(db, "profilePictures/pp1/pictureComments/c1")));
    await assertFails(getDocs(collection(db, "profilePictures/pp1/pictureComments")));
    await assertFails(setDoc(doc(db, "profilePictures/pp1/pictureLikes/bob"), { uid: "bob" }));
    await assertFails(addDoc(collection(db, "profilePictures/pp1/pictureComments"), { uid: "bob", text: "sneaky" }));
    await assertFails(updateDoc(doc(db, "profilePictures/pp1"), { likes: 999 }));
  }
  await assertSucceeds(getDoc(doc(anon(), "profilePictures/pp1"))); // the picture and its counts stay public, as before
});

test("display names and usernames: no company's or public body's name, like DHL, at sign-up or after (lib/protected-names.ts)", async () => {
  const base = { uid: "nb", username: "nb", displayName: "Ngozi B", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false };
  await assertFails(setDoc(doc(as("nb"), "users/nb"), { ...base, displayName: "DHL Express" }));
  await assertFails(setDoc(doc(as("nb"), "users/nb"), { ...base, displayName: "dhl" }));
  await assertFails(setDoc(doc(as("nb"), "users/nb"), { ...base, displayName: "GTBank-Support" }));
  await assertSucceeds(setDoc(doc(as("nb"), "users/nb"), base));
  await assertSucceeds(setDoc(doc(as("nb2"), "users/nb2"), { ...base, uid: "nb2", username: "nb2", displayName: "Uba Chinedu" }), "a person's name that only looks like a bank's");
  // Usernames too.
  await assertFails(setDoc(doc(as("nb"), "usernames/dhl_delivery"), { uid: "nb" }));
  await assertFails(setDoc(doc(as("nb"), "usernames/efcc"), { uid: "nb" }));
  await assertSucceeds(setDoc(doc(as("nb"), "usernames/ngozib"), { uid: "nb" }));
  // A later change of name: refused, unless the account is that organisation, confirmed.
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { displayName: "DHL" }));
  await assertSucceeds(updateDoc(doc(as("alice"), "users/alice"), { displayName: "Alice A" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    const org = { bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "business", suspended: false, accountKind: "organisation" };
    await setDoc(doc(d, "users/orgv"), { ...org, uid: "orgv", username: "orgv", displayName: "Org", org: { rcNumber: "RC1", rcStatus: "verified" } });
    await setDoc(doc(d, "users/orgu"), { ...org, uid: "orgu", username: "orgu", displayName: "Org", org: { rcNumber: "RC2", rcStatus: "unverified" } });
    await setDoc(doc(d, "users/old"), { uid: "old", username: "old", displayName: "DHL", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false });
  });
  await assertSucceeds(updateDoc(doc(as("orgv"), "users/orgv"), { displayName: "DHL Nigeria" }));
  await assertFails(updateDoc(doc(as("orgu"), "users/orgu"), { displayName: "DHL Nigeria" }));
  // An account that already has such a name can still change other things, and can move to an ordinary name.
  await assertSucceeds(updateDoc(doc(as("old"), "users/old"), { bio: "" }));
  await assertSucceeds(updateDoc(doc(as("old"), "users/old"), { displayName: "Tunde O" }));
});

test("sign-up with AI content checks on: the new profile needs a pass for its name", async () => {
  const hour = (h) => new Date(Date.now() + h * 3_600_000);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await deleteDoc(doc(d, "contentCheckSettings/current")); // on by default
    await setDoc(doc(d, "contentPasses/np"), { uid: "nc", kind: "profile", displayName: "Ngozi C", bio: "", avatar: "", social: {}, industry: "", jobTitle: "", workplace: "", experience: [], expiresAt: hour(1) });
  });
  const base = { uid: "nc", username: "nc", displayName: "Ngozi C", bio: "", avatar: "", social: {}, role: "reader", createdAt: "x", accountTier: "standard", suspended: false };
  await assertFails(setDoc(doc(as("nc"), "users/nc"), base));
  await assertFails(setDoc(doc(as("nc"), "users/nc"), { ...base, displayName: "Someone else", checkPass: "np" }));
  await assertSucceeds(setDoc(doc(as("nc"), "users/nc"), { ...base, checkPass: "np" }));
});

test("the digital card's People I've met and its counts are server-only, even for the member they belong to", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "cardContacts/alice/met/bob"), { uid: "bob", at: "2026-12-21T10:00:00Z", where: "qr" });
    await setDoc(doc(d, "cardStats/alice_20261221"), { uid: "alice", day: "20261221", open: { qr: 3 }, save: 1, exchange: 1 });
  });
  for (const who of ["alice", "bob"]) {
    await assertFails(getDoc(doc(as(who), "cardContacts/alice/met/bob")));
    await assertFails(getDocs(collection(as(who), "cardContacts/alice/met")));
    await assertFails(getDoc(doc(as(who), "cardStats/alice_20261221")));
  }
  await assertFails(setDoc(doc(as("alice"), "cardContacts/alice/met/carol"), { uid: "carol", at: "x", where: "card" }));
  await assertFails(setDoc(doc(as("bob"), "cardContacts/alice/met/bob"), { uid: "bob", at: "x", where: "nfc", note: "mine" }));
  await assertFails(deleteDoc(doc(as("alice"), "cardContacts/alice/met/bob")));
  await assertFails(updateDoc(doc(as("alice"), "cardStats/alice_20261221"), { save: 999 }));
  await assertFails(setDoc(doc(as("alice"), "cardStats/alice_20261222"), { uid: "alice", open: { nfc: 999 } }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "cardStats/alice_20261221")));
});

test("your place: the saved place is private to the member and our team, and only the server writes it or the shown part", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, "users/alice"), { uid: "alice", username: "alice", displayName: "Alice", bio: "", avatar: "", social: {}, suspended: false, accountTier: "standard", role: "reader", place: { country: "NG", state: "Lagos" } });
    await setDoc(doc(d, "places/alice"), { uid: "alice", country: "NG", state: "Lagos", city: "Ikeja", show: "state" });
  });
  await assertSucceeds(getDoc(doc(as("alice"), "places/alice")));
  await assertSucceeds(getDoc(doc(as("boss", { admin: true }), "places/alice")));
  await assertFails(getDoc(doc(as("bob"), "places/alice")));
  await assertFails(getDoc(doc(anon(), "places/alice")));
  await assertFails(getDocs(collection(as("bob"), "places")));
  await assertFails(setDoc(doc(as("alice"), "places/alice"), { country: "NG", state: "Lagos", city: "Lekki", show: "city" }));
  await assertFails(updateDoc(doc(as("alice"), "users/alice"), { place: { country: "NG", state: "Lagos", city: "Lekki" } }));
});
