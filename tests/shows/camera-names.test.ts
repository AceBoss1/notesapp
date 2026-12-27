// Media Studio Pro camera names (owner, 27 Dec 2026): cameras carry no names; names are saved ahead and shown or taken off. Run: npm run test:camera-names.
import assert from "node:assert/strict";
import { DEFAULT_STUDIO, STRAPS_MAX, applyStudioPatch, studioOf } from "../../lib/studio";

const opts = { file: () => "", stage: ["host", "c1", "c2"] };
const ok = (r: ReturnType<typeof applyStudioPatch>) => { if (!r.ok) throw new Error(r.error); return r.studio; };

assert.equal(DEFAULT_STUDIO.tileNames, true); // the basic studio is unchanged
assert.equal(studioOf({ studio: {} }).tileNames, true);
assert.equal(studioOf({ studio: { tileNames: false } }).tileNames, false);
let s = ok(applyStudioPatch(DEFAULT_STUDIO, { tileNames: false }, opts));
assert.equal(s.tileNames, false);

// Saving names: cleaned, each id once, nameless dropped, at most STRAPS_MAX.
s = ok(applyStudioPatch(s, { straps: [{ id: "a", name: " Pastor Ade\n", role: "Senior pastor", cam: "c1" }, { id: "a", name: "Dup", role: "", cam: "" }, { id: "b", name: "", role: "x", cam: "" }] }, opts));
assert.deepEqual(s.straps, [{ id: "a", name: "Pastor Ade", role: "Senior pastor", cam: "c1" }]);
assert.equal(ok(applyStudioPatch(s, { straps: Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, name: `N${i}`, role: "", cam: "" })) }, opts)).straps.length, STRAPS_MAX);
assert.equal(applyStudioPatch(s, { straps: "nope" }, opts).ok, false);

// Showing one: a name strap with that name, remembering its camera; taking it off.
s = ok(applyStudioPatch(s, { strap: "a" }, opts));
assert.deepEqual([s.lower.on, s.lower.style, s.lower.name, s.lower.role, s.strapCam], [true, "name", "Pastor Ade", "Senior pastor", "c1"]);
assert.equal(applyStudioPatch(s, { strap: "zz" }, opts).ok, false);
const off = ok(applyStudioPatch(s, { strap: "" }, opts));
assert.deepEqual([off.lower.on, off.strapCam], [false, ""]);
// Typing a lower third by hand unties it from the camera.
assert.equal(ok(applyStudioPatch(s, { lower: { head: "Sermon", on: true } }, opts)).strapCam, "");

console.log("CAMERA NAMES OK");
