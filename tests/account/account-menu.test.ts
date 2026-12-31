// The account menu (lib/account-menu.ts): four tiles then "See more", the folding sections, "More from #NotesApp" in the owner's
// order, what drops out when it doesn't apply, the signed-out menu, and shortcuts from what was opened lately. Run: npm run test:menus
import assert from "node:assert/strict";
import { ADMIN_SECTIONS, pathAllowed, type Access } from "../../lib/admin-access";
import { accountPages } from "../../lib/account-nav";
import { ADMIN_DASHBOARD, PINNED_MAX, RECENT_MAX, STAFF_PAGES, TILE_COUNT, accountMenu, allPlaces, forget, pin, pushRecent, shortcutsFrom, unpin, type MenuCtx } from "../../lib/account-menu";

const base: MenuCtx = { username: "ada", canPublish: true, isOrg: false, goLive: true, cycle: true, calToday: 2, wallet: true, messages: true, unreadDms: 3 };
const m = accountMenu(base);

// Four tiles, the most-used first; the rest under See more (owner, 22 Nov 2026: eight pushed Sign out out of reach).
assert.equal(m.tiles.length, TILE_COUNT);
assert.deepEqual(m.tiles.map((t) => t.label), ["My journal", "Messages", "Calendar", "My store"]);
assert.equal(m.tiles[1].badge, 3);
assert.equal(m.tiles[2].note, "2 today");
assert.deepEqual(m.more.map((t) => t.label), ["Wallet", "Saved", "Bookings", "Orders & parcels", "Go live", "My sounds", "Analytics", "My recap", "My tickets", "My giving", "Shipments", "Co-author invites", "My Cycle", "Communities"]);

// The sections, in order, and "More from #NotesApp" as the owner listed it.
assert.deepEqual(m.sections.map((s) => s.label), ["Settings and privacy", "Business and jobs", "Upgrades", "Help and support", "More from #NotesApp"]);
const apps = m.sections.find((s) => s.key === "apps")!;
assert.deepEqual(apps.items.map((i) => i.label), ["Notes Arcade", "NotesCube", "NotesDrama", "#1MillionNairaNotesAppChallenge", "#NigeriaDecides2027", "Notes Life", "Notes Academy", "Naija Exam Prep", "NotesApp Ventures", "NotesJob", "TeamHub", "Notes Tasks", "Nana", "Notes Live", "Media Live Studio PRO"]);
assert.deepEqual(apps.items.map((i) => i.href), ["/arcade", "/cube", "/drama", "/challenge", "/NigeriaDecides2027", "/life", "/academy", "/exam-prep", "/ventures", "/jobs", "/teams", "/tasks", "/nana", "/lives", "/studio"]);
// NotesDrama, and ClockIt-Na while Media is on, are in the list and so in "Add a shortcut" (Adams, 14 Dec 2026: "More from NotesApp is
// missing NotesDrama", "Even add a shortcut missed it").
{
  const withMedia = accountMenu({ ...base, media: true });
  const a = withMedia.sections.find((s) => s.key === "apps")!.items.map((i) => i.label);
  assert.deepEqual(a.slice(0, 4), ["Notes Arcade", "NotesCube", "NotesDrama", "ClockIt-Na"]);
  const places = allPlaces(withMedia).map((p) => p.href);
  assert.ok(places.includes("/drama") && places.includes("/clockit"), "both can be added as shortcuts");
  assert.ok(accountMenu({ ...base, username: null, media: true }).sections.find((s) => s.key === "apps")!.items.some((i) => i.href === "/drama"), "signed out too");
}

