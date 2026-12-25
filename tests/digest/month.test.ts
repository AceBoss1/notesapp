// The monthly digest's schedule (digestMonth), its place in the member list across runs and months (nextPlace), and the new ClockIt-Na,
// NotesCube and NotesDrama sections of the email (lib/digest.ts). Pure: no emulator. Run: npm run test:digest-month → "ALL OK".
import assert from "node:assert/strict";
import { DEFAULT_CHALLENGE } from "../../lib/challenge";
import { digestMonth, nextPlace, type RunPlace } from "../../lib/digest-server";
import { challengeFor, digestSubject, pickItems, renderDigestHtml, renderDigestText, type DigestEmail, type PoolItem } from "../../lib/digest";

const H = 3_600_000;
// ── When: the 1st of each month from 5 PM Lagos (16:00 UTC), for a week ──
{
  const dec1 = Date.UTC(2026, 11, 1, 16);
  const m = digestMonth(new Date(dec1));
  assert.deepEqual(m, { startsAt: dec1, id: "2026-12", prevId: "2026-11", nextStartsAt: Date.UTC(2027, 0, 1, 16) });
  assert.equal(digestMonth(new Date(dec1 + 6 * 24 * H)).id, "2026-12", "the week after still belongs to December's run");
  assert.equal(digestMonth(new Date("2026-12-31T22:59:00Z")).id, "2026-12", "the last minute of December in Lagos");
  assert.equal(digestMonth(new Date(dec1 - 60_000)).id, "2026-11", "a minute before 5 PM on the 1st is still November's");
  assert.equal(digestMonth(new Date(dec1 - 60_000)).startsAt, Date.UTC(2026, 10, 1, 16));
  const jan = digestMonth(new Date("2027-01-03T10:00:00Z"));
  assert.deepEqual([jan.id, jan.prevId], ["2027-01", "2026-12"], "across the year");
  assert.equal(digestMonth(new Date("2027-01-01T15:00:00Z")).id, "2026-12", "New Year's Day before 5 PM: December's");
  assert.equal(digestMonth(new Date("2026-03-01T16:00:00Z")).prevId, "2026-02");
}

// ── Where each run carries on: start to end, or, after a month that stopped at the email limit, from there round to the start ──
{
  const p = (o: Partial<RunPlace>): Omit<RunPlace, "done"> => ({ from: null, cursor: null, wrapped: false, ...o });
  assert.deepEqual(nextPlace(p({}), ["a", "b"], 2), { from: null, cursor: "b", wrapped: false, done: false }, "a full batch: carry on after b");
  assert.deepEqual(nextPlace(p({ cursor: "b" }), ["c"], 2), { from: null, cursor: "c", wrapped: false, done: true }, "a short batch: the end");
  assert.deepEqual(nextPlace(p({ cursor: "c" }), [], 2), { from: null, cursor: "c", wrapped: false, done: true }, "nothing left: done");
  // Last month stopped after "m": this month starts after "m", goes to the end, then from the start to "m".
  let at = p({ from: "m", cursor: "m" });
  const seen: string[] = [];
  const users = ["a", "b", "m", "n", "z"];
  for (let i = 0; i < 10; i++) {
    const after = at.cursor ? users.filter((u) => u > at.cursor!) : users;
    const ids = (at.wrapped && at.from ? after.filter((u) => u <= at.from!) : after).slice(0, 2);
    seen.push(...ids);
    const next = nextPlace(at, ids, 2);
    if (next.done) break;
    at = next;
  }
  assert.deepEqual(seen, ["n", "z", "a", "b", "m"], "everyone once, starting where last month stopped");
}

