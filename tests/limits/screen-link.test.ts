// A live's finished picture on one screen (lib/screen-link.ts): the keys, what the hall sees when a camera is picked or the internet drops, and
// what OBS's computer needs. Run: npm run test:limits → "ALL OK".
import assert from "node:assert/strict";
import { SCREEN_GONE_MS, SCREEN_KEY, SCREEN_MOST, camsFor, isLocal, isScreenUse, obsUpload, screenOpen, shownOn } from "../../lib/screen-link";

assert.ok(SCREEN_KEY.test("abcdefghijkmnpqrstuvwxyz") && !SCREEN_KEY.test("abc") && !SCREEN_KEY.test("../abcdefghijkmnpqrstuvw"));
assert.ok(isScreenUse("obs") && !isScreenUse("everyone"));
assert.deepEqual(SCREEN_MOST, { screen: "full", centre: "full", obs: "big" }, "OBS gets 720p cameras: it does the enlarging");
const now = Date.now();
assert.ok(screenOpen(new Date(now - 1_000).toISOString(), now) && !screenOpen(new Date(now - SCREEN_GONE_MS).toISOString(), now) && !screenOpen(undefined, now));

const stage = [{ uid: "h", name: "Desk" }, { uid: "v", name: "Bola" }], local = [{ uid: "local:1", name: "Stage camera" }, { uid: "local:2", name: "Hall camera" }];
const cams = camsFor(local, stage);
assert.deepEqual(cams.map((c) => [c.uid, c.local]), [["local:1", true], ["local:2", true], ["h", false], ["v", false]], "plugged-in cameras get the first keys, so they don't move when someone joins");
assert.ok(isLocal("local:1") && !isLocal("h"));
assert.equal(camsFor(local, Array.from({ length: 12 }, (_, i) => ({ uid: `u${i}`, name: "" }))).length, 9);
assert.deepEqual(shownOn("", cams, false), { solo: null, standIn: false }, "the producer's programme");
assert.deepEqual(shownOn("v", cams, false), { solo: "v", standIn: false });
assert.deepEqual(shownOn("local:2", cams, false), { solo: "local:2", standIn: false });
assert.deepEqual(shownOn("gone", cams, false), { solo: null, standIn: false }, "a camera that left gives the picture back");
assert.deepEqual(shownOn("", cams, true), { solo: "local:1", standIn: true }, "no internet: a plugged-in camera takes its place");
assert.deepEqual(shownOn("v", cams, true), { solo: "local:1", standIn: true });
assert.deepEqual(shownOn("local:2", cams, true), { solo: "local:2", standIn: false }, "one already on screen stays");
assert.deepEqual(shownOn("v", camsFor([], stage), true), { solo: "v", standIn: false }, "with none plugged in, the last picture stays");
assert.deepEqual([obsUpload(1), obsUpload(3)], [9, 25]);
console.log("ALL OK");
