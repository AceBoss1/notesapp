// NotesCube Live, the pure parts (lib/live-destinations.ts; owner, 3 Dec 2026: "build the Live features on that branch"): where a live goes
// out, which chat sources the server accepts from a browser, and reading a LinkedIn post link. Run: npm run test:cube-live → "CUBE LIVE OK".
import assert from "node:assert/strict";
import { acceptedSource, chatSourceOf, cleanDestinations, linkedinPostUrn, showsSources } from "../../lib/live-destinations";

// LinkedIn is only ever on when the server says it is connected, whatever the browser sends.
assert.deepEqual(cleanDestinations({ cube: true, linkedin: true }, false), { cube: true, linkedin: false });
assert.deepEqual(cleanDestinations({ cube: true, linkedin: true }, true), { cube: true, linkedin: true });
assert.deepEqual(cleanDestinations({ cube: "yes", linkedin: 1 }, true), { cube: false, linkedin: false });
assert.deepEqual(cleanDestinations(null, true), { cube: false, linkedin: false });

// A browser can mark its line NotesCube only in a live that goes out to NotesCube; never LinkedIn (only our server writes those).
assert.equal(acceptedSource("cube", { cube: true }), "cube");
assert.equal(acceptedSource("cube", { cube: false }), undefined);
assert.equal(acceptedSource("cube", undefined), undefined);
assert.equal(acceptedSource("linkedin", { cube: true, linkedin: {} }), undefined);
assert.equal(acceptedSource("notesapp", { cube: true }), undefined);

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
