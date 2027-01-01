// Places part 5: Admin → Users by place (lib/admin-user-places.ts) and "Where are you based?" (lib/member-place.ts shouldAskPlace).
import assert from "node:assert/strict";
import { NO_PLACE, adminPlaceText, matchesPlace, placeFilterOf, placeOptions, placeParams, usersLinkFor } from "../../lib/admin-user-places";
import { ASK_AGAIN_DAYS, shouldAskPlace } from "../../lib/member-place";
import type { PersonPlace } from "../../lib/visit-places";

const places: Record<string, PersonPlace> = {
  ada: { country: "NG", state: "Lagos", city: "Lekki", show: "state" },
  tunde: { country: "NG", state: "Lagos", city: "Ikeja", show: "city" },
  kola: { country: "NG", state: "Lagos", city: "", show: "country" },
  musa: { country: "NG", state: "FCT Abuja", city: "Wuse", show: "none" },
  chi: { country: "NG", state: "Lagos", city: "Yaba", show: "city", teen: true },
  sam: { country: "GB", state: "England", city: "London", show: "city" },
};
const uids = [...Object.keys(places), "newbie", "old"];

// The filter from the address: a state needs a country, a city a state; "none" has no state.
assert.deepEqual(placeFilterOf((k) => ({ pc: "NG", ps: "Lagos", pt: "Ikeja" })[k] ?? null), { country: "NG", state: "Lagos", city: "Ikeja" });
assert.deepEqual(placeFilterOf((k) => ({ ps: "Lagos", pt: "Ikeja" })[k] ?? null), { country: "", state: "", city: "" });
assert.deepEqual(placeFilterOf((k) => ({ pc: NO_PLACE, ps: "Lagos" })[k] ?? null), { country: NO_PLACE, state: "", city: "" });
assert.deepEqual(placeParams({ country: "NG", state: "Lagos", city: "" }), { pc: "NG", ps: "Lagos" });

// Matching: hidden parts count for Admin; "Lagos State" and "lagos" are the same state; none = no place yet.
const pick = (f: Parameters<typeof matchesPlace>[1]) => uids.filter((u) => matchesPlace(places[u], f));
assert.deepEqual(pick({ country: "NG", state: "", city: "" }), ["ada", "tunde", "kola", "musa", "chi"]);
assert.deepEqual(pick({ country: "NG", state: "Lagos State", city: "" }), ["ada", "tunde", "kola", "chi"]);
assert.deepEqual(pick({ country: "NG", state: "lagos", city: "ikeja" }), ["tunde"]);
assert.deepEqual(pick({ country: NO_PLACE, state: "", city: "" }), ["newbie", "old"]);
assert.deepEqual(pick({ country: "", state: "", city: "" }), uids);

// The choices with counts, biggest first; states follow the country and cities the state.
const o = placeOptions(uids, places, { country: "NG", state: "Lagos", city: "" });
assert.equal(o.none, 2);
assert.deepEqual(o.countries.map((c) => [c.value, c.n]), [["NG", 5], ["GB", 1]]);
assert.deepEqual(o.states.map((c) => [c.label, c.n]), [["Lagos State", 4], ["FCT Abuja", 1]]);
assert.deepEqual(o.cities.map((c) => c.value).sort(), ["Ikeja", "Lekki", "Yaba"]);
assert.deepEqual(placeOptions(uids, places, { country: "", state: "", city: "" }).states, []);

// How a place reads on Admin → Users, with the hidden parts marked.
assert.deepEqual(adminPlaceText(places.ada), { text: "Lekki, Lagos State, Nigeria", hidden: "city private" });
assert.deepEqual(adminPlaceText(places.tunde), { text: "Ikeja, Lagos State, Nigeria", hidden: "" });
assert.deepEqual(adminPlaceText(places.kola), { text: "Lagos State, Nigeria", hidden: "state private" });
assert.equal(adminPlaceText(places.musa)?.hidden, "hidden from everyone");
assert.equal(adminPlaceText(places.chi)?.hidden, "hidden from everyone"); // teens never show a place
assert.equal(adminPlaceText(undefined), null);

// Where people are → Members → Admin → Users.
assert.equal(usersLinkFor("NG"), "/admin/users?pc=NG");
assert.equal(usersLinkFor("NG~Lagos~Ikeja"), "/admin/users?pc=NG&ps=Lagos&pt=Ikeja");
assert.equal(usersLinkFor("none"), "/admin/users?pc=none");

// Asked once, once more after 30 days, then never.
const now = new Date("2027-01-01T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
assert.equal(shouldAskPlace(null, now), true);
assert.equal(shouldAskPlace({ n: 1, at: daysAgo(3) }, now), false);
assert.equal(shouldAskPlace({ n: 1, at: daysAgo(ASK_AGAIN_DAYS) }, now), true);
assert.equal(shouldAskPlace({ n: 2, at: daysAgo(400) }, now), false);

console.log("ADMIN PLACES OK");
