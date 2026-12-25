// The bell's three tabs, "Needs you" and grouped rows (lib/notice-groups.ts). Run: npm run test:notices → "ALL OK".
import assert from "node:assert/strict";
import {
  PIN_DAYS, SUSPENSION_PIN, actionOf, arrivedPin, boldPart, countsOf, mergeNotices, namesLine, needsYou, peopleIn, pinAct, pinFields, pinText, pinTitle, rowsOf, sectionsOf,
  sourceLine, sourceOfNotice, tabOf, timeAgo,
} from "../../lib/notice-groups";
import type { AppNotification, NotificationType } from "../../lib/notifications";

const now = Date.parse("2026-12-26T12:00:00Z");
const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
let k = 0;
const n = (type: NotificationType, message: string, o: Partial<AppNotification> = {}): AppNotification => ({ id: `n${++k}`, recipientUid: "me", type, message, read: false, createdAt: ago(k / 100), ...o });
const by = (name: string) => ({ actorUsername: name.toLowerCase(), actorDisplayName: name, actorAvatar: `/${name}.png` });

// ── Tabs ──
assert.equal(tabOf(n("like", "")), "people");
assert.equal(tabOf(n("gift", "", { linkHref: "/u/ada" })), "people", "a gift is about who sent it");
assert.equal(tabOf(n("gift", "Your gift withdrawal was approved", { linkHref: "/u/ada?tab=gifts" })), "money", "the withdrawal of gift money is money");
assert.equal(tabOf(n("booking", "Payout of ₦45,000 is on its way.", { linkHref: "/profile/publishing" })), "money");
for (const t of ["order", "merch", "stock", "plan", "coupon", "books", "hotel", "course", "review", "ad", "referral"] as NotificationType[]) assert.equal(tabOf(n(t, "")), "money", t);
for (const t of ["announcement", "event", "community", "job", "nana", "team", "arcade", "badge", "role_changed", "suspended", "content_check"] as NotificationType[]) assert.equal(tabOf(n(t, "")), "updates", t);
assert.equal(tabOf(n("event", "Your ticket is ready", { linkHref: "/tickets" })), "money", "a ticket you paid for");
assert.equal(tabOf(n("challenge", "", { linkHref: "/profile/wallet" })), "money", "anything that lands in the wallet");
assert.equal(tabOf(n("event", "", { linkHref: "/tracking-tips" })), "updates", "a path that only starts the same isn't /track");
assert.equal(tabOf(n("some_new_type" as NotificationType, "")), "updates", "a type nobody sorted yet still shows");
assert.equal(tabOf(n("some_new_type" as NotificationType, "", { app: "clockit" })), "people");

// ── Needs you ──
const arrived = n("order", "Delivered? Please confirm: Phone case", { linkHref: "/orders", ...pinFields(arrivedPin("ref1", "Phone case")) });
assert.equal(pinTitle(arrived), "Has your Phone case arrived?"); assert.equal(pinAct(arrived), "Confirm"); assert.equal(pinText(arrived), "Confirm it, or report a problem.");
assert.equal(arrived.pinKey, "order_ref1");
assert.deepEqual(needsYou([n("like", "x"), arrived], now), [arrived], "only what's pinned");
assert.deepEqual(needsYou([{ ...arrived, read: true }], now), [], "opened: gone");
assert.deepEqual(needsYou([{ ...arrived, createdAt: ago(24 * PIN_DAYS + 1) }], now), [], "it doesn't nag for ever");
const older = { ...arrived, id: "older", createdAt: ago(30) };
assert.deepEqual(needsYou([arrived, older], now), [arrived], "one per thing");
const oldSuspension = n("suspended", "Your account was suspended until lifted: spam"); // written before pins existed
assert.deepEqual(needsYou([oldSuspension], now), [oldSuspension]);
assert.equal(pinTitle(oldSuspension), SUSPENSION_PIN.title); assert.equal(pinText(oldSuspension), oldSuspension.message); assert.equal(pinAct(oldSuspension), "See why");
assert.deepEqual(needsYou([n("unsuspended", "Your account is active again."), oldSuspension], now), [], "lifted since");
assert.equal(needsYou([oldSuspension, n("unsuspended", "Active again.")], now).length, 1, "lifted before, suspended again");
assert.ok(pinFields({ key: "k", title: "t".repeat(200), act: "a".repeat(50) }).pinTitle.length === 90 && !("pinText" in pinFields({ key: "k", title: "t", act: "a" })), "fits, and never writes undefined to Firestore");

