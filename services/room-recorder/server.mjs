// The room recorder (docs/RECORDER.md). A small HTTP service that our app calls, signed with RECORDER_SECRET, when a recorded audio room
// starts and ends. For each recording it opens the app's hidden recorder page (/rooms/record/<room>?token=…) in headless Chromium; the
// page joins the room through the relay as a silent, receive-only participant and records with MediaRecorder. This process takes each
// ~10-second chunk from the page, signs it and uploads it to the app (/api/rooms/recorder), which writes it to the private bucket with a
// multipart upload; when the room ends (or the longest length is reached) it finalizes. It never runs on anyone's phone.
//
//   POST /start  { rid, roomId, pageUrl, uploadUrl, maxSeconds, chunkSeconds, restream? }   (signed)  → 202
//   restream (LinkedIn Live, docs/CUBE_LIVE.md): an rtmp(s):// address with its key. The picture-and-sound file ("stage") is also piped,
//   as it is made, into ffmpeg, which sends it there. Never logged.
//   restreams (Media Studio Pro, docs/MEDIA_STUDIO_PRO.md): up to 4 such addresses (LinkedIn, Facebook, YouTube, another stream address).
//   ffmpeg encodes once and sends the same picture to every one (its tee output); one that fails doesn't stop the others. When given,
//   restreams wins over restream (the app still sends restream too, for a recorder from before this).
//   mp3 (a live sent to NotesCube): the sound-only file ("audio", WebM/Opus) is also piped into a second ffmpeg that makes an MP3 as
//   it records; the MP3 is uploaded as its own file ("mp3", ~1 MB chunks) and its last chunk goes up before the recording is finalized.
//   A voice-only NotesCube replay is saved from it, so it plays on older iPhones too (docs/CUBE_LIVE.md).
//   hls (a live on the election list, docs/ELECTION_COVERAGE.md): the picture and sound are also cut into 4-second pieces in three sizes and
//   sound only (hls.mjs), and each goes up to the app as it is made (?rid=&hls=1), for the page a big crowd watches. When this
//   machine falls behind, 720p stops and 480p carries on (keepHigh: true switches that off).
//   saveSeconds (with hls): the live is also saved in lengths of that many seconds, each finished while the live goes on (save.mjs).
//   sharp: the account is approved for 720p cameras (docs/PICTURE_SIZE.md): what goes out is sent at a higher bitrate.
//   POST /stop   { rid }                                                          (signed)  → 202
//   GET  /health                                                                            → { ok, recording }
//
// Settings (environment): RECORDER_SECRET (the same as the app's), PORT (Cloud Run sets it), APP_ORIGIN (optional: the origin the
// recorder will open and upload to, e.g. https://www.example.com, or several separated by commas; without it, pageUrl and uploadUrl
// must at least share an origin). Our own two main-site addresses are always allowed (OUR_ORIGINS), because the site answers on both
// and APP_ORIGIN named only the new one while the live site still sends its old address (31 Dec 2026: every job was refused).
// MAX_RECORDINGS (at once on one instance, default 4).
import http from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { ARGS, FULL, VIEW, fitWindow } from "./browser.mjs";
import { startHls } from "./hls.mjs";
import { startSaver } from "./save.mjs";
import { SIGNATURE_HEADER, signBody, verifySignature } from "./sign.mjs";

