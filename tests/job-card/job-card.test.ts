// The NotesJob card's rules (lib/job-card.ts). Run: npm run test:job-card → "JOB CARD OK".
import assert from "node:assert/strict";
import { JOB_CARD_DEFAULTS, cardLine, cleanJobCard, firstName, hrefFor, mayShow, pickCard, samePlace, titleMatches } from "../../lib/job-card";

assert.equal(firstName("Emmanuel Adams"), "Emmanuel");
assert.equal(firstName("  Ngozi  "), "Ngozi");
assert.equal(firstName("#NotesApp Team"), "", "not a name");
assert.equal(firstName(""), "");

// job titles
assert.ok(titleMatches("Chief Executive Officer", "Chief Executive Officer, Lagos"));
assert.ok(titleMatches("Chief Executive Officer", "CEO (Fintech)"), "CEO counts for Chief Executive");
assert.ok(titleMatches("CEO", "Chief Executive Officer"));
assert.ok(!titleMatches("Chief Executive Officer", "Chief Cook"), "one word of a long title isn't enough");
assert.ok(titleMatches("Accountant", "Senior Accountant"), "a one-word title needs one word");
assert.ok(!titleMatches("Manager", "Sales Manager"), "only filler words: nothing to match");
assert.ok(!titleMatches(undefined, "Accountant"));
assert.ok(samePlace("Lagos State", "Lagos")); assert.ok(!samePlace("", ""));

// which card, in order
const base = { settings: JOB_CARD_DEFAULTS, firstName: "Emmanuel", jobTitle: "Chief Executive Officer", titleNew: 12, nearNew: 9, placeLabel: "Lagos State", nearCities: ["Lekki", "Ikeja", "Yaba", "Ajah"], newAll: 30 };
const three = [{ reasons: ["Job title: Chief Executive Officer", "In Lagos"] }, { reasons: ["Interested in Business"] }, { reasons: ["Remote"] }];
const m = pickCard({ ...base, matches: three })!;
assert.equal(m.kind, "match"); assert.equal(m.count, 3); assert.deepEqual(m.chips, ["Job title", "Lagos", "Business"]); assert.equal(m.href, "/explore?tab=jobs&focus=match");
const t = pickCard({ ...base, matches: three.slice(0, 2) })!;
assert.equal(t.kind, "title"); assert.equal(t.count, 12); assert.equal(t.jobTitle, "Chief Executive Officer");
const n = pickCard({ ...base, matches: [], titleNew: 0 })!;
assert.equal(n.kind, "near"); assert.deepEqual(n.chips, ["Lekki", "Ikeja", "Yaba"]); assert.equal(n.href, hrefFor("near"));
assert.equal(pickCard({ ...base, matches: [], jobTitle: undefined, nearNew: 0 })!.kind, "general");
assert.equal(pickCard({ ...base, matches: [], titleNew: 0, nearNew: 0, newAll: 0 }), null, "nothing new, no card");
assert.equal(pickCard({ ...base, matches: three, settings: { ...JOB_CARD_DEFAULTS, match: false } })!.kind, "title", "a switched-off kind is skipped");
assert.equal(pickCard({ ...base, matches: three, settings: { ...JOB_CARD_DEFAULTS, on: false } }), null);

// the line above the picture, as in the sample
const txt = (c: Parameters<typeof cardLine>[0]) => Object.values(cardLine(c)).join("");
assert.equal(txt(t), "Emmanuel, browse the latest Chief Executive Officer roles.");
assert.equal(txt(n), "Emmanuel, 9 jobs opened in Lagos State this week.");
assert.equal(txt(m), "Emmanuel, you're a strong match for 3 roles open now.");
assert.equal(txt({ ...t, firstName: "" }), "Browse the latest Chief Executive Officer roles.");

// once a day (Lagos), and Not interested
const now = new Date("2027-01-02T10:00:00Z");
assert.ok(mayShow({ seenDay: null, hideUntil: 0 }, now));
assert.ok(!mayShow({ seenDay: "2027-01-02", hideUntil: 0 }, now), "once a day");
assert.ok(mayShow({ seenDay: "2027-01-01", hideUntil: 0 }, now));
assert.ok(!mayShow({ seenDay: null, hideUntil: now.getTime() + 1000 }, now), "not interested");
assert.deepEqual(cleanJobCard({ near: false, on: "yes" }), { ...JOB_CARD_DEFAULTS, near: false });
console.log("JOB CARD OK");
