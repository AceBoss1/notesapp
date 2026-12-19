// The contact info panel's server parts against the Firestore emulator: groups in common and groups to add someone to
// (lib/contact-info-server.ts), and Translate messages (lib/chat-translate-server.ts), with Claude as a stand-in that counts calls.
// Part of npm run test:messages → "CHAT PANEL SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { MessageError } from "../../lib/messages-server";
import { contactInfo } from "../../lib/contact-info-server";
import { translateChatMessages } from "../../lib/chat-translate-server";
import { textHash } from "../../lib/chat-translate";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
process.env.ANTHROPIC_API_KEY = "sk-ant-test-standin";
const rejects = (p: Promise<unknown>, status: number) =>
  assert.rejects(p, (e: unknown) => e instanceof MessageError && e.status === status ? true : (console.error(e), false));

let calls = 0;
const nana = {
  now: () => new Date("2026-12-19T16:00:00Z"),
  complete: async (a: { messages: { content: unknown }[] }) => {
    calls++;
    const body = String(a.messages[0].content);
    const pieces = JSON.parse(body.slice(body.indexOf("{"))) as Record<string, string>;
    return { text: JSON.stringify(Object.fromEntries(Object.entries(pieces).map(([k, v]) => [k, `[yo] ${v}`]))), refused: false, usage: { input_tokens: 10, output_tokens: 10 } };
  },
};

(async () => {
  for (const [u, name] of [["pa", "Ada Obi"], ["pb", "Bayo Ade"], ["pc", "Chidi Eze"], ["pd", "Dami Ola"]]) await db.doc(`users/${u}`).set({ username: u, displayName: name, accountTier: "basic" });
  const dm = "pa_pb";
  await db.doc(`conversations/${dm}`).set({ participants: ["pa", "pb"], createdAt: "2026-12-19T09:00:00Z" });
  const g = (id: string, title: string, members: string[], admins: string[], extra: Record<string, unknown> = {}) =>
    db.doc(`conversations/${id}`).set({ kind: "group", scope: "public", title, participants: members, adminUids: admins, createdBy: admins[0], createdAt: "2026-12-19T09:00:00Z", ...extra });
  await g("g_both", "Book club", ["pa", "pb", "pc", "pd"], ["pc"]);
  await g("g_both2", "Agege runners", ["pa", "pb"], ["pb"]);
  await g("g_mine", "Lagos coaches", ["pa", "pc"], ["pa"]);
  await g("g_notadmin", "Choir", ["pa", "pd"], ["pd"]);
  await g("g_banned", "Old team", ["pa"], ["pa"], { bannedUids: ["pb"] });
  await g("g_team", "Staff", ["pa"], ["pa"], { scope: "team" });
  await g("g_other", "Not yours", ["pb", "pc"], ["pb"]);

  // groups in common, by name, each with them first and you last; groups you could add them to
  const info = await contactInfo(db, "pa", dm);
  assert.deepEqual(info.common.map((c) => c.id), ["g_both2", "g_both"]);
  assert.deepEqual(info.common.find((c) => c.id === "g_both")?.names, ["Bayo", "Chidi", "Dami", "You"]);
  assert.deepEqual(info.common.find((c) => c.id === "g_both2")?.names, ["Bayo", "You"]);
  assert.equal(info.common.find((c) => c.id === "g_both")?.members, 4);
  assert.deepEqual(info.addable.map((c) => c.id), ["g_mine"], "only where you're an admin, they aren't in or banned, and not a team room");
  // the other side sees the same groups in common
  assert.deepEqual((await contactInfo(db, "pb", dm)).common.map((c) => c.id), ["g_both2", "g_both"]);
  // only someone in the chat, only a one-to-one chat, never a child profile
  await rejects(contactInfo(db, "pc", dm), 404);
  await rejects(contactInfo(db, "pa", "g_both"), 400);
  await rejects(contactInfo(db, "kid_abc", dm), 403);

  // Translate messages: only the other person's words, one call, kept on each message with the fingerprint of its words
  const msg = (id: string, from: string, text: string, extra: Record<string, unknown> = {}) => db.doc(`conversations/${dm}/messages/${id}`).set({ from, text, createdAt: `2026-12-19T10:0${id.slice(-1)}:00Z`, ...extra });
  await msg("m1", "pb", "Good **morning**");
  await msg("m2", "pb", "How far?");
  await msg("m3", "pa", "My own words");
  await msg("m4", "pb", "gone", { deleted: { at: "x" } });
  const r = await translateChatMessages(db, "pa", dm, ["m1", "m2", "m3", "m4", "missing"], "yo", nana);
  assert.deepEqual(r.texts, { m1: "[yo] Good morning", m2: "[yo] How far?" });
  assert.equal(r.made, 2); assert.equal(calls, 1);
  const kept = (await db.doc(`conversations/${dm}/messages/m1`).get()).data()?.nanaText?.yo;
  assert.deepEqual({ h: kept.h, text: kept.text }, { h: textHash("Good morning"), text: "[yo] Good morning" });
  assert.equal((await db.doc(`conversations/${dm}/messages/m3`).get()).data()?.nanaText, undefined, "your own words are left alone");
  // asked again: served from the messages, no call
  const again = await translateChatMessages(db, "pa", dm, ["m1", "m2"], "yo", nana);
  assert.equal(again.made, 0); assert.equal(calls, 1);
  assert.equal(again.texts.m2, "[yo] How far?");
  // an edited message is translated afresh
  await db.doc(`conversations/${dm}/messages/m2`).update({ text: "How far, my guy?" });
  const edited = await translateChatMessages(db, "pa", dm, ["m2"], "yo", nana);
  assert.equal(edited.texts.m2, "[yo] How far, my guy?"); assert.equal(calls, 2);
  // private words never go in the shared store
  assert.equal((await db.collection("nanaTranslations").get()).size, 0);
  // only someone in the chat, never a child profile
  await rejects(translateChatMessages(db, "pc", dm, ["m1"], "yo", nana), 404);
  await rejects(translateChatMessages(db, "kid_abc", dm, ["m1"], "yo", nana), 403);
  console.log("CHAT PANEL SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
