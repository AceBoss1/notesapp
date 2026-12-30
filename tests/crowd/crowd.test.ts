// The crowd page's rules (lib/crowd.ts, lib/crowd-standby.ts, crowdReady): the pieces and playlists, the door, the count's weights, the
// links and the backup page. Run: npm run test:crowd → "ALL OK".
import assert from "node:assert/strict";
import { CROWD_GUESTS_MAX, CROWD_KEEP, CROWD_MAX, CROWD_QUIET_MS, CROWD_SIZES, CROWD_WINDOW, SAMPLES, cleanLinks, cleanSample, crowdDoor, crowdLink, crowdQuiet, linkList, masterPlaylist, mediaPlaylist, pieceKey, readPiece, sampleFor, takePiece, type CrowdState } from "../../lib/crowd";
import { DEFAULT_PROMOS, PROMO, cleanPromos, promoCards } from "../../lib/crowd-promos";
import { CROWD_COMMENTS_A_MINUTE, CROWD_COMMENT_MAX, cleanCrowdComment, nextComment, type CommentMinute } from "../../lib/crowd-comments";
import { cleanTube, readTube, tubeCounts } from "../../lib/crowd-tube";
import { standbyHtml } from "../../lib/crowd-standby";
import { crowdReady, type CrowdStore } from "../../lib/crowd-server";
import { DEFAULT_ELECTION_DATES, ELECTION_SITE, ELECTION_TAG } from "../../lib/election-coverage";
import { ELECTION_PATH, chosenLive, isElectionPath, livesNow, pageSays, votes } from "../../lib/election-page";