// Nothing appears twice anywhere in the menu.
// Every My account page (lib/account-nav.ts) and the other pages of your own are in the menu (owner, 22 Nov 2026: "I didn't see my sounds").
{
  const full = accountMenu({ ...base, isOrg: true, media: true });
  const all = [...full.tiles, ...full.more, ...full.sections.flatMap((s) => s.items)].map((i) => i.href);
  const own = [...accountPages({ wallet: true, media: true }).map((p) => p.href), "/profile/site", "/profile/jobs", "/profile/applications", "/profile/tasks", "/profile/boosts", "/profile/account", "/profile/family"];
  assert.deepEqual(own.filter((h) => !all.includes(h)), [], "a page of your own is missing from the menu");
  assert.ok(!accountMenu(base).sections.flatMap((s) => s.items).some((i) => i.href === "/profile/jobs"), "Jobs you post is for organisations");
  // #NotesApp's own roles are run from there too, by whoever reviews our hiring and nobody else on staff (owner, 26 Dec 2026)
  const jobsFor = (staff: Access) => accountMenu({ ...base, staff }).sections.find((s) => s.key === "business")!.items.some((i) => i.href === "/profile/jobs");
  assert.ok(jobsFor({ role: "super", depts: [] }) && jobsFor({ role: "admin", depts: ["hr"] }) && jobsFor({ role: "admin", depts: ["executive"], cos: true }));
  assert.ok(!jobsFor({ role: "admin", depts: ["finance"] }) && !jobsFor({ role: "admin", depts: ["executive"] }));
  assert.ok(!accountMenu(base).more.some((i) => i.href === "/profile/media"), "My media only when Media is on");
}
const hrefs = [...m.tiles, ...m.more, ...m.sections.flatMap((s) => s.items)].map((i) => i.href);
const twice = hrefs.filter((h, i) => hrefs.indexOf(h) !== i);
assert.deepEqual(twice.filter((h) => h !== "/profile/publishing" && h !== "/nana"), [], "only Rates/Start publishing and Nana may sit in two places");

// What doesn't apply drops out, and the tiles fill up from the next places.
const plain = accountMenu({ ...base, canPublish: false, goLive: false, cycle: false, calToday: -1, wallet: false, messages: false, unreadDms: 0 });
assert.equal(plain.tiles[0].label, "Start publishing");
assert.ok(!plain.tiles.some((t) => ["Messages", "Calendar", "Wallet"].includes(t.label)));
assert.equal(plain.tiles.length, TILE_COUNT);
assert.ok(![...plain.tiles, ...plain.more].some((t) => ["Go live", "My Cycle", "Shipments"].includes(t.label)));
assert.ok(!plain.sections[0].items.some((i) => i.label === "Organisation setup"));
assert.ok(accountMenu({ ...base, isOrg: true }).sections[0].items.some((i) => i.label === "Organisation setup"));
// A personal account can turn itself into an organisation from the menu (owner, 14 Dec 2026).
assert.ok(plain.sections[0].items.some((i) => i.label === "Make this an organisation" && i.href === "/organisation"));
assert.ok(!accountMenu({ ...base, isOrg: true }).sections[0].items.some((i) => i.label === "Make this an organisation"));

// Signed out: no tiles, just help and the apps.
const out = accountMenu({ ...base, username: null });
assert.deepEqual(out.tiles, []); assert.deepEqual(out.sections.map((s) => s.key), ["help", "apps"]);

// Shortcuts: newest first, no repeats, at most six, never a tile, and only places still in the menu.
let r: string[] = [];
for (const h of ["/tickets", "/arcade", "/write", "/tickets", "/nope", "/badges", "/jobs", "/studio", "/giving", "/life"]) r = pushRecent(r, h);
assert.equal(r.length, RECENT_MAX);
assert.deepEqual(r, ["/life", "/giving", "/studio", "/jobs", "/badges", "/nope"]);
assert.deepEqual(shortcutsFrom(["/write", "/arcade", "/nope", "/badges"], m).map((s) => s.label), ["Notes Arcade", "Verification badges"]);

