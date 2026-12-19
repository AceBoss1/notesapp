// NotesCube's pure rules (lib/cube/rules.ts; owner, 2 Dec 2026: "scaffold our own version of youtube"): validation, who sees a video,
// who may comment, upload and subscribe, view counting, feed ranking and search scoring. Run: npm run test:cube → "CUBE OK".
import assert from "node:assert/strict";
import {
  CubeError, ageRestrictRefusal, canSee, channelScore, cleanAbout, cleanCategory, cleanComment, cleanContentType, cleanDescription, cleanDuration, cleanLinks,
  cleanPicture, cleanSize, cleanTags, cleanTitle, cleanVisibility, commentRefusal, commentsShown, homeScore, isBotAgent, listable, offsetCursor, page, prevDay,
  queryWords, rankHome, rankLatest, rankTrending, recentViews, searchScore, searchTerms, staleViewDays, subscribeRefusal, timeCursor, uploadRefusal, viewCounts,
  viewKey, viewerFlags, youngOwner, CUBE_UPLOAD_MAX_BYTES, type CubeViewer, type SeeInput,
} from "../../lib/cube/rules";
import { audioProblem, coverProblem, isAudioFile, playbackOf, uploadProblem as uploadProblemA } from "../../lib/cube/format";
import { sniffAudio, cleanStartsAt, comingUp, liveStateOf, premiereWaiting, scheduledVisibility } from "../../lib/cube/rules";
import { CUBE_COMMENT_MAX, CUBE_DESCRIPTION_MAX, CUBE_MAX_SECONDS, CUBE_TAGS_MAX, CUBE_TITLE_MAX } from "../../lib/cube/types";

const throws = (f: () => unknown, re: RegExp) => assert.throws(f, (e: Error) => e instanceof CubeError && re.test(e.message));
const viewer = (o: Partial<CubeViewer> = {}): CubeViewer => ({ uid: "bob", username: "bob", teen: false, kid: false, suspended: false, emailVerified: true, ...o });

// ── Validation ──
assert.equal(cleanTitle("  My   first\tvideo "), "My first video");
throws(() => cleanTitle("   "), /title/);
throws(() => cleanTitle("x".repeat(CUBE_TITLE_MAX + 1)), /100/);
assert.equal(cleanTitle("x".repeat(CUBE_TITLE_MAX)).length, CUBE_TITLE_MAX);
assert.equal(cleanDescription("line one\r\nline two\u0007"), "line one\nline two", "new lines kept, control characters dropped");
throws(() => cleanDescription("x".repeat(CUBE_DESCRIPTION_MAX + 1)), /5,000/);
assert.deepEqual(cleanTags("#lagos, Food,  food , street eats"), ["lagos", "Food", "street eats"], "comma list, # dropped, duplicates in any case once");
assert.deepEqual(cleanTags(undefined), []);
throws(() => cleanTags(Array.from({ length: CUBE_TAGS_MAX + 1 }, (_, i) => `t${i}`)), /15/);
throws(() => cleanTags(["x".repeat(31)]), /30/);
assert.equal(cleanCategory("Nollywood"), "Nollywood");
throws(() => cleanCategory("Shorts"), /category/);
assert.equal(cleanVisibility("unlisted"), "unlisted");
throws(() => cleanVisibility("friends"), /public/);
assert.equal(cleanDuration(61.2), 62);
throws(() => cleanDuration(0), /length/);
throws(() => cleanDuration(CUBE_MAX_SECONDS + 5), /4 hours/);
assert.equal(cleanSize(1024), 1024);
throws(() => cleanSize(CUBE_UPLOAD_MAX_BYTES + 1), /30 GB/);
throws(() => cleanSize(1.5), /empty/);
assert.equal(cleanContentType("Video/MP4"), "video/mp4");
throws(() => cleanContentType("image/png"), /video/);
assert.equal(cleanPicture("https://cdn.test/cube/u1/t.webp", "https://cdn.test/", "thumbnail"), "https://cdn.test/cube/u1/t.webp");
assert.equal(cleanPicture("", "https://cdn.test", "thumbnail"), "", "empty clears it");
throws(() => cleanPicture("https://evil.test/t.webp", "https://cdn.test", "thumbnail"), /thumbnail/);
throws(() => cleanPicture("https://cdn.test.evil.com/t.webp", "https://cdn.test", "banner"), /banner/);
throws(() => cleanPicture("https://cdn.test/a.webp", "", "banner"), /banner/, );
assert.deepEqual(cleanLinks([{ label: "Shop", url: "https://shop.test/x" }, { url: "https://site.test" }]), [{ label: "Shop", url: "https://shop.test/x" }, { label: "site.test", url: "https://site.test" }]);
throws(() => cleanLinks([{ label: "x", url: "javascript:alert(1)" }]), /https/);
throws(() => cleanLinks([{ url: "http://plain.test" }]), /https/);
throws(() => cleanAbout("x".repeat(1001)), /1,000/);
assert.equal(cleanComment("  hi\n\n\n\nthere "), "hi\n\nthere");
throws(() => cleanComment(" "), /Write/);
throws(() => cleanComment("x".repeat(CUBE_COMMENT_MAX + 1)), /2,000/);

