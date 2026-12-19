// Disappearing messages, the pure parts (lib/disappearing.ts). Part of npm run test:chat → "DISAPPEARING OK".
import assert from "node:assert/strict";
import { DISAPPEAR_KEYS, expiryFor, isDisappearKey, noticeText, settingOf } from "../../lib/disappearing";

assert.deepEqual(DISAPPEAR_KEYS, ["24h", "7d", "90d"]);
assert.ok(isDisappearKey("7d") && !isDisappearKey("1h") && !isDisappearKey(null));
const now = new Date("2026-12-19T10:00:00Z");
assert.equal(expiryFor({ disappear: { after: "24h", by: "a", at: "x" } }, now)?.toISOString(), "2026-12-20T10:00:00.000Z");
assert.equal(expiryFor({ disappear: { after: "7d" } }, now)?.toISOString(), "2026-12-26T10:00:00.000Z");
assert.equal(expiryFor({ disappear: { after: "90d" } }, now)?.toISOString(), "2027-03-19T10:00:00.000Z");
assert.equal(expiryFor({}, now), null);
assert.equal(expiryFor({ disappear: { after: "forever" } }, now), null);
assert.equal(expiryFor(undefined, now), null);
assert.deepEqual(settingOf({ disappear: { after: "24h", by: "u1", at: "t" } }), { after: "24h", by: "u1", at: "t" });
assert.equal(settingOf({ disappear: "on" }), null);
assert.equal(noticeText("7d", "You"), "You turned on disappearing messages. New messages will disappear 7 days after they're sent.");
assert.equal(noticeText(null, "Ada"), "Ada turned off disappearing messages.");
console.log("DISAPPEARING OK");
