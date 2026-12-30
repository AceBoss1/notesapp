// Runs the server with a stand-in site, publishes to it with ffmpeg as DJI Fly would, receives the WebRTC side, and checks that the very same
// H.264 comes out: the bytes of every picture, and that ffmpeg can decode them. Run: npm test → "ALL OK".
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RTCPeerConnection, RTCRtpCodecParameters, useH264 } from "werift";
import { readAmf, readConfig, readUnits, writeAmf } from "./rtmp.mjs";
import { packets } from "./whip.mjs";
import { startFeedServer } from "./server.mjs";
import { SIGNATURE_HEADER, verifySignature } from "./sign.mjs";

setTimeout(() => { console.error("took too long"); process.exit(1); }, 90_000).unref();
const step = (s) => console.log("·", s);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, ms, what) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(50); } };
// ── The parts ──
assert.deepEqual(readAmf(writeAmf("connect", 1, { app: "live", on: true, n: null }, "é")), ["connect", 1, { app: "live", on: true, n: null }, "é"]);
assert.throws(() => readAmf(Buffer.from([99]))); assert.throws(() => readConfig(Buffer.from([2, 0, 0, 0, 0, 0, 0])));
const c = readConfig(Buffer.from([1, 100, 0, 31, 0xff, 0xe1, 0, 2, 0x67, 1, 1, 0, 1, 0x68])); assert.equal(c.size, 4); assert.deepEqual(c.sets.map((s) => [...s]), [[0x67, 1], [0x68]]);
assert.deepEqual(readUnits(Buffer.from([0, 0, 0, 2, 0x65, 9, 0, 0, 0, 1, 0x41, 0, 0, 0, 9, 1]), 4).map((u) => [...u]), [[0x65, 9], [0x41]], "a unit cut short is left out");
const big = Buffer.concat([Buffer.from([0x65]), Buffer.alloc(3000, 7)]), pk = packets([Buffer.from([9, 1]), big], c.sets, true);
assert.equal(pk.length, 2 + 3); assert.equal(pk[2][0], 0x7c); assert.equal(pk[2][1], 0x85); assert.equal(pk[3][1], 0x05); assert.equal(pk[4][1], 0x45); assert.equal(pk.slice(2).reduce((n, x) => n + x.length - 2, 0), 3000);
assert.equal(packets([big], c.sets, false).length, 3);

// ── The stand-in site ──
const secret = "ab".repeat(32), KEY = "abcdefghijkm", ENDED = "zzzzzzzzzzzz", H264 = () => new RTCRtpCodecParameters({ mimeType: "video/H264", clockRate: 90000, payloadType: 98, rtcpFeedback: [], parameters: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f" });
const beats = [], got = []; let deletes = 0, posts = 0, peer = null, stop = [];
const site = http.createServer(async (q, r) => {
  let b = ""; for await (const x of q) b += x;
  if (q.url === "/api/studio/feed-server") { assert.ok(verifySignature(secret, q.headers[SIGNATURE_HEADER], b)); beats.push(JSON.parse(b)); r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ stop, wanted: true })); }
  if (q.method === "DELETE") { deletes++; return r.end(); }
  posts++;
  if (q.headers.authorization !== `Bearer ${KEY}`) { r.writeHead(404, { "content-type": "text/plain" }); return r.end("This code has ended."); }
  assert.match(b, /a=sendonly/); assert.match(b, /H264\/90000/); assert.ok(!/m=audio/.test(b));
  const pc = peer = new RTCPeerConnection({ iceServers: [], iceAdditionalHostAddresses: ["127.0.0.1"], codecs: { audio: [], video: [H264()] } });
  pc.onTrack.subscribe((t) => t.onReceiveRtp.subscribe((p) => got.push(p)));
  await pc.setRemoteDescription({ type: "offer", sdp: b }); await pc.setLocalDescription(await pc.createAnswer());
  if (pc.iceGatheringState !== "complete") await Promise.race([new Promise((ok) => pc.iceGatheringStateChange.subscribe((s) => s === "complete" && ok())), wait(3000)]);
  r.writeHead(201, { "content-type": "application/sdp" }); r.end(pc.localDescription.sdp);
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
let idle = 0; const logs = [];
const srv = await startFeedServer({ origin: `http://127.0.0.1:${site.address().port}`, secret, ip: "203.0.113.9", port: 0, beatMs: 1000, idleMinutes: 60, ice: { iceAdditionalHostAddresses: ["127.0.0.1"] }, log: (l) => { logs.push(l); if (process.env.SAY) console.log("  ", l); }, onIdle: () => idle++ });
const dir = mkdtempSync(join(tmpdir(), "feed-")), file = join(dir, "in.h264");
const run = (args, ms = 40_000) => new Promise((ok) => { const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args]); let e = ""; p.stderr.on("data", (d) => (e += d)); const t = setTimeout(() => p.kill("SIGKILL"), ms); p.on("close", (code) => { clearTimeout(t); ok({ code, e }); }); p.stdin?.end(); });
// A moving 720p picture, a key picture each second, as a phone's encoder makes it (no pictures out of order).
assert.equal((await run(["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=8", "-c:v", "libx264", "-preset", "ultrafast", "-bf", "0", "-g", "30", "-b:v", "3M", "-pix_fmt", "yuv420p", "-f", "h264", file])).code, 0);
const publish = (key, extra = []) => run(["-re", "-fflags", "+genpts", "-r", "30", "-i", file, ...extra, "-c:v", "copy", "-f", "flv", `rtmp://127.0.0.1:${srv.port}/live/${key}`]);