const SECRET = (process.env.RECORDER_SECRET || "").trim();
const PORT = Number(process.env.PORT || 8080);
const OUR_ORIGINS = ["https://www.notesapp.name.ng", "https://www.naapp.tech"];
const APP_ORIGINS = (process.env.APP_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
const ALLOWED = APP_ORIGINS.length ? new Set([...APP_ORIGINS, ...OUR_ORIGINS]) : null;
const MAX = Math.max(1, Number(process.env.MAX_RECORDINGS || 4));
if (!SECRET) { console.error("RECORDER_SECRET is required"); process.exit(1); }

const log = (...a) => console.log(new Date().toISOString(), ...a);
const UPLOAD_MAX = 3.5 * 1024 * 1024; // one chunk to the app (its limit is 4 MB)
const running = new Map(); // rid → { page, context, uploadUrl, done, stopTimer }
let browser = null;

// Keeping this instance alive while it records. Cloud Run can shut down an instance that receives no requests for a while, and during a
// live the recorder only sends (chunks out to the app) and receives nothing, so a long show could be cut off part way. While anything
// is recording, the recorder calls its own /health once a minute. Its own address comes from the Host of the /start request, and the
// session-affinity cookie Cloud Run hands back (deploy-recorder.yml turns session affinity on) is sent with each call, so the call comes
// back to this same instance.
let selfUrl = "";
let affinity = "";
let keepAlive = null;
async function pingSelf() {
  if (!selfUrl || !running.size) return;
  try {
    const r = await fetch(`${selfUrl}/health`, { headers: affinity ? { cookie: affinity } : {}, signal: AbortSignal.timeout(15_000) });
    const set = r.headers.get("set-cookie");
    if (set) affinity = set.split(/,(?=[^;]+=)/).map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
    await r.arrayBuffer().catch(() => {});
  } catch (e) { log("keep-alive failed", String(e)); }
}
function keepAliveWhileRecording() {
  if (running.size && !keepAlive) { keepAlive = setInterval(pingSelf, 60_000); log("keep-alive on"); }
  if (!running.size && keepAlive) { clearInterval(keepAlive); keepAlive = null; affinity = ""; log("keep-alive off"); }
}
const getBrowser = async () => {
  if (browser?.isConnected()) return browser;
  // The page falls back to drawing the cameras itself where the full browser isn't there.
  browser = await chromium.launch({ channel: FULL, args: ARGS }).catch((e) => { log("full browser:", String(e).slice(0, 200)); return chromium.launch({ args: ARGS }); });
  return browser;
};

// Signed calls to the app, with a few tries (a chunk is never dropped quietly: after the tries the page is told and the app's cron
// finishes the recording from what arrived).
async function toApp(url, body, contentType) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": contentType, [SIGNATURE_HEADER]: signBody(SECRET, body) }, body, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.json().catch(() => ({}));
      const text = await r.text().catch(() => "");
      if (r.status < 500 && r.status !== 429) throw new Error(`app answered ${r.status}: ${text.slice(0, 200)}`);
    } catch (e) {
      if (i === 3 || /app answered 4/.test(String(e))) throw e;
    }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
  }
}
const appJson = (rec, obj) => toApp(rec.uploadUrl, JSON.stringify(obj), "application/json");

// The addresses to send the live to: restreams (up to 4), else restream. Only rtmp(s):// addresses without | [ ] \ or spaces (they would
// break ffmpeg's list), each once.
const RTMP_RE = /^rtmps?:\/\/[^\s|[\]\\]+$/i;
function restreamTargets(job) {
  const list = Array.isArray(job.restreams) && job.restreams.length ? job.restreams : typeof job.restream === "string" ? [job.restream] : [];
  return [...new Set(list.filter((t) => typeof t === "string" && RTMP_RE.test(t)))].slice(0, 4);
}