// ── Who is who ──
assert.deepEqual(viewerFlags({ kid: true, teen: true }), { teen: true, kid: true, suspended: false });
assert.deepEqual(viewerFlags({ kid: true }), { teen: true, kid: true, suspended: false }, "a child is always treated as at least a teen");
assert.deepEqual(viewerFlags(undefined), { teen: false, kid: false, suspended: false });
assert.equal(youngOwner({ teen: true }), true);
assert.equal(youngOwner({ keepRepliesFollowers: true }), true, "kept the teen rules after 18");
assert.equal(youngOwner({}), false);

// ── Who sees a video ──
const vid = (o: Partial<SeeInput["video"]> = {}): SeeInput["video"] => ({ channelUid: "alice", visibility: "public", status: "ready", publishedAt: "2026-12-01T10:00:00.000Z", ...o });
const see = (v: SeeInput["video"], w: SeeInput["viewer"], o: Partial<SeeInput> = {}) => canSee({ video: v, viewer: w, ownerYoung: false, mutual: false, blocked: false, ...o });
const guest = null, adult = viewer(), teen = viewer({ teen: true }), kid = viewer({ teen: true, kid: true }), owner = viewer({ uid: "alice" });
for (const w of [guest, adult, teen, kid]) assert.equal(see(vid(), w), true, "public: everyone");
for (const w of [guest, adult, teen, kid]) assert.equal(see(vid({ visibility: "unlisted" }), w), true, "unlisted: anyone with the link");
for (const w of [guest, adult, teen, kid]) assert.equal(see(vid({ visibility: "private" }), w), false, "private: nobody else");
assert.equal(see(vid({ visibility: "private" }), owner), true, "private: the owner");
for (const w of [guest, teen, kid]) assert.equal(see(vid({ ageRestricted: true }), w), false, "18+: never guests, teens or kids");
assert.equal(see(vid({ ageRestricted: true }), adult), true);
assert.equal(see(vid({ ageRestricted: true, visibility: "unlisted" }), teen), false, "18+ holds on unlisted too");
assert.equal(see(vid({ publishedAt: undefined }), adult), false, "not published yet");
assert.equal(see(vid({ status: "processing", publishedAt: undefined }), owner), true, "the owner sees their own processing video");
assert.equal(see(vid({ status: "removed" }), owner), false, "removed: not even the owner");
assert.equal(see(vid(), adult, { blocked: true }), false, "a block either way");
assert.equal(see(vid(), adult, { ownerHidden: true }), false, "a suspended owner");
assert.equal(see(vid(), adult, { ownerYoung: true }), false, "a teen's video: not for strangers");
assert.equal(see(vid(), guest, { ownerYoung: true, mutual: true }), false, "never signed out");
assert.equal(see(vid(), adult, { ownerYoung: true, mutual: true }), true, "people they follow back");
// Lists: public only, no young owner's, 18+ by viewer.
const L = (o: Record<string, unknown>, w: Parameters<typeof listable>[1]) => listable({ visibility: "public", status: "ready", publishedAt: "2026-12-01", ...o } as Parameters<typeof listable>[0], w);
assert.equal(L({}, guest), true);
assert.equal(L({ visibility: "unlisted" }, adult), false, "unlisted is never listed");
assert.equal(L({ young: true }, adult), false);
assert.equal(L({ ageRestricted: true }, adult), true);
assert.equal(L({ ageRestricted: true }, teen), false);
assert.equal(L({ publishedAt: undefined }, adult), false);

