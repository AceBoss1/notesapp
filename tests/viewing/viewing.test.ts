// The viewing centres' rules (lib/viewing-centres.ts). Run: npm run test:viewing → "ALL OK".
import assert from "node:assert/strict";
import * as V from "../../lib/viewing-centres";

const form = { centre: " Peckham\u200b Hall ", runBy: "A community group", country: "gb", city: "London", holds: "120", screen: "projector", speakers: true, contact: "hall@example.org", promises: V.PROMISES.map((p) => p.id) };
const no = (b: Record<string, unknown>, re: RegExp, nigeria = false) => { const r = V.cleanForm({ ...form, ...b }, nigeria); assert.ok(!r.ok && re.test(r.error), `${JSON.stringify(b)} → ${JSON.stringify(r)}`); };

// ── Signing up ──
const ok = V.cleanForm(form, false);
assert.ok(ok.ok && ok.value.centre === "Peckham Hall" && ok.value.country === "GB" && ok.value.holds === 120);
no({ centre: "" }, /name/); no({ country: "ZZ" }, /country/); no({ holds: 1 }, /how many/); no({ holds: "many" }, /how many/); no({ screen: "phone" }, /shown on/); no({ contact: "x" }, /reach/); no({ promises: ["free"] }, /all three/);
no({ country: "NG" }, /outside Nigeria/);
assert.ok(V.cleanForm({ ...form, country: "NG" }, true).ok, "Nigeria, once the switch is on");
assert.ok(!V.countriesFor(false).some((c) => c.code === "NG") && V.countriesFor(true).some((c) => c.code === "NG") && V.countriesFor(false).length > 200);
assert.equal(new Set(V.countriesFor(true).map((c) => c.code)).size, V.countriesFor(true).length, "no country twice"); for (const c of ["CY", "HU", "MT", "UA", "IE", "TH"]) assert.ok(V.countryName(c), c);
assert.match(V.countryNote("GB"), /TV Licence/); assert.match(V.countryNote("GH"), /Ask your city/);

// ── Settings: everything starts closed ──
assert.deepEqual(V.CENTRE_DEFAULTS, { open: false, nigeria: false, screens: 100, link: "" });
const set = (b: Record<string, unknown>) => V.cleanCentreSettings(V.CENTRE_DEFAULTS, b);
const s1 = set({ open: true, link: "https://www.notesapp.social/studio/join/AbCdEfGhIjKlMnOp" });
assert.ok(s1.ok && s1.settings.open && s1.settings.link === "AbCdEfGhIjKlMnOp" && !s1.settings.nigeria);
assert.ok(!set({ link: "https://example.org/x" }).ok && !set({ screens: 100000 }).ok && !set({ screens: "x" }).ok);
const s0 = set({ link: "", screens: 0 }); assert.ok(s0.ok && s0.settings.screens === 0);