// ── Rows ──
const likes = ["Ada", "Tobi", "Ngozi", "Musa"].map((x) => n("like", `${x} liked "Rain"`, { linkHref: "/journals/rain", ...by(x) }));
const other = n("like", `Ada liked "Sun"`, { linkHref: "/journals/sun", ...by("Ada") });
const rows = rowsOf([likes[0], other, ...likes.slice(1)], "people");
assert.equal(rows.length, 2, "likes of the same journal are one row");
assert.equal(rows[0].kind, "group"); assert.equal(rows[0].items.length, 4); assert.equal(rows[1].kind, "one");
assert.equal(namesLine(peopleIn(rows[0].items).map((p) => p.name)), "Ada, Tobi and 2 others");
assert.equal(namesLine(["Ada", "Tobi", "Musa"]), "Ada, Tobi and 1 other"); assert.equal(namesLine(["Ada", "Tobi"]), "Ada and Tobi"); assert.equal(namesLine([]), "");
assert.equal(rowsOf([n("comment", "Ada commented", by("Ada")), n("comment", "Ada commented", by("Ada"))], "people").length, 2, "comments are never folded together");
assert.equal(rowsOf([{ ...likes[0], read: true }, likes[1]], "people")[0].unread, true, "one new like makes the row new");

const clock = [n("comment", "Ada commented on your video: “ha”", { linkHref: "/clockit?v=abc123", ...by("Ada") }), n("reply", "Tobi replied to your comment: “yes”", { linkHref: "/clockit?v=abc123", ...by("Tobi") })];
const cube = n("subscribe", "Musa subscribed to your channel", { linkHref: "/cube/channel/me", ...by("Musa") });
const chats = [n("message", "New message from Kemi", { linkHref: "/messages/1" }), n("message", "Ada in Lagos Writers", { linkHref: "/messages/2" })];
const mixed = rowsOf([clock[0], cube, chats[0], likes[0], clock[1], chats[1]], "people");
assert.deepEqual(mixed.map((r) => r.source ?? r.items[0].type), ["clockit", "cube", "messages", "like"], "each product takes one row, where its newest is");
assert.equal(sourceLine("clockit", clock), "Ada and Tobi commented and replied.");
assert.equal(sourceLine("cube", [cube]), cube.message, "one says itself");
assert.equal(sourceLine("messages", chats), "New messages from Kemi and Lagos Writers");
assert.equal(sourceLine("messages", [n("message", "Missed voice call from Ada"), chats[0]]), "Missed voice call from Ada", "a missed call isn't hidden behind a list of names");
assert.equal(sourceLine("clockit", [n("mention", "@musa remixed your post. See their remix."), clock[0]]), "@musa remixed your post. See their remix.");
assert.equal(sourceLine("clockit", [{ ...clock[0], read: true }, clock[1]]), clock[1].message, "what's new speaks first");
assert.equal(rowsOf([...clock, ...chats, likes[0]], "people", "clockit").length, 2, "inside a product, each has its own row");
assert.equal(sourceOfNotice(n("order", "", { linkHref: "/orders" })), null); assert.equal(sourceOfNotice(n("like", "", { linkHref: "/clockitty" })), null);
assert.equal(sourceOfNotice(n("moment", "Ada replied to your moment", { linkHref: "/messages/1" })), null);
assert.equal(rowsOf([n("booking", "", { linkHref: "/cube/live" })], "money")[0].kind, "one", "money is never folded into a product's row");

