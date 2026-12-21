// Admin → Leads replies against the Firestore emulator (lib/lead-replies-server.ts): answering as the #NotesApp team goes to the member's
// Messages from @na-notesapp, answering as yourself is an ordinary message from your account (so it's in your own Messages), and anyone
// Messages can't reach from that sender (not a member, under 18, blocked) gets an email. Every answer is kept on the lead.
// Run: npm run test:leads
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const L = await import("../../lib/lead-replies-server");
  const { LeadError } = await import("../../lib/leads-server");
  const { conversationId } = await import("../../lib/messages-rules");
  const { OFFICIAL_UID } = await import("../../lib/official-account");
  const refused = async (p: Promise<unknown>, status: number) => assert.rejects(p, (e: unknown) => e instanceof LeadError && e.status === status);
  const at = (m: number) => new Date(Date.parse("2026-12-19T09:00:00Z") + m * 60_000);
  const emails: { to: string; subject: string; text: string }[] = [];
  let emailWorks = true;
  const accounts: Record<string, string> = { "ada@x.test": "ada", "teen@x.test": "teen1", "kemi@x.test": "care" };
  const deps = { findUid: async (e: string) => accounts[e] ?? null, send: async (m: { to: string; subject: string; text: string }) => { if (!emailWorks) return false; emails.push(m); return true; } };
  const kemi = { uid: "care", name: "Kemi Ade" };
  const lead = (id: string, o: Record<string, unknown>) => db.doc(`leads/${id}`).set({ category: "support", message: "My order is late.", status: "new", createdAt: at(-60).toISOString(), ...o });
  const chat = async (a: string, b: string) => (await db.collection(`conversations/${conversationId(a, b)}/messages`).get()).docs.map((d) => d.data() as { from: string; text: string });
  const replies = async (id: string) => ((await db.doc(`leads/${id}`).get()).data()?.replies ?? []) as { as: string; via: string; byName: string; text: string; conversationId?: string }[];

  await db.doc("users/care").set({ username: "kemi", displayName: "Kemi Ade", avatar: "" });
  await db.doc("users/ada").set({ username: "ada", displayName: "Ada Obi", avatar: "" });
  await db.doc("users/teen1").set({ username: "teeny", displayName: "Teeny", avatar: "", teen: true });
  await lead("l1", { name: "Ada Obi", email: "ada@x.test" }); // a member, found by email
  await lead("l2", { name: "Visitor Person", email: "visitor@x.test", category: "anya" }); // no account
  await lead("l3", { name: "Teeny", email: "teen@x.test" }); // under 18
  await lead("l4", { name: "Kemi Ade", email: "kemi@x.test", uid: "care" }); // the staff member's own
  await lead("l5", { name: "Kid", email: "", uid: "kid_abc" }); // a child profile: never messaged, and no email

  // A member: both ways by Messages.
  let o = await L.leadReplyOptions(db, "l1", "care", deps);
  assert.deepEqual([o.member, o.team.via, o.me.via], [true, "messages", "messages"]);
  const t = await L.replyToLead(db, "l1", kemi, { as: "team", text: "Hello Ada, we're on it." }, deps, at(0));
  assert.deepEqual([t.reply.as, t.reply.via, t.reply.byName, t.reply.conversationId], ["team", "messages", "Kemi Ade", conversationId(OFFICIAL_UID, "ada")]);
  assert.ok((await chat(OFFICIAL_UID, "ada")).some((m) => m.from === OFFICIAL_UID && m.text === "About your message to #NotesApp (General support):\n\nHello Ada, we're on it."));
  assert.equal((await db.doc("leads/l1").get()).data()?.status, "read", "answering a new lead marks it read");
  const m = await L.replyToLead(db, "l1", kemi, { as: "me", text: "Kemi here, it ships today." }, deps, at(1));
  assert.deepEqual([m.reply.via, m.reply.conversationId, m.note], ["messages", conversationId("care", "ada"), "Sent. The chat is in your Messages."]);
  assert.ok((await chat("care", "ada")).some((x) => x.from === "care" && x.text.endsWith("Kemi here, it ships today.")), "the chat is Kemi's own");
  assert.deepEqual((await replies("l1")).map((r) => [r.as, r.via]), [["team", "messages"], ["me", "messages"]]);
  assert.equal(emails.length, 0);

  // No account: email, from the team or from you, with the start of what they wrote; nothing in anyone's Messages.
  o = await L.leadReplyOptions(db, "l2", "care", deps);
  assert.deepEqual([o.member, o.team.via, o.me.via], [false, "email", "email"]);
  const e1 = await L.replyToLead(db, "l2", kemi, { as: "me", text: "Thanks for your interest in Anya." }, deps, at(2));
  assert.equal(e1.reply.via, "email");
  assert.deepEqual([emails[0].to, emails[0].subject], ["visitor@x.test", "Kemi Ade at #NotesApp answered your message"]);
  assert.ok(emails[0].text.startsWith("Hello Visitor,\n\nThanks for your interest in Anya.\n\nKemi Ade\n#NotesApp") && emails[0].text.endsWith("You wrote:\nMy order is late."));
  // When the email can't go, nothing is recorded and the page hears why.
  emailWorks = false;
  await refused(L.replyToLead(db, "l2", kemi, { as: "team", text: "Hello again" }, deps, at(3)), 502);
  emailWorks = true;
  assert.equal((await replies("l2")).length, 1);

  // Under 18: the team answers by email; you by email too until they follow you, then by Messages.
  o = await L.leadReplyOptions(db, "l3", "care", deps);
  assert.deepEqual([o.team.via, o.me.via], ["email", "email"]);
  await L.replyToLead(db, "l3", kemi, { as: "team", text: "Thanks for writing." }, deps, at(4));
  assert.equal(emails.at(-1)!.to, "teen@x.test");
  assert.ok(!(await db.doc(`conversations/${conversationId(OFFICIAL_UID, "teen1")}`).get()).exists);
  await db.doc("follows/teen1_kemi").set({ createdAt: at(5).toISOString() });
  assert.equal((await L.leadReplyOptions(db, "l3", "care", deps)).me.via, "messages");
  assert.equal((await L.leadReplyOptions(db, "l3", "care", deps)).team.via, "email");

  // Blocked @na-notesapp: the team's answer goes by email.
  await db.doc(`dmBlocks/ada_${OFFICIAL_UID}`).set({ at: at(6).toISOString() });
  assert.equal((await L.leadReplyOptions(db, "l1", "care", deps)).team.via, "email");
  // Blocked you: yours goes by email.
  await db.doc("dmBlocks/ada_care").set({ at: at(6).toISOString() });
  assert.equal((await L.leadReplyOptions(db, "l1", "care", deps)).me.via, "email");

  // Your own lead: only as the team. A child profile is never messaged, and with no email it can't be answered.
  assert.equal((await L.leadReplyOptions(db, "l4", "care", deps)).me.via, null);
  await refused(L.replyToLead(db, "l4", kemi, { as: "me", text: "x" }, deps), 409);
  o = await L.leadReplyOptions(db, "l5", "care", deps);
  assert.deepEqual([o.member, o.team.via, o.me.via], [false, null, null]);
  await refused(L.replyToLead(db, "l5", kemi, { as: "team", text: "x" }, deps), 409);

  await refused(L.replyToLead(db, "l1", kemi, { as: "hr", text: "x" }, deps), 400);
  await refused(L.replyToLead(db, "l1", kemi, { as: "team", text: "   " }, deps), 400);
  await refused(L.replyToLead(db, "nope", kemi, { as: "team", text: "x" }, deps), 404);
  await refused(L.replyToLead(db, "../x", kemi, { as: "team", text: "x" }, deps), 400);

  console.log("LEAD REPLIES OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
