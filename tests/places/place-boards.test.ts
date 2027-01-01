// Places, part 4 (lib/place-boards.ts): boards by state, the Admin switches and trending by place.
import assert from "node:assert/strict";
import { boardAreas, boardPlace, cleanPlaceSettings, DEFAULT_PLACE_SETTINGS, nearTrending, parseArea, trendChips, trendRings } from "../../lib/place-boards";
import { rings } from "../../lib/member-place";

// ── Switches: the three trending levels start off, boards by state starts on; junk is ignored ──
assert.deepEqual(cleanPlaceSettings(undefined), DEFAULT_PLACE_SETTINGS);
assert.deepEqual(DEFAULT_PLACE_SETTINGS, { trendCountry: false, trendState: false, trendCity: false, boardsByState: true });
assert.deepEqual(cleanPlaceSettings({ trendState: true, boardsByState: false, trendCity: "yes", extra: 1 }), { trendCountry: false, trendState: true, trendCity: false, boardsByState: false });

// ── A row's place: only what the member shows, never for teens, children, hidden or suspended members ──
assert.deepEqual(boardPlace({ place: { country: "NG", state: "Lagos", city: "Ikeja" } }), { placeCountry: "NG", placeState: "NG:lagos" }, "never the city");
assert.deepEqual(boardPlace({ place: { country: "GH" } }), { placeCountry: "GH", placeState: null }, "shows the country only");
for (const u of [{ teen: true }, { kid: true }, { keepHidden: true }, { suspended: true }]) {
  assert.deepEqual(boardPlace({ place: { country: "NG", state: "Lagos" }, ...u }), { placeCountry: null, placeState: null }, JSON.stringify(u));
}
assert.deepEqual(boardPlace(undefined), { placeCountry: null, placeState: null });
assert.equal(boardPlace({ place: { country: "NG", state: "Lagos State" } }).placeState, boardPlace({ place: { country: "NG", state: "lagos" } }).placeState, "written differently, the same state");

// ── The chips over a board: Everyone, country, state (never the city) ──
const mine = rings({ country: "NG", state: "Lagos", city: "Ikeja" });
assert.deepEqual(boardAreas(mine), [
  { id: "all", level: "all", label: "Everyone" },
  { id: "c:NG", level: "country", label: "Nigeria" },
  { id: "s:NG:lagos", level: "state", label: "Lagos State" },
]);
assert.deepEqual(boardAreas([]).map((a) => a.id), ["all"], "no place: Everyone only");
assert.deepEqual(boardAreas(rings({ country: "NG", state: "Lagos" }, { teen: true })).map((a) => a.id), ["all", "c:NG", "s:NG:lagos"], "a teen can look at their state's board");
assert.deepEqual(parseArea("s:NG:lagos"), { field: "placeState", value: "NG:lagos" });
assert.deepEqual(parseArea("c:NG"), { field: "placeCountry", value: "NG" });
for (const bad of ["all", "", "c:ng", "s:NG:", "s:NG:la gos", "x:NG", null, "c:NGA"]) assert.equal(parseArea(bad), null, String(bad));

// ── Trending chips: only the levels Admin switched on ──
const wide = [...mine].reverse(); // country, state, city
assert.deepEqual(trendChips(wide, DEFAULT_PLACE_SETTINGS), [], "all off at first");
assert.deepEqual(trendChips(wide, { ...DEFAULT_PLACE_SETTINGS, trendState: true, trendCity: true }).map((r) => r.label), ["Lagos State", "Ikeja"]);

// ── What the page asks for → the rings, widest first; a level that's off, or a place that doesn't read, is everyone ──
const on = { ...DEFAULT_PLACE_SETTINGS, trendCountry: true, trendState: true, trendCity: true };
assert.deepEqual(trendRings({ level: "city", country: "NG", state: "Lagos", city: "Ikeja" }, on)!.map((r) => r.label), ["Nigeria", "Lagos State", "Ikeja"]);
assert.deepEqual(trendRings({ level: "country", country: "ng" }, on)!.map((r) => r.label), ["Nigeria"]);
assert.equal(trendRings({ level: "city", country: "NG", state: "Lagos", city: "Ikeja" }, { ...on, trendCity: false }), null, "switched off");
assert.equal(trendRings({ level: "state", country: "NG" }, on), null, "a state with no name");
assert.equal(trendRings({ level: "state", country: "ZZ", state: "X" }, on), null, "not a country");
assert.equal(trendRings({ level: "street", country: "NG" }, on), null);

// ── A list by place: there first, then wider, each with its note ──
type P = { id: string; place?: { country: string; state?: string; city?: string } | null };
const ikeja = { country: "NG", state: "Lagos", city: "Ikeja" }, yaba = { country: "NG", state: "Lagos", city: "Yaba" }, abuja = { country: "NG", state: "FCT (Abuja)" }, accra = { country: "GH" };
const list: P[] = [
  { id: "a", place: accra }, { id: "b", place: yaba }, { id: "c", place: ikeja }, { id: "d", place: null }, { id: "e", place: abuja }, { id: "f", place: ikeja }, { id: "g", place: yaba },
];
const rs = trendRings({ level: "city", country: "NG", state: "Lagos", city: "Ikeja" }, on)!;
const out = nearTrending(list, (x) => x.place, rs, 10);
assert.deepEqual(out.map((x) => x.id), ["c", "f", "b", "g", "e", "a", "d"], "Ikeja, then the rest of Lagos, Nigeria, everywhere; each in trending order");
assert.equal(out[0].nearNote, undefined);
assert.equal(out[2].nearNote, "Only 2 trending in Ikeja. Here's what's trending across Lagos State.");
assert.equal(out[4].nearNote, "That's everything from Lagos State. Here's what's trending across Nigeria.");
assert.equal(out[5].nearNote, "That's everything from Nigeria. Here's what's trending everywhere.");
assert.deepEqual(nearTrending(list, (x) => x.place, rs, 3).map((x) => x.id), ["c", "f", "b"], "stops at the limit");
const none = nearTrending([{ id: "x", place: accra }], (x: P) => x.place, rs, 10);
assert.equal(none[0].nearNote, "Nothing trending in Ikeja yet. Here's what's trending everywhere.", "nothing there: straight to the nearest place with something");
assert.deepEqual(nearTrending(list, (x) => x.place, [], 2).map((x) => x.id), ["a", "b"], "no place: everyone's trending");

console.log("PLACE BOARDS OK");
