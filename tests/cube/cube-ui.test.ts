// NotesCube's display helpers (lib/cube/format.ts; owner, 2 Dec 2026): counts, lengths, ages, the upload checks and the links.
// Run: npm run test:cube-ui
import assert from "node:assert/strict";
import {
  compactCount, cubeHref, formatDuration, formatSubscribers, formatViews, parseTags, timeAgo, titleFromFileName, uploadProblem, viewsAndAge, processingProgress,
  CUBE_MAX_BYTES, countdown, formatStart, upcomingLabel,
} from "../../lib/cube/format";
import {
  channelTab, channelTabHref, cubeFanAction, cubeGiftRefusal, cubeGiftTarget, giftsLabel, likeEarns, mayGiftComment, notesAppProfilePath,
} from "../../lib/cube/gifts";
import { FAN_ACTIONS } from "../../lib/fans";
import { GIFT_CONTEXTS, isGiftContext } from "../../lib/gift-catalogue";
import { mainSiteUrl } from "../../lib/host";
import { CUBE_MORE_EXPLORE, CUBE_MORE_NOTESAPP, CUBE_MORE_PLACES } from "../../lib/cube/more-links";
import { CUBE_BANNER_STYLES, CUBE_CATEGORIES, isBannerStyle } from "../../lib/cube/types";
import { CUBE_INCOGNITO_IDLE_MS, incognitoOn } from "../../lib/cube/incognito";
import { existsSync, readFileSync } from "node:fs";
import robots from "../../app/robots";
import { AUTOPLAY_KEY, AUTOPLAY_SECONDS, autoplayHref, readAutoplay, saveAutoplay } from "../../lib/cube/autoplay";

let checks = 0;
const ok = (name: string, fn: () => void) => { fn(); checks++; console.log(`  ok  ${name}`); };

ok("counts: whole under 1,000, one decimal under 10 of a unit, rounded down, never .0", () => {
  assert.equal(compactCount(0), "0");
  assert.equal(compactCount(950), "950");
  assert.equal(compactCount(1_000), "1K");
  assert.equal(compactCount(1_234), "1.2K");
  assert.equal(compactCount(1_999), "1.9K");
  assert.equal(compactCount(12_345), "12K");
  assert.equal(compactCount(999_999), "999K");
  assert.equal(compactCount(1_250_000), "1.2M");
  assert.equal(compactCount(3_400_000_000), "3.4B");
  assert.equal(compactCount(-5), "0");
  assert.equal(compactCount(NaN), "0");
});

ok("views and subscribers read as words", () => {
  assert.equal(formatViews(0), "No views");
  assert.equal(formatViews(1), "1 view");
  assert.equal(formatViews(1_234), "1.2K views");
  assert.equal(formatSubscribers(0), "No subscribers");
  assert.equal(formatSubscribers(1), "1 subscriber");
  assert.equal(formatSubscribers(12_000), "12K subscribers");
});

ok("durations: m:ss, then h:mm:ss", () => {
  assert.equal(formatDuration(5), "0:05");
  assert.equal(formatDuration(724), "12:04");
  assert.equal(formatDuration(3_600), "1:00:00");
  assert.equal(formatDuration(3_723), "1:02:03");
  assert.equal(formatDuration(undefined), "0:00");
  assert.equal(formatDuration(59.9), "0:59");
});

ok("time ago, from a fixed now", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString();
  assert.equal(timeAgo(ago(10), now), "just now");
  assert.equal(timeAgo(ago(-120), now), "just now"); // a clock a little ahead
  assert.equal(timeAgo(ago(60), now), "1 minute ago");
  assert.equal(timeAgo(ago(5 * 60), now), "5 minutes ago");
  assert.equal(timeAgo(ago(3600), now), "1 hour ago");
  assert.equal(timeAgo(ago(3 * 86400), now), "3 days ago");
  assert.equal(timeAgo(ago(14 * 86400), now), "2 weeks ago");
  assert.equal(timeAgo(ago(120 * 86400), now), "4 months ago");
  assert.equal(timeAgo(ago(400 * 86400), now), "1 year ago");
  assert.equal(timeAgo("not a date", now), "");
  assert.equal(timeAgo(undefined, now), "");
  assert.equal(viewsAndAge({ views: 1_234, createdAt: ago(90 * 86400), publishedAt: ago(3 * 86400) }, now), "1.2K views · 3 days ago");
});