(async () => {
  // ── pieces: numbers only go up, across recording parts ──
  const sizes = [...CROWD_SIZES];
  let s: CrowdState | null = null;
  const take = (rid: string, seq: number, d = 4) => { const t = takePiece(s, { rid, seq, d, sizes }); if (t) s = t.state; return t; };
  for (let i = 1; i <= 5; i++) assert.equal(take("a", i)!.piece.n, i);
  assert.equal(take("a", 5), null, "a piece sent twice counts once");
  assert.equal(take("a", 3), null);
  assert.equal(take("a", 7)!.piece.n, 7, "one that was skipped leaves a gap, never a repeat");
  const b = take("b", 1)!;
  assert.deepEqual([b.piece.n, b.piece.part], [8, 2], "the next part carries on from there");
  for (let i = 2; i <= 4; i++) take("b", i, 4.4);
  assert.equal(s!.pieces.length, CROWD_WINDOW);
  assert.equal(b.drop, null);
  for (let i = 5; i <= CROWD_KEEP; i++) take("b", i);
  assert.equal(take("b", CROWD_KEEP + 1)!.drop, CROWD_KEEP + 8 - CROWD_KEEP, "old ones are deleted, one for each new one");

  const st: CrowdState = { rid: "b", part: 2, base: 2, last: 4, sizes, pieces: [{ n: 1, d: 4, part: 1 }, { n: 2, d: 2.5, part: 1 }, { n: 3, d: 4.36, part: 2 }, { n: 4, d: 4, part: 2 }] };
  const m = mediaPlaylist(st, "mid");
  assert.equal(m, "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:5\n#EXT-X-MEDIA-SEQUENCE:1\n#EXT-X-DISCONTINUITY-SEQUENCE:0\n#EXTINF:4.000,\nmid/1.ts\n#EXTINF:2.500,\nmid/2.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:4.360,\nmid/3.ts\n#EXTINF:4.000,\nmid/4.ts\n");
  assert.ok(mediaPlaylist(st, "mid", true).endsWith("#EXT-X-ENDLIST\n"));
  assert.match(mediaPlaylist({ ...st, pieces: st.pieces.slice(2) }, "low"), /MEDIA-SEQUENCE:3\n#EXT-X-DISCONTINUITY-SEQUENCE:1\n/, "a break that left the list is still counted");
  const master = masterPlaylist(sizes);
  assert.deepEqual(master.match(/\w+\.m3u8/g), ["mid.m3u8", "high.m3u8", "low.m3u8", "sound.m3u8"]);
  assert.ok(!masterPlaylist(["low", "sound"]).includes("high"), "only the sizes that came");
  assert.equal(pieceKey("x1", "low", 9), "live/x1/low/9.ts");

  // ── strain: 720p shows the 480p pieces, so nobody's player stops (lib/picture-size.ts) ──
  {
    let c: CrowdState | null = null;
    const go = (rid: string, seq: number, low: boolean, got = sizes) => { c = takePiece(c, { rid, seq, d: 4, sizes: got, low })!.state; };
    go("a", 1, false); go("a", 2, true); go("a", 3, true); go("a", 4, false);
    const files = (x: string) => x.match(/\w+\/\d+\.ts|DISCONTINUITY$/gm);
    assert.deepEqual(files(mediaPlaylist(c!, "high")), ["high/1.ts", "DISCONTINUITY", "mid/2.ts", "mid/3.ts", "DISCONTINUITY", "high/4.ts"]);
    assert.deepEqual(files(mediaPlaylist(c!, "mid")), ["mid/1.ts", "mid/2.ts", "mid/3.ts", "mid/4.ts"], "the others don't change");
    go("a", 5, false, sizes.filter((x) => x !== "high"));
    assert.ok(c!.sizes.includes("high"), "the recorder stopped making 720p: the list carries on");
    assert.match(mediaPlaylist(c!, "high"), /DISCONTINUITY\n#EXTINF:4.000,\nmid\/5.ts\n$/);
    for (let i = 6; i <= 12; i++) go("a", i, false, sizes.filter((x) => x !== "high"));
    assert.match(mediaPlaylist(c!, "high"), /MEDIA-SEQUENCE:5\n#EXT-X-DISCONTINUITY-SEQUENCE:3\n/, "changes that left the list are still counted");
    go("b", 1, false, sizes.filter((x) => x !== "high"));
    assert.ok(!c!.sizes.includes("high"), "a new part that never had 720p doesn't offer it");
  }

  // ── what the recorder sends ──
  const pack = (h: unknown, body: number[]) => { const j = new TextEncoder().encode(JSON.stringify(h)); const o = new Uint8Array(4 + j.length + body.length); new DataView(o.buffer).setUint32(0, j.length); o.set(j, 4); o.set(body, 4 + j.length); return o; };
  const ok = readPiece(pack({ seq: 2, d: 4, sizes: [["mid", 2], ["sound", 1]] }, [1, 2, 3]))!;
  assert.deepEqual(ok.files.map((f) => [f.size, [...f.bytes]]), [["mid", [1, 2]], ["sound", [3]]]);
  for (const bad of [pack({ seq: 0, d: 4, sizes: [["mid", 3]] }, [1, 2, 3]), pack({ seq: 1, d: 99, sizes: [["mid", 3]] }, [1, 2, 3]), pack({ seq: 1, d: 4, sizes: [["mid", 9]] }, [1, 2, 3]), pack({ seq: 1, d: 4, sizes: [["mid", 2]] }, [1, 2, 3]),
    pack({ seq: 1, d: 4, sizes: [["../x", 3]] }, [1, 2, 3]), pack({ seq: 1, d: 4, sizes: [["mid", 1], ["mid", 2]] }, [1, 2, 3]), new Uint8Array(3), new Uint8Array(40)]) assert.equal(readPiece(bad), null);

  // ── the door: members first, and nobody waits at an ended live ──
  const at = new Date().toISOString();
  assert.equal(crowdDoor({ status: "live", watching: CROWD_GUESTS_MAX - 1 }, false), "in");
  assert.equal(crowdDoor({ status: "live", watching: CROWD_GUESTS_MAX }, false), "full");
  assert.equal(crowdDoor({ status: "live", watching: CROWD_GUESTS_MAX }, true), "in");
  assert.equal(crowdDoor({ status: "live", watching: CROWD_MAX }, true), "full");
  assert.equal(crowdDoor({ status: "ended", watching: 0 }, false), "ended");
  assert.equal(crowdQuiet({ status: "live", at }), false);
  assert.equal(crowdQuiet({ status: "live", at }, Date.parse(at) + CROWD_QUIET_MS + 1), true);

  // ── counting ──
  assert.equal(sampleFor(20), 1, "a small crowd is counted one by one");
  for (const n of [0, 499, 500, 5_000, 25_000, CROWD_MAX, CROWD_MAX + 1, 499_999, 1_999_999, 9_000_000]) { assert.ok((SAMPLES as readonly number[]).includes(sampleFor(n))); assert.ok(n / sampleFor(n) <= 1_000, `${n} watching: at most a thousand calls a minute`); }
  assert.deepEqual([cleanSample(40), cleanSample(1e9), cleanSample("40")], [40, 1, 1]);

  // ── the crowd on YouTube's player ──
  const ID = "dQw4w9WgXcQ";
  for (const link of [`https://www.youtube.com/live/${ID}?si=x`, `youtu.be/${ID}`, `https://www.youtube.com/watch?v=${ID}`]) assert.deepEqual(cleanTube({ on: true, link }), { ok: true, tube: { on: true, id: ID } });
  assert.deepEqual(cleanTube({ on: false, id: ID }), { ok: true, tube: { on: false, id: ID } }, "switched off, the link stays");
  assert.deepEqual(cleanTube(undefined), { ok: true, tube: { on: false, id: "" } });
  for (const link of ["https://www.youtube.com/@na/live", "https://evil.test/watch?v=dQw4w9WgXcQ", "javascript:alert(1)"]) assert.equal(cleanTube({ on: true, link }).ok, false, link);
  assert.equal(cleanTube({ on: true }).ok, false, "no link, no YouTube");
  const said = (status: object, live: string, d: object = {}) => readTube({ items: [{ status, snippet: { liveBroadcastContent: live }, liveStreamingDetails: d }] });
  assert.deepEqual(said({ embeddable: true }, "live", { concurrentViewers: "84510" }), { embeds: true, state: "live", viewers: 84_510 });
  assert.deepEqual(said({ embeddable: false }, "upcoming"), { embeds: false, state: "soon", viewers: null });
  assert.equal(said({ embeddable: true }, "none")!.state, "over");
  assert.equal(readTube({ items: [] }), null);
  const tubeAt = "2027-01-16T10:00:00.000Z", T0 = Date.parse(tubeAt);
  assert.deepEqual(tubeCounts({ id: ID, s: 1, n: 5, at: tubeAt, y: 7, yAt: tubeAt }, T0 + 1_000), { ours: 5, youtube: 7 });
  assert.deepEqual(tubeCounts({ id: ID, s: 1, n: 5, at: tubeAt }, T0 + 6 * 60_000), { ours: null, youtube: null }, "an old number isn't shown");
  assert.deepEqual(tubeCounts({ id: ID, s: 1, n: 5, at: tubeAt, p: { cube: 2, clockit: 0 } }, T0, "cube"), { ours: 2, youtube: null }, "NotesCube shows its own viewers");
  assert.equal(tubeCounts({ id: ID, s: 1, n: 5, at: tubeAt }, T0, "clockit").ours, null);

  // ── comments from the crowd ──
  for (const fine of ["Well done to the reporters", "We vote. Me too", "Turnout is 45.5% here, 1,204 votes", "Results at 10:30 am"]) assert.deepEqual(cleanCrowdComment(` ${fine}\n`), { ok: true, text: fine });
  assert.deepEqual(cleanCrowdComment("a\u202Eb"), { ok: true, text: "a b" });
  for (const no of ["", "  \n", "x".repeat(CROWD_COMMENT_MAX + 1), "see https://evil.test", "go to win-cash.com now", "mail me@x.test", "call 0803 123 4567 89", "+234 803 123 4567", null, {}]) assert.equal(cleanCrowdComment(no).ok, false, String(no));
  let minute: CommentMinute | undefined;
  for (let i = 0; i < CROWD_COMMENTS_A_MINUTE; i++) { const n = nextComment(minute, 60_000 + i); assert.ok(n); minute = n; }
  assert.equal(nextComment(minute, 119_999), null, "this minute is full");
  assert.deepEqual(nextComment(minute, 120_000), { m: 2, n: 1 });

  // ── the other channels' links ──
  const l = cleanLinks({ youtube: "youtube.com/@na/live", facebook: " https://www.facebook.com/na.notesapp/live ", linkedin: "" });
  assert.ok(l.ok);
  assert.deepEqual(linkList(l.links).map((x) => x.url), ["https://youtube.com/@na/live", "https://www.facebook.com/na.notesapp/live"]);
  for (const bad of ["https://youtube.com.evil.test/x", "javascript:alert(1)", "https://user:pw@youtube.com/", "https://facebook.com/x"]) assert.equal(cleanLinks({ youtube: bad }).ok, false, bad);

  // ── the invitation and our programmes ──
  assert.deepEqual(cleanPromos(undefined), { ok: true, promos: DEFAULT_PROMOS });
  const pr = cleanPromos({ invite: false, show: ["valentine", "x", "challenge"], own: [{ name: "Watch party", line: "Bring your street.", href: "https://notesapp.name.ng/events/1?a=b" }, { name: "", line: "", href: "" }] });
  assert.ok(pr.ok);
  assert.deepEqual(pr.promos, { invite: false, show: ["challenge", "valentine"], own: [{ name: "Watch party", line: "Bring your street.", href: "/events/1?a=b" }] });
  for (const href of ["https://evil.test/x", "//evil.test", "/\\evil.test", "javascript:alert(1)", "https://notesapp.name.ng.evil.test/", ""]) assert.equal(cleanPromos({ own: [{ name: "A", line: "", href }] }).ok, false, href);
  assert.deepEqual(promoCards(pr.promos, { challenge: "now", valentine: "soon" }).map((c) => [c.id, c.label]), [["challenge", "On now from NotesApp"], ["valentine", "Coming soon from NotesApp"], ["own-0", "From NotesApp"]]);
  assert.deepEqual(promoCards(DEFAULT_PROMOS, { challenge: "off", valentine: "now" }).map((c) => [c.id, c.go]), [["valentine", "See how to enter"]]);
  assert.match(PROMO.valentine.name, /^Valentine challenge/, "the box says what it is");
  assert.ok(!/₦|\d/.test(PROMO.valentine.name + PROMO.valentine.line + PROMO.valentine.go), "no prize or date for it here");

  // ── the backup page ──
  const html = standbyHtml({ site: ELECTION_SITE, tag: ELECTION_TAG, links: { youtube: 'https://www.youtube.com/@na/live?a="><script>' } });
  assert.ok(html.includes("Watch on YouTube") && html.includes(ELECTION_TAG) && html.includes(`${ELECTION_SITE}${ELECTION_PATH}`));
  assert.ok(!html.includes('"><script>'), "a link can't break out of its button");
  assert.match(html, /data-k="linkedin" href="#" hidden/, "no link, no button");
  assert.equal(html.match(/<script>/g)!.length, 1);
  assert.ok(!/<(link|img|script src)/.test(html), "it loads nothing but itself");
  new Function(html.split("<script>")[1].split("</script>")[0]); // the script is whole
  assert.equal(crowdLink(ELECTION_SITE, "a/b"), "https://www.notesapp.name.ng/watch/a%2Fb");

  // ── the election's one address ──
  for (const p of ["/NigeriaDecides2027", "/nigeriadecides2027", "/NIGERIADECIDES2027/", "/nigeria-decides-2027", "/NigeriaDecides"]) assert.ok(isElectionPath(p), p);
  for (const p of ["/", "/NigeriaDecides2027/x", "/u/nigeriadecides2027", "/nigeriadecides2023"]) assert.ok(!isElectionPath(p), p);
  const D = DEFAULT_ELECTION_DATES, ms = (x: string) => Date.parse(x);
  assert.deepEqual(pageSays(D, undefined, ms("2027-01-05T09:00:00Z")), { phase: "before", text: "Our live opens here on Friday 15 January" });
  assert.match(pageSays(D, undefined, ms("2027-01-15T18:00:00Z")).text, /starts here soon/);
  assert.match(pageSays(D, "2027-01-17T01:00:00.000Z", ms("2027-01-17T02:00:00Z")).text, /back in a moment/);
  assert.deepEqual(pageSays(D, "2027-01-20T01:00:00.000Z", ms("2027-01-25T09:00:00Z")), { phase: "between", text: "Our live is back here on Friday 5 February" });
  assert.match(pageSays(D, "2027-01-20T01:00:00.000Z", ms("2027-02-06T09:00:00Z")).text, /starts here soon/, "the first election's lives don't count for the second");
  assert.equal(pageSays(D, undefined, ms("2027-03-01T09:00:00Z")).phase, "after");
  assert.deepEqual(votes(D, ms("2027-01-25T09:00:00Z")).map((v) => [v.day, v.month, v.state]), [["16", "Jan", "done"], ["6", "Feb", "ahead"]]);
  const L = (id: string, since: string, seen: string) => ({ id, title: id, host: "h", since, at: seen });
  const on = { v: 1 as const, at: "", lives: [L("b", "2027-01-16T08:00:00Z", "2027-01-16T10:00:00Z"), L("a", "2027-01-16T07:00:00Z", "2027-01-16T10:00:00Z"), L("lost", "2027-01-16T06:00:00Z", "2027-01-16T09:00:00Z")] };
  const lives = livesNow(on, ms("2027-01-16T10:00:10Z"));
  assert.deepEqual(lives.map((x) => x.id), ["a", "b"], "one nobody has heard from isn't offered");
  assert.equal(chosenLive(lives, "b", "a")!.id, "b");
  assert.equal(chosenLive(lives, "gone", "b")!.id, "b", "a link to one that ended keeps what's playing");
  assert.equal(chosenLive(lives, "gone", null)!.id, "a");
  assert.equal(chosenLive([], "b", "a"), null);
  assert.deepEqual(livesNow(null), []);

  // ── is Cloudflare ready? ──
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL = "https://media.test";
  const store: CrowdStore = { async put() {}, async del() {} };
  const answer = (h: Record<string, string>) => (async () => new Response("{}", { headers: h })) as unknown as typeof fetch;
  assert.equal((await crowdReady(ELECTION_SITE, store, answer({ "cf-cache-status": "HIT", "cache-control": "public, max-age=30", "access-control-allow-origin": "*" }))).ok, true);
  const no = await crowdReady(ELECTION_SITE, store, answer({ "cf-cache-status": "DYNAMIC", "cache-control": "max-age=14400" }));
  assert.deepEqual([no.ok, no.cached, no.fresh, no.readable], [false, false, false, false]);
  assert.match((await crowdReady(ELECTION_SITE, store, (async () => { throw new Error("no answer"); }) as unknown as typeof fetch)).why!, /no answer/);
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
