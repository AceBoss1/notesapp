// NotesDrama creator profiles, the pure parts (lib/drama-profile.ts): addresses, tabs (drafts and My list only on your own), how series
// and seasons group, drafts never shown to others, the Episodes tab's order, and the analytics' period maths. Run: npm run test:drama.
import assert from "node:assert/strict";
import {
  DRAMA_ANALYTICS_PATH, DRAMA_PROFILE_PATH, DRAMA_NOT_RECORDED, addCompare, changePct, cleanDramaPeriod, compareDays, datesToBars, dramaAnalyticsHref,
  dramaProfileHref, dramaTabsFor, draftSeries, episodeHref, groupShows, isDramaAnalyticsTab, isDramaProfileTab, isDramaProfileView, latestEpisodes,
  pctOf, periodDays, periodStarts, publicSeries, sumDays,
} from "../../lib/drama-profile";

// ── Addresses ──
assert.equal(DRAMA_PROFILE_PATH, "/drama/u");
assert.equal(dramaProfileHref("ada"), "/drama/u/ada");
assert.equal(dramaProfileHref("@ada"), "/drama/u/ada", "a leading @ is dropped");
assert.equal(dramaProfileHref("ada", { tab: "series" }), "/drama/u/ada", "Series is the default tab, left out");
assert.equal(dramaProfileHref("ada", { view: "fans", tab: "episodes" }), "/drama/u/ada?view=fans&tab=episodes");
assert.ok(isDramaProfileView("gifts") && isDramaProfileView("friends") && !isDramaProfileView("analytics"));
assert.ok(isDramaProfileTab("drafts") && !isDramaProfileTab("videos"));
assert.equal(DRAMA_ANALYTICS_PATH, "/drama/analytics");
assert.equal(dramaAnalyticsHref(), "/drama/analytics");
assert.equal(dramaAnalyticsHref({ tab: "overview", days: 7 }), "/drama/analytics", "the defaults are left out");
assert.equal(dramaAnalyticsHref({ tab: "episodes", days: 28 }), "/drama/analytics?tab=episodes&days=28");
assert.ok(isDramaAnalyticsTab("audience") && !isDramaAnalyticsTab("lives"));
assert.equal(episodeHref("abc", 1), "/drama/abc");
assert.equal(episodeHref("abc", 4), "/drama/abc?ep=4");

// ── Tabs: Drafts and My list only on your own ──
assert.deepEqual(dramaTabsFor(false), ["series", "episodes"]);
assert.deepEqual(dramaTabsFor(true), ["series", "episodes", "drafts", "saved"]);

// ── Drafts are never shown to others ──
type S = { id: string; ownerUid: string; status: "draft" | "published"; title: string; seasonOf?: string; season?: number; publishedAt?: string; updatedAt?: string; cover?: string; episodes: { title: string; hook?: string; cover?: string }[] };
const ep = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `E${i + 1}`, hook: `hook ${i + 1}` }));
const all: S[] = [
  { id: "a1", ownerUid: "u", status: "published", title: "Runaway", publishedAt: "2026-12-01", episodes: ep(5) },
  { id: "a2", ownerUid: "u", status: "published", title: "Runaway S2", seasonOf: "a1", season: 2, publishedAt: "2026-12-10", episodes: ep(3) },
  { id: "a3", ownerUid: "u", status: "draft", title: "Runaway S3", seasonOf: "a1", season: 3, updatedAt: "2026-12-20", episodes: ep(2) },
  { id: "b1", ownerUid: "u", status: "published", title: "Beggars", publishedAt: "2026-12-05", episodes: ep(4) },
  { id: "c1", ownerUid: "u", status: "draft", title: "Secret", updatedAt: "2026-12-21", episodes: ep(1) },
  // A later season whose Season 1 isn't shown (another creator's, or a draft): a show of its own.
  { id: "d2", ownerUid: "u", status: "published", title: "Orphan S2", seasonOf: "zz", season: 2, publishedAt: "2026-11-01", episodes: ep(2) },
];
const pub = publicSeries(all);
assert.deepEqual(pub.map((s) => s.id), ["a1", "a2", "b1", "d2"], "only published series for everyone");
assert.deepEqual(draftSeries(all, false), [], "no drafts for anyone else");
assert.deepEqual(draftSeries(all, true).map((s) => s.id), ["a3", "c1"], "your own drafts, for you");

