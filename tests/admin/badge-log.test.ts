// Who gave a member's badge (lib/badge-log.ts). Run: npm run test:admin-users
import assert from "node:assert/strict";
import { NOT_RECORDED, byWords, goldNow, logLine, maroonNow, olderEntries, type BadgeLogEntry, type HistoryLine } from "../../lib/badge-log";

const e = (x: Partial<BadgeLogEntry>): BadgeLogEntry => ({ id: x.id ?? Math.random().toString(36), uid: "u1", badge: "gold", action: "given", how: "admin", byUid: "a1", byName: "Ada Obi", at: "2026-12-01T10:00:00Z", ...x });
const h = (x: Partial<HistoryLine>): HistoryLine => ({ id: x.id ?? Math.random().toString(36), what: "gold", detail: "none → endorsement", byUid: "a2", byName: "Bola Ade", at: "2026-10-01T10:00:00Z", ...x });

// Words.
assert.equal(byWords({ byUid: "dojah", byName: "Dojah", how: "dojah" }), "Dojah (automatic)");
assert.equal(byWords({ byUid: "system", byName: "", how: "payment" }), "payment");
assert.equal(byWords({ byUid: null, byName: "", how: "admin" }), NOT_RECORDED, "never guesses a name");
assert.equal(logLine(e({ goldKind: "endorsement" })), "Gold ✔ (endorsed) given by Ada Obi");
assert.equal(logLine(e({ action: "checked", how: "dojah", byUid: "dojah", dojah: { passed: true, status: "completed", at: "x" } })), "Gold ✔ identity checked by Dojah: passed (completed)");
assert.equal(logLine(e({ badge: "maroon", how: "organisation" })), "Maroon ✔ given (organisation registration confirmed) by Ada Obi");

// Older records: History gold lines and the application, only before the first real log line.
const history = [h({ id: "g1" }), h({ id: "g2", detail: "endorsement → none", at: "2026-10-05T00:00:00Z" }), h({ id: "late", at: "2026-12-05T00:00:00Z" }), h({ id: "r1", what: "badge request", detail: "Approved (identity)", at: "2026-11-01T00:00:00Z" })];
const app = { status: "active", kind: "identity" as const, resolvedAt: "2026-11-01T00:03:00Z", resolvedByUid: "a3", resolvedByName: "Chi", dojah: { terminal: true, passed: true, verificationStatus: "completed", receivedAt: "2026-10-30T00:00:00Z" } };
const older = olderEntries("u1", history, app, "2026-12-01T00:00:00Z");
assert.deepEqual(older.map((x) => [x.id, x.action]), [["h_r1", "approved"], ["app_dojah", "checked"], ["h_g2", "removed"], ["h_g1", "given"]], "the History approval stands for the application's (same decision); nothing after the log starts");
assert.ok(older.every((x) => x.older));
assert.equal(olderEntries("u1", [], { status: "approved", resolvedAt: "2026-11-01T00:00:00Z", resolvedByUid: "dojah" }, null)[0].byUid, "dojah", "auto-approved by Dojah");

// Gold now: the log's giver wins; a removal after the last grant leaves it unknown; no record says "admin not recorded".
const gold = { goldBadge: { kind: "endorsement" as const, grantedAt: "2026-12-01T10:00:00Z" } };
assert.equal(goldNow({}, [], null), null);
assert.equal(goldNow(gold, [e({})], null)!.giver.by, "Ada Obi");
assert.equal(goldNow(gold, [e({ at: "2026-11-01T00:00:00Z" }), e({ action: "removed", at: "2026-11-02T00:00:00Z" })], null)!.giver.by, NOT_RECORDED);
assert.equal(goldNow(gold, [e({ at: "2026-11-01T00:00:00Z" }), e({ action: "lapsed", at: "2026-11-02T00:00:00Z" })], null)!.giver.by, "Ada Obi", "a lapse and renewal keep the giver");
const none = goldNow(gold, [], null)!;
assert.deepEqual([none.giver.by, none.giver.older], [NOT_RECORDED, true]);
const paid = goldNow({ goldBadge: { kind: "identity", grantedAt: "2026-11-02T00:00:00Z", track: "monthly" } }, older, app)!;
assert.deepEqual([paid.giver.by, paid.giver.approvedBy, paid.dojah?.passed], ["payment", "Bola Ade", true], "paid gold before the log: payment, approved by the admin on record");

// Maroon now: the reason, and who did it.
const now = Date.parse("2026-12-14T00:00:00Z");
assert.equal(maroonNow({}, [], [], now), null);
assert.deepEqual(maroonNow({ role: "staff" }, [], [h({ what: "role", detail: "reader → staff", byName: "Dami" })], now)!.giver!.by, "Dami");
assert.equal(maroonNow({ verified: true }, [], [], now)!.giver!.by, NOT_RECORDED);
assert.equal(maroonNow({ accountTier: "business" }, [], [], now)!.giver!.by, "the plan (paid or trial)");
assert.equal(maroonNow({ accountTier: "business", accountKind: "organisation", org: { rcStatus: "pending" } }, [], [], now), null, "an organisation needs its registration confirmed");
const org = maroonNow({ accountTier: "business", accountKind: "organisation", org: { rcStatus: "verified", rcVerifiedAt: "2026-11-01T00:00:00Z" } }, [e({ badge: "maroon", how: "organisation" })], [], now)!;
assert.equal(org.registration!.by, "Ada Obi");
const addon = maroonNow({ badgeUntil: "2027-01-01T00:00:00Z" }, [e({ badge: "maroon", how: "payment", byUid: "system", byName: "" })], [], now)!;
assert.deepEqual([addon.because, addon.giver!.by, addon.until], ["Paid badge add-on", "payment", "2027-01-01T00:00:00Z"]);
assert.equal(maroonNow({ badgeUntil: "2026-01-01T00:00:00Z" }, [], [], now), null, "an add-on that ran out");
assert.equal(maroonNow({ role: "admin", suspended: true }, [], [], now), null);

console.log("BADGE LOG OK");