// Pinned shortcuts (add/remove): pins first in the order pinned (tiles allowed), then recent ones that aren't pins or tiles.
let p: string[] = [];
p = pin(p, "/studio"); p = pin(p, "/write"); p = pin(p, "/studio");
assert.deepEqual(p, ["/studio", "/write"], "pinning twice keeps one");
const sc = shortcutsFrom(["/studio", "/badges", "/write"], m, p);
assert.deepEqual(sc.map((s) => [s.label, s.pinned]), [["Media Live Studio PRO", true], ["My journal", true], ["Verification badges", false]]);
assert.deepEqual(shortcutsFrom(["/badges"], m, unpin(p, "/studio")).map((s) => s.label), ["My journal", "Verification badges"]);
assert.deepEqual(forget(["/badges", "/jobs"], "/badges"), ["/jobs"]);
assert.deepEqual(shortcutsFrom([], m, ["/gone", "/jobs"]).map((s) => s.href), ["/jobs"], "a pin that left the menu is skipped");
let many: string[] = []; for (let i = 0; i < 20; i++) many = pin(many, `/x${i}`);
assert.equal(many.length, PINNED_MAX);
// Every place appears once in the Add list.
const places = allPlaces(m).map((i) => i.href);
assert.equal(new Set(places).size, places.length);
assert.ok(places.includes("/studio") && places.includes("/write") && places.includes("/badges"));

// #NotesApp staff (owner, 11 Dec 2026): the Admin dashboard, first among the sections and first in the Add list, so staff can pin it; then
// the staff pages used most (owner, 22 Dec 2026), only those each person's role opens.
{
  const everyone = [...m.tiles, ...m.more, ...m.sections.flatMap((s) => s.items)].map((i) => i.href);
  assert.ok(!everyone.some((h) => h.startsWith("/admin")), "only staff see staff pages");
  assert.ok(!m.sections.some((s) => s.key === "staff"));
  assert.ok(!accountMenu({ ...base, staff: null }).sections.some((s) => s.key === "staff"));
  assert.deepEqual(shortcutsFrom([], m, STAFF_PAGES.map((p) => p.href)), [], "pinned staff pages are dropped for someone who isn't staff");
  const sup: Access = { role: "super", depts: [] };
  const st = accountMenu({ ...base, staff: sup });
  assert.equal(st.sections[0].key, "staff");
  const labels = (a: Access) => accountMenu({ ...base, staff: a }).sections[0].items.map((i) => i.label);
  const all = ["Admin dashboard", "Team hub", "Staff library", "Message hub", "Time", "Nana-HR & hiring"];
  assert.deepEqual(labels(sup), [...all, "#NotesApp inbox", "Reports", "Payroll", "Team access"]);
  assert.deepEqual(labels({ role: "admin", depts: ["content"] }), all, "everyone on staff has these");
  assert.deepEqual(labels({ role: "admin", depts: ["support"] }), [...all, "#NotesApp inbox"]);
  assert.deepEqual(labels({ role: "admin", depts: ["finance"] }), [...all, "Payroll"]);
  assert.deepEqual(labels({ role: "admin", depts: ["moderation"] }), [...all, "Reports"]);
  assert.deepEqual(labels({ role: "admin", depts: ["executive"], cos: true }), [...all, "Team access"]);
  // Every staff page is a real Admin section, and nobody is shown one that /admin would turn them away from.
  for (const p of STAFF_PAGES) assert.ok(ADMIN_SECTIONS.some((s) => s.href === p.href), p.href);
  for (const d of ["support", "moderation", "finance", "growth", "marketing", "content", "product", "engineering", "executive", "hr", "legal"] as const) {
    const a: Access = { role: "admin", depts: [d] };
    for (const i of accountMenu({ ...base, staff: a }).sections[0].items) assert.ok(pathAllowed(a, i.href), `${d}: ${i.href}`);
  }
  assert.equal(allPlaces(st)[0].href, ADMIN_DASHBOARD, "staff see it first in the Add a shortcut list");
  assert.deepEqual(st.tiles, m.tiles, "the tiles don't change for staff");
  assert.deepEqual(shortcutsFrom([], st, pin(pin([], ADMIN_DASHBOARD), "/admin/team")).map((s) => [s.label, s.pinned]), [["Admin dashboard", true], ["Team hub", true]]);
  assert.deepEqual(shortcutsFrom(["/admin/team/library"], st).map((s) => s.href), ["/admin/team/library"], "opened lately counts too");
  assert.deepEqual(accountMenu({ ...base, username: null, staff: sup }).sections.map((s) => s.key), ["help", "apps"], "never when signed out");
}

console.log("ACCOUNT MENU (new) OK");
