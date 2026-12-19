// NotesCube Live, the pure parts (lib/live-destinations.ts; owner, 3 Dec 2026: "build the Live features on that branch"): where a live goes
// out, which chat sources the server accepts from a browser, and reading a LinkedIn post link. Run: npm run test:cube-live → "CUBE LIVE OK".
import assert from "node:assert/strict";
import { acceptedSource, chatSourceOf, cleanDestinations, clockitLiveHref, linkedinPostUrn, onClockit, showsSources, viaClockit } from "../../lib/live-destinations";
import { HIGHLIGHT_SECONDS, activityMarks, highlightCaption, highlightWindow } from "../../lib/live-highlights";

// LinkedIn is only ever on when the server says it is connected, whatever the browser sends.
// ClockIt-Na is on unless the setup says false (Adams, 19 Dec 2026: "by default except a creator unchecked it").
assert.deepEqual(cleanDestinations({ cube: true, linkedin: true }, false), { cube: true, clockit: true, linkedin: false });
assert.deepEqual(cleanDestinations({ cube: true, linkedin: true }, true), { cube: true, clockit: true, linkedin: true });
assert.deepEqual(cleanDestinations({ cube: "yes", linkedin: 1 }, true), { cube: false, clockit: true, linkedin: false });
assert.deepEqual(cleanDestinations(null, true), { cube: false, clockit: true, linkedin: false });
assert.deepEqual(cleanDestinations({ clockit: false }, true), { cube: false, clockit: false, linkedin: false });
assert.equal(cleanDestinations({ clockit: "no" }, true).clockit, true, "only false turns it off");
// A room from before ClockIt-Na was a choice counts as on; one whose host unticked it doesn't.
assert.equal(onClockit({}), true);
assert.equal(onClockit({ clockit: true }), true);
assert.equal(onClockit({ clockit: false }), false);
assert.equal(onClockit(undefined), false, "not a profile live");

// A browser can mark its line NotesCube only in a live that goes out to NotesCube; never LinkedIn (only our server writes those).
assert.equal(acceptedSource("cube", { cube: true }), "cube");
assert.equal(acceptedSource("cube", { cube: false }), undefined);
assert.equal(acceptedSource("cube", undefined), undefined);
assert.equal(acceptedSource("linkedin", { cube: true, linkedin: {} }), undefined);
assert.equal(acceptedSource("notesapp", { cube: true }), undefined);
// ClockIt-Na: a line typed in a live opened from ClockIt-Na keeps its mark unless the host unticked ClockIt-Na.
assert.equal(acceptedSource("clockit", { clockit: true }), "clockit");
assert.equal(acceptedSource("clockit", {}), "clockit");
assert.equal(acceptedSource("clockit", { clockit: false }), undefined);
assert.equal(acceptedSource("clockit", undefined), undefined);
assert.equal(chatSourceOf({ src: "clockit" }), "clockit");
// Marks show once ClockIt-Na was chosen on purpose, not for older lives.
assert.equal(showsSources({ clockit: true }), true);
assert.equal(showsSources({ clockit: false }), false);
// Links from ClockIt-Na into a live, and reading them back.
assert.equal(clockitLiveHref("abc_1"), "/live/abc_1?via=clockit");
assert.equal(viaClockit("?via=clockit"), true);
assert.equal(viaClockit("?from=guest&via=clockit"), true);
assert.equal(viaClockit("?via=clockitx"), false);
assert.equal(viaClockit(""), false);

// ── Highlights (lib/live-highlights.ts) ──
const t0 = "2026-12-19T20:00:00.000Z";
const at = (sec: number) => new Date(Date.parse(t0) + sec * 1000).toISOString();
// Counted per 10 seconds; joins don't count, gifts count more.
const marks = activityMarks([{ at: at(5), ev: "join" }, { at: at(12) }, { at: at(14), ev: "gift" }, { at: at(605) }, { at: at(606) }, { at: at(607), ev: "burst" }, { at: "nonsense" }], t0)!;
assert.equal(marks.step, 10);
assert.equal(marks.w[0], 0);
assert.equal(marks.w[1], 4);
assert.equal(marks.w[60], 6);
assert.equal(activityMarks([{ at: at(3), ev: "join" }], t0), null, "only joins: nothing to go by");
// The busiest stretch, starting a little before it; the recording started 20 seconds after the room.
const w = highlightWindow({ marks, recordingStartedAt: at(20), durationSec: 3600 });
assert.equal(w.busiest, true);
assert.equal(w.start, 570); // the busy step is at 580 s into the recording (600 s into the room)
assert.equal(w.end - w.start, HIGHLIGHT_SECONDS);
// Never past the end, never before the start.
assert.deepEqual(highlightWindow({ marks: { from: t0, step: 10, w: [0, 0, 9] }, recordingStartedAt: t0, durationSec: 60 }), { start: 10, end: 55, busiest: true });
assert.equal(highlightWindow({ marks: { from: t0, step: 10, w: [9] }, recordingStartedAt: at(5), durationSec: 600 }).start, 0);
assert.equal(highlightWindow({ marks: { from: t0, step: 10, w: [9] }, recordingStartedAt: at(60), durationSec: 600 }).busiest, false, "only before the recording: a stretch near the start");
// Nothing kept: a stretch near the start; a replay shorter than a highlight: all of it.
assert.deepEqual(highlightWindow({ marks: null, recordingStartedAt: t0, durationSec: 600 }), { start: 30, end: 30 + HIGHLIGHT_SECONDS, busiest: false });
assert.deepEqual(highlightWindow({ marks, recordingStartedAt: t0, durationSec: 30 }), { start: 0, end: 30, busiest: false });
assert.equal(highlightCaption("Sunday chat"), "Highlight from my live: Sunday chat");

assert.equal(chatSourceOf({}), "notesapp");
assert.equal(chatSourceOf({ src: "cube" }), "cube");
assert.equal(chatSourceOf({ src: "linkedin" }), "linkedin");
assert.equal(chatSourceOf({ src: "other" }), "notesapp");
assert.equal(showsSources(undefined), false);
assert.equal(showsSources({}), false);
assert.equal(showsSources({ cube: true }), true);
assert.equal(showsSources({ linkedin: {} }), true);

assert.equal(linkedinPostUrn("https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/"), "urn:li:activity:7212345678901234567");
assert.equal(linkedinPostUrn("https://www.linkedin.com/feed/update/urn%3Ali%3AugcPost%3A7212345678901234567"), "urn:li:ugcPost:7212345678901234567");
assert.equal(linkedinPostUrn("urn:li:share:123456"), "urn:li:share:123456");
assert.equal(linkedinPostUrn("https://example.com/not-a-post"), null);
assert.equal(linkedinPostUrn(undefined), null);

console.log("CUBE LIVE OK");
