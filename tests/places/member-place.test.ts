// Your place (lib/member-place.ts): what a member may save, what others see, and how "near you" matches. npm run test:place
import assert from "node:assert/strict";
import { cleanPlace, inRing, livesNearFirst, liveStateLabel, nearSections, nearestFirst, nextRingNote, placeLabel, placeShort, publicPlace, rings, PlaceError } from "../../lib/member-place";

// Saving
assert.equal(cleanPlace({ country: "" }), null, "an empty country removes the place");
assert.deepEqual(cleanPlace({ country: "ng", state: "lagos", city: "  ikeja  gra ", show: "city" }), { country: "NG", state: "Lagos", city: "Ikeja Gra", show: "city" });
assert.deepEqual(cleanPlace({ country: "NG", state: "Lagos State", city: "Ikeja" })!.show, "state", "state and country is the default");
assert.throws(() => cleanPlace({ country: "XX" }), PlaceError);
assert.throws(() => cleanPlace({ country: "NG", state: "Atlantis" }), PlaceError);
assert.equal(cleanPlace({ country: "NG", city: "Ikeja" })!.city, "", "a city goes with a state");
assert.equal(cleanPlace({ country: "GH", state: "greater accra<script>", city: "Accra" })!.state, "Greater Accra", "other countries' regions are tidied");

// What others see
const amaka = cleanPlace({ country: "NG", state: "Lagos", city: "Ikeja", show: "state" })!;
assert.deepEqual(publicPlace(amaka), { country: "NG", state: "Lagos" }, "Amaka saved Ikeja but shows state and country");
assert.deepEqual(publicPlace({ ...amaka, show: "city" }), { country: "NG", state: "Lagos", city: "Ikeja" });
assert.deepEqual(publicPlace({ ...amaka, show: "country" }), { country: "NG" });
assert.equal(publicPlace({ ...amaka, show: "none" }), null);
assert.equal(publicPlace({ ...amaka, show: "city" }, { teen: true }), null, "teens are never on a profile");
assert.equal(publicPlace(amaka, { kid: true }), null, "children have no place");
assert.equal(placeLabel({ country: "NG", state: "Lagos", city: "Ikeja" }), "Ikeja, Lagos State, Nigeria");
assert.equal(placeLabel({ country: "NG", state: "FCT (Abuja)" }), "FCT (Abuja), Nigeria");
assert.equal(placeShort({ country: "NG", state: "Lagos" }), "Lagos State");
assert.equal(placeLabel({ country: "ZZ" }), "");

// Near you
const mine = rings(cleanPlace({ country: "NG", state: "Lagos", city: "Ikeja", show: "none" }));
assert.deepEqual(mine.map((r) => r.label), ["Ikeja", "Lagos State", "Nigeria"], "someone who shows nobody can still look near them");
assert.deepEqual(rings(amaka, { teen: true }).map((r) => r.label), ["Lagos State", "Nigeria"], "teens look by state, never city");
assert.deepEqual(rings(amaka, { kid: true }), []);
assert.equal(inRing(publicPlace(amaka), mine[0]), false, "Amaka never comes up when someone picks Ikeja");
assert.equal(inRing(publicPlace(amaka), mine[1]), true);
assert.equal(inRing({ country: "NG", state: "lagos state", city: "ikeja" }, mine[0]), true, "written differently still matches");
assert.equal(inRing(null, mine[2]), false);
const people = [
  { n: "far", p: { country: "GH" } },
  { n: "country", p: { country: "NG", state: "Kano" } },
  { n: "city", p: { country: "NG", state: "Lagos", city: "Ikeja" } },
  { n: "state", p: { country: "NG", state: "Lagos" } },
  { n: "none", p: undefined },
];
const sorted = nearestFirst(people, (x) => x.p, mine);
assert.deepEqual(sorted.map((x) => x.item.n), ["city", "state", "country", "far", "none"]);
assert.equal(nextRingNote(mine, 0, 1), "That's everything from Ikeja. Next, Lagos State.");
assert.equal(nextRingNote(mine, 2, Infinity), "That's everything from Nigeria. Next, everywhere.");

// Near you lists: widest first in the chips (country is where everyone starts), then the chosen ring and each wider one.
{
  const wide = rings({ country: "NG", state: "Lagos", city: "Ikeja" }).reverse();
  assert.deepEqual(wide.map((r) => r.label), ["Nigeria", "Lagos State", "Ikeja"], "the chips start on the country");
  const posts = [
    { n: "kano", p: { country: "NG", state: "Kano" } }, { n: "ikeja", p: { country: "NG", state: "Lagos", city: "Ikeja" } },
    { n: "accra", p: { country: "GH" } }, { n: "lagos", p: { country: "NG", state: "Lagos" } }, { n: "nobody", p: undefined },
  ];
  const byCity = nearSections(posts, (x) => x.p, wide, 2);
  assert.deepEqual(byCity.map((s) => s.items.map((x) => x.n)), [["ikeja"], ["lagos"], ["kano"], ["accra", "nobody"]]);
  assert.deepEqual(byCity.map((s) => s.note), ["", "That's everything from Ikeja. Next, Lagos State.", "That's everything from Lagos State. Next, Nigeria.", "That's everything from Nigeria. Next, everywhere."]);
  const byCountry = nearSections(posts, (x) => x.p, wide, 0);
  assert.deepEqual(byCountry.map((s) => s.items.map((x) => x.n)), [["kano", "ikeja", "lagos"], ["accra", "nobody"]], "country: everyone in Nigeria, in feed order");
  // An empty ring in between is skipped, and its note carried on.
  const skip = nearSections(posts.filter((x) => x.n !== "lagos"), (x) => x.p, wide, 2);
  assert.deepEqual(skip.map((s) => s.note), ["", "That's everything from Ikeja. Next, Nigeria.", "That's everything from Nigeria. Next, everywhere."]);
  assert.deepEqual(nearSections(posts, (x) => x.p, [], 0), [{ note: "", items: posts }], "no place: the list as it is");
  // Lives: the host's state, then country, then everyone; the city never counts.
  const lives = [{ id: "a", hostPlace: { country: "GH" } }, { id: "b", hostPlace: { country: "NG", state: "Kano" } }, { id: "c" }, { id: "d", hostPlace: { country: "NG", state: "Lagos" } }];
  assert.deepEqual(livesNearFirst(lives, wide).map((l) => l.id), ["d", "b", "a", "c"]);
  assert.equal(liveStateLabel({ country: "NG", state: "Lagos" }), "Lagos State");
  assert.equal(liveStateLabel({ country: "GH" }), "Ghana");
}

console.log("PLACE OK");
