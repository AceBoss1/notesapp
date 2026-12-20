// The contact info panel's pure parts: chat lock (lib/chat-lock.ts) and Translate messages (lib/chat-translate.ts).
// Part of npm run test:chat → "CHAT PANEL OK".
import assert from "node:assert/strict";
import { codeProblem, isCodeShape, mayReset, parseState, splitLocked, waitAfter, waitLeft, withChat, isLocked, toHex, fromHex, type ChatLockState } from "../../lib/chat-lock";
import { CHAT_TRANSLATE_MAX, cleanRequest, differs, keptTranslation, textHash, toTranslate, wordsOf } from "../../lib/chat-translate";

// ── chat lock ──
assert.ok(isCodeShape("2580") && isCodeShape("19283746") && !isCodeShape("123") && !isCodeShape("123456789") && !isCodeShape("12a4"));
assert.equal(codeProblem("2580"), null);
assert.match(codeProblem("12") ?? "", /4 to 8 numbers/);
for (const easy of ["0000", "1111", "1234", "4321", "123456", "98765", "8901"]) assert.match(codeProblem(easy) ?? "", /harder to guess/, easy);
assert.match(codeProblem("2580", "2581") ?? "", /aren't the same/);
assert.equal(codeProblem("2580", "2580"), null);
// waits: none for the first four wrong codes, then 30 s doubling, at most 15 minutes
assert.deepEqual([1, 4, 5, 6, 7, 20].map(waitAfter), [0, 0, 30_000, 60_000, 120_000, 900_000]);
const now = Date.parse("2026-12-19T16:00:00Z");
assert.equal(waitLeft({ waitUntil: "2026-12-19T16:00:30Z" }, now), 30_000);
assert.equal(waitLeft({ waitUntil: "2026-12-19T15:59:00Z" }, now), 0);
assert.equal(waitLeft({}, now), 0);
// Forgot the code: only within 15 minutes of a sign-in made after the code was set
const set = { setAt: "2026-12-19T10:00:00Z" };
assert.equal(mayReset(set, "2026-12-19T15:50:00Z", now), true);
assert.equal(mayReset(set, "2026-12-19T15:40:00Z", now), false, "too long ago");
assert.equal(mayReset({ setAt: "2026-12-19T15:55:00Z" }, "2026-12-19T15:50:00Z", now), false, "signed in before the code was set");
assert.equal(mayReset(set, undefined, now), false);
// locking and the inbox
const st: ChatLockState = { v: 1, salt: "00", hash: "ab", setAt: set.setAt, cids: [] };
const s2 = withChat(withChat(st, "a_b", true), "g_1", true);
assert.deepEqual(s2.cids, ["a_b", "g_1"]);
assert.deepEqual(withChat(s2, "a_b", true).cids, ["g_1", "a_b"], "no repeats");
assert.deepEqual(withChat(s2, "a_b", false).cids, ["g_1"]);
assert.ok(isLocked(s2, "g_1") && !isLocked(s2, "x") && !isLocked(null, "g_1") && !isLocked(s2, undefined));
const rows = [{ id: "a_b" }, { id: "c_d" }, { id: "g_1" }];
assert.deepEqual(splitLocked(rows, s2), { open: [{ id: "c_d" }], locked: [{ id: "a_b" }, { id: "g_1" }] });
assert.deepEqual(splitLocked(rows, null), { open: rows, locked: [] });
// what's kept on the device is read back carefully
assert.deepEqual(parseState(JSON.stringify(s2)), s2);
assert.equal(parseState("nonsense"), null);
assert.equal(parseState(JSON.stringify({ ...s2, v: 2 })), null);
assert.deepEqual(parseState(JSON.stringify({ ...s2, cids: ["ok", "bad/path", ""] }))?.cids, ["ok"]);
assert.equal(toHex(fromHex("00ff10")), "00ff10");

// ── Translate messages ──
assert.equal(textHash("hello"), textHash("hello"));
assert.notEqual(textHash("hello"), textHash("hello!"));
assert.match(textHash(""), /^[0-9a-f]{8}$/);
const msg = (id: string, from: string, text: string, extra: Record<string, unknown> = {}) => ({ id, from, text, ...extra });
assert.equal(wordsOf(msg("1", "x", "**Hi** _there_")), "Hi there");
assert.equal(wordsOf(msg("1", "x", "gone", { deleted: { at: "t" } })), "");
assert.equal(wordsOf(msg("1", "x", "", { call: {} })), "");
assert.equal(wordsOf(msg("1", "x", "topic", { scheduledCall: {} })), "");
// a kept translation counts only for the words it was made from
const m1 = msg("1", "them", "Good morning", { nanaText: { yo: { h: textHash("Good morning"), text: "Ẹ káàárọ̀" } } });
assert.equal(keptTranslation(m1, "yo"), "Ẹ káàárọ̀");
assert.equal(keptTranslation(m1, "ig"), null);
assert.equal(keptTranslation({ ...m1, text: "Good morning all" }, "yo"), null, "edited since");
assert.ok(differs("Ẹ káàárọ̀", "Good morning"));
assert.ok(!differs("Good morning!", "good  morning"), "the same words back: nothing to show");
// which need translating: theirs, newest first, not asked before, at most CHAT_TRANSLATE_MAX
const list = [msg("a", "me", "mine"), m1, msg("b", "them", "How far?"), msg("c", "them", ""), msg("d", "them", "See you", { deleted: { at: "t" } }), msg("e", "them", "Later")];
assert.deepEqual(toTranslate(list, "me", "yo", new Set()), ["e", "b"]);
assert.deepEqual(toTranslate(list, "me", "yo", new Set(["yo:e"])), ["b"]);
assert.deepEqual(toTranslate(list, "me", "ig", new Set(["yo:e"])), ["e", "b", "1"]);
const many = Array.from({ length: 80 }, (_, i) => msg(`m${i}`, "them", `line ${i}`));
const picked = toTranslate(many, "me", "fr", new Set());
assert.equal(picked.length, CHAT_TRANSLATE_MAX);
assert.equal(picked[0], "m79");
// the request, checked
assert.deepEqual(cleanRequest({ messageIds: ["a", "a", "b", "x/y", ""], to: "ha" }), { ids: ["a", "b"], to: "ha" });
assert.equal(cleanRequest({ messageIds: ["a"], to: "de" }), null);
assert.equal(cleanRequest({ messageIds: [], to: "ha" }), null);
assert.equal(cleanRequest({ messageIds: Array.from({ length: CHAT_TRANSLATE_MAX + 1 }, (_, i) => `m${i}`), to: "ha" }), null);
assert.equal(cleanRequest(null), null);

console.log("CHAT PANEL OK");
