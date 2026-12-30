// Sharper live video for approved accounts (lib/picture-size.ts): who has it and until when, the sizes a camera sends, which one
// each screen is worth, the viewer's choice, strain, and what a super admin may enter. Run: npm run test:limits → "ALL OK".
import assert from "node:assert/strict";
import {
  PICTURE_OFF, RID, SEAT_GONE_MS, SHARP, WIDE_GONE_MS, approvedFor, camSizeOf, cleanEntry, cleanSwitches, cleanViewSize, entryState, hoursLeftMs, lineTooWeak, saverOver, seatsFor,
  seatsNow, sendingNeeds, sendsFull, sendsSharp, sentSize, sharpEncodings, simulcastFor, sizesFor, softFull, startsBig, usdPerHour, type PictureConfig, type PictureEntry,
} from "../../lib/picture-size";
import { DEFAULT_STUDIO, layoutFor } from "../../lib/studio";
import { ROOM_DEFAULTS } from "../../lib/rooms";
import { relayClient } from "../../lib/rooms-relay-server";

const H = 3_600_000, now = Date.parse("2027-01-20T10:00:00.000Z"), iso = (ms: number) => new Date(now + ms).toISOString();
const e: PictureEntry = { uid: "u1", label: "@fair", sizes: ["online"], from: iso(-H), until: iso(5 * H), hours: 2, at: iso(-2 * H) };
const c: PictureConfig = { ...PICTURE_OFF, on: true, entries: [e] };

// ── who has it ──
assert.equal(PICTURE_OFF.on, false, "nothing changes until a super admin switches it on");
assert.deepEqual(approvedFor(c, "u1", "online", {}, now), { height: 720, kbps: 2000, size: "online", by: "account" });
assert.equal(approvedFor({ ...c, on: false }, "u1", "online", {}, now), null);
assert.equal(approvedFor(c, "u2", "online", {}, now), null);
assert.equal(approvedFor(c, "u1", "screen", {}, now), null, "each size is its own approval");
assert.equal(approvedFor(c, "u2", "online", { election: true }, now)?.by, "election");
assert.equal(approvedFor(c, "u2", "screen", { election: true }, now), null, "the election list gives 720p, never the event screen");
assert.equal(approvedFor({ ...c, election: false }, "u2", "online", { election: true }, now), null);
assert.equal(entryState(e, null, now), "on");
assert.equal(entryState(e, null, now - 2 * H), "soon");
assert.equal(entryState(e, null, now + 5 * H), "ended");
assert.equal(entryState({ ...e, off: true }, null, now), "off");
assert.equal(entryState(e, { for: e.at, usedMs: 2 * H }, now), "used");
assert.equal(approvedFor(c, "u1", "online", { use: { for: e.at, usedMs: 2 * H } }, now), null);
assert.equal(hoursLeftMs(e, { for: "an older approval", usedMs: 9 * H }), 2 * H, "approved again, the hours start from nothing");

// ── every camera in an approved live, unless it's held ──
const sharp = { ...SHARP.online, size: "online" as const, by: "account" as const };
const room = { hostUid: "h", sharp, sharpSeats: { v2: false } };
assert.deepEqual(["h", "volunteer", "v2"].map((u) => sendsSharp(room, u)), [true, true, false]);
assert.ok(!sendsSharp({ ...room, sharp: undefined }, "h"));
const wide = { ...room, wideAt: iso(-60_000) };
assert.ok(sendsFull(wide, "h", true, now));
assert.ok(!sendsFull(wide, "h", false, now), "1080p is never sent from backstage: it's the volunteer's data");
assert.ok(!sendsFull(wide, "v2", true, now) && !sendsFull(room, "h", true, now));
assert.ok(!sendsFull({ ...room, wideAt: iso(-WIDE_GONE_MS) }, "h", true, now), "and stops when no approved screen is watching");

