// Our reporting course and its Volunteer Appreciation Pack, the rules (lib/field-reporting.ts, lib/course-media.ts,
// lib/course-seeds-reporting.ts; docs/FIELD_REPORTING.md). Run: npm run test:field-reporting → "ALL OK".
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import React from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as M from "../../lib/course-media";
import { REPORTING_COURSE as C } from "../../lib/course-seeds-reporting";
import * as F from "../../lib/field-reporting";
import { BADGE_SWITCH_FROM } from "../../lib/election-badge";
import { OBSERVERS_DELETE_AT, VOTES } from "../../lib/election-observers";
import { VolunteerPackCard } from "../../components/academy/VolunteerPack";
import { FieldReportingAdminView, type FieldPage } from "../../components/academy/FieldReportingAdmin";
import LessonMedia from "../../components/academy/LessonMedia";
(globalThis as { React?: typeof React }).React = React;
const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
const html = (x: React.ReactElement) => renderToStaticMarkup(React.createElement(AppRouterContext.Provider, { value: router as never }, x)).replace(/&#x27;/g, "'").replace(/&quot;/g, "\"");

// ── the course's words ──
assert.equal(C.key, F.REPORTING_KEY); assert.equal(C.slug, F.REPORTING_SLUG); assert.equal(C.ownerUsername, "emmanuel");
assert.equal(C.lessons.length, 13); assert.equal(C.lessons.filter((l) => l.kind === "text").length, 12);
const quiz = C.lessons[12].quiz!;
assert.equal(quiz.questions.length, 15); assert.equal(Math.ceil((quiz.questions.length * quiz.passPercent) / 100), 12, "12 of 15 to pass, as the last lesson says");
const words = JSON.stringify(C);
// Nothing in the course promises a reward: what volunteers get is on their own page, and only once it's switched on.
for (const w of [/appreciation/i, /bonus credit/i, /₦/, /gold badge/i, /\breward/i, /free months/i]) assert.ok(!w.test(words), `the course says nothing about ${w}`);
assert.ok(/isn't INEC accreditation/.test(C.summary) && /only INEC announces/i.test(C.summary));
assert.ok(!/discreet|low.key|hidden camera|secretly film/i.test(words), "filming discreetly is left out until a lawyer has answered");
assert.ok(!/^\|/m.test(C.lessons.map((l) => l.body ?? "").join("\n")), "the lesson page doesn't draw tables");
assert.ok(C.lessons[0].id === "er-01-safe", "safety comes first");

// ── the videos and the recordings ──
const ids = new Set(C.lessons.map((l) => l.id));
assert.equal(M.CLIPS.length, 6); assert.equal(M.SHOTS.length, 8);
assert.ok(/Six short videos/.test(C.summary));
for (const c of M.CLIPS) {
  assert.ok(ids.has(c.lessonId), c.id); assert.ok(c.seconds >= 30 && c.seconds <= 60, `${c.id}: ${c.seconds} seconds`);
  for (const [i, s] of c.steps.entries()) { const until = c.steps[i + 1]?.at ?? c.seconds; assert.ok(s.say.length / (until - s.at) <= 21, `${c.id} ${s.at}: there's time to read it`); }
  for (const f of [M.clipSrc(c), M.clipPoster(c)]) assert.ok(existsSync(`public${f}`), `${f} is there`);
  assert.ok(statSync(`public${M.clipSrc(c)}`).size < 1_500_000, `${c.id}: small enough for mobile data`);
}
assert.equal(new Set(M.CLIPS.map((c) => c.lessonId)).size, 6, "one to a lesson"); assert.equal(new Set(M.SHOTS.map((s) => s.lessonId)).size, 8);
for (const s of M.SHOTS) { assert.ok(ids.has(s.lessonId), s.id); assert.ok(s.say.length >= 3); }
assert.ok(existsSync(`public${C.cover}`), "the cover is there");
assert.deepEqual(M.recordingsOf({ welcome: "abcdefghijk", safety: "<script>", nope: "abcdefghijk" }), { welcome: "abcdefghijk" });
assert.equal(M.isReportingCourse({ seedKey: "event-reporting" }), true); assert.equal(M.isReportingCourse({}), false); assert.equal(M.isReportingCourse(null), false);
// The box for a recording is the teacher's only; a learner never sees an empty place.
assert.ok(!/Your recording goes here/.test(html(React.createElement(LessonMedia, { lessonId: "er-01-safe", mine: false }))));
assert.ok(/Your recording goes here/.test(html(React.createElement(LessonMedia, { lessonId: "er-01-safe", mine: true }))));
assert.equal(html(React.createElement(LessonMedia, { lessonId: "er-02-role", mine: false })), "", "nothing at all without a recording or a video");
assert.ok(/youtube-nocookie\.com\/embed\/abcdefghijk/.test(html(React.createElement(LessonMedia, { lessonId: "er-02-role", mine: false, recordings: { welcome: "abcdefghijk" } }))));
assert.ok(/preload="none"/.test(html(React.createElement(LessonMedia, { lessonId: "er-01-safe", mine: false }))), "nobody's data goes on a video they didn't open");

// ── settings ── off to begin with, and after the last vote
const D = F.PACK_DEFAULTS;
assert.equal(F.PACK_NAME, "Volunteer Appreciation Pack");
assert.equal(D.on, false); assert.equal(F.LAST_VOTE, VOTES[VOTES.length - 1].date); assert.ok(D.opensOn > F.LAST_VOTE); assert.equal(`${D.opensOn}T00:00:00+01:00`, BADGE_SWITCH_FROM);
assert.ok(Date.parse(`${F.PACK_LAST_DAY}T23:59:59+01:00`) < Date.parse(OBSERVERS_DELETE_AT), "never open after who was selected is deleted");
assert.deepEqual([F.PACK.goldMonths, F.PACK.proMonths, F.PACK.bonusKobo, F.PACK.bonusDays], [3, 3, 1_000_000, 90], "3 months gold, 3 months Pro, ₦10,000 for 90 days");
const set = (b: Record<string, unknown>, cur = D) => F.cleanPackSettings(cur, b);
const ok = (b: Record<string, unknown>, cur = D) => { const r = set(b, cur); assert.ok(r.ok, JSON.stringify(r)); return r.settings; };
assert.equal(ok({ on: true }).on, true); assert.equal(ok({ on: "yes" }).on, false, "only a real yes"); assert.equal(ok({ most: "100" }).most, 100);
for (const b of [{ most: -1 }, { most: 1.5 }, { most: "lots" }, { most: 5001 }, { opensOn: "2027-02-30" }, { opensOn: "soon" }, { closesOn: "2027-02-06" }, { closesOn: "2027-03-09" }, { on: true, gold: false, pro: false, credits: false }]) assert.ok(!set(b).ok, JSON.stringify(b));
const phase = (t: string) => F.packPhase(D, new Date(t));
assert.deepEqual([phase("2027-02-06T22:59:00Z"), phase("2027-02-06T23:00:00Z"), phase("2027-03-07T22:59:00Z"), phase("2027-03-07T23:00:00Z")], ["before", "open", "open", "closed"], "days are Lagos days");

// ── who earns it ── passing the course alone earns only the certificate
const all = { selected: true, passed: true, tookPart: true, checked: true };
assert.equal(F.earned(all), true); for (const k of F.PACK_STEPS) assert.equal(F.earned({ ...all, [k]: false }), false, k);

// ── gold and Pro next to what they already have ──
const now = new Date("2027-02-10T10:00:00.000Z"), in3 = "2027-05-10T10:00:00.000Z", later = "2027-04-01T00:00:00.000Z", past = "2027-01-01T00:00:00.000Z";
const G = (u: F.PackUser, s?: F.PackSub) => F.goldPlan(u, s, now), P = (u: F.PackUser, s?: F.PackSub) => F.proPlan(u, s, now);
assert.deepEqual(G({}), { do: "start", until: in3 }); assert.deepEqual(G({ goldBadge: { kind: "identity" }, goldUntil: past }), { do: "start", until: in3 }, "a lapsed badge starts again");
assert.deepEqual(G({ goldBadge: { kind: "identity" }, goldUntil: later }), { do: "start", until: "2027-07-01T00:00:00.000Z" }, "free months are added after free months");
assert.deepEqual(G({ goldBadge: { kind: "identity" } }), { do: "none" });
assert.deepEqual(G({ goldBadge: { kind: "identity" }, goldUntil: later }, { status: "active", currentPeriodEnd: later }), { do: "hold", after: later }, "a renewal would overwrite it, so it waits");
assert.deepEqual(G({ goldBadge: { kind: "identity" }, goldUntil: past }, { status: "expired", currentPeriodEnd: past }), { do: "start", until: in3 });
assert.deepEqual(P({ accountTier: "basic" }), { do: "start", until: in3 });
assert.deepEqual(P({ accountTier: "pro", trialTier: "pro", trialUntil: later }), { do: "start", until: "2027-07-01T00:00:00.000Z" });
assert.deepEqual(P({ accountTier: "business", trialTier: "business", trialUntil: later }), { do: "hold", after: later }, "never down from a bigger trial");
assert.deepEqual(P({ accountTier: "pro" }, { status: "active", tier: "pro", currentPeriodEnd: later }), { do: "hold", after: later });
assert.deepEqual(P({ accountTier: "business" }, { status: "cancelled", tier: "business", currentPeriodEnd: later }), { do: "hold", after: later }, "days they paid for come first");
assert.deepEqual(P({ accountTier: "enterprise" }), { do: "none" }); assert.deepEqual(P({ accountTier: "pro" }), { do: "none" }, "Pro given for good");
assert.equal(F.accountProblem({ accountTier: "basic", role: "publisher" }), "");
for (const u of [undefined, { accountTier: "basic", suspended: true }, { accountTier: "pro", accountKind: "organisation" }, { accountTier: "basic", teen: true }, { accountTier: "standard" }, { accountTier: "basic", role: "reader" }]) assert.ok(F.accountProblem(u as never), JSON.stringify(u));

// ── the cost at 372 people, as told to the owner ──
const cost = F.packCost(372, D), at = (l: F.CostLine[], w: RegExp) => l.find((x) => w.test(x.label))!.kobo / 100;
assert.equal(cost.payKobo / 100, 1_116_000); assert.equal(at(cost.worth, /Bonus/), 3_720_000); assert.equal(at(cost.worth, /Pro/), 5_580_000); assert.equal(at(cost.worth, /Gold/), 2_230_884); assert.equal(at(cost.worth, /certificates/), 371_628);
assert.equal(F.packCost(372, { ...D, pro: false }).payKobo / 100, 334_800);

// ── what a volunteer and our team see ──
const view: F.PackView = { steps: all, phase: "open", opensOn: D.opensOn, closesOn: D.closesOn, offer: ["gold", "pro", "credits"], full: false, problem: "" };
const see = (v: Partial<F.PackView>) => html(React.createElement(VolunteerPackCard, { v: { ...view, ...v }, open: () => {}, busy: false, err: "" }));
assert.equal(F.mayOpen(view), true); assert.ok(!/<button[^>]*disabled=""/.test(see({})));
for (const v of [{ steps: { ...all, tookPart: false } }, { phase: "before" as const }, { phase: "closed" as const }, { full: true }, { problem: "x" }, { openedAt: past }]) assert.equal(F.mayOpen({ ...view, ...v }), false, JSON.stringify(v));
assert.ok(/disabled=""/.test(see({ steps: { ...all, tookPart: false } })));
assert.ok(/Opens on 7 February, after the last vote\. Start by 7 March\./.test(see({ phase: "before" })));
assert.ok(/₦10,000 in Bonus Credits/.test(see({})) && /Can't be sent to anyone or turned into cash/.test(see({})));
const opened = see({ openedAt: now.toISOString(), parts: { gold: { state: "started", until: in3 }, pro: { state: "held", after: later } } });
assert.ok(/It ends on 10 May 2027/.test(opened) && /wait and start by themselves/.test(opened) && !/Open my pack/.test(opened) && !/Bonus Credits/.test(opened));
const page = (x: Partial<FieldPage> = {}): FieldPage => ({ settings: D, course: null, people: [], counts: { selected: 0, passed: 0, tookPart: 0, checked: 0, opened: 0 }, log: [], cost, ...x });
const admin = (x: Partial<FieldPage> = {}) => html(React.createElement(FieldReportingAdminView, { d: page(x), run: async () => true, err: "", busy: false, now }));
assert.ok(/Off\. Nobody sees it and nobody can open it\./.test(admin()) && /₦1,116,000/.test(admin()) && /0 of 8 added/.test(admin()));
assert.ok(/before the last vote/.test(admin({ settings: { ...D, opensOn: "2027-01-20" } })), "a red warning when it opens before the last vote");

// Browsers are kept out of every new collection, and the name is written in one place.
const rules = readFileSync("firestore.rules", "utf8");
for (const c of ["volunteerPacks", "volunteerPackPhones", "volunteerPackLog"]) assert.ok(new RegExp(`match /${c}/\\{\\w+\\} \\{ allow read, write: if false; \\}`).test(rules), c);
console.log("ALL OK");
