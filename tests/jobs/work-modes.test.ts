// Where and how a member can work (lib/jobs.ts workFit, matchScore, workText; lib/work-badge-server.ts badgeText): remote, hybrid,
// on-site, and how far from their place, up to anywhere in the world.
import assert from "node:assert/strict";
import { matchScore, placeText, reachLabel, whereText, workFit, workText } from "../../lib/jobs";
import { badgeText } from "../../lib/work-badge-server";

const ikeja = { country: "NG", state: "Lagos", city: "Ikeja" };
const job = (mode: "remote" | "hybrid" | "onsite", o: Record<string, string> = {}) => ({ mode, city: "Lekki", state: "Lagos", country: "NG", ...o });

// Before ways of working existed: every job fits by place, as before.
assert.ok(workFit(job("onsite"), { city: "Lagos" }).ok);
// Remote: anyone who ticked remote, unless the job hires from one other country.
assert.equal(workFit(job("remote"), { modes: ["remote"], place: ikeja }).ok, true);
assert.equal(workFit(job("remote", { remoteFrom: "GB" }), { modes: ["remote"], place: ikeja }).ok, false);
assert.equal(workFit(job("remote", { remoteFrom: "NG" }), { modes: ["remote"], place: ikeja }).ok, true);
assert.equal(workFit(job("onsite"), { modes: ["remote"], place: ikeja, reach: "world" }).ok, false, "only remote: never an on-site job");
// Hybrid and on-site: within how far they'd go.
assert.equal(workFit(job("hybrid"), { modes: ["hybrid"], place: ikeja, reach: "state" }).ok, true, "Lekki is in Lagos State");
assert.equal(workFit(job("hybrid"), { modes: ["hybrid"], place: ikeja, reach: "city" }).ok, false, "Lekki isn't Ikeja");
assert.equal(workFit(job("hybrid", { city: "ikeja" }), { modes: ["hybrid"], place: ikeja, reach: "city" }).ok, true);
assert.equal(workFit(job("onsite", { city: "Garki", state: "FCT (Abuja)" }), { modes: ["onsite"], place: ikeja, reach: "state" }).ok, false);
assert.equal(workFit(job("onsite", { city: "Garki", state: "FCT (Abuja)" }), { modes: ["onsite"], place: ikeja, reach: "country" }).ok, true);
assert.equal(workFit(job("onsite", { city: "Manchester", state: "Greater Manchester", country: "GB" }), { modes: ["onsite"], place: ikeja, reach: "country" }).ok, false);
// Anywhere in the world: any hybrid or on-site job, even with no place saved.
assert.equal(workFit(job("onsite", { city: "Manchester", state: "Greater Manchester", country: "GB" }), { modes: ["onsite"], place: ikeja, reach: "world" }).ok, true);
assert.equal(workFit(job("onsite"), { modes: ["onsite"], place: null, reach: "world" }).ok, true);
assert.equal(workFit(job("onsite"), { modes: ["onsite"], place: null, reach: "state" }).ok, false);
// Reasons never name the member's city: firms see them.
assert.equal(workFit(job("hybrid", { city: "Ikeja" }), { modes: ["hybrid"], place: ikeja, reach: "city" }).reason, "Hybrid nearby");
assert.equal(workFit(job("hybrid"), { modes: ["hybrid"], place: ikeja, reach: "state" }).reason, "Hybrid in Lagos State");
// A job that doesn't fit how they work scores nothing, however well the rest matches.
const j = { ...job("onsite"), industry: "finance", topics: [], title: "Accountant" };
assert.equal(matchScore(j, { industry: "finance", jobTitle: "Accountant", modes: ["remote"], place: ikeja }).score, 0);
assert.ok(matchScore(j, { industry: "finance", jobTitle: "Accountant", modes: ["onsite"], place: ikeja, reach: "state" }).score >= 7);

// Words.
assert.equal(reachLabel("state", ikeja), "Lagos State");
assert.equal(reachLabel("world", ikeja), "anywhere in the world");
assert.equal(workText(["remote", "hybrid"], "state", ikeja), "Remote · Hybrid in Lagos State");
assert.equal(workText(["hybrid", "onsite"], "world", null), "Hybrid or On-site anywhere in the world");
assert.equal(workText(["remote"], "city", ikeja), "Remote");
// The badge: never the city; what the profile shows at most.
assert.equal(badgeText(["remote", "onsite"], "city", { country: "NG", state: "Lagos" }), "Remote · On-site in Lagos State");
assert.equal(badgeText(["onsite"], "state", { country: "NG" }), "On-site in Nigeria", "they show only the country");
assert.equal(badgeText(["hybrid"], "state", null), "Hybrid", "they show no place");
assert.equal(badgeText(["hybrid"], "world", null), "Hybrid anywhere in the world");
assert.equal(badgeText([], "state", null), "");
// Job cards.
assert.equal(whereText(job("remote")), "From anywhere in the world");
assert.equal(whereText(job("remote", { remoteFrom: "NG" })), "From anywhere in Nigeria");
assert.equal(placeText(job("hybrid")), "Lekki, Lagos · Hybrid");
assert.equal(placeText(job("remote")), "Remote, from anywhere in the world");

console.log("WORK MODES OK");
