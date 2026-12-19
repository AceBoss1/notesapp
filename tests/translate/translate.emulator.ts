// Translate with Nana on the server (lib/translate-server.ts, lib/voice-note-server.ts, lib/nana-assist.ts's languages) against the
// Firestore emulator. Claude and the speech model are stand-ins that count what we ask of them (no network, no tokens).
// Part of npm run test:translate-server → "TRANSLATE OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { translateSegments } from "../../lib/translate-server";
import { voiceNoteWords, type VoiceDeps } from "../../lib/voice-note-server";
import { LANGUAGES, isLanguage } from "../../lib/nana-assist";
import { NanaError } from "../../lib/nana";
import { PROMPT_NAMES, TRANSLATE_LANGS } from "../../lib/translate";
import { encodeWav } from "../../lib/wav";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
process.env.ANTHROPIC_API_KEY = "sk-ant-test-standin";

let calls = 0;
let broken = 0; // answers to break on purpose, to check the piece-by-piece retry
const asked: string[][] = [];
const nana = {
  now: () => new Date("2026-12-19T12:00:00Z"),
  complete: async (a: { messages: { content: unknown }[] }) => {
    calls++;
    const body = String(a.messages[0].content);
    const lang = /Translate into: ([^(\n]+?)(?: \(|\n)/.exec(body)?.[1] ?? "?";
    const pieces = JSON.parse(body.slice(body.indexOf("{"))) as Record<string, string>;
    asked.push(Object.values(pieces));
    if (broken > 0) { broken--; return { text: "Sorry, here it is: not JSON", refused: false }; }
    return { text: JSON.stringify(Object.fromEntries(Object.entries(pieces).map(([k, v]) => [k, `[${lang}] ${v}`]))), refused: false, usage: { input_tokens: 10, output_tokens: 10 } };
  },
};

(async () => {
  // chats use the same eight languages
  for (const l of TRANSLATE_LANGS) { assert.ok(isLanguage(l)); assert.equal(LANGUAGES[l], PROMPT_NAMES[l]); }

  await db.doc("users/u1").set({ displayName: "Ada", username: "ada", accountTier: "basic" });
  await db.doc("users/u2").set({ displayName: "Bayo", username: "bayo", accountTier: "basic" });

  // first reader: one call for the pieces, empty pieces stay empty and cost nothing
  const a = await translateSegments(db, "u1", ["Five questions", "", "Short answers."], "yo", { shared: true }, nana);
  assert.deepEqual(a.texts, ["[Yorùbá] Five questions", "", "[Yorùbá] Short answers."]);
  assert.equal(a.made, 2); assert.equal(a.kept, 0); assert.equal(calls, 1);
  // another reader in the same language: served from what was kept, no call; one new piece costs one call
  const b = await translateSegments(db, "u2", ["Five questions", "Short answers.", "A new line"], "yo", { shared: true }, nana);
  assert.deepEqual(b.texts, ["[Yorùbá] Five questions", "[Yorùbá] Short answers.", "[Yorùbá] A new line"]);
  assert.equal(b.kept, 2); assert.equal(b.made, 1); assert.equal(calls, 2); assert.deepEqual(asked.at(-1), ["A new line"]);
  // another language is its own translation
  const c = await translateSegments(db, "u2", ["Five questions"], "lg", { shared: true }, nana);
  assert.deepEqual(c.texts, ["[Luganda] Five questions"]); assert.equal(calls, 3);
  // private words are never kept: the same piece is asked again
  await translateSegments(db, "u1", ["See you at 4"], "fr", { shared: false }, nana);
  await translateSegments(db, "u1", ["See you at 4"], "fr", { shared: false }, nana);
  assert.equal(calls, 5);
  const keptDocs = await db.collection("nanaTranslations").get();
  assert.equal(keptDocs.size, 4); // yo ×3, lg ×1; nothing in French
  assert.ok(keptDocs.docs.every((d) => Object.keys(d.data()).sort().join() === "at,expireAt,text,to")); // the translation, never the source or who asked
  // a broken answer for a batch is asked again a piece at a time
  broken = 1;
  const d = await translateSegments(db, "u1", ["One", "Two"], "ha", { shared: true }, nana);
  assert.deepEqual(d.texts, ["[Hausa] One", "[Hausa] Two"]); assert.equal(calls, 5 + 1 + 2);
  // an unknown language is refused before anything is asked
  await assert.rejects(translateSegments(db, "u1", ["Hi"], "de", { shared: true }, nana), (e: unknown) => e instanceof NanaError && /language/.test(e.message));

  // voice notes: the transcript first (in pieces of 30 seconds), kept on the message; a translation from it, kept too
  await db.doc("conversations/c1").set({ participants: ["u1", "u2"] });
  await db.doc("conversations/c1/messages/m1").set({ from: "u2", text: "", attachments: [{ kind: "audio", name: "voice.webm" }] });
  await db.doc("conversations/c1/messages/m2").set({ from: "u2", text: "hi", attachments: [{ kind: "image", name: "a.jpg" }] });
  let heard = 0;
  const voice: VoiceDeps = { ready: true, nana, transcribe: async () => { heard++; return "Habari yako"; } };
  const wav = encodeWav(new Float32Array(16000 * 40));
  const t = await voiceNoteWords(db, "u1", { cid: "c1", mid: "m1", i: 0, mode: "transcript", wav }, voice);
  assert.equal(t.text, "Habari yako Habari yako"); assert.equal(heard, 2); assert.equal(t.fromKept, false);
  const before = calls;
  const en = await voiceNoteWords(db, "u2", { cid: "c1", mid: "m1", i: 0, mode: "en", wav: null }, voice);
  assert.equal(en.text, "[English] Habari yako Habari yako"); assert.equal(heard, 2); assert.equal(calls, before + 1);
  const again = await voiceNoteWords(db, "u1", { cid: "c1", mid: "m1", i: 0, mode: "en", wav: null }, voice);
  assert.equal(again.fromKept, true); assert.equal(calls, before + 1);
  const kept = (await db.doc("conversations/c1/messages/m1").get()).data()!.voiceText;
  assert.deepEqual(kept, { 0: { transcript: "Habari yako Habari yako", en: "[English] Habari yako Habari yako" } });
  // not in the conversation, not a voice note, too long, or no speech service: refused
  const why = async (me: string, input: Partial<Parameters<typeof voiceNoteWords>[2]>, deps = voice) => {
    try { await voiceNoteWords(db, me, { cid: "c1", mid: "m1", i: 0, mode: "transcript", wav, ...input }, deps); return "ok"; } catch (e) { return e instanceof NanaError ? e.status : `other: ${e}`; }
  };
  await db.doc("conversations/c1/messages/m3").set({ from: "u2", text: "", attachments: [{ kind: "audio", name: "long.webm" }] });
  assert.equal(await why("u9", {}), 404);
  assert.equal(await why("u1", { mid: "m2" }), 404);
  assert.equal(await why("u1", { mid: "m3", wav: encodeWav(new Float32Array(16000 * 130)) }), 413);
  assert.equal(await why("u1", { mid: "m3" }, { ...voice, ready: false }), 503);
  assert.equal(await why("u1", { mid: "m3", mode: "de" }), 400);

  console.log("TRANSLATE OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