// ── Approving: three things seen, never a party's place ──
const checks = { call: "a@b", venue: "a@b", party: "no" as const };
assert.equal(V.approveProblem({ checks, country: "GB" }, { nigeria: false }), "");
assert.match(V.approveProblem({ country: "GB" }, { nigeria: false }), /video call, then see the venue's yes, then ask whether a party/);
assert.match(V.approveProblem({ checks: { ...checks, party: "yes" }, country: "GB" }, { nigeria: false }), /party or a campaign/);
assert.match(V.approveProblem({ checks, country: "NG" }, { nigeria: false }), /switched off/); assert.equal(V.approveProblem({ checks, country: "NG" }, { nigeria: true }), "");
assert.equal(V.onAirPlace({ city: "London" }), "Viewing centre, London");

// ── The screen's picture ──
const T = Date.parse("2027-01-16T08:00:00Z"), step = 5000;
let h = V.freshHealth(T);
h = V.nextHealth(h, true, T + step); assert.equal(h.size, "full", "one bad check changes nothing");
h = V.nextHealth(h, true, T + 2 * step); assert.equal(h.size, "light", "two in a row do");
assert.equal(h.wait, 2 * V.RETRY_MS, "it failed soon after it started, so it waits longer");
assert.equal(V.nextHealth(h, false, h.since + h.wait - 1).size, "light");
let back = V.nextHealth(h, false, h.since + h.wait); assert.equal(back.size, "full", "then tries again");
for (let i = 0; i < 20; i++) { back = V.nextHealth(back, true, back.since + step); back = V.nextHealth(back, true, back.since + 2 * step); if (back.size === "light") back = V.nextHealth(back, false, back.since + back.wait); }
assert.ok(back.wait <= V.RETRY_MAX_MS);
let good = V.freshHealth(T); for (let i = 1; i < 200; i++) good = V.nextHealth(good, i % 6 === 0, T + i * step); assert.equal(good.size, "full", "a bad moment now and then is fine");
good = V.nextHealth(V.nextHealth(good, true, T + 1000 * step), true, T + 1001 * step); assert.equal(good.wait, V.RETRY_MS, "after a long good spell it tries again soon");
let worn = V.freshHealth(T); for (let i = 1; i < 9; i++) worn = V.nextHealth(worn, i % 2 === 0, T + i * step); assert.equal(worn.size, "light", "every other check bad: too much");

// Places for the full picture: kept while it's open, given back when it goes quiet.
let o = V.holdScreen({}, "a", 1, T); assert.ok(o.ok);
assert.equal(V.holdScreen(o.open, "b", 1, T).ok, false); assert.ok(V.holdScreen(o.open, "a", 1, T + 60_000).ok, "its own place");
o = V.holdScreen(o.open, "b", 1, T + V.SCREEN_LOST_MS); assert.ok(o.ok && !o.open.a, "a went quiet");
assert.equal(V.holdScreen({}, "a", 0, T).ok, false, "0 gives everyone the lighter one");
assert.ok(V.SCREEN_BEAT_MS * 2 < V.SCREEN_LOST_MS);

// ── Each person's own yes ──
const yes = { name: "Chidinma", how: "both", agree: true, version: V.CONSENT_VERSION };
assert.ok(V.cleanGuest(yes).ok);
for (const b of [{ name: " " }, { how: "" }, { agree: "true" }, { agree: false }, { version: 0 }]) assert.ok(!V.cleanGuest({ ...yes, ...b }).ok, JSON.stringify(b));
const g = (how: V.GuestHow, name = "A") => ({ id: "i", name, how, at: "" });
assert.equal(V.turnHow([g("both"), g("audio")]), "audio"); assert.equal(V.turnHow([g("both")]), "both"); assert.equal(V.turnHow([]), "both");
const mark = V.markOf({ kind: "interview", about: "x", guests: [g("both", "Ada"), g("audio", "Femi")] }, "Viewing centre, London");
assert.equal(V.centreTitle(mark), "With Ada, Femi · Viewing centre, London"); assert.equal(V.centreTitle(undefined), "");
assert.equal(V.centreWant(mark, "both"), "audio"); assert.equal(V.centreWant(mark, "video"), "audio"); assert.equal(V.centreWant({ how: "both" }, "video"), "video");
assert.ok(!V.cleanTurn({ kind: "interview", about: "x", guests: [] }).ok, "nobody agreed"); assert.ok(!V.cleanTurn({ kind: "interview", about: "x", guests: ["a", "b", "c", "d"] }).ok);
assert.ok(!V.cleanTurn({ kind: "interview", about: "", guests: ["a"] }).ok); assert.ok(!V.cleanTurn({ kind: "room", about: "x" }).ok, "no sign up"); assert.ok(V.cleanTurn({ kind: "room", about: "x", signs: true }).ok);
const t = V.cleanTurn({ kind: "interview", about: "x", guests: ["a", "a"] }); assert.ok(t.ok && t.ids.length === 1);

// ── Voting days in Lagos, and the day before each ──
for (const [at, want] of [["2027-01-14T22:59:00Z", false], ["2027-01-15T00:00:00Z", true], ["2027-01-16T20:00:00Z", true], ["2027-01-16T23:30:00Z", false], ["2027-02-06T10:00:00Z", true], ["2027-01-20T10:00:00Z", false]] as const) assert.equal(V.quietDay(Date.parse(at)), want, at);
for (const text of [V.CONSENT_TEXT, V.QUIET_TEXT, V.NOT_INEC, ...V.TURNS.map((x) => x.label + x.hint), ...V.PROMISES.map((p) => p.text)]) assert.ok(!/[\u2013\u2014]/.test(text), text);
console.log("ALL OK");
