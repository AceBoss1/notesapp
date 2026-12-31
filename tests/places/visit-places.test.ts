// Where people come from (lib/visit-places.ts): reading the host's headers, counting people by the levels they show, folding small places.
import assert from "node:assert/strict";
import { countPeople, labelOf, personKeys, placeFromHeaders, rowsOf, sumCounts, visitKeys, whereView } from "../../lib/visit-places";

const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;

// Headers: Vercel's, Cloudflare's, encoded cities, nothing usable.
assert.deepEqual(placeFromHeaders(h({ "x-vercel-ip-country": "NG", "x-vercel-ip-country-region": "LA", "x-vercel-ip-city": "Ikeja" })), { c: "NG", s: "LA", t: "Ikeja" });
assert.deepEqual(placeFromHeaders(h({ "x-vercel-ip-country": "gb", "x-vercel-ip-country-region": "ENG", "x-vercel-ip-city": "S%C3%A3o%20Paulo" })), { c: "GB", s: "ENG", t: "São Paulo" });
assert.deepEqual(placeFromHeaders(h({ "cf-ipcountry": "GH", "cf-region-code": "AA" })), { c: "GH", s: "AA" });
assert.deepEqual(placeFromHeaders(h({ "x-vercel-ip-country": "US", "x-vercel-ip-city": "Austin" })), { c: "US" }, "a city without its region isn't kept");
assert.equal(placeFromHeaders(h({})), null);
assert.equal(placeFromHeaders(h({ "cf-ipcountry": "XX" })), null);
assert.equal(placeFromHeaders(h({ "cf-ipcountry": "T1" })), null);
// Nothing that would break a Firestore map key.
const odd = placeFromHeaders(h({ "x-vercel-ip-country": "NG", "x-vercel-ip-country-region": "L.A", "x-vercel-ip-city": "St. John/s~x" }))!;
assert.ok(!/[.\/~]/.test(odd.t!) && !/[.\/~]/.test(odd.s!));
assert.deepEqual(visitKeys({ c: "NG", s: "LA", t: "Ikeja" }), { c: "NG", s: "NG~LA", t: "NG~LA~Ikeja" });

// People: Admin sees every level; a member's analytics only what each person shows, teens by country.
const ada = { country: "NG", state: "Lagos", city: "Ikeja", show: "city" };
const bayo = { country: "NG", state: "Lagos", city: "Epe", show: "state" };
const teen = { country: "NG", state: "Oyo", city: "Ibadan", show: "city", teen: true };
const hidden = { country: "GH", state: "Greater Accra", city: "Accra", show: "none" };
assert.deepEqual(personKeys(ada, false), { c: "NG", s: "NG~Lagos", t: "NG~Lagos~Ikeja" });
assert.deepEqual(personKeys(bayo, false), { c: "NG", s: "NG~Lagos" });
assert.deepEqual(personKeys(teen, false), { c: "NG" });
assert.deepEqual(personKeys(hidden, false), { c: "GH" }, "hidden: their country only");
assert.deepEqual(personKeys(hidden, true), { c: "GH", s: "GH~Greater Accra", t: "GH~Greater Accra~Accra" }, "Admin sees it all");
assert.deepEqual(personKeys(null, true), {});
const c = countPeople([ada, bayo, teen, hidden, null], false);
assert.equal(c.total, 5);
assert.deepEqual(c.c, { NG: 3, GH: 1 });
assert.deepEqual(c.s, { "NG~Lagos": 2 });

// Labels: country names and flags, Lagos State, regions named from their code.
assert.equal(labelOf("NG").label, "Nigeria");
assert.equal(labelOf("NG~Lagos").label, "Lagos State");
assert.equal(labelOf("NG~FC", (code) => (code === "NG-FC" ? "FCT" : "")).label, "FCT");
assert.equal(labelOf("NG~LA", (code) => (code === "NG-LA" ? "Lagos" : "")).label, "Lagos State");
assert.equal(labelOf("GB~ENG", () => "England").label, "England");
assert.equal(labelOf("NG~LA~Ikeja").label, "Ikeja");

// Small places fold into "Other places" for members; Admin keeps them (only past the top 12).
const m = { "NG~Lagos": 30, "NG~Oyo": 7, "NG~Kano": 2, "GH~Ashanti": 1 };
const member = rowsOf(m, 40, { min: 5 });
assert.deepEqual(member.map((r) => [r.label, r.n]), [["Lagos State", 30], ["Oyo State", 7], ["Other places", 3]]);
assert.equal(member[0].share, 75);
assert.equal(rowsOf(m, 40).length, 4);
const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`C${i}`, 15 - i]));
const admin = rowsOf(many, 120);
assert.equal(admin.length, 13);
assert.equal(admin[12].label, "Other (3)");

// Days summed; the view's shares are of people (or visits) with a known place.
const s = sumCounts([{ c: { NG: 2 }, s: { "NG~LA": 2 } }, { c: { NG: 1, GB: 1 } }, {}]);
assert.deepEqual(s.c, { NG: 3, GB: 1 });
const v = whereView(s, 6);
assert.equal(v.known, 4);
assert.equal(v.countries[0].share, 75);
assert.equal(v.total, 6);
assert.equal(v.states[0].share, 100, "a level is a share of its own total");

console.log("VISIT PLACES OK");