// ── The email: the new sections, tagged links, the monthly wording ──
{
  const item = (title: string, extra: Partial<PoolItem> = {}): PoolItem => ({ id: title, title, href: `https://www.notesapp.name.ng/x/${title}`, image: null, price: "Video · 3 min", by: "Ada", why: "40 views this month", tags: [], heat: 1, ...extra });
  const pool = [item("mine", { ownerUid: "u_me", heat: 99 }), item("hot", { heat: 50 }), item("design", { tags: ["Design"], heat: 1 })];
  assert.deepEqual(pickItems(pool, { uid: "u_me", interests: ["design"] }).map((x) => x.title), ["design", "hot"], "interests first, never their own");
  const d: DigestEmail = {
    reader: { name: "Ada", username: "ada", avatar: "https://x/a.png" }, stories: [{ title: "Hello", summary: "s", href: "https://www.notesapp.name.ng/journals/hello", image: null, writerName: "W", writerAvatar: "https://x/w.png", readMinutes: 2, likes: 0, comments: 0, premium: false }],
    clockit: [item("clip")], cube: [item("talk")], drama: [item("love")], site: "https://www.notesapp.name.ng", appUrl: "https://app", unsubscribeUrl: "https://www.notesapp.name.ng/api/digest/unsubscribe?u=1&t=2", interestsUrl: "https://www.notesapp.name.ng/interests", company: "NOTESAPP",
  };
  assert.equal(digestSubject(d), "Hello | #NotesApp Monthly Digest");
  const html = renderDigestHtml(d), text = renderDigestText(d);
  for (const h of ["FROM CLOCKIT-NA", "FROM NOTESCUBE", "FROM NOTESDRAMA", "THIS MONTH&rsquo;S HIGHLIGHTS", "Monthly Digest", "Unsubscribe from the monthly digest"]) assert.ok(html.includes(h), h);
  assert.ok(!/weekly/i.test(html) && !/weekly/i.test(text), "no 'weekly' left in the email");
  assert.ok(html.indexOf("FROM NOTESCUBE") < html.indexOf("FROM NOTESDRAMA") && html.indexOf("FROM NOTESDRAMA") < html.indexOf("FROM CLOCKIT-NA"), "NotesCube, live highlights, NotesDrama, then ClockIt-Na");
  assert.ok(html.includes("/x/clip?r=digest") && html.includes("/clockit?feed=trending&amp;days=30&amp;r=digest"), "links to our pages carry ?r=digest");
  assert.ok(text.includes("From ClockIt-Na:") && text.includes("From NotesCube:") && text.includes("From NotesDrama:") && text.includes("- love · Video · 3 min · Ada (40 views this month)"));
  assert.ok(!renderDigestHtml({ ...d, clockit: [], cube: undefined, drama: [] }).includes("FROM NOTESCUBE"), "an empty section is left out");
  // All-time favourites come after every one from this month, whatever the views or interests
  const filled = [item("old", { heat: 9999, tags: ["Design"], fill: true }), item("new1", { heat: 3 }), item("new2", { heat: 1 })];
  assert.deepEqual(pickItems(filled, { interests: ["design"] }).map((x) => x.title), ["new1", "new2", "old"]);
  assert.ok(!("fill" in pickItems(filled, { interests: [] })[2]), "fill isn't sent");
}

// ── The #1MillionNairaNotesAppChallenge at the top ──
{
  const s = { ...DEFAULT_CHALLENGE };
  const before = challengeFor(s, "https://www.notesapp.name.ng", new Date("2026-12-25T12:00:00Z"))!;
  assert.equal(before.headline, "Starts 1 January 2027: ₦1,000,000 for 10 creators every month");
  assert.deepEqual(before.prizes.map((p) => p.amount), ["₦500,000", "₦250,000", "₦250,000"]);
  assert.match(before.prizes[0].what, /less 7\.5% VAT/);
  assert.match(before.steps[0], /100,000 views and 10,000 new followers/); assert.match(before.steps[2], /2,000 members .* 5 minutes/); assert.match(before.steps[3], /₦5,000 to ₦25,000/);
  assert.equal(before.image, "https://www.notesapp.name.ng/images/brand/challenge-graphic.webp");
  assert.equal(challengeFor(s, "https://x", new Date("2027-01-02T12:00:00Z")), undefined, "after the start: only while it's open");
  assert.match(challengeFor({ ...s, open: true }, "https://x", new Date("2027-02-01T12:00:00Z"))!.headline, /^On now/);
  const d: DigestEmail = {
    reader: { name: "Ada", username: "ada", avatar: "https://x/a.png" }, stories: [{ title: "Hello", summary: "s", href: "https://www.notesapp.name.ng/journals/hello", image: null, writerName: "W", writerAvatar: "https://x/w.png", readMinutes: 2, likes: 0, comments: 0, premium: false }],
    challenge: before, site: "https://www.notesapp.name.ng", appUrl: "https://app", unsubscribeUrl: "https://u", interestsUrl: "https://www.notesapp.name.ng/interests", company: "NOTESAPP",
  };
  const html = renderDigestHtml(d), text = renderDigestText(d);
  assert.ok(html.indexOf("data-digest-challenge") < html.indexOf("THIS MONTH&rsquo;S HIGHLIGHTS"), "the challenge sits above the journals");
  assert.ok(html.includes("/challenge?r=digest") && html.includes("See the challenge"));
  assert.ok(text.includes("Starts 1 January 2027") && text.includes("1. Reach 100,000 views"));
}
console.log("ALL OK");
process.exit(0);
