// Translate with Nana (lib/translate.ts: languages, pieces, batches, the numbered answer, journals' blocks, captions), the WAV encoder
// and splitter (lib/wav.ts), and the NKENNEAi client (lib/nkenne.ts, still used for replay transcripts). No network, no tokens.
// Run: npm run test:translate → "ALL OK".
import assert from "node:assert/strict";
import {
  TRANSLATE_ENGINE, TRANSLATE_LANGS, TRANSLATE_LANGUAGES, PROMPT_NAMES, MAX_SOURCE_CHARS, REQUEST_MAX_CHARS, SEGMENT_MAX, batches, blocksOf, cleanSegments, isTranslateLang,
  numbered, parseNumbered, plainInline, sourceOf, translateTask, vttCues, vttOf,
} from "../../lib/translate";
import { NkenneError, cleanKey, isFirewallPage, speak, transcribe, translateSpeech, translateText, voices } from "../../lib/nkenne";
import { encodeWav, resample, splitWav, wavSeconds } from "../../lib/wav";

(async () => {
  // the eight languages Adams asked for, in one list, used by chats too
  assert.deepEqual(TRANSLATE_LANGS, ["en", "pcm", "yo", "ig", "ha", "sw", "lg", "fr"]);
  assert.equal(TRANSLATE_LANGUAGES.lg, "Luganda"); assert.equal(TRANSLATE_LANGUAGES.sw, "Kiswahili"); assert.equal(TRANSLATE_LANGUAGES.fr, "French");
  for (const l of TRANSLATE_LANGS) { assert.ok(isTranslateLang(l)); assert.ok(PROMPT_NAMES[l].length > 3); }
  assert.ok(!isTranslateLang("de")); assert.ok(!isTranslateLang("toString")); assert.ok(!isTranslateLang(undefined));
  assert.match(translateTask("lg", ["Hello"]), /Luganda/);
  for (const l of TRANSLATE_LANGS) assert.equal(TRANSLATE_ENGINE[l], "claude", `${l} is translated by Claude today`);

  // pieces: trimmed, cut at SEGMENT_MAX; nothing, too many or too much is refused
  assert.deepEqual(cleanSegments([" Hi ", "", 3]), ["Hi", "", "3"]);
  assert.equal(cleanSegments([]), null); assert.equal(cleanSegments(["", "  "]), null); assert.equal(cleanSegments("hi"), null);
  assert.equal(cleanSegments(["x".repeat(SEGMENT_MAX + 50)])![0].length, SEGMENT_MAX);
  assert.equal(cleanSegments(Array.from({ length: 20 }, () => "y".repeat(SEGMENT_MAX))), null, `over ${REQUEST_MAX_CHARS} characters`);

  // batches by size, in order; a single long piece is a batch of its own
  assert.deepEqual(batches(["aaaa", "bbbb", "cc", "dddddddd"], 8), [[0, 1], [2], [3]]);
  assert.deepEqual(batches(["a"], 8), [[0]]);

  // the numbered answer: keys 1..n, extra words around it ignored, a missing or wrong key is a failure
  assert.equal(numbered(["A", "B\nC"]), JSON.stringify({ 1: "A", 2: "B\nC" }));
  assert.deepEqual(parseNumbered('Here you go: {"1": " Bawo ", "2": "Ẹ ṣé"}', 2), ["Bawo", "Ẹ ṣé"]);
  assert.equal(parseNumbered('{"1": "Bawo"}', 2), null); assert.equal(parseNumbered("no json", 1), null); assert.equal(parseNumbered('{"1": 3}', 1), null); assert.equal(parseNumbered('["a"]', 1), null);

  // journals: Markdown to words only; links keep their text, images and code go, headings/lists/quotes keep their kind
  assert.equal(plainInline("Read **this** and [the guide](https://x.ng/a) ![pic](a.png) `npm i`"), "Read this and the guide npm i");
  const md = "# Five questions\n\nShort, honest answers\nfrom three therapists.\n\n- Ask about fees\n- Ask about *time*\n\n> Be kind to yourself\n\n```\ncode here\n```\n\n![x](y.png)\n\n---\n\n## The first session";
  assert.deepEqual(blocksOf(md), [
    { kind: "h1", text: "Five questions" }, { kind: "p", text: "Short, honest answers from three therapists." },
    { kind: "li", text: "Ask about fees" }, { kind: "li", text: "Ask about time" }, { kind: "quote", text: "Be kind to yourself" }, { kind: "h2", text: "The first session" },
  ]);
  const long = sourceOf("T", Array.from({ length: 50 }, () => "word ".repeat(100)).join("\n\n"));
  assert.equal(long.cut, true); assert.ok(long.blocks.reduce((n, b) => n + b.text.length, 0) <= MAX_SOURCE_CHARS);

  // captions: times kept, tags dropped, cues with no words skipped; written back as WebVTT
  const cues = vttCues("WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\n<c>Hello</c> everyone\n\n00:00:04.000 --> 00:00:05.000\n\n\n00:00:05.000 --> 00:00:07.000 align:start\nWelcome back");
  assert.deepEqual(cues, [{ start: "00:00:01.000", end: "00:00:03.500", text: "Hello everyone" }, { start: "00:00:05.000", end: "00:00:07.000", text: "Welcome back" }]);
  assert.equal(vttOf([{ start: "00:00:01.000", end: "00:00:02.000", text: "Ẹ kú àbọ̀ --> wa" }]), "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nẸ kú àbọ̀ → wa\n");
  assert.deepEqual(vttCues(vttOf(cues)), cues);

  // the client: the documented paths, headers and bodies; NKENNEAi's errors become messages a member can read
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (status: number, body: BodyInit, type = "application/json") => (async (url: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(url), init: init! }); return new Response(body, { status, headers: { "content-type": type } }); }) as typeof fetch;
  const cfg = (f: typeof fetch) => ({ key: "test-key", fetch: f });
  assert.equal(await translateText(cfg(fake(200, JSON.stringify({ translatedText: "Habari" }))), "Hello", "English", "Swahili"), "Habari");
  assert.equal(calls[0].url, "https://developers-api.nkenne.ai/api/translate/with-api-key");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "test-key");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { text: "Hello", fromLanguage: "English", toLanguage: "Swahili" });
  await assert.rejects(translateText(cfg(fake(401, JSON.stringify({ error: "Unauthorized" }))), "Hi", "English", "Swahili"), (e: unknown) => e instanceof NkenneError && e.status === 401 && /refused our key/.test(e.message));
  await assert.rejects(translateText(cfg(fake(200, "<html>")), "Hi", "English", "Swahili"), /couldn't read/);
  // other answer shapes are read; an answer with no text is a failure (502) that keeps what came back
  for (const body of [{ translated_text: "Habari" }, { data: { translatedText: "Habari" } }, { result: "Habari" }, { translation: "Habari" }])
    assert.equal(await translateText(cfg(fake(200, JSON.stringify(body))), "Hello", "English", "Swahili"), "Habari", JSON.stringify(body));
  await assert.rejects(translateText(cfg(fake(200, JSON.stringify({ status: "ok", tokens: 3 }))), "Hi", "English", "Swahili"), (e: unknown) => e instanceof NkenneError && e.status === 502 && /came back empty/.test(e.message) && /tokens/.test(e.detail));
  await assert.rejects(translateText(cfg(fake(200, "{}")), "Hi", "English", "English"), /two different/);
  const sp = await speak(cfg(fake(200, new Uint8Array([1, 2, 3]), "audio/mpeg")), "Habari", "swahili_female_1");
  assert.equal(sp.type, "audio/mpeg"); assert.equal(sp.bytes.byteLength, 3);
  assert.match(calls.at(-1)!.url, /\/api\/tts\/v1\/swahili\/with-api-key$/);
  await assert.rejects(speak(cfg(fake(200, "{}")), "Habari"), /can't play/);
  const vs = await voices(cfg(fake(200, JSON.stringify({ default_voice: "swahili_female_1", voices: [{ id: "swahili_male_1", name: "M", gender: "Male" }] }))));
  assert.equal(vs.defaultVoice, "swahili_female_1"); assert.equal(vs.voices[0].id, "swahili_male_1");
  const wav = new Blob([encodeWav(new Float32Array(16000))], { type: "audio/wav" });
  assert.deepEqual(await transcribe(cfg(fake(200, JSON.stringify({ text: "Habari", duration: 1 }))), wav, "swahili"), { text: "Habari", duration: 1 });
  assert.match(calls.at(-1)!.url, /\/api\/stt\/v1\/swahili\/with-api-key$/); assert.ok(calls.at(-1)!.init.body instanceof FormData);
  assert.equal(await translateSpeech(cfg(fake(200, JSON.stringify({ translated_text: "Hello" }))), wav, "swahili-to-english"), "Hello");
  assert.match(calls.at(-1)!.url, /\/api\/st\/v1\/swahili-to-english\/with-api-key$/);
  await assert.rejects(transcribe(cfg(fake(413, "{}")), wav, "swahili"), /too long/);
  await assert.rejects(transcribe(cfg((async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch), wav, "swahili"), (e: unknown) => e instanceof NkenneError && e.status === 0);

  // WAV: 16 kHz mono 16-bit, its length read back, and cut into pieces for the speech model
  const w = encodeWav(resample(new Float32Array(48000 * 2), 48000));
  assert.equal(wavSeconds(w), 2); assert.equal(wavSeconds(new ArrayBuffer(10)), null); assert.equal(wavSeconds(new TextEncoder().encode("x".repeat(60)).buffer), null);
  const seventy = encodeWav(new Float32Array(16000 * 70).map((_, i) => Math.sin(i / 10) * 0.5));
  const pieces = splitWav(seventy, 30);
  assert.deepEqual(pieces.map((p) => wavSeconds(p)), [30, 30, 10]);
  assert.deepEqual(splitWav(new ArrayBuffer(8)), []);

  for (const v of ["nk_live_abc123", " nk_live_abc123\n", "\"nk_live_abc123\"", "Bearer nk_live_abc123", "'nk_live_abc123' "]) assert.equal(cleanKey(v), "nk_live_abc123", `key ${JSON.stringify(v)}`);
assert.equal(cleanKey(undefined), "");
assert.ok(isFirewallPage(403, "<!DOCTYPE html><html lang=\"en-US\"><head><title>Just a moment...</title>")); assert.ok(isFirewallPage(403, "", "challenge"));
assert.ok(!isFirewallPage(403, "{\"message\":\"Forbidden\"}")); assert.ok(!isFirewallPage(401, "<title>Just a moment</title>"));
console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
