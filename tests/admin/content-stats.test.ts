// Admin → Content product pages (lib/content-products.ts): the arithmetic behind each product's Analytics section. Pure, no database.
// Run: npx -y tsx tests/admin/content-stats.test.ts (part of npm run test:menus)
import assert from "node:assert/strict";
import { CONTENT_PRODUCTS, TOP_N, contentProduct, dailyFrom, lagosDay, lastDays, summarise, trend, type StatRow } from "../../lib/content-products";
import { ADMIN_SECTIONS } from "../../lib/admin-access";

const DAY = 86_400_000;
// 14 Dec 2026, 23:30 UTC = 00:30 on the 15th in Lagos
const now = Date.UTC(2026, 11, 14, 23, 30);

// Lagos days: UTC+1 all year, so 23:30 UTC is already the next day.
assert.equal(lagosDay(now), "2026-12-15");
assert.equal(lagosDay(Date.UTC(2026, 11, 14, 22, 59)), "2026-12-14");
const days = lastDays(now);
assert.equal(days.length, 30);
assert.equal(days[29], "2026-12-15");
assert.equal(days[0], "2026-11-16");
assert.equal(new Set(days).size, 30, "no day twice");

// Every product page is in the admin menu under Content (but NotesDrama, which arrives with its seeds page).
for (const p of CONTENT_PRODUCTS) {
  assert.equal(contentProduct(p.key), p);
  if (p.key === "drama") continue;
  assert.ok(ADMIN_SECTIONS.some((s) => s.href === p.admin && s.group === "Content"), `${p.name} is under Admin → Content`);
}
assert.equal(contentProduct("nope"), undefined);

const row = (id: string, ageDays: number, o: Partial<StatRow> = {}): StatRow => ({
  id, title: `T${id}`, at: ageDays < 0 ? 0 : now - ageDays * DAY, live: true, status: "Published", owner: `u${id}`, by: `@u${id}`, score: 0, href: `/x/${id}`, ...o,
});
const rows = [
  row("a", 0.5, { score: 10 }),
  row("b", 3, { score: 50, owner: "ua" }),
  row("c", 10, { live: false, status: "Draft", score: 0 }),
  row("d", 45, { score: 7 }),
  row("e", 90, { score: 7 }),
  row("f", -1, { score: 1 }), // date unknown: counted, but not as new and not in the newest list
];
const s = summarise("journals", rows, now);
assert.equal(s.total, 6);
assert.equal(s.live, 5);
assert.equal(s.creators, 5, "a and b share an owner");
assert.equal(s.score, 75);
assert.deepEqual([s.new7, s.new30, s.prev30], [2, 3, 1]);
assert.equal(s.daily.length, 30);
assert.equal(s.daily.reduce((t, d) => t + d.n, 0), 3, "only the last 30 days are drawn");
assert.equal(s.daily.find((d) => d.day === lagosDay(now - 0.5 * DAY))!.n >= 1, true);
assert.deepEqual(s.statuses, [{ label: "Published", n: 5 }, { label: "Draft", n: 1 }]);
assert.deepEqual(s.top.map((r) => r.id), ["b", "a", "d", "e", "f"], "ranked by the metric; a tie goes to the newer");
assert.ok(s.top.length <= TOP_N);
assert.deepEqual(s.recent.map((r) => r.id), ["a", "b", "c", "d", "e"]);
assert.equal(s.recent[0].at, new Date(now - 0.5 * DAY).toISOString());
assert.equal(summarise("journals", [row("x", 1, { title: "" })], now).recent[0].title, "(untitled)");
// A date in the future (a scheduled live) isn't new yet.
assert.equal(summarise("lives", [row("z", -0, { at: now + DAY })], now).new30, 0);
// A product can bring its own day counts (plays) and numbers.
const own = summarise("sounds", [], now, { daily: dailyFrom([{ day: days[29], n: 4 }], now), extra: [{ label: "Artists", value: "2" }] });
assert.equal(own.daily[29].n, 4);
assert.deepEqual(own.extra, [{ label: "Artists", value: "2" }]);
assert.deepEqual([own.total, own.creators, own.top.length], [0, 0, 0]);

// dailyFrom: the last 30 days oldest first, adding up repeats and dropping days outside.
const d = dailyFrom([{ day: days[0], n: 2 }, { day: days[0], n: 3 }, { day: "2020-01-01", n: 99 }, { day: days[29], n: Number.NaN }], now);
assert.equal(d.length, 30);
assert.equal(d[0].n, 5);
assert.equal(d[29].n, 0);
assert.equal(d.reduce((t, x) => t + x.n, 0), 5);

// trend: the phrase under "New in 30 days".
assert.equal(trend(0, 0), "");
assert.equal(trend(3, 0), "none in the 30 days before");
assert.equal(trend(14, 10), "+40% on the 30 days before");
assert.equal(trend(3, 4), "−25% on the 30 days before");
assert.equal(trend(5, 5), "same as the 30 days before");

console.log("content-stats: ok");