ok("upload checks: type, size, length", () => {
  const good = { type: "video/mp4", size: 50_000_000, durationSec: 600 };
  assert.equal(uploadProblem(good), "");
  assert.equal(uploadProblem({ ...good, type: "video/quicktime" }), "");
  assert.match(uploadProblem({ ...good, type: "image/png" }), /isn't a video/);
  assert.match(uploadProblem({ ...good, size: 0 }), /empty/);
  assert.match(uploadProblem({ ...good, size: CUBE_MAX_BYTES + 1 }), /30 GB/);
  assert.match(uploadProblem({ ...good, durationSec: NaN }), /couldn't read/);
  assert.match(uploadProblem({ ...good, durationSec: 4 * 3600 + 1 }), /longer than 4 hours/);
  assert.equal(uploadProblem({ ...good, durationSec: 4 * 3600 }), "");
});

ok("a first title from the file name; tags parsed", () => {
  assert.equal(titleFromFileName("my_trip-to-calabar.mp4"), "my trip to calabar");
  assert.equal(titleFromFileName(".mp4"), "Untitled video");
  assert.deepEqual(parseTags("music, Lagos ,  , #live, MUSIC", 15), ["music", "Lagos", "live"]);
  assert.deepEqual(parseTags("a,b,c,d", 2), ["a", "b"]);
});

ok("links are the /cube/… form", () => {
  assert.equal(cubeHref.home(), "/cube");
  assert.equal(cubeHref.home("trending"), "/cube?tab=trending");
  assert.equal(cubeHref.home("home", "Film & animation"), "/cube?category=Film+%26+animation");
  assert.equal(cubeHref.watch("abc"), "/cube/watch/abc");
  assert.equal(cubeHref.search("naija music"), "/cube/search?q=naija%20music");
  assert.equal(cubeHref.channel("ada"), "/cube/channel/ada");
});

// ── Gifts and fans (owner, 2 Dec 2026: "profile should have gift and notesapp profile, lastly viewers should be able to gift videos or
// commenters, borrow fan and fan leaderboard from notes live"): lib/cube/gifts.ts ──
ok("a gift's NotesCube target: a video, or a comment under one; bad ids are dropped", () => {
  assert.deepEqual(cubeGiftTarget({ cubeVideoId: "v1" }), { cubeVideoId: "v1" });
  assert.deepEqual(cubeGiftTarget({ cubeVideoId: "v1", cubeCommentId: "c9" }), { cubeVideoId: "v1", cubeCommentId: "c9" });
  assert.deepEqual(cubeGiftTarget({ cubeCommentId: "c9" }), {}, "a comment needs its video");
  assert.deepEqual(cubeGiftTarget({ cubeVideoId: "../x" }), {});
  assert.deepEqual(cubeGiftTarget({ cubeVideoId: "v1", cubeCommentId: "a/b" }), { cubeVideoId: "v1" });
  assert.deepEqual(cubeGiftTarget({ cubeVideoId: 5 }), {});
  assert.deepEqual(cubeGiftTarget(null), {});
  assert.ok(isGiftContext("cube") && GIFT_CONTEXTS.includes("cube"), "the gift context the payment keeps");
});

ok("who a video or comment gift may go to", () => {
  const v = { channelUid: "alice", status: "ready" as const, publishedAt: "2026-12-01T00:00:00Z" };
  assert.equal(cubeGiftRefusal({ video: v, wantComment: false, receiverUid: "alice" }), null);
  assert.equal(cubeGiftRefusal({ video: v, wantComment: false, receiverUid: "bob" })?.status, 404, "a video gift is the creator's");
  assert.equal(cubeGiftRefusal({ video: null, wantComment: false, receiverUid: "alice" })?.status, 404);
  assert.equal(cubeGiftRefusal({ video: { ...v, status: "processing" }, wantComment: false, receiverUid: "alice" })?.status, 404);
  assert.equal(cubeGiftRefusal({ video: { ...v, publishedAt: undefined }, wantComment: false, receiverUid: "alice" })?.status, 404, "never published");
  assert.match(cubeGiftRefusal({ video: { ...v, madeForKids: true }, wantComment: false, receiverUid: "alice" })!.error, /made for kids/);
  const c = { uid: "bob" };
  assert.equal(cubeGiftRefusal({ video: v, comment: c, wantComment: true, receiverUid: "bob" }), null, "a comment gift is its author's");
  assert.equal(cubeGiftRefusal({ video: v, comment: c, wantComment: true, receiverUid: "alice" })?.status, 404);
  assert.equal(cubeGiftRefusal({ video: v, comment: { ...c, removed: true }, wantComment: true, receiverUid: "bob" })?.status, 404);
  assert.equal(cubeGiftRefusal({ video: v, comment: null, wantComment: true, receiverUid: "bob" })?.status, 404);
  assert.match(cubeGiftRefusal({ video: { ...v, commentsOff: true }, comment: c, wantComment: true, receiverUid: "bob" })!.error, /Comments are off/);
});

ok("the gift action on a comment: signed in, not your own, not removed", () => {
  assert.equal(mayGiftComment({ uid: "bob" }, "carol"), true);
  assert.equal(mayGiftComment({ uid: "bob" }, "bob"), false);
  assert.equal(mayGiftComment({ uid: "bob" }, undefined), false);
  assert.equal(mayGiftComment({ uid: "bob", removed: true }, "carol"), false);
});

ok("fan points: a like is a reaction, and earns only when it becomes a like", () => {
  assert.equal(cubeFanAction("like"), "reaction");
  assert.equal(cubeFanAction("comment"), "comment");
  assert.equal(cubeFanAction("share"), "share");
  for (const e of ["like", "comment", "share"] as const) assert.ok(FAN_ACTIONS[cubeFanAction(e)].perDay > 0, "each has a daily cap");
  assert.equal(likeEarns(0, 1), true);
  assert.equal(likeEarns(-1, 1), true);
  assert.equal(likeEarns(1, 1), false);
  assert.equal(likeEarns(1, 0), false);
  assert.equal(likeEarns(0, -1), false);
});

ok("gift counts read as words", () => {
  assert.equal(giftsLabel(1, compactCount), "1 gift");
  assert.equal(giftsLabel(12, compactCount), "12 gifts");
  assert.equal(giftsLabel(1_250, compactCount), "1.2K gifts");
  assert.equal(giftsLabel(undefined, compactCount), "0 gifts");
});

ok("the channel's tabs and the #NotesApp profile link", () => {
  assert.equal(channelTab("fans"), "fans");
  assert.equal(channelTab("about"), "about");
  assert.equal(channelTab("nope"), "videos");
  assert.equal(channelTab(undefined), "videos");
  assert.equal(channelTabHref("ada", "videos"), "/cube/channel/ada");
  assert.equal(channelTabHref("ada", "fans"), "/cube/channel/ada?tab=fans");
  assert.equal(notesAppProfilePath("ada"), "/u/ada");
  // NotesCube runs on cube.<domain>: the profile is the visitor's own family's main site.
  assert.equal(mainSiteUrl("cube.naapp.tech", notesAppProfilePath("ada")), "https://www.naapp.tech/u/ada");
  assert.equal(mainSiteUrl("cube.notesapp.name.ng", notesAppProfilePath("ada")), "https://www.notesapp.name.ng/u/ada");
});

// NotesCube's own brand wherever #NotesApp shows it (owner, 14 Dec 2026: "Cube logo and colors should be used instead of ▶ logo that looks
// like YouTube"): Explore's NotesCube banner and the Apps on #NotesApp strip use its icon from the brand set, never a red play triangle.
{
  checks++;
  const banner = readFileSync(new URL("../../components/explore/ExploreCube.tsx", import.meta.url), "utf8");
  assert.ok(!banner.includes(">▶<"), "no play triangle for NotesCube's logo");
  assert.ok(banner.includes("/images/brand/notescube-icon-192.png"), "the NotesCube icon");
  assert.ok(banner.includes("#d4a64a") && banner.includes("#7A0328"), "NotesCube's gold and maroon");
  // Read as text: the strip is a client component (React, Next), which this test doesn't load.
  const strip = readFileSync(new URL("../../components/explore/ExploreNew.tsx", import.meta.url), "utf8");
  const tile = /\{ name: "NotesCube", href: "\/cube",[^\n]*logo: "([^"]+)"/.exec(strip);
  assert.ok(tile, "NotesCube is in Apps on #NotesApp, opening /cube, with its own icon");
  assert.ok(existsSync(new URL(`../../public${tile![1]}`, import.meta.url)), "the icon file exists");
  for (const f of ["notescube-icon-192.png", "notescube-wordmark.png"]) assert.ok(existsSync(new URL(`../../public/images/brand/${f}`, import.meta.url)), f);
}

ok("processing: Stream's percentage, and about how long is left once there is a pace to go on", () => {
  const t0 = new Date("2026-12-14T19:00:00Z");
  const at = (ms: number) => new Date(t0.getTime() + ms);
  assert.equal(processingProgress(null).text, "Processing… usually a few minutes.");
  assert.equal(processingProgress({ processingState: "inprogress" }).pct, null, "no percentage: no number made up");
  assert.equal(processingProgress({ processingState: "queued", processingPct: 0 }).text, "Waiting its turn at the video service…");
  assert.equal(processingProgress({ processingState: "downloading" }).text, "The video service is receiving the file…");
  // Stream has started but still says 0%: show the 0% (Adams, 15 Dec 2026: "% processed still not showing").
  assert.deepEqual(processingProgress({ processingState: "inprogress", processingPct: 0 }), { pct: 0, minutesLeft: null, text: "Processing 0%…" });
  // Too early for an estimate: just the percentage.
  assert.equal(processingProgress({ processingPct: 12.7, processingFromPct: 10, processingSince: t0.toISOString() }, at(60_000)).text, "Processing 12%…");
  assert.equal(processingProgress({ processingPct: 30, processingFromPct: 10, processingSince: t0.toISOString() }, at(10_000)).text, "Processing 30%…");
  // 10% to 30% in 1 minute, 70% to go: about 3.5, shown as about 4.
  const p = processingProgress({ processingPct: 30, processingFromPct: 10, processingSince: t0.toISOString() }, at(60_000));
  assert.equal(p.pct, 30);
  assert.equal(p.minutesLeft, 4);
  assert.equal(p.text, "Processing 30% · about 4 minutes left.");
  assert.equal(processingProgress({ processingPct: 50, processingFromPct: 0, processingSince: t0.toISOString() }, at(60_000)).text, "Processing 50% · about 1 minute left.");
  assert.equal(processingProgress({ processingPct: 90, processingFromPct: 0, processingSince: t0.toISOString() }, at(60_000)).text, "Processing 90% · less than a minute left.");
  assert.equal(processingProgress({ processingPct: 10, processingFromPct: 0, processingSince: t0.toISOString() }, at(20 * 60_000)).text, "Processing 10% · about 3 hours left.");
  assert.equal(processingProgress({ processingPct: 100, processingSince: t0.toISOString() }, at(60_000)).text, "Processing 100% · finishing up…");
  // The page shows it: the status line, a bar, and the studio's list.
  const details = readFileSync(new URL("../../components/cube/CubeVideoDetails.tsx", import.meta.url), "utf8");
  assert.match(details, /processingProgress\(video, now\)/);
  assert.match(details, /role="progressbar"/);
  assert.match(readFileSync(new URL("../../components/cube/CubeStudio.tsx", import.meta.url), "utf8"), /`Processing \$\{Math\.min\(100, Math\.floor\(v\.processingPct\)\)\}%`/);
  const server = readFileSync(new URL("../../lib/cube/studio-server.ts", import.meta.url), "utf8");
  assert.match(server, /processingPct: pct/);
});

ok("pages: served from cache except live (Adams, 15 Dec 2026), reading the address in the browser", () => {
  const page = (p: string) => readFileSync(new URL(`../../app/(cube)/cube/${p}`, import.meta.url), "utf8");
  const cached = ["page.tsx", "library/page.tsx", "you/page.tsx", "playlist/page.tsx", "search/page.tsx", "subscriptions/page.tsx", "studio/page.tsx", "studio/upload/page.tsx",
    "studio/analytics/page.tsx", "studio/videos/[id]/page.tsx", "channel/[username]/page.tsx", "watch/[id]/page.tsx"];
  for (const p of cached) {
    const src = page(p);
    // Reading the address or the request's headers on the server builds the page again on every visit (a Vercel function call).
    assert.doesNotMatch(src, /searchParams|next\/headers|cookies\(|force-dynamic/, p);
    if (/useSearchParams|FromAddress/.test(src)) assert.match(src, /<Suspense fallback=/, `${p} needs a Suspense boundary`);
    if (p.includes("[")) assert.match(src, /export function generateStaticParams\(\) \{\s*return \[\];/, `${p} is built on its first visit`);
  }
  assert.match(page("watch/[id]/page.tsx"), /export const revalidate = 300;/);
  assert.match(page("channel/[username]/page.tsx"), /export const revalidate = 300;/);
  // The live pages are left as they were.
  assert.doesNotMatch(page("live/[id]/page.tsx"), /generateStaticParams|FromAddress/);
  const fetcher = readFileSync(new URL("../../lib/cube/page-fetch.ts", import.meta.url), "utf8");
  assert.doesNotMatch(fetcher, /next\/headers/);
  assert.match(fetcher, /\$\{SITE_URL\}\$\{path\}/);
  const from = readFileSync(new URL("../../components/cube/FromAddress.tsx", import.meta.url), "utf8");
  assert.match(from, /^"use client";/);
  for (const name of ["tab", "category", "list", "q", "video", "t", "id"]) assert.match(from, new RegExp(`get\\("${name}"\\)`), name);
});

ok("You page, accounts, playlists and the More button (Adams, 15 Dec 2026), with nothing of a member's in the shared cache", () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  assert.equal(cubeHref.you(), "/cube/you");
  assert.equal(cubeHref.playlist("ab_1"), "/cube/playlist?id=ab_1");
  // On cube.<domain> the short /you and /playlist open NotesCube's pages (not the main site).
  const mw = read("middleware.ts");
  assert.match(mw, /search\|subscriptions\|library\|you\|playlist\|studio/);
  // The pages are static shells marked noindex; the member's data loads in the browser, and every answer it reads says no-store.
  for (const p of ["app/(cube)/cube/you/page.tsx", "app/(cube)/cube/playlist/page.tsx"]) assert.match(read(p), /robots: \{ index: false, follow: false \}/, p);
  for (const r of ["app/api/cube/me/playlists/route.ts", "app/api/cube/me/playlists/[id]/route.ts", "app/api/cube/me/playlists/[id]/videos/route.ts"]) {
    const src = read(r);
    assert.match(src, /export const dynamic = "force-dynamic";/, r);
    assert.match(src, /cubeMember\(req\)/, `${r}: signed in`);
    const answers = src.match(/NextResponse\.json\(await [^;]+;/g) ?? [];
    assert.ok(answers.length > 0 && answers.every((a) => /headers: NO_STORE/.test(a)), `${r}: every answer is no-store`);
  }
  // Playlists are server-only in Firestore, like Watch later.
  assert.match(read("firestore.rules"), /match \/cubePlaylists\/\{uid\} \{\s*allow read, write: if false;\s*match \/\{sub=\*\*\} \{ allow read, write: if false; \}/);
  // The You page: View channel, the Accounts sheet, History, Playlists with Watch later and Liked videos, Your videos.
  const you = read("components/cube/CubeYou.tsx");
  for (const t of ["View channel", "Accounts", "History", "Playlists", "Watch later", "Liked videos", "Your videos", "New playlist", "Edit channel", "Manage your #NotesApp account", "Sign out"]) assert.ok(you.includes(t), t);
  assert.match(you, /\/api\/account\/managed/, "the organisations you help run");
  // Remembered accounts keep name, username and picture only.
  assert.match(you, /\{ uid: a\.uid, username: a\.username, name: a\.name, avatar: a\.avatar \}/);
  // The menu and tabs lead there; the watch page's Save opens the Save list.
  const shell = read("components/cube/CubeShell.tsx");
  assert.match(shell, /href: "\/cube\/you", label: "You"/);
  assert.match(shell, /Switch account/);
  assert.match(shell, /<MoreFromNotesApp mainSite=\{mainSite\} \/>/);
  assert.match(read("components/cube/CubeWatch.tsx"), /<SaveDialog videoId=\{video\.id\}/);
  assert.match(read("components/cube/CubeLists.tsx"), /Pause history/);
  // The More button ends the tab slider, outside the part that scrolls, so it is always in view.
  const home = read("components/cube/CubeHome.tsx");
  assert.ok(home.indexOf("<CubeMoreButton") > home.indexOf("CUBE_CATEGORIES.map"), "after the chips");
  assert.ok(CUBE_MORE_NOTESAPP.some((l) => l.href === "/arcade" && l.label === "Notes Arcade"), "Arcade is in More");
  for (const l of CUBE_MORE_NOTESAPP) assert.ok(!l.href.startsWith("/cube") && l.href.startsWith("/"), `${l.label} is a main-site path`);
  for (const l of CUBE_MORE_PLACES) assert.ok(l.href.startsWith("/cube/"), `${l.label} stays on NotesCube`);
  for (const l of CUBE_MORE_EXPLORE) assert.ok((CUBE_CATEGORIES as readonly string[]).includes(l.category), `${l.category} is a category`);
});

ok("robots.txt: meta-webindexer kept off the whole site, link previews and other bots as before (Adams, 15 Dec 2026)", () => {
  const r = robots();
  const groups = Array.isArray(r.rules) ? r.rules : [r.rules];
  const meta = groups.find((g) => g.userAgent === "meta-webindexer");
  assert.ok(meta, "a group for meta-webindexer");
  assert.equal(meta!.disallow, "/");
  assert.equal(meta!.allow, undefined);
  const all = groups.find((g) => g.userAgent === "*");
  assert.ok(all && ([] as string[]).concat(all.allow ?? []).includes("/"), "everyone else may still read the pages");
  assert.deepEqual(([] as string[]).concat(all!.disallow ?? []), ["/admin", "/api/"]);
  assert.ok(!groups.some((g) => ([] as string[]).concat(g.userAgent ?? []).some((u) => /facebookexternalhit|whatsapp|twitterbot|telegrambot/i.test(u))), "no preview bot is named");
});

ok("Incognito and Add a child account (Adams, 15 Dec 2026): on for one account, for an hour unused, and it keeps your history clean", () => {
  const t = Date.parse("2026-12-15T12:00:00Z");
  const raw = JSON.stringify({ uid: "u1", at: t });
  assert.equal(incognitoOn(raw, "u1", t + 5 * 60_000), true);
  assert.equal(incognitoOn(raw, "u2", t), false, "another account on the same tab isn't incognito");
  assert.equal(incognitoOn(raw, "u1", t + CUBE_INCOGNITO_IDLE_MS), false, "off after an hour unused");
  assert.equal(incognitoOn(raw, null, t), false);
  assert.equal(incognitoOn("{not json", "u1", t), false);
  assert.equal(incognitoOn(null, "u1", t), false);
  const lib = readFileSync("lib/cube/incognito.ts", "utf8");
  assert.match(lib, /sessionStorage/, "kept in this tab only");
  assert.doesNotMatch(lib, /localStorage/);
  const hook = readFileSync("components/cube/useIncognito.ts", "utf8");
  assert.match(hook, /isKidUid/, "never for a child profile");
  const watch = readFileSync("components/cube/CubeWatch.tsx", "utf8");
  assert.match(watch, /historyOn = !!user && !data\?\.me\?\.historyPaused && !incognito/, "no place or history is sent while incognito");
  const you = readFileSync("components/cube/CubeYou.tsx", "utf8");
  assert.match(you, /Turn on Incognito/);
  assert.match(you, /Turn off Incognito/);
  assert.match(you, /You're incognito/);
  assert.match(you, /\/profile\/family`\} className=\{row\}><CubeIcon name="child" size=\{20\} \/> Add a child account/, "Add a child account opens #NotesApp's Family page");
  assert.match(you, /!isKidUid\(user\.uid\) && <a href=\{`\$\{mainSite\}\/profile\/family`/, "not offered from a child profile");
  const shell = readFileSync("components/cube/CubeShell.tsx", "utf8");
  assert.match(shell, /incognito\.on\s*\? <span[^]*name="incognito"/, "the top bar shows the Incognito mark instead of your picture");
});

ok("the upload page keeps asking about the video it just sent (Adams, 17 Dec 2026: \"stays forever\")", () => {
  const studio = readFileSync("components/cube/CubeStudio.tsx", "utf8");
  assert.match(studio, /export function useStudio\(pollWhile\?: \(d: StudioData\) => boolean, everyMs = 5000, watch\?: string\)/);
  assert.match(studio, /\[user, data, load, everyMs, watch\]/, "the poll condition is checked again when the video id or stage changes");
  const upload = readFileSync("components/cube/CubeUpload.tsx", "utf8");
  assert.match(upload, /5000, `\$\{videoId \?\? ""\}\|\$\{stage\}`\)/, "the upload page passes its video id and stage");
  assert.doesNotMatch(upload, /processingState: "queued" \}/, "no made-up \"waiting its turn\" before the video service has said so");
});

ok("a big upload that loses its connection carries on instead of sitting at 73% (Adams, 18 Dec 2026)", () => {
  const client = readFileSync("lib/cube/client.ts", "utf8");
  assert.match(client, /runTus\(/, "tus uploads go through the tested loop in lib/cube/tus.ts");
  assert.match(client, /const STALL_MS = 45_000/, "a piece that sends nothing for 45 s is dropped and sent again");
  assert.match(client, /addEventListener\("online"/, "waits for the device to come back online");
  const upload = readFileSync("components/cube/CubeUpload.tsx", "utf8");
  assert.match(upload, /readResume\(f\)[^]*tusUploadedSoFar\(/, "picking the same file again carries on where Stream got to");
  assert.match(upload, /wakeLock/, "the screen stays on while a video uploads");
  assert.match(upload, /method: "DELETE"/, "Cancel takes the half-sent video out of the studio");
  assert.match(upload, /Reconnecting…/);
  const stream = readFileSync("lib/stream.ts", "utf8");
  assert.match(stream, /`expiry \$\{b64\(expiry\)\}`/, "the tus link asks for STREAM_TUS_LINK_HOURS instead of Stream's 30-minute default");
});

ok("comment likes, the NotesCube bell, every member's channel, banner covers and a readable gift sheet (Adams, 17 Dec 2026)", () => {
  const comments = readFileSync("components/cube/CubeComments.tsx", "utf8");
  assert.match(comments, /function CommentLike\(/, "comments have a like button");
  assert.match(comments, /aria-pressed=\{on\}|aria-pressed=\{liked\}|aria-pressed=\{c\.liked/, "it says whether you liked it");
  assert.match(comments, /\/comments\/\$\{encodeURIComponent\(c\.id\)\}\/like|\/comments\/\$\{c\.id\}\/like/, "it saves through the comment's like route");
  assert.ok(existsSync("app/api/cube/videos/[id]/comments/[commentId]/like/route.ts"));
  const bell = readFileSync("components/cube/CubeBell.tsx", "utf8");
  assert.match(bell, /subscribeToNotifications\(uid/, "the bell reads the member's own notifications");
  assert.match(bell, /markAllRead/);
  assert.match(bell, /startsWith\("\/cube"\)/, "NotesCube's open here, the rest on the main site");
  const shell = readFileSync("components/cube/CubeShell.tsx", "utf8");
  assert.match(shell, /\{user && <CubeBell uid=\{user\.uid\} \/>\}/, "signed in, the top bar has the bell");
  assert.match(shell, /\.cube-cover-day \{[^}]*africa-day\.svg/);
  assert.match(shell, /\.cube-cover-night \{[^}]*africa-night\.svg/);
  assert.deepEqual([...CUBE_BANNER_STYLES], ["wire", "day", "night"]);
  assert.ok(isBannerStyle("night") && !isBannerStyle("sunset") && !isBannerStyle(undefined));
  const studio = readFileSync("components/cube/CubeStudio.tsx", "utf8");
  assert.match(studio, /banner, bannerStyle, links: clean/, "Remove really clears the picture (it used to send nothing)");
  assert.match(studio, /role="radiogroup"[^]*data-banner-picker/, "three covers to pick from");
  const feed = readFileSync("lib/cube/feed-server.ts", "utf8");
  assert.match(feed, /usernames\/\$\{handle\}/, "search finds a member by their @username");
  assert.match(feed, /where\("username", ">=", handle\)/, "and by the start of it");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\[class\*="bg-ink"\] :is\(\.bg-paper, \.bg-card(, \.bg-white)?\)[^{]*\{ --c-ink: 251 246 242; \}/, "a sheet on a dimmed page (paper, card or white) keeps light words by Night");
});

ok("premieres and scheduled lives: when, a countdown, and the pages that show them (Adams, 19 Dec 2026)", () => {
  assert.equal(formatStart("2026-12-20T19:00:00Z", "Africa/Lagos"), "Sun 20 Dec, 8:00 PM WAT");
  assert.equal(upcomingLabel({ startsAt: "2026-12-20T19:00:00Z" }, "Africa/Lagos"), "Premieres Sun 20 Dec, 8:00 PM WAT");
  assert.equal(upcomingLabel({ kind: "live", startsAt: "2026-12-20T19:00:00Z" }, "Africa/Lagos"), "Live Sun 20 Dec, 8:00 PM WAT");
  assert.equal(formatStart(undefined), "");
  assert.equal(countdown(0), "");
  assert.equal(countdown(-5), "");
  assert.equal(countdown(42_000), "0:42");
  assert.equal(countdown((5 * 3600 + 7 * 60 + 9) * 1000), "5:07:09");
  assert.equal(countdown((3 * 86400 + 4 * 3600 + 30) * 1000), "3 days 4 hours");
  assert.equal(countdown(86_400_000), "1 day");
  const now = new Date("2026-12-19T12:00:00Z");
  assert.match(viewsAndAge({ views: 0, createdAt: now.toISOString(), publishedAt: "2026-12-20T19:00:00Z", startsAt: "2026-12-20T19:00:00Z" }, now), /^Premieres /, "a card says when, not views");
  assert.match(viewsAndAge({ views: 0, createdAt: now.toISOString(), kind: "live", startsAt: "2026-12-20T19:00:00Z" }, now), /^Live /);
  assert.equal(cubeHref.scheduleLive(), "/cube/studio/schedule-live");
  const watchPage = readFileSync("components/cube/CubeWatch.tsx", "utf8");
  assert.match(watchPage, /<UpcomingStage/, "the watch page shows the cover and countdown in place of the player");
  const home = readFileSync("components/cube/CubeHome.tsx", "utf8");
  assert.match(home, /<ComingUpRow/, "Home has a Coming up row");
  const server = readFileSync("lib/cube/core-server.ts", "utf8");
  assert.match(server, /premiereWaiting\(v\)\) \{ delete out\.playback/, "nothing plays before its time");
  const cron = readFileSync("app/api/cron/reminders/route.ts", "utf8");
  assert.match(cron, /sweepUpcoming\(db\)/, "the reminders job sends the bells");
});

// Channel branding (owner, 22 Dec 2026: "Show name beside logo"): top right of a video, the channel's name sits beside its icon, its own
// uploaded logo as much as its #NotesApp picture; the name isn't hidden when a logo is set.
ok("the channel's name shows beside its own logo, top right of its videos", () => {
  const src = readFileSync(new URL("../../components/cube/CubePlayer.tsx", import.meta.url), "utf8");
  const layer = src.slice(src.indexOf("function BrandLayer"));
  assert.ok(layer.includes("data-brand-name"), "the name in the top-right corner");
  assert.ok(!/!ch\.brandLogo\s*&&\s*<span/.test(layer), "not hidden when the channel has its own logo");
  // the same shadow as the NotesCube wordmark, on the name and the icon (owner, 22 Dec 2026)
  assert.equal((layer.match(/filter: CUBE_WORDMARK_SHADOW/g) || []).length, 2, "the wordmark's shadow on the name and the icon");
  const ui = readFileSync(new URL("../../components/cube/ui.tsx", import.meta.url), "utf8");
  assert.match(ui, /filter: CUBE_WORDMARK_SHADOW/, "the wordmark itself uses the same shadow");
});

ok("Up next autoplay: 5 seconds, opens the next video playing, on unless turned off on this device", () => {
  assert.equal(AUTOPLAY_SECONDS, 5);
  assert.equal(autoplayHref("v 1"), "/cube/watch/v%201?autoplay=1");
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  assert.equal(readAutoplay(), true, "on by default");
  saveAutoplay(false); assert.equal(store.get(AUTOPLAY_KEY), "0"); assert.equal(readAutoplay(), false);
  saveAutoplay(true); assert.equal(readAutoplay(), true);
  delete (globalThis as { localStorage?: unknown }).localStorage;
  assert.equal(readAutoplay(), true, "no storage (private mode): on");
  const watch = readFileSync("components/cube/CubeWatch.tsx", "utf8"), player = readFileSync("components/cube/CubePlayer.tsx", "utf8");
  assert.match(watch, /control\.on\("ended"/, "the card shows when the video ends");
  assert.match(watch, /ended && autoplay && upNext\[0\] && <UpNextCard/, "only with the switch on and a video in Up next");
  assert.match(player, /if \(autoPlay\) q\.set\("autoplay", "true"\)/, "the next video starts playing");
});

console.log(`NOTESCUBE UI OK (${checks} groups)`);