// A key the site doesn't know, or one that isn't a key at all: the app is told, and nothing is left behind.
assert.notEqual((await publish(ENDED)).code, 0); assert.equal(posts, 1); assert.notEqual((await publish("password")).code, 0); assert.equal(posts, 1, "not even asked"); assert.equal(srv.feeds.size, 0);

step("keys refused");
// The real thing.
const sent = publish(KEY, ["-re", "-f", "lavfi", "-t", "8", "-i", "sine", "-c:a", "aac"]);
await until(() => got.length > 50, 15_000, "the picture"); assert.equal(srv.feeds.size, 1);
await until(() => beats.some((b) => b.feeds[0]?.kbps > 300), 8_000, "a beat with the picture's rate"); assert.equal(beats[0].ip, "203.0.113.9"); assert.equal(beats[0].port, 0);
assert.equal((await sent).code, 0); await until(() => deletes === 1, 5000, "the site being told"); assert.equal(srv.feeds.size, 0);
// Put the packets back together and compare with what went in.
const units = []; let part = null, lost = 0;
got.forEach((p, i) => {
  if (i && ((got[i - 1].header.sequenceNumber + 1) & 0xffff) !== p.header.sequenceNumber) lost++;
  const b = p.payload, t = b[0] & 31;
  if (t !== 28) { units.push(b); return; }
  if (b[1] & 0x80) part = [Buffer.from([(b[0] & 0xe0) | (b[1] & 31)])];
  part?.push(b.subarray(2)); if (b[1] & 0x40 && part) { units.push(Buffer.concat(part)); part = null; }
});
assert.equal(lost, 0); assert.equal(units[0][0] & 31, 7, "it starts with what a decoder needs first"); assert.equal(units[1][0] & 31, 8);
const pictures = units.filter((u) => [1, 5].includes(u[0] & 31)); assert.ok(pictures.length > 120, `${pictures.length} pictures`);
const times = [...new Set(got.map((p) => p.header.timestamp))]; const steps = times.slice(1).map((t, i) => (t - times[i]) >>> 0); assert.ok(steps.every((d) => d >= 2790 && d <= 3240), "30 pictures a second, evenly"); 
const out = join(dir, "out.h264"); writeFileSync(out, Buffer.concat(units.flatMap((u) => [Buffer.from([0, 0, 0, 1]), u])));
const { readFileSync } = await import("node:fs"); const source = readFileSync(file); assert.ok(pictures.every((u) => source.includes(u)), "every picture is the one that was sent, bit for bit");
const dec = await run(["-xerror", "-i", out, "-f", "null", "-"]); assert.equal(dec.code, 0, dec.e); assert.equal(dec.e, "");

step("the picture came through whole");
// The show ends while it's sending: the app is cut off. And H.265 is turned away.
const before = got.length, cut = publish(KEY); await until(() => got.length > before + 50, 15_000, "the second picture"); stop = [KEY]; const x = await cut; assert.notEqual(x.code, 0); assert.equal(srv.feeds.size, 0); stop = [];
step("cut off when the show ends");
// The way on to the site drops while the app still sends: it's opened again by itself, from a key picture.
const again = run(["-re", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=45", "-c:v", "libx264", "-preset", "ultrafast", "-bf", "0", "-g", "30", "-pix_fmt", "yuv420p", "-f", "flv", `rtmp://127.0.0.1:${srv.port}/live/${KEY}`], 50_000);
await until(() => srv.feeds.get(KEY)?.whip?.ready, 15_000, "the third"); const m = posts, t0 = Date.now(); await peer.close(); await until(() => posts > m && srv.feeds.get(KEY)?.whip?.ready, 45_000, "a new connection"); step(`after ${Math.round((Date.now() - t0) / 1000)} seconds`);
const n0 = got.length; await until(() => got.length > n0 + 50, 5000, "the picture again"); srv.feeds.get(KEY).link.end("enough"); await again;
step("connected again by itself");
// Someone poking at the port.
const poke = (d) => new Promise((ok) => { const s = net.connect(srv.port, "127.0.0.1", () => s.write(d)); s.resume(); s.on("close", ok); s.on("error", ok); }); await poke("GET / HTTP/1.1\r\n\r\n"); await poke(Buffer.concat([Buffer.from([3]), Buffer.alloc(3072), Buffer.from([0x03, 0, 0, 0, 0xff, 0xff, 0xff, 20, 0, 0, 0, 0])]));
step("strangers turned away");
await srv.stop(); site.close(); site.closeAllConnections();
// With nothing to do, it switches itself off.
const lazy = await startFeedServer({ origin: "http://127.0.0.1:9", secret, ip: "x", port: 0, beatMs: 100, idleMinutes: 0.002, log: () => {}, onIdle: () => idle++ }); await until(() => idle === 1, 3000, "switching off"); await lazy.stop();
console.log(`pictures: ${pictures.length}, packets: ${got.length}, connections to the site: ${posts}`); console.log("ALL OK"); process.exit(0);
