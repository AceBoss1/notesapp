// Places, part 4 on the emulator: Arcade leaderboards and the Notes Life Billionaires List by country and state, the place kept on each row
// in step with Your place, and the Admin switches. Run inside npm run test:place-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const P = await import("../../lib/member-place-server");
  const PB = await import("../../lib/place-boards-server");
  const B = await import("../../lib/arcade/boards-server");
  const L = await import("../../lib/life/server");

  // Members: two in Lagos, one in Abuja, one in Accra, a teen in Lagos, one hidden in Lagos.
  const people: [string, Record<string, unknown>][] = [
    ["ada", { username: "ada", displayName: "Ada" }], ["tunde", { username: "tunde", displayName: "Tunde" }], ["musa", { username: "musa", displayName: "Musa" }],
    ["kofi", { username: "kofi", displayName: "Kofi" }], ["teeny", { username: "teeny", displayName: "Teeny", teen: true }], ["quiet", { username: "quiet", displayName: "Quiet", keepHidden: true }],
  ];
  for (const [uid, u] of people) await db.doc(`users/${uid}`).set(u);
  // Rows from before part 4: no place on them yet.
  const wins: Record<string, number> = { ada: 40, tunde: 30, musa: 50, kofi: 60, teeny: 45, quiet: 35 };
  for (const [uid, v] of Object.entries(wins)) {
    await db.doc(`arcadeBoards/ludo/people/${uid}`).set({ uid, value: v, wins: v, losses: 0, day: "", dayGain: 0, dayNpc: 0, updatedAt: "2026-12-01T00:00:00Z" });
    await db.doc(`lifePlayers/${uid}`).set({ uid, username: uid, name: uid, avatar: "", city: "abuja", netWorth: v * 1_000_000, owned: [] });
  }

  // Saving a place puts it on their rows (state at most; never for the teen or the hidden member).
  await P.savePlace(db, "ada", { country: "NG", state: "Lagos", city: "Ikeja", show: "city" });
  await P.savePlace(db, "tunde", { country: "NG", state: "Lagos", show: "state" });
  await P.savePlace(db, "musa", { country: "NG", state: "FCT (Abuja)", show: "state" });
  await P.savePlace(db, "kofi", { country: "GH", state: "Greater Accra", show: "country" });
  await P.savePlace(db, "teeny", { country: "NG", state: "Lagos", show: "state" });
  await db.doc("users/quiet").update({ place: { country: "NG", state: "Lagos" } }); // shows a place, but is kept hidden
  await PB.refreshBoardPlaces(db, "quiet");
  const row = async (uid: string) => (await db.doc(`arcadeBoards/ludo/people/${uid}`).get()).data()!;
  assert.deepEqual([(await row("ada")).placeCountry, (await row("ada")).placeState], ["NG", "NG:lagos"]);
  assert.deepEqual([(await row("kofi")).placeCountry, (await row("kofi")).placeState], ["GH", null], "shows the country only");
  assert.deepEqual([(await row("teeny")).placeState, (await row("quiet")).placeState], [null, null], "never a teen or a hidden member");
  assert.equal((await db.doc("lifePlayers/ada").get()).data()?.placeState, "NG:lagos", "the Notes Life player too");
  assert.equal((await db.doc("arcadeBoards/snake/people/ada").get()).exists, false, "no row made for a game they haven't played");

  // Boards by state.
  const lagos = await B.getBoard(db, "ludo", "ada", "s:NG:lagos");
  assert.deepEqual(lagos.people.map((p) => p.username), ["ada", "tunde"], "only those who show Lagos State");
  assert.equal(lagos.byPlace, true); assert.equal(lagos.area, "s:NG:lagos");
  assert.deepEqual(lagos.me, { rank: 1, value: 40 });
  assert.ok(lagos.npcs.length > 0, "the computer players stay everyone's");
  const ng = await B.getBoard(db, "ludo", null, "c:NG");
  assert.deepEqual(ng.people.map((p) => p.username), ["musa", "ada", "tunde"]);
  const all = await B.getBoard(db, "ludo", null, null);
  assert.deepEqual(all.people.map((p) => p.username), ["kofi", "musa", "ada", "tunde"], "everyone (teens and hidden members only to friends)");
  const teenView = await B.getBoard(db, "ludo", "teeny", "s:NG:lagos");
  assert.deepEqual(teenView.me?.notHere, true, "a teen can look but isn't on it");
  assert.equal(teenView.me?.rank, null);
  assert.deepEqual((await B.getBoard(db, "ludo", "kofi", "s:NG:lagos")).me?.notHere, true, "someone from elsewhere isn't on it");

  // Notes Life: Near you.
  const rich = await L.richList(db, "tunde", 20, false, false, "s:NG:lagos");
  assert.deepEqual(rich.rows.map((r) => r.uid), ["ada", "tunde"], "real players who show Lagos State; no residents 🤖");
  assert.equal(rich.me?.rank, 2); assert.equal(rich.area, "s:NG:lagos");
  const richAll = await L.richList(db, "tunde", 20, false, false, null);
  assert.ok(richAll.rows.some((r) => r.uid.startsWith("npc:")), "Everyone keeps the residents");
  assert.equal((await L.richList(db, "kofi", 20, false, false, "s:NG:lagos")).me?.notHere, true);

  // Changing or removing a place moves the rows.
  await P.savePlace(db, "tunde", { country: "NG", state: "Oyo", show: "state" });
  assert.equal((await row("tunde")).placeState, "NG:oyo");
  await P.savePlace(db, "ada", { country: "NG", state: "Lagos", show: "none" });
  assert.deepEqual([(await row("ada")).placeCountry, (await row("ada")).placeState], [null, null], "shows nobody: off the place boards");
  assert.deepEqual((await B.getBoard(db, "ludo", null, "s:NG:lagos")).people, []);

  // The Admin switches: boards by place off → the whole board, whatever is asked.
  assert.deepEqual(await PB.getPlaceSettings(db, 0), { trendCountry: false, trendState: false, trendCity: false, boardsByState: true }, "the defaults");
  await PB.savePlaceSettings(db, { boardsByState: false, trendState: true }, "admin1");
  const off = await B.getBoard(db, "ludo", null, "c:NG");
  assert.equal(off.byPlace, false); assert.equal(off.area, undefined);
  assert.equal(off.people.length, 4);
  assert.equal((await db.doc("serverConfig/places").get()).data()?.updatedBy, "admin1");
  assert.equal((await L.richList(db, "tunde", 20, false, false, "c:NG")).area, undefined);
  await PB.savePlaceSettings(db, {}, "admin1");

  // Counts beside the switches: what members show.
  const c = await PB.placeCounts(db);
  assert.equal(c.members, 9, "these six and the three from member-place.emulator.ts, run first on the same emulator");
  assert.deepEqual(c.country, { people: 4, places: 2 }, "tunde, musa, kofi (country only) and quiet; ada shows nobody, the teen nothing");
  assert.deepEqual(c.state, { people: 3, places: 3 });
  assert.deepEqual(c.city, { people: 0, places: 0 });
  console.log("PLACE BOARDS SERVER OK");

  // Places part 5. "Where are you based?": asked, Not now, once more after 30 days, then never.
  await db.doc("users/newbie").set({ username: "newbie", displayName: "Newbie" });
  assert.equal(await P.placeAskOf(db, "newbie"), true);
  await P.placeLater(db, "newbie");
  assert.equal(await P.placeAskOf(db, "newbie"), false);
  await db.doc("placeAsks/newbie").update({ at: new Date(Date.now() - 31 * 86_400_000).toISOString() });
  assert.equal(await P.placeAskOf(db, "newbie"), true, "once more after 30 days");
  await P.placeLater(db, "newbie");
  await db.doc("placeAsks/newbie").update({ at: new Date(Date.now() - 400 * 86_400_000).toISOString() });
  assert.equal(await P.placeAskOf(db, "newbie"), false, "then never again");

  // The places people show, for ClockIt-Na, Replays and Communities on Trending: none for the teen or the hidden member.
  await db.doc("users/lagosian").set({ username: "lagosian", displayName: "Lagosian", place: { country: "NG", state: "Lagos" } }); // as Your place writes it
  const shown = await PB.shownPlaces(db, ["lagosian", "teeny", "quiet", "nobody"]);
  assert.deepEqual(shown.get("lagosian"), { country: "NG", state: "Lagos" });
  assert.equal(shown.get("teeny"), null); assert.equal(shown.get("quiet"), null); assert.equal(shown.get("nobody"), null);
  const items = [{ u: "musa" }, { u: "kofi" }, { u: "lagosian" }];
  const shown2 = await PB.shownPlaces(db, items.map((x) => x.u));
  const offList = await PB.trendByPlace(db, items, (x) => shown2.get(x.u), { level: "state", country: "NG", state: "Lagos" }, 10);
  assert.equal(offList.place, undefined, "a level Admin has off is Everywhere");
  assert.deepEqual(offList.list.map((x) => x.u), ["musa", "kofi", "lagosian"]);
  await PB.savePlaceSettings(db, { trendCountry: true, trendState: true }, "admin1"); PB.resetPlaceSettingsCache();
  const inLagos = await PB.trendByPlace(db, items, (x) => shown2.get(x.u), { level: "state", country: "NG", state: "Lagos" }, 10);
  assert.equal(inLagos.place, "Lagos State");
  assert.equal(inLagos.list[0].u, "lagosian", "Lagos first");
  assert.ok(inLagos.list.slice(1).some((x) => "nearNote" in x && x.nearNote), "then wider, with a note");
  await PB.savePlaceSettings(db, {}, "admin1"); PB.resetPlaceSettingsCache();
  console.log("PLACES PART 5 SERVER OK");
})().catch((e) => { console.error(e); process.exit(1); });