// ── the sizes on one track ──
const small = { kbps: ROOM_DEFAULTS.videoKbps, fps: ROOM_DEFAULTS.videoFps, height: ROOM_DEFAULTS.videoHeight };
const enc = (side: number, big = true, full = true) => sharpEncodings(small, side, { big, full })?.map((x) => [x.rid, x.scaleResolutionDownBy, x.maxBitrate, x.active !== false]);
assert.deepEqual(enc(720), [["c", 1.5, 600_000, true], ["b", 1, 2_000_000, true], ["a", 1, 4_500_000, false]], "the usual picture is exactly what everyone else sends, and 720p is never passed off as 1080p");
assert.deepEqual(enc(1080), [["c", 2.25, 600_000, true], ["b", 1.5, 2_000_000, true], ["a", 1, 4_500_000, true]]);
assert.deepEqual(enc(1080, true, false)!.map((x) => x[3]), [true, true, false]);
assert.deepEqual(enc(1080, false, false)!.map((x) => x[3]), [true, false, false], "held to 480p, the sizes stay agreed, so they can come back");
assert.equal(enc(1440)![2][1], 1440 / 1080, "never more than approved");
assert.equal(enc(480), undefined, "a camera with no more to give sends one size");
assert.ok(RID.full < RID.big && RID.big < RID.small, "the relay ranks sizes by the alphabet, best first");
assert.deepEqual(simulcastFor("big"), { preferredRid: "b", priorityOrdering: "none", ridNotAvailable: "asciibetical" }, "720p never climbs to 1080p by itself, nor 480p to 720p");
assert.equal(simulcastFor("small").priorityOrdering, "none");
assert.equal(simulcastFor("full").priorityOrdering, "asciibetical");
assert.deepEqual([cleanViewSize("full", "big"), cleanViewSize("big", "small"), cleanViewSize("big"), cleanViewSize("x"), cleanViewSize(true)], ["big", "small", "big", "small", "small"]);

// ── which size each camera is worth ──
const st = (o: object) => ({ ...DEFAULT_STUDIO, on: true, ...o });
const at = (o: object | null, who: string[], frame: 1280 | 1920 = 1280, most: "big" | "full" = "big") => sizesFor(o ? st(o) : null, who, "h", frame, most);
assert.deepEqual(at({}, ["h"]), { h: "big" });
assert.deepEqual(at({}, ["h", "a"]), { h: "small", a: "small" }, "side by side, 480p already fills each");
assert.deepEqual(at({}, ["h", "a"], 1920, "full"), { h: "big", a: "big" }, "but not on a 1080p screen");
assert.deepEqual(at({}, ["h"], 1920, "full"), { h: "full" });
assert.deepEqual(at({}, ["h"], 1920, "big"), { h: "big" }, "OBS gets 720p and enlarges it");
assert.deepEqual(at({ layout: "solo", focus: "a" }, ["h", "a", "b"]), { a: "big" });
assert.deepEqual(at({ layout: "spotlight" }, ["h", "a", "b"]), { h: "big", a: "small", b: "small" });
assert.deepEqual(at({ layout: "pip" }, ["h", "a"]), { h: "big", a: "small" });
assert.deepEqual(at({ layout: "quarter" }, ["h", "a", "b"]), { h: "big", a: "small" }, "a quarter inset: 480p looks as sharp there, and a third isn't drawn");
assert.deepEqual(at({ screen: "a" }, ["h", "a"]), { a: "big", h: "small" }, "a shared screen fills the picture");
assert.deepEqual(at({ layout: "grid" }, ["h", "a", "b", "d", "e"], 1920, "full"), { h: "small", a: "small", b: "small", d: "small", e: "small" });
assert.deepEqual(at(null, ["h"]), { h: "big" });
assert.deepEqual(layoutFor("quarter", 1, false), "solo");

// ── what a camera is really sending ──
const row = (frameWidth: number, frameHeight: number, framesPerSecond = 24) => ({ frameWidth, frameHeight, framesPerSecond });
assert.equal(sentSize([row(854, 480), row(1280, 720)]), 720);
assert.equal(sentSize([row(480, 854), row(720, 1280, 0)]), 480, "720p that stopped, on a phone held upright");
assert.equal(sentSize([row(1248, 702)]), 720);
assert.equal(sentSize([row(640, 360)]), 240);
assert.equal(sentSize([]), null);
assert.equal(camSizeOf(0, 0), null);
assert.ok(softFull(480) && !softFull(720) && !softFull(undefined));