// ClockIt-Na's day records stand for several people; saves never name anyone; followers keep their own row (lib/clockit-notices.ts).
const who = ["Tobi", "Ngozi", "Musa"].map((x) => ({ username: x.toLowerCase(), name: x, avatar: "" }));
const dayLikes = n("like", "Tobi, Ngozi and 10 others liked your ClockIt.", { linkHref: "/clockit?v=abc123", app: "clockit", ...by("Tobi"), ...({ kind: "like", who, n: 12 } as object) });
const saves = n("like", "3 people saved your ClockIt.", { linkHref: "/clockit?v=abc123", app: "clockit", ...({ kind: "save", n: 3 } as object) });
assert.equal(sourceLine("clockit", [dayLikes]), dayLikes.message);
assert.equal(sourceLine("clockit", [saves, dayLikes, clock[0]]), "Tobi, Ngozi and others liked and commented.");
assert.equal(sourceLine("clockit", [saves, { ...saves, id: "s2" }]), saves.message);
const follow = n("follow", "Tobi, Ngozi and 1 other started following you.", { linkHref: "/clockit/notifications?tab=followers", app: "clockit", ...by("Tobi"), ...({ kind: "follow", who, n: 3 } as object) });
assert.deepEqual(rowsOf([follow, ...clock], "people").map((r) => r.kind), ["one", "source"]);
assert.equal(tabOf(follow), "people"); assert.equal(peopleIn([follow]).length, 3); assert.equal(actionOf(follow), "See who");
assert.deepEqual(boldPart(follow.message), ["", "Tobi, Ngozi and 1 other", " started following you."]);

// ── Counts: a row counts once, and what needs you isn't counted twice ──
const c = countsOf([...likes, ...clock, arrived, n("announcement", "News"), n("order", "Sold: Bag", { read: true })], now);
assert.deepEqual(c, { people: 2, money: 0, updates: 1, needs: 1, total: 4 });

// ── Sections ──
const s = sectionsOf(rowsOf([likes[0], { ...other, read: true, createdAt: ago(50) }, { ...n("reply", "x"), read: true, createdAt: ago(24 * 9) }], "people"), now);
assert.deepEqual(s.map((x) => [x.label, x.rows.length]), [["New", 1], ["This week", 1], ["Earlier", 1]]);
assert.deepEqual(sectionsOf([], now), []);

// ── Words ──
assert.deepEqual(boldPart("Sold: Bag (₦2,500)"), ["", "Sold:", " Bag (₦2,500)"]);
assert.deepEqual(boldPart("Payout of ₦45,000.50 for your session is on its way."), ["Payout of ", "₦45,000.50", " for your session is on its way."]);
assert.deepEqual(boldPart("Welcome"), ["", "", "Welcome"]);
assert.deepEqual(boldPart("Interview at 3:00 PM"), ["", "", "Interview at 3:00 PM"], "a time isn't a heading");
assert.equal(actionOf(n("comment", "", { linkHref: "/journals/x#comments" })), "Reply");
assert.equal(actionOf(n("order", "", { linkHref: "/track/P1" })), "Track"); assert.equal(actionOf(n("order", "", { linkHref: "/orders" })), "See the order");
assert.equal(actionOf(n("event", "", { linkHref: "/events/1?requests=1" })), "Review"); assert.equal(actionOf(n("community", "", { linkHref: "/c/1?tab=admin" })), "Review"); assert.equal(actionOf(n("event", "", { linkHref: "/events/1" })), "");
assert.equal(timeAgo(ago(0), now), "just now"); assert.equal(timeAgo(ago(0.5), now), "30m"); assert.equal(timeAgo(ago(5), now), "5h"); assert.equal(timeAgo(ago(49), now), "2d");
assert.equal(timeAgo("2026-12-12T12:00:00Z", now), "12 Dec"); assert.equal(timeAgo("2025-12-12T12:00:00Z", now), "12 Dec 2025"); assert.equal(timeAgo("x", now), "");

// ── The live list and the pinned one ──
assert.deepEqual(mergeNotices([likes[0], likes[1]], [older, likes[0]]).map((x) => x.id), [likes[0].id, likes[1].id, "older"], "each once, newest first");
console.log("ALL OK");
