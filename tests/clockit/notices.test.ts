// ClockIt-Na's notifications, the pure rules (lib/clockit-notices.ts). Run: npm run test:clockit → "ALL OK".
import assert from "node:assert/strict";
import {
  SEEN_MAX, clockitNoticesHref, commentsHref, freshFollowers, groupMessage, inFilter, isClockitNotice, joinGroup, noticeDay, noticeOf, noticeWhen, peopleLabel, sections, unreadCounts,
  type ClockitNotification, type GroupState, type NoticePerson,
} from "../../lib/clockit-notices";

const P = (u: string): NoticePerson => ({ username: u, name: u.toUpperCase(), avatar: "" });
const N = (o: Partial<ClockitNotification> & { id: string }): ClockitNotification => ({ recipientUid: "ada", type: "like", message: "m", read: false, createdAt: "2026-12-24T09:00:00.000Z", ...o });

// Which ones are ClockIt-Na's: the tagged, and older ones whose link opens it. Never the rest of #NotesApp's.
assert.ok(isClockitNotice({ app: "clockit", linkHref: "/u/ada" }));
assert.ok(isClockitNotice({ linkHref: "/clockit?v=abc123" })); assert.ok(isClockitNotice({ linkHref: "/clockit/u/ada" })); assert.ok(isClockitNotice({ linkHref: "/clockit" }));
assert.ok(!isClockitNotice({ linkHref: "/clockitty" })); assert.ok(!isClockitNotice({ linkHref: "/journals/x" })); assert.ok(!isClockitNotice({}));

// Names.
assert.equal(peopleLabel([P("ada")], 1), "ADA");
assert.equal(peopleLabel([P("ada"), P("tobi")], 2), "ADA and TOBI");
assert.equal(peopleLabel([P("ada"), P("tobi"), P("chi")], 3), "ADA, TOBI and 1 other");
assert.equal(peopleLabel([P("ada"), P("tobi")], 12), "ADA, TOBI and 10 others");
assert.equal(peopleLabel([], 1), "Someone"); assert.equal(peopleLabel([], 3), "3 people");
assert.equal(groupMessage("save", [], 1), "1 person saved your ClockIt."); assert.equal(groupMessage("save", [], 3), "3 people saved your ClockIt.");
assert.equal(groupMessage("follow", [P("ada")], 1), "ADA started following you.");

// Counting up: the newest first, each person once, and what's new since it was read.
let g = joinGroup(null, P("ada"))!;
assert.deepEqual([g.n, g.fresh, g.seen], [1, 1, ["ada"]]);
assert.equal(joinGroup({ ...g, read: false }, P("ada")), null, "liking again counts nothing");
assert.equal(joinGroup({ ...g, read: true }, P("ada")), null);
g = joinGroup({ ...g, read: false }, P("tobi"))!;
assert.deepEqual([g.n, g.fresh, g.who.map((w) => w.username)], [2, 2, ["tobi", "ada"]]);
g = joinGroup({ ...g, read: true }, P("chi"))!;
assert.deepEqual([g.n, g.fresh], [3, 1], "read, then one more: one new");
g = joinGroup({ ...g, read: false }, P("dayo"))!;
assert.deepEqual([g.who.length, g.seen], [3, ["dayo", "chi", "tobi", "ada"]]);
let big: Partial<GroupState> | null = null;
for (let i = 0; i < SEEN_MAX + 5; i++) big = { ...joinGroup(big, P(`m${i}`))!, read: false };
assert.equal(big!.n, SEEN_MAX + 5); assert.equal(big!.seen!.length, SEEN_MAX);
// A save never has a name anywhere in it.
const s = joinGroup({ ...joinGroup(null, null)!, read: false }, null)!;
assert.deepEqual(s, { who: [], n: 2, fresh: 2, seen: [] });

// The day is Lagos's.
assert.equal(noticeDay(new Date("2026-12-24T22:59:00Z")), "2026-12-24"); assert.equal(noticeDay(new Date("2026-12-24T23:00:00Z")), "2026-12-25");

// Records: tagged ones, and older ones that keep their sentence.
const t = noticeOf(N({ id: "a", app: "clockit", kind: "comment", type: "comment", text: "Hi", postId: "vid000001", commentId: "c1", actorUsername: "bola", actorDisplayName: "Bola" }));
assert.deepEqual([t.kind, t.who[0].name, t.n, t.fresh, t.text, t.plain], ["comment", "Bola", 1, 1, "Hi", undefined]);
assert.equal(noticeOf(N({ id: "b", type: "mention", message: "@bola remixed your post. See their remix.", linkHref: "/clockit?remixes=x" })).kind, "remix");
assert.equal(noticeOf(N({ id: "c", type: "comment", message: "Bola commented on your video: “Hi”" })).plain, "Bola commented on your video: “Hi”");
assert.equal(noticeOf(N({ id: "d", read: true, app: "clockit", kind: "like", n: 4 })).fresh, 0);

// The filters. Followers have their own tab.
assert.ok(inFilter("save", "likes") && inFilter("comment_like", "likes") && inFilter("reply", "comments") && inFilter("remix", "mentions") && inFilter("gift", "all"));
assert.ok(!inFilter("gift", "likes") && !inFilter("comment", "mentions") && !inFilter("follow", "all"));

// Sections and times.
const now = new Date("2026-12-24T12:00:00Z");
const rows = [N({ id: "new", createdAt: "2026-12-10T00:00:00Z" }), N({ id: "wk", read: true, createdAt: "2026-12-20T00:00:00Z" }), N({ id: "old", read: true, createdAt: "2026-12-01T00:00:00Z" }), N({ id: "wk2", read: true, createdAt: "2026-12-22T00:00:00Z" })].map(noticeOf);
assert.deepEqual(sections(rows, new Set(["new"]), now).map((x) => [x.label, x.rows.map((r) => r.id)]), [["New", ["new"]], ["This week", ["wk2", "wk"]], ["Earlier", ["old"]]]);
assert.deepEqual(sections([], new Set(), now), []);
assert.deepEqual(["2026-12-24T11:59:30Z", "2026-12-24T11:56:00Z", "2026-12-24T10:00:00Z", "2026-12-21T12:00:00Z", "2026-12-12T23:30:00Z", "2025-12-12T10:00:00Z", "?"].map((x) => noticeWhen(x, now)), ["now", "4m", "2h", "3d", "13 Dec", "12 Dec 2025", ""]);

// The numbers on the bell and on New followers.
const list = [N({ id: "1", app: "clockit", kind: "like" }), N({ id: "2", app: "clockit", kind: "follow", type: "follow", n: 5, fresh: 3, seen: ["e", "d", "c", "b", "a"] }), N({ id: "3", linkHref: "/journals/x" }), N({ id: "4", app: "clockit", kind: "save", read: true })];
assert.deepEqual(unreadCounts(list), { all: 2, followers: 3 });
assert.deepEqual(Array.from(freshFollowers(list.map(noticeOf))), ["e", "d", "c"]);

assert.equal(clockitNoticesHref(), "/clockit/notifications"); assert.equal(clockitNoticesHref("followers"), "/clockit/notifications?tab=followers");
assert.equal(commentsHref("vid000001"), "/clockit?v=vid000001&comments=1");
console.log("ALL OK");