// ── the viewer's choice ──
const good4g = { effectiveType: "4g", downlink: 10 };
assert.ok(startsBig(null, { ...good4g, type: "wifi" }));
assert.ok(!startsBig(null, { ...good4g, type: "cellular" }), "mobile data starts at 480p: it's their money");
for (const net of [undefined, { effectiveType: "3g", downlink: 1 }, { ...good4g, saveData: true }, { effectiveType: "4g", downlink: 2 }]) assert.ok(!startsBig(null, net));
assert.ok(startsBig("720", undefined) && !startsBig("480", { ...good4g, type: "wifi" }), "what they chose wins");
assert.ok(lineTooWeak({ lost: 0, got: 0, freezes: 0 }, { lost: 60, got: 900, freezes: 0 }));
assert.ok(lineTooWeak({ lost: 0, got: 0, freezes: 0 }, { lost: 0, got: 900, freezes: 2 }));
assert.ok(!lineTooWeak({ lost: 60, got: 900, freezes: 1 }, { lost: 70, got: 1900, freezes: 1 }));

// ── strain ──
assert.equal(seatsFor(5), 111, "$5 an hour is about 110 people on 720p");
assert.equal(seatsFor(0), 0);
assert.ok(!saverOver({ at: iso(-60_000), why: "cost", n: 200 }, 161, now) && saverOver({ at: iso(-60_000), why: "cost", n: 200 }, 160, now), "back once a fifth have left");
assert.ok(!saverOver({ at: iso(-60_000), why: "cost" }, undefined, now) && saverOver({ at: iso(-H), why: "cost" }, undefined, now));
assert.ok(!saverOver({ at: iso(-9 * H), why: "producer", n: 200 }, 1, now), "a producer's own switch waits for them");
assert.deepEqual(Object.keys(seatsNow({ a: iso(-1000), b: iso(-SEAT_GONE_MS) }, now)), ["a"]);

// ── what a volunteer needs ──
assert.deepEqual([480, 720, 1080].map((x) => { const n = sendingNeeds(x as 480); return [Math.round(n.gb * 10) / 10, n.mbps]; }), [[0.3, 1], [1.2, 4], [3.2, 10]]);

// ── what a super admin enters ──
const good = { sizes: ["screen", "online", "x"], from: iso(0), until: iso(48 * H), hours: 20 };
const g = cleanEntry(good, now);
assert.ok(g.ok && g.sizes.join() === "online,screen" && g.hours === 20);
for (const bad of [{ sizes: [] }, { until: iso(-1) }, { from: iso(3 * H), until: iso(2 * H) }, { hours: 0 }, { hours: 1.5 }, { hours: 1001 }, { until: iso(400 * 24 * H) }, { from: "soon" }]) assert.equal(cleanEntry({ ...good, ...bad }, now).ok, false, JSON.stringify(bad));
assert.deepEqual(cleanSwitches({ usd: "7.505", saver: true }, c), { ok: true, on: true, election: true, usd: 7.51, recorder: true, saver: true });
for (const usd of [-1, 21, "x"]) assert.equal(cleanSwitches({ usd }, c).ok, false);
assert.equal(Math.round(usdPerHour(2000) * 1000) / 1000, 0.045);

// ── what Cloudflare is sent ──
(async () => {
  process.env.CLOUDFLARE_REALTIME_APP_ID = "app"; process.env.CLOUDFLARE_REALTIME_APP_TOKEN = "token";
  const sent: { url: string; method?: string; body: unknown }[] = [];
  const cf = relayClient((async (url: string, i: RequestInit) => { sent.push({ url, method: i.method, body: JSON.parse(String(i.body ?? "null")) }); return new Response(JSON.stringify({ tracks: [] }), { status: 200 }); }) as unknown as typeof fetch);
  await cf.pull("s1", [{ sessionId: "s2", trackName: "cam", simulcast: simulcastFor("full") }, { sessionId: "s3", trackName: "plain" }]);
  assert.deepEqual(sent[0].body, { tracks: [{ location: "remote", sessionId: "s2", trackName: "cam", simulcast: { preferredRid: "a", priorityOrdering: "asciibetical", ridNotAvailable: "asciibetical" } }, { location: "remote", sessionId: "s3", trackName: "plain" }] });
  await cf.size!("s1", [{ mid: "7", simulcast: simulcastFor("small") }]);
  assert.match(sent[1].url, /sessions\/s1\/tracks\/update$/); assert.equal(sent[1].method, "PUT");
  assert.deepEqual(sent[1].body, { tracks: [{ mid: "7", simulcast: { preferredRid: "c", priorityOrdering: "none", ridNotAvailable: "asciibetical" } }] });
  await cf.size!("s1", []);
  assert.equal(sent.length, 2, "nothing to change, nothing sent");
  console.log("ALL OK");
})();
