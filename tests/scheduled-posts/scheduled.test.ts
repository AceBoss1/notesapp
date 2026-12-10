// "Publish later" rules shared by the editor and the server (lib/scheduled-posts.ts). Run: npm run test:scheduled-posts → "ALL OK".
import assert from "node:assert/strict";
import { cleanPublishAt, scheduleLabel, toLocalInput, SCHEDULE_MIN_MINUTES } from "../../lib/scheduled-posts";

const now = new Date("2026-12-10T12:00:00Z");
const iso = (ms: number) => new Date(now.getTime() + ms).toISOString();

assert.deepEqual(cleanPublishAt(iso(60 * 60_000), now), { ok: true, at: iso(60 * 60_000) });
assert.equal(cleanPublishAt(iso(SCHEDULE_MIN_MINUTES * 60_000), now).ok, true);
assert.match((cleanPublishAt(iso(60_000), now) as { error: string }).error, /at least 5 minutes/);
assert.match((cleanPublishAt(iso(-60_000), now) as { error: string }).error, /at least 5 minutes/);
assert.match((cleanPublishAt(iso(366 * 86_400_000), now) as { error: string }).error, /within a year/);
assert.match((cleanPublishAt("", now) as { error: string }).error, /Choose the day/);
assert.match((cleanPublishAt("not a date", now) as { error: string }).error, /Choose the day/);
assert.match((cleanPublishAt(42, now) as { error: string }).error, /Choose the day/);

// toLocalInput gives what a datetime-local input takes, and reading it back gives the same time.
const local = toLocalInput("2026-12-12T08:30:00.000Z");
assert.match(local, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
assert.equal(new Date(local).toISOString(), "2026-12-12T08:30:00.000Z");
assert.equal(toLocalInput(undefined), "");
assert.equal(toLocalInput("nope"), "");

// The writer's list shows Lagos time (UTC+1).
assert.match(scheduleLabel("2026-12-12T08:30:00.000Z"), /12 Dec/);
assert.match(scheduleLabel("2026-12-12T08:30:00.000Z"), /9:30/);
assert.equal(scheduleLabel("nope"), "");

console.log("ALL OK");