// ── What members may do ──
assert.equal(uploadRefusal(adult), null);
assert.equal(uploadRefusal(teen), null, "teens may upload (their videos reach only people they follow back)");
assert.match(uploadRefusal(kid)!, /child profile/);
assert.match(uploadRefusal(viewer({ suspended: true }))!, /can't upload/);
assert.match(uploadRefusal(viewer({ emailVerified: false }))!, /Verify/);
assert.match(uploadRefusal(viewer({ username: "" }))!, /profile/);
assert.match(ageRestrictRefusal({ teen: true }, true)!, /under 18/);
assert.equal(ageRestrictRefusal({ teen: false }, true), null);
const cv = { channelUid: "alice" };
const cr = (w: CubeViewer, o: Partial<Parameters<typeof commentRefusal>[0]> = {}) => commentRefusal({ viewer: w, video: cv, ownerYoung: false, ownerFollowsViewer: false, blocked: false, ...o });
assert.equal(cr(adult), null);
assert.equal(cr(teen), null, "teens may comment");
assert.match(cr(kid)!, /child profile/);
assert.match(cr(viewer({ suspended: true }))!, /can't comment/);
assert.match(cr(adult, { video: { ...cv, madeForKids: true } })!, /made for kids/);
assert.match(cr(adult, { video: { ...cv, commentsOff: true } })!, /off/);
assert.match(cr(adult, { blocked: true })!, /can't comment/);
assert.match(cr(adult, { ownerYoung: true })!, /follows/);
assert.equal(cr(adult, { ownerYoung: true, ownerFollowsViewer: true }), null);
assert.equal(commentsShown({ madeForKids: true }), false);
assert.equal(commentsShown({ commentsOff: false }), true);
assert.match(subscribeRefusal(kid, "alice")!, /child profile/);
assert.match(subscribeRefusal(owner, "alice")!, /own channel/);
assert.equal(subscribeRefusal(teen, "alice"), null);

// ── Views ──
assert.equal(isBotAgent("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
assert.equal(isBotAgent("WhatsApp/2.23"), true);
assert.equal(isBotAgent(""), true, "no browser at all");
assert.equal(isBotAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1"), false);
assert.equal(viewCounts({ viewerUid: "alice", channelUid: "alice", bot: false }), false, "the creator's own views don't count");
assert.equal(viewCounts({ viewerUid: null, channelUid: "alice", bot: false }), true);
assert.equal(viewCounts({ viewerUid: null, channelUid: "alice", bot: true }), false);
assert.equal(viewKey("v1", "abc", "20261202"), "v1_abc_20261202");
assert.equal(prevDay("20261201"), "20261130");
assert.equal(prevDay("20260101"), "20251231");
assert.deepEqual(staleViewDays({ "20261202": 1, "20261201": 2, "20261130": 3, "20261129": 4, junk: 1 }, "20261202").sort(), ["20261129", "junk"]);

// ── Ranking ──
const now = new Date("2026-12-02T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const R = (id: string, o: Partial<Parameters<typeof homeScore>[0]> = {}) => ({ id, views: 0, likes: 0, comments: 0, publishedAt: hoursAgo(1), ...o });
assert.ok(homeScore(R("a", { views: 100 }), now) > homeScore(R("b", { views: 10 }), now), "more engagement, higher");
assert.ok(homeScore(R("a", { views: 100, publishedAt: hoursAgo(1) }), now) > homeScore(R("b", { views: 100, publishedAt: hoursAgo(24 * 30) }), now), "newer, higher");
assert.ok(homeScore(R("new", { views: 5, publishedAt: hoursAgo(2) }), now) > homeScore(R("old", { views: 1000, publishedAt: hoursAgo(24 * 60) }), now), "a light decay: a fresh small video beats a 2-month-old hit");
assert.ok(homeScore(R("big", { views: 10_000, likes: 500, publishedAt: hoursAgo(24 * 2) }), now) > homeScore(R("tiny", { views: 1, publishedAt: hoursAgo(1) }), now), "but a big recent hit beats a brand-new nothing");
assert.deepEqual(rankHome([R("a", { views: 1 }), R("b", { views: 50 }), R("c", { views: 5 })], now).map((v) => v.id), ["b", "c", "a"]);
assert.deepEqual(rankHome([R("a"), R("b")], now).map((v) => v.id), ["a", "b"], "ties: newest, then id");
const today = "20261202";
assert.equal(recentViews({ viewsByDay: { "20261202": 3, "20261201": 4, "20261130": 50 } }, today), 7, "48h ≈ today + yesterday");
assert.deepEqual(rankTrending([
  R("old-hit", { views: 1000, viewsByDay: { "20261125": 900 } }),
  R("hot", { views: 20, viewsByDay: { "20261202": 15, "20261201": 5 } }),
  R("warm", { views: 30, viewsByDay: { "20261201": 8 } }),
], today).map((v) => v.id), ["hot", "warm"], "trending is recent views; no recent views, not trending");
assert.deepEqual(rankLatest([R("a", { publishedAt: hoursAgo(5) }), R("b", { publishedAt: hoursAgo(1) })]).map((v) => v.id), ["b", "a"]);

// Cursors and pages.
assert.equal(offsetCursor("o:24"), 24);
assert.equal(offsetCursor("o:-1"), 0);
assert.equal(offsetCursor("garbage"), 0);
assert.deepEqual(timeCursor("t:2026-12-01T10:00:00.000Z|abc_1"), { at: "2026-12-01T10:00:00.000Z", id: "abc_1" });
assert.equal(timeCursor("t:'; drop|x"), null);
const nums = Array.from({ length: 30 }, (_, i) => i);
assert.deepEqual(page(nums, 0, 24), { items: nums.slice(0, 24), next: "o:24" });
assert.deepEqual(page(nums, 24, 24), { items: nums.slice(24) });

// ── Search ──
const terms = searchTerms({ title: "Nollywood Classics: Àdá's Story", tags: ["drama", "Lagos-life"], channelName: "Ada Films", channelUsername: "ada_films" });
for (const t of ["nollywood", "noll", "nol", "classics", "ada", "story", "drama", "lagos", "life", "films"]) assert.ok(terms.includes(t), `${t} is searchable`);
assert.ok(!terms.includes("no"), "prefixes start at 3 letters");
assert.ok(terms.length <= 250);
assert.deepEqual(queryWords("  Nolly  CLASSICS  "), { all: ["nolly", "classics"], key: "classics" }, "the longest word is the query key");
assert.deepEqual(queryWords("a"), { all: [], key: null });
const sv = { title: "Jollof rice the Lagos way", tags: ["cooking"], views: 10 };
const ch = { name: "Chef Tolu", username: "tolu" };
assert.ok(searchScore(sv, ch, ["jollof"]) > searchScore(sv, ch, ["jol"]), "a whole word beats a prefix");
assert.ok(searchScore(sv, ch, ["jollof"]) > searchScore(sv, ch, ["cooking"]), "title beats tag");
assert.ok(searchScore(sv, ch, ["tolu"]) > 0, "the channel's name finds its videos");
assert.equal(searchScore(sv, ch, ["jollof", "pizza"]), 0, "every word must match");
assert.ok(searchScore(sv, ch, ["lagos", "way"]) > searchScore({ ...sv, title: "The way to Lagos" }, ch, ["lagos", "way"]), "the phrase in order earns a bonus");
assert.ok(searchScore({ ...sv, views: 1000 }, ch, ["jollof"]) > searchScore(sv, ch, ["jollof"]), "popularity breaks ties");
assert.ok(channelScore({ name: "Chef Tolu", username: "tolu", subscribers: 5 }, ["tolu"]) > 0);
assert.equal(channelScore({ name: "Chef Tolu", username: "tolu" }, ["ada"]), 0);

// ── Audio with a cover (owner, 3 Dec 2026) ──
{
  const b = (...xs: (number | string)[]) => { const out: number[] = []; for (const x of xs) typeof x === "string" ? out.push(...[...x].map((c) => c.charCodeAt(0))) : out.push(x); while (out.length < 16) out.push(0); return new Uint8Array(out); };
  assert.ok(sniffAudio(b("ID3")), "MP3 with tags");
  assert.ok(sniffAudio(b(0xff, 0xfb)), "an MP3 frame");
  assert.ok(sniffAudio(b(0xff, 0xf1)), "AAC (ADTS)");
  assert.ok(sniffAudio(b(0, 0, 0, 0x20, "ftypM4A ")), "M4A");
  assert.ok(sniffAudio(b("RIFF", 0, 0, 0, 0, "WAVE")), "WAV");
  assert.ok(sniffAudio(b("OggS")), "OGG");
  assert.ok(sniffAudio(b("fLaC")), "FLAC");
  assert.ok(!sniffAudio(b(0x89, "PNG")), "a picture is not audio");
  assert.ok(!sniffAudio(new Uint8Array(4)), "too short to tell");
  assert.ok(isAudioFile("audio/mpeg") && !isAudioFile("video/mp4"));
  assert.equal(uploadProblemA({ type: "audio/mpeg", size: 1000, durationSec: 60 }), "", "audio goes through the same picker");
  assert.match(audioProblem({ type: "audio/mpeg", size: 2 * 1024 ** 3, durationSec: 60 }), /1 GB/);
  assert.match(audioProblem({ type: "audio/mpeg", size: 1000, durationSec: NaN }), /how long/);
  assert.match(audioProblem({ type: "audio/mpeg", size: 1000, durationSec: 5 * 3600 }), /4 hours/);
  assert.match(coverProblem(null), /cover picture/);
  assert.match(coverProblem({ type: "image/gif", size: 10 }), /JPEG, PNG or WebP/);
  assert.match(coverProblem({ type: "image/png", size: 6 * 1024 * 1024 }), /5 MB/);
  assert.equal(coverProblem({ type: "image/png", size: 1000 }), "");
  assert.deepEqual(playbackOf({ status: "ready", kind: "audio", audioUrl: "https://cdn.test/a.mp3", thumbnail: "https://cdn.test/c.jpg" }), { playback: { audio: "https://cdn.test/a.mp3", poster: "https://cdn.test/c.jpg" } });
  assert.deepEqual(playbackOf({ status: "uploading", kind: "audio", thumbnail: "https://cdn.test/c.jpg" }), {}, "nothing plays until checked");
  assert.equal(playbackOf({ status: "ready", streamUid: "s1" }).playback?.iframe, "https://iframe.videodelivery.net/s1");
}

// ── Premieres and scheduled lives (Adams, 19 Dec 2026: "schedule a live with a cover image and link is generated"; "schedule a video drop
// date like a premiere") ──
{
  const t0 = new Date("2026-12-19T12:00:00Z");
  const at = (min: number) => new Date(t0.getTime() + min * 60_000).toISOString();
  const pub = { visibility: "public" as const, status: "ready" as const, publishedAt: at(-60) };
  // A premiere waiting is not in any list; at its time it is.
  assert.equal(premiereWaiting({ startsAt: at(30) }, t0), true);
  assert.equal(premiereWaiting({ startsAt: at(-1) }, t0), false);
  assert.equal(premiereWaiting({}, t0), false);
  assert.equal(listable({ ...pub, publishedAt: at(30), startsAt: at(30) }, null, t0), false, "a premiere waits out of the lists");
  assert.equal(listable({ ...pub, publishedAt: at(-5), startsAt: at(-5) }, null, t0), true, "and joins them at its time");
  assert.equal(listable({ ...pub, kind: "live", startsAt: at(30) }, null, t0), false, "a scheduled live is never a video in the lists");
  // Who may see its page is the usual rule: a waiting premiere and a scheduled live are published.
  assert.equal(canSee({ video: { ...pub, publishedAt: at(30), channelUid: "alice" }, viewer: null, ownerYoung: false, mutual: false, blocked: false }), true);
  // A live: upcoming, live, ended, missed.
  assert.equal(liveStateOf({ startsAt: at(30) }, null, t0), "upcoming");
  assert.equal(liveStateOf({ startsAt: at(-30) }, null, t0), "upcoming", "the host may be a little late");
  assert.equal(liveStateOf({ startsAt: at(-7 * 60) }, null, t0), "missed");
  assert.equal(liveStateOf({ startsAt: at(-10), liveRoomId: "r1" }, "live", t0), "live");
  assert.equal(liveStateOf({ startsAt: at(-10), liveRoomId: "r1" }, "ended", t0), "ended");
  assert.equal(comingUp({ kind: "live", startsAt: at(-10) }, t0), true);
  assert.equal(comingUp({ kind: "live", startsAt: at(-10), liveRoomId: "r1" }, t0), false);
  assert.equal(comingUp({ startsAt: at(10) }, t0), true);
  assert.equal(comingUp({ startsAt: at(-10) }, t0), false);
  // The time: 15 minutes to 180 days ahead, to the minute.
  assert.equal(cleanStartsAt(at(60) , t0), at(60));
  assert.equal(cleanStartsAt("2026-12-19T13:00:42.123Z", t0), "2026-12-19T13:00:00.000Z");
  throws(() => cleanStartsAt(at(5), t0), /15 minutes/);
  throws(() => cleanStartsAt(at(181 * 24 * 60), t0), /180 days/);
  throws(() => cleanStartsAt("soon", t0), /date and time/);
  throws(() => cleanStartsAt(undefined, t0), /date and time/);
  assert.equal(scheduledVisibility(undefined), "public");
  assert.equal(scheduledVisibility("unlisted"), "unlisted");
  throws(() => scheduledVisibility("private"), /public or unlisted/);
}

console.log("CUBE OK");
