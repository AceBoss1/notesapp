// Caption settings (lib/caption-prefs.ts; Adams, 18 Dec 2026, after Android's Caption preference). Pure rules only: cleaning a saved or
// sent choice, the summary line, and the look the players draw with. Run: npm run test:clockit → "CAPTION PREFS OK".
import assert from "node:assert/strict";
import { CAPTION_DEFAULTS, captionLook, captionSummary, cleanCaptionPrefs } from "../../lib/caption-prefs";

// ── Cleaning ──
assert.deepEqual(cleanCaptionPrefs(undefined), CAPTION_DEFAULTS, "nothing saved: the defaults");
assert.deepEqual(cleanCaptionPrefs("x"), CAPTION_DEFAULTS);
assert.equal(CAPTION_DEFAULTS.show, true, "captions show unless turned off, as NotesDrama and Moments did");
assert.equal(CAPTION_DEFAULTS.chosen, false);
const odd = cleanCaptionPrefs({ show: "yes", size: "huge", style: "pink", font: "comic", opacity: 33, position: "left", chosen: "true", extra: 1 });
assert.deepEqual(odd, CAPTION_DEFAULTS, "every unknown value falls back, unknown keys are dropped");
const mine = cleanCaptionPrefs({ show: false, size: "xlarge", style: "yellow-on-blue", font: "serif", opacity: 50, position: "top", chosen: true });
assert.deepEqual(mine, { show: false, size: "xlarge", style: "yellow-on-blue", font: "serif", opacity: 50, position: "top", chosen: true });

// ── Summary (as Android's row) ──
assert.equal(captionSummary({ ...CAPTION_DEFAULTS, style: "white-on-black" }), "Normal / White on black");
assert.equal(captionSummary({ ...CAPTION_DEFAULTS, size: "xlarge" }), "Very large / As the app shows it");
assert.equal(captionSummary({ ...CAPTION_DEFAULTS, show: false }), "Off");

// ── The look ──
const app = captionLook(CAPTION_DEFAULTS);
assert.deepEqual(app, { scale: 1, color: null, background: null, fontFamily: null, shadow: true, place: null }, "the default leaves each app's own look");
const wob = captionLook({ ...CAPTION_DEFAULTS, style: "white-on-black", opacity: 75, size: "large" });
assert.equal(wob.color, "#ffffff");
assert.equal(wob.background, "rgba(0,0,0,0.75)");
assert.equal(wob.scale, 1.25);
assert.equal(wob.shadow, false, "a solid enough box needs no shadow");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, style: "white-on-black", opacity: 25 }).shadow, true, "a faint box keeps the shadow");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, style: "white-on-black", opacity: 0 }).background, null, "no box at 0%");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, style: "black-on-white", opacity: 100 }).background, "rgba(255,255,255,1)");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, style: "white-clear", opacity: 100 }).background, null, "white with no box never gets one");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, style: "yellow-on-black" }).color, "#ffd400");
assert.equal(captionLook({ ...CAPTION_DEFAULTS, size: "small" }).scale, 0.8);
assert.equal(captionLook({ ...CAPTION_DEFAULTS, position: "middle" }).place, "middle");
assert.ok(captionLook({ ...CAPTION_DEFAULTS, font: "mono" }).fontFamily?.includes("monospace"));

console.log("CAPTION PREFS OK");
