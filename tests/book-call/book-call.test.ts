// "Book a call with me" links, the pure rules (lib/book-call.ts): checking the settings, which days and times are open, the share
// links and the @username made for a new account. Run: npm run test:book-call → "BOOK CALL OK".
import assert from "node:assert/strict";
import { BOOK_ABOUT_MAX, BOOK_TITLE_MAX, DEFAULT_TITLE, bookUrl, cardKicker, cleanLink, cleanNote, lagosDate, lockId, offered, openDates, quickUsername, shareLinks, slotsOn, weekSummary } from "../../lib/book-call";

const base = { enabled: true, title: "Book a Product Strategy call", about: "Idea to launch in 4 weeks.", minutes: 30, kind: "video", availability: { "1": ["10:00", "14:00"], "3": ["23:45"] }, noticeHours: 4, aheadDays: 14 };

// settings
const ok = cleanLink(base);
assert.ok(ok.ok);
if (ok.ok) {
  assert.deepEqual(ok.value.availability, { "1": ["10:00", "14:00"] }, "a time that runs past midnight is dropped");
  assert.equal(ok.value.title, "Book a Product Strategy call");
}
assert.equal((cleanLink({ ...base, title: "" }) as { value: { title: string } }).value.title, DEFAULT_TITLE, "an empty title gets the default");
assert.match((cleanLink({ ...base, title: "x".repeat(BOOK_TITLE_MAX + 1) }) as { error: string }).error, /title/);
assert.match((cleanLink({ ...base, about: "x".repeat(BOOK_ABOUT_MAX + 1) }) as { error: string }).error, /line/);
assert.match((cleanLink({ ...base, minutes: 25 }) as { error: string }).error, /how long/);
assert.match((cleanLink({ ...base, kind: "phone" }) as { error: string }).error, /voice or video/);
assert.match((cleanLink({ ...base, noticeHours: 3 }) as { error: string }).error, /how soon/);
assert.match((cleanLink({ ...base, aheadDays: 365 }) as { error: string }).error, /how far/);
assert.match((cleanLink({ ...base, availability: { "1": ["9am"] } }) as { error: string }).error, /couldn't be read/);
assert.match((cleanLink({ ...base, availability: {} }) as { error: string }).error, /at least one time/);
assert.ok(cleanLink({ ...base, enabled: false, availability: {} }).ok, "off with no times is fine");
assert.equal((cleanLink({ ...base, title: "Book\u0000 a   call\n" }) as { value: { title: string } }).value.title, "Book a call", "one clean line");

// days and times (Lagos is UTC+1, no daylight saving)
const link = { availability: { "1": ["10:00", "14:00"], "2": ["09:00"] }, noticeHours: 4, aheadDays: 14 };
const now = Date.parse("2026-12-21T08:00:00Z"); // Monday 21 Dec, 9:00 in Lagos
assert.equal(lagosDate(Date.parse("2026-12-20T23:30:00Z")), "2026-12-21", "half past midnight in Lagos is the next day");
assert.deepEqual(slotsOn(link, "2026-12-21", new Set(), now), ["2026-12-21T13:00:00.000Z"], "10:00 is within the 4 hours' notice; 14:00 is open");
assert.deepEqual(slotsOn(link, "2026-12-22", new Set(), now), ["2026-12-22T08:00:00.000Z"]);
assert.deepEqual(slotsOn(link, "2026-12-22", new Set(["2026-12-22T08:00:00.000Z"]), now), [], "a taken time isn't offered");
assert.deepEqual(slotsOn(link, "2026-12-20", new Set(), now), [], "the past isn't offered");
assert.deepEqual(slotsOn(link, "2027-01-11", new Set(), now), [], "past aheadDays isn't offered");
assert.deepEqual(slotsOn(link, "bad", new Set(), now), []);
assert.deepEqual(openDates(link, now), ["2026-12-21", "2026-12-22", "2026-12-28", "2026-12-29", "2027-01-04"], "up to 14 days ahead (4 Jan, not 5 Jan)");
assert.deepEqual(openDates({ ...link, noticeHours: 48 }, now).slice(0, 2), ["2026-12-28", "2026-12-29"], "today and tomorrow are inside 48 hours");
assert.ok(offered(link, "2026-12-21T13:00:00Z", now));
assert.ok(!offered(link, "2026-12-21T13:30:00Z", now), "not one of the times");
assert.ok(!offered(link, "2026-12-21T09:00:00Z", now), "too soon");
assert.ok(!offered(link, "nonsense", now));

// ids, words, links
assert.equal(lockId("u1", "2026-12-21T13:00:00.000Z"), "u1_2026-12-21T13-00-00-000Z");
assert.ok(!lockId("u1", "2026-12-21T13:00:00.000Z").includes("/"));
assert.equal(cleanNote("  hi\u0007 there\n\n\n\nbye  "), "hi there\n\nbye");
assert.equal(cleanNote("x".repeat(900)).length, 500);
assert.equal(cardKicker(30, "video"), "Book a 30-minute video call");
assert.equal(cardKicker(15, "audio"), "Book a 15-minute voice call");
assert.equal(weekSummary({ "1": ["10:00"], "5": ["09:00"] }), "Mon, Fri");
assert.equal(weekSummary({}), "No times yet");
assert.equal(bookUrl("https://www.notesapp.name.ng/", "ada"), "https://www.notesapp.name.ng/book/ada");
const s = shareLinks("https://www.notesapp.name.ng/book/ada", "Book a call");
assert.equal(s.linkedin, "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fwww.notesapp.name.ng%2Fbook%2Fada");
assert.ok(s.whatsapp.startsWith("https://wa.me/?text=Book%20a%20call%20https"));

// @usernames for accounts made on the spot
assert.equal(quickUsername("Chidimma Ugwu", "c@example.com"), "chidimma_ugwu");
assert.equal(quickUsername("Zoë Ọkafor", null), "zoe_okafor", "accents dropped");
assert.equal(quickUsername("", "ada.lovelace@gmail.com"), "adalovelace", "from the email when there's no name");
assert.equal(quickUsername("Jo", ""), "memberjo", "never shorter than 3");
assert.equal(quickUsername("NotesApp Fan", ""), "fan", "never notesapp");
assert.equal(quickUsername("notesnotesappapp fan", ""), "fan", "not even once removed");
assert.equal(quickUsername("A very long name that keeps going", ""), "a_very_long_name_t");
const tried = quickUsername("Chidimma Ugwu", "", 1, () => 0.42);
assert.equal(tried, "chidimma_ugwu_420");
assert.ok(/^[a-z0-9_]{3,24}$/.test(quickUsername("A very long name that keeps going", "", 4, () => 0.123456)));

console.log("BOOK CALL OK");
