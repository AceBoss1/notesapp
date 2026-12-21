// The roadmap's "Just shipped" list, fed from the changelog (lib/roadmap.ts). Run: npm run test:roadmap → "ALL OK".
import assert from "node:assert/strict";
import { CHANGELOG, type Release } from "../../lib/changelog";
import { ROADMAP_REVIEWED, dayText, isPublicLine, justShipped } from "../../lib/roadmap";

const rel = (version: string, date: string, changes: Release["changes"]): Release => ({ version, bump: "minor", date, changes });

// Team-only lines stay off the roadmap.
assert.equal(isPublicLine("For our team: Admin → Leads has Reply."), false);
assert.equal(isPublicLine("For the team: a switch."), false);
assert.equal(isPublicLine("For the #NotesApp team: Lives on now."), false);
assert.equal(isPublicLine("Admin: NotesCube's longest upload can change."), false);
assert.equal(isPublicLine("Admins: a weekly email."), false);
assert.equal(isPublicLine("Staff: when Paystack is slow."), false);
assert.equal(isPublicLine("Sponsored breaks, set in Admin → Limits."), false);
assert.equal(isPublicLine("NotesCube: schedule a live."), true);
assert.equal(isPublicLine("Team hub → Library opens to several departments."), true);

const log: Release[] = [
  rel("v1.3.1", "2026-12-20", [{ kind: "fixed", text: "A fix." }]),
  rel("v1.3.0", "2026-12-19", [
    { kind: "added", text: "For our team: a report." },
    { kind: "added", text: "Disappearing messages." },
    { kind: "added", text: "Chat lock." },
    { kind: "added", text: "Translate messages." },
  ]),
  rel("v1.2.0", "2026-12-18", [{ kind: "added", text: "For the team: only staff." }]),
  rel("v1.1.0", "2026-12-17", [{ kind: "changed", text: "Faster." }, { kind: "added", text: "Brand page." }]),
  rel("v1.0.0", "2026-12-16", [{ kind: "added", text: "NotesCube." }]),
];

// Fixes, changes and team-only releases are skipped; lines are capped per release; releases are capped too.
assert.deepEqual(justShipped(log, 2, 2), [
  { version: "v1.3.0", date: "2026-12-19", lines: ["Disappearing messages.", "Chat lock."] },
  { version: "v1.1.0", date: "2026-12-17", lines: ["Brand page."] },
]);
assert.equal(justShipped(log, 10, 5).length, 3);
assert.deepEqual(justShipped([], 5, 2), []);

// Dates read the same on any server.
assert.equal(dayText("2026-12-19"), "19 December 2026");
assert.equal(dayText("2026-01-02"), "2 January 2026");
assert.equal(dayText("not a date"), "not a date");
assert.match(ROADMAP_REVIEWED, /^\d{4}-\d{2}-\d{2}$/);

// The real changelog gives the page something to show, and never a team-only line.
const real = justShipped(CHANGELOG);
assert.ok(real.length > 0, "the roadmap's Just shipped list is empty");
for (const r of real) for (const l of r.lines) assert.ok(isPublicLine(l), `team-only line on the roadmap: ${l}`);

console.log("ALL OK");
