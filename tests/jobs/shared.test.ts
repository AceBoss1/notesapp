// The public job notices we share on NotesJob (lib/shared-jobs.ts): UNIZIK's 381 vacancies. Every job is there once, opens its own page on
// the employer's portal, says what its rank asks for, and is open or past by its closing time in Lagos.
// Run: npm run test:jobs → "ALL OK".
import assert from "node:assert/strict";
import { closeDay, closeTime, matchesWords } from "../../lib/jobs";
import { NOTICES, SHARED_ORG, isSharedId, jobsOfNotice, noticeBySlug, noticeCard, noticeOpen, sharedJob, sharedRow } from "../../lib/shared-jobs";

const n = noticeBySlug("unizik")!;
const jobs = jobsOfNotice(n);
assert.equal(jobs.length, 381);
assert.equal(new Set(jobs.map((j) => j.id)).size, 381, "each once");
assert.equal(new Set(jobs.map((j) => j.applyUrl)).size, 381, "each opens its own page");
for (const j of jobs) {
  assert.match(j.id, /^unizik-2026-n?acad-\d{3}$/);
  assert.match(j.applyUrl!, /^https:\/\/careers\.unizik\.edu\.ng\/vacancies\/[a-z0-9-]+$/, j.id);
  assert.equal(j.applyWithNotesApp, false, "never an application form here");
  assert.ok(j.title && j.requirements.length && j.requirements.every((r) => !/undefined/.test(r)), j.id);
  assert.match(j.shared!.grade, /^(CONUASS|CONTISS|CONHESS|CONMESS) \d\d$/, j.id);
  assert.equal(j.orgUid, SHARED_ORG); assert.equal(j.orgTier, "standard", "so no member gets a bell"); assert.equal(j.orgUsername, "");
  assert.ok(isSharedId(j.id)); assert.equal(sharedJob(j.id), j);
}
// the portal's own totals
const card = noticeCard(n);
assert.deepEqual(card.counts, [{ cadre: "Academic", n: 353 }, { cadre: "Administrative", n: 11 }, { cadre: "Clerical", n: 7 }, { cadre: "Technical", n: 6 }, { cadre: "Medical", n: 4 }]);
assert.deepEqual(card.places, ["Awka", "Nnewi", "Ifite-Ogwari", "Agulu"]);
assert.equal(noticeCard(n, new Set([jobs[0].id])).total, 380, "one taken down after a report isn't counted");
const ranks = Object.fromEntries(["Graduate Assistant", "Assistant Lecturer", "Lecturer II", "Lecturer I", "Senior Lecturer", "Reader"].map((r) => [r, jobs.filter((j) => j.shared!.rank === r).length]));
assert.deepEqual(ranks, { "Graduate Assistant": 15, "Assistant Lecturer": 68, "Lecturer II": 87, "Lecturer I": 110, "Senior Lecturer": 64, Reader: 8 });

const one = (id: string) => sharedJob(`unizik-2026-${id}`)!;
assert.equal(one("acad-301").title, "Graduate Assistant, Mathematics");
assert.equal(one("acad-301").applyUrl, "https://careers.unizik.edu.ng/vacancies/graduate-assistant-mathematics-bsc-mathematics");
assert.ok(one("acad-130").requirements.some((r) => /8 years/.test(r)) && one("acad-130").requirements.some((r) => /Medical and Dental Council/.test(r)), "Reader in dentistry");
assert.ok(!one("acad-304").requirements.some((r) => /Medical and Dental/.test(r)), "not in mathematics");
assert.match(one("nacad-026").requirements[0], /at least SSCE/, "the driver");
assert.equal(one("nacad-002").city, "Nnewi", "nursing");
assert.equal(sharedJob("unizik-2026-acad-999"), null);
assert.equal(isSharedId("abc123"), false);

// closing: 11:59 PM on 29 January 2027 in Lagos
assert.equal(closeDay(n.closesAt), "29 January 2027"); assert.equal(closeTime(n.closesAt), "11:59 PM");
assert.equal(noticeOpen(n, new Date("2027-01-29T22:59:00Z")), true);
assert.equal(noticeOpen(n, new Date("2027-01-29T23:00:00Z")), false, "past from midnight");

// the search
const found = (q: string) => jobs.map(sharedRow).filter((r) => matchesWords(q, [r.title, r.dept, r.faculty, r.cadre, r.campus, r.grade])).length;
assert.equal(found("driver"), 1); assert.equal(found("maths lecturer"), 4); assert.equal(found("dentistry"), 17); assert.equal(found(""), 381); assert.equal(found("astronaut"), 0);
assert.equal(NOTICES.length, new Set(NOTICES.map((x) => x.prefix)).size);
console.log("ALL OK");