async function startRecording(job) {
  const goesOut = restreamTargets(job).length > 0 || !!job.hls;
  const ctx = await (await getBrowser()).newContext(goesOut ? { viewport: null } : { viewport: VIEW, deviceScaleFactor: 1 }); // browser.mjs
  const page = await ctx.newPage();
  const rec = { page, context: ctx, uploadUrl: job.uploadUrl, finished: false, ff: null };
  // LinkedIn Live: ffmpeg reads the stage file (WebM, as MediaRecorder makes it) and sends H.264/AAC over RTMP. If it stops, the
  // recording carries on.
  const targets = restreamTargets(job);
  // sharp: a live approved for 720p cameras (lib/picture-size.ts in the app). YouTube asks for at least 3 Mbps at 720p.
  const kbps = job.sharp === true ? 4000 : 2500;
  if (targets.length) {
    // One address: plain FLV. Several: the tee output, each marked to carry on if another fails.
    const out = targets.length === 1 ? ["-f", "flv", targets[0]] : ["-map", "0:v?", "-map", "0:a?", "-f", "tee", targets.map((t) => `[f=flv:onfail=ignore]${t}`).join("|")];
    const ff = spawn("ffmpeg", ["-loglevel", "error", "-fflags", "+genpts", "-i", "pipe:0", "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
      "-b:v", `${kbps}k`, "-maxrate", `${kbps}k`, "-bufsize", `${kbps * 2}k`, "-g", "60", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", ...out],
      { stdio: ["pipe", "ignore", "pipe"] });
    ff.stderr.on("data", (d) => log("restream", job.rid, String(d).replace(/rtmps?:\/\/\S+/g, "[address]").slice(0, 300)));
    ff.on("exit", (code) => { log("restream ended", job.rid, code); rec.ff = null; });
    ff.stdin.on("error", () => { rec.ff = null; });
    rec.ff = ff;
    log("restreaming", job.rid, targets.length);
  }
  if (job.mp3 === true) rec.mp3 = startMp3(job);
  if (job.hls === true) {
    const u = new URL(job.uploadUrl); u.searchParams.set("rid", job.rid); u.searchParams.set("hls", "1");
    // saveSeconds: the live is also saved in lengths of this many seconds while it goes on (save.mjs).
    if (Number(job.saveSeconds) >= 60) rec.saver = startSaver({
      rid: job.rid, seconds: Number(job.saveSeconds), log: (x) => log(x),
      chunk: (rid, seq, bytes) => { const c = new URL(job.uploadUrl); c.searchParams.set("rid", rid); c.searchParams.set("file", "stage"); c.searchParams.set("seq", String(seq)); return toApp(c.toString(), bytes, "application/octet-stream"); },
      done: (rid, seconds) => appJson(rec, { action: "finalize", rid, hadVideo: true, seconds }),
    });
    rec.hls = await startHls({ ...(rec.saver ? { save: rec.saver.piece } : {}), dropWhenBehind: job.keepHigh !== true, log: (x) => log("hls", job.rid, x), upload: (bytes) => toApp(u.toString(), bytes, "application/octet-stream") });
  }
  // What goes out live (an address or the crowd's stream) needs the picture as it's made, so the page hands over a second at a time; the
  // recording's own chunks are still sent up about every ten seconds.
  const live = targets.length > 0 || !!rec.hls;
  const pageUrl = new URL(job.pageUrl); if (live) pageUrl.searchParams.set("ms", "1000"); if (live && job.sharp === true) pageUrl.searchParams.set("sharp", "1");
  const kept = Object.fromEntries(["stage", "audio"].map((f) => [f, { seq: 0, bufs: [], size: 0, at: 0, sent: Promise.resolve() }]));
  // Uploads of one file go in order, one at a time, without holding up the live pieces behind them.
  const flush = (file) => {
    const k = kept[file];
    if (!k.size) return k.sent;
    const bytes = Buffer.concat(k.bufs, k.size); k.bufs = []; k.size = 0;
    const u = new URL(job.uploadUrl); u.searchParams.set("rid", job.rid); u.searchParams.set("file", file); u.searchParams.set("seq", String(++k.seq));
    k.sent = k.sent.then(() => toApp(u.toString(), bytes, "application/octet-stream")).catch((e) => log("chunk failed", job.rid, file, String(e)));
    return k.sent;
  };
  running.set(job.rid, rec);
  keepAliveWhileRecording();
  const finish = async (info) => {
    if (rec.finished) return;
    rec.finished = true;
    clearTimeout(rec.stopTimer);
    if (rec.ff) { try { rec.ff.stdin.end(); } catch { /* already gone */ } setTimeout(() => rec.ff?.kill("SIGTERM"), 10_000).unref(); }
    // The MP3's last chunk goes up before the app completes the files (at most a minute; without it the WebM sound is used).
    if (rec.mp3) await rec.mp3.end();
    if (rec.hls) await rec.hls.end().catch((e) => log("hls end", job.rid, String(e)));
    if (rec.saver) await rec.saver.end();
    for (const file of ["stage", "audio"]) await flush(file);
    try { await appJson(rec, { action: "finalize", rid: job.rid, hadVideo: !!info?.hadVideo, seconds: Number(info?.seconds) || 0 }); log("finalized", job.rid); }
    catch (e) { log("finalize failed", job.rid, String(e)); }
    running.delete(job.rid);
    keepAliveWhileRecording();
    await ctx.close().catch(() => {});
  };
  rec.finish = finish;
  await page.exposeFunction("recorderChunk", async (file, _seq, b64) => {
    const bytes = Buffer.from(b64, "base64");
    if (file === "stage" && rec.ff?.stdin.writable) rec.ff.stdin.write(bytes);
    if (file === "stage") rec.hls?.write(bytes);
    if (file === "audio") rec.mp3?.write(bytes);
    const k = kept[file];
    if (!k) return;
    if (k.size && k.size + bytes.length > UPLOAD_MAX) void flush(file);
    if (!k.size) k.at = Date.now();
    k.bufs.push(bytes); k.size += bytes.length;
    if (!live) await flush(file);
    else if (Date.now() - k.at >= 9_000 || k.size >= UPLOAD_MAX / 2) void flush(file);
  });
  await page.exposeFunction("recorderEvent", async (type, detail) => {
    log("page", job.rid, type, detail || "");
    // A browser only lets a page capture its tab after a click, so the page asks for one.
    if (type === "tap") await page.mouse.click(2, 2).catch(() => {});
    if (type === "fit") log("window", job.rid, await fitWindow(page).catch((e) => String(e)));
    if (type === "recording") await appJson(rec, { action: "status", rid: job.rid, status: "recording" }).catch((e) => log("status failed", String(e)));
  });
  await page.exposeFunction("recorderDone", (info) => finish(info));
  page.on("crash", async () => {
    log("page crashed", job.rid);
    await appJson(rec, { action: "status", rid: job.rid, status: "failed", why: "the recorder's page crashed" }).catch(() => {});
    await finish({});
  });
  // The longest length (Admin → Limits → Live recording): stop, send the rest, finalize.
  rec.stopTimer = setTimeout(() => stopRecording(job.rid), Math.max(60, Number(job.maxSeconds) || 4 * 3600) * 1000);
  await page.goto(pageUrl.toString(), { waitUntil: "domcontentloaded", timeout: 60_000 });
  log("recording", job.rid, "room", job.roomId);
}
// The MP3 of the sound: ffmpeg reads the WebM/Opus chunks as they come and writes MP3 (mono-friendly 96 kbps, 44.1 kHz), which goes up
// to the app as file "mp3" in ~1 MB chunks, one at a time and in order. If ffmpeg fails the recording carries on without an MP3.
function startMp3(job) {
  const CHUNK = 1024 * 1024;
  const ff = spawn("ffmpeg", ["-loglevel", "error", "-fflags", "+genpts", "-i", "pipe:0", "-vn", "-c:a", "libmp3lame", "-b:a", "96k", "-ar", "44100", "-f", "mp3", "pipe:1"],
    { stdio: ["pipe", "pipe", "pipe"] });
  let buf = [], size = 0, seq = 0, alive = true, queue = Promise.resolve();
  const send = (bytes) => {
    const n = ++seq;
    queue = queue.then(async () => {
      const u = new URL(job.uploadUrl); u.searchParams.set("rid", job.rid); u.searchParams.set("file", "mp3"); u.searchParams.set("seq", String(n));
      await toApp(u.toString(), bytes, "application/octet-stream");
    }).catch((e) => { log("mp3 chunk failed", job.rid, n, String(e)); });
  };
  const flush = () => { if (!size) return; send(Buffer.concat(buf, size)); buf = []; size = 0; };
  ff.stdout.on("data", (d) => { buf.push(d); size += d.length; if (size >= CHUNK) flush(); });
  ff.stderr.on("data", (d) => log("mp3", job.rid, String(d).slice(0, 300)));
  const exited = new Promise((res) => ff.on("close", (code) => { alive = false; flush(); log("mp3 done", job.rid, code); res(); }));
  ff.stdin.on("error", () => { alive = false; });
  return {
    write: (bytes) => { if (alive && ff.stdin.writable) ff.stdin.write(bytes); },
    end: async () => {
      try { ff.stdin.end(); } catch { /* already gone */ }
      const timer = setTimeout(() => ff.kill("SIGTERM"), 60_000);
      await exited; clearTimeout(timer);
      await queue;
    },
  };
}

async function stopRecording(rid) {
  const rec = running.get(rid);
  if (!rec || rec.finished) return;
  await rec.page.evaluate(() => window.recorderStop?.()).catch(() => {});
  // The page finalizes through recorderDone; if it can't within two minutes, finalize from what arrived.
  setTimeout(() => rec.finish?.({}), 120_000).unref();
}

const sameOrigin = (a, b) => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };
function okJob(j) {
  if (!j || typeof j.rid !== "string" || !/^[A-Za-z0-9_-]{6,80}$/.test(j.rid) || typeof j.pageUrl !== "string" || typeof j.uploadUrl !== "string") return false;
  if (!/^https?:\/\//.test(j.pageUrl) || !sameOrigin(j.pageUrl, j.uploadUrl)) return false;
  return !ALLOWED || ALLOWED.has(new URL(j.pageUrl).origin);
}


http.createServer(async (req, res) => {
  const send = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  try {
    if (req.method === "GET" && req.url === "/health") return send(200, { ok: true, recording: running.size });
    if (req.method !== "POST") return send(404, { error: "not found" });
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 64 * 1024) return send(413, { error: "too big" }); chunks.push(c); }
    const raw = Buffer.concat(chunks);
    if (!verifySignature(SECRET, req.headers[SIGNATURE_HEADER], raw)) return send(401, { error: "bad signature" });
    const body = JSON.parse(raw.toString() || "{}");
    if (req.url === "/start") {
      if (!okJob(body)) return send(400, { error: ALLOWED && typeof body?.pageUrl === "string" && /^https?:\/\//.test(body.pageUrl) && !ALLOWED.has(new URL(body.pageUrl).origin) ? `bad job: ${new URL(body.pageUrl).origin} isn't an allowed site address (APP_ORIGIN)` : "bad job" });
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
      if (/^[a-z0-9.-]+\.run\.app$/i.test(host)) selfUrl = `https://${host}`;
      if (running.has(body.rid)) return send(202, { ok: true, already: true });
      if (running.size >= MAX) return send(503, { error: "busy: this recorder is full" });
      startRecording(body).catch(async (e) => {
        log("start failed", body.rid, String(e));
        const rec = running.get(body.rid);
        await toApp(body.uploadUrl, JSON.stringify({ action: "status", rid: body.rid, status: "failed", why: "the recorder couldn't open the room" }), "application/json").catch(() => {});
        if (rec) await rec.finish?.({}); else { running.delete(body.rid); keepAliveWhileRecording(); }
      });
      return send(202, { ok: true });
    }
    if (req.url === "/stop") { await stopRecording(String(body.rid || "")); return send(202, { ok: true }); }
    return send(404, { error: "not found" });
  } catch (e) {
    log("request failed", String(e));
    return send(500, { error: "failed" });
  }
}).listen(PORT, () => log(`room recorder on :${PORT}`));

// Cloud Run sends SIGTERM before it stops an instance: every recording is stopped and finalized first (it has ten seconds).
process.on("SIGTERM", async () => {
  log("SIGTERM: stopping", running.size);
  await Promise.all([...running.keys()].map((rid) => stopRecording(rid)));
  await new Promise((r) => setTimeout(r, 8000));
  await Promise.all([...running.values()].map((rec) => rec.finish?.({})));
  process.exit(0);
});