// ── Seasons group under Season 1; the show added to most recently first ──
const shows = groupShows(pub);
assert.deepEqual(shows.map((s) => s.root.id), ["a1", "b1", "d2"], "Runaway's Season 2 (10 Dec) makes it the newest show");
assert.deepEqual(shows[0].seasons.map((s) => s.id), ["a2"]);
assert.equal(shows.some((s) => s.root.id === "a3" || s.seasons.some((x) => x.id === "a3")), false, "the draft season never shows");
// Another creator's Season 1 never takes a season in.
const mixed = groupShows([{ ...all[0], ownerUid: "x" }, all[1]]);
assert.equal(mixed.length, 2);

// ── Episodes: the newest show first, its latest season first, the last episode first; part 1 is free ──
const eps = latestEpisodes(shows);
assert.equal(eps.length, 5 + 3 + 4 + 2);
assert.deepEqual(eps.slice(0, 4).map((e) => `${e.seriesId}:${e.season}:${e.ep}`), ["a2:2:3", "a2:2:2", "a2:2:1", "a1:1:5"]);
assert.equal(eps[0].seriesTitle, "Runaway", "a season shows under its show's title");
assert.equal(eps.find((e) => e.seriesId === "a1" && e.ep === 1)!.free, true);
assert.equal(eps.find((e) => e.seriesId === "a1" && e.ep === 5)!.free, false);
assert.equal(latestEpisodes(shows, 3).length, 3, "capped");

// ── Periods: 7, 28 or 60 days, by Lagos day, against the same number of days before ──
assert.equal(cleanDramaPeriod("28"), 28);
assert.equal(cleanDramaPeriod(30), 7, "anything else is 7");
const now = new Date("2026-12-22T10:00:00Z"); // 11:00 in Lagos
const p = periodDays(now, 7);
assert.equal(p.now.length, 7);
assert.equal(p.before.length, 7);
assert.equal(p.now[6], "2026-12-22", "today is the last day");
assert.equal(p.now[0], "2026-12-16");
assert.equal(p.before[6], "2026-12-15", "the period before ends the day before");
assert.equal(p.before[0], "2026-12-09");
// Late at night UTC is already tomorrow in Lagos.
assert.equal(periodDays(new Date("2026-12-22T23:30:00Z"), 7).now[6], "2026-12-23");
const p28 = periodDays(now, 28);
assert.equal(new Set([...p28.now, ...p28.before]).size, 56, "no day counted twice");
const days = { "2026-12-22": { plays: 5, opens: 2, adUnlocks: 1, paidEpisodes: 2 }, "2026-12-16": { plays: 3 }, "2026-12-15": { plays: 4 }, "2026-12-01": { plays: 100 } };
assert.equal(sumDays(days, p.now, "plays"), 8);
assert.deepEqual(compareDays(days, p, "plays"), { now: 8, before: 4 }, "1 December is outside both");
assert.deepEqual(compareDays(days, p, ["adUnlocks", "paidEpisodes", "paidParts"]), { now: 3, before: 0 });
assert.deepEqual(addCompare([{ now: 1, before: 2 }, { now: 3, before: 4 }]), { now: 4, before: 6 });
assert.equal(changePct(12, 10), 20);
assert.equal(changePct(5, 10), -50);
assert.equal(changePct(5, 0), null, "nothing before: no change to show");
assert.equal(pctOf(1, 3), 33);
assert.equal(pctOf(5, 0), 0);
// Records kept with a time start at midnight Lagos on the period's first day.
const w = periodStarts(now, 7);
assert.equal(w.from, "2026-12-15T23:00:00.000Z");
assert.equal(w.before, "2026-12-08T23:00:00.000Z");
const bars = datesToBars(["2026-12-22T09:00:00Z", "2026-12-21T23:30:00Z", "2026-12-01T00:00:00Z", "nope"], p.now);
assert.equal(bars.length, 7);
assert.equal(bars[6].n, 2, "23:30 UTC on the 21st is the 22nd in Lagos");
assert.equal(bars.reduce((n, b) => n + b.n, 0), 2, "dates outside the period are left out");
assert.match(DRAMA_NOT_RECORDED, /Watch time/);

console.log("DRAMA PROFILE OK");
