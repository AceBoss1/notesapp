// The delayed stream for a big crowd (lib/crowd.ts in the app; docs/ELECTION_COVERAGE.md). One ffmpeg reads the programme (WebM, as the page
// records it) and cuts it into 4-second pieces in every size at once; each piece, all its sizes together, goes up to the app, which puts
// them in the public bucket and writes the playlists. Pieces go one at a time and in order. If the app or the network is slow, pieces
// more than PIECES_BEHIND old are skipped, so viewers come back to now, not to a growing delay.
// The 720p size is made by its own ffmpeg, so that when this machine can't keep up (BEHIND_SECONDS late and not just waiting for the page), 720p
// stops for the rest of this recording and everything else carries on. The app then shows people on 720p the 480p pieces (lib/crowd.ts), and
// nobody's picture stops.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const PIECE_SECONDS = 4;
const FPS = 25;
const PIECES_BEHIND = 6;
const BEHIND_SECONDS = 10;
export const MAX_BYTES = 4 * 1024 * 1024; // one request to the app (Vercel's limit is 4.5 MB)
// name, height, the picture's kbps, the sound's kbps
export const SIZES = [["high", 720, 1500, 96], ["mid", 480, 700, 64], ["low", 240, 220, 48], ["sound", 0, 0, 64]];

export function ffmpegArgs(dir, sizes = SIZES) {
  const video = sizes.filter((s) => s[1]);
  const graph = `[0:v]fps=${FPS},split=${video.length}${video.map((s) => `[i${s[0]}]`).join("")};` + video.map((s) => `[i${s[0]}]scale=-2:${s[1]}[v${s[0]}]`).join(";");
  const out = (name) => ["-f", "segment", "-segment_time", String(PIECE_SECONDS), "-segment_format", "mpegts", "-segment_list", path.join(dir, `${name}.csv`), "-segment_list_type", "csv", path.join(dir, `${name}-%d.ts`)];
  return ["-loglevel", "error", "-fflags", "+genpts", "-i", "pipe:0", "-filter_complex", graph, ...sizes.flatMap(([name, h, v, a]) => [
    ...(h ? ["-map", `[v${name}]`] : []), "-map", "0:a",
    ...(h ? ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-profile:v", "high", "-level", "3.1", "-pix_fmt", "yuv420p", "-b:v", `${v}k`, "-maxrate", `${v}k`, "-bufsize", `${v * 2}k`,
      "-g", String(FPS * PIECE_SECONDS), "-keyint_min", String(FPS * PIECE_SECONDS), "-sc_threshold", "0", "-force_key_frames", `expr:gte(t,n_forced*${PIECE_SECONDS})`] : ["-vn"]),
    "-c:a", "aac", "-b:a", `${a}k`, "-ar", "44100", "-ac", h ? "2" : "1", ...out(name),
  ])];
}

// One piece as the app reads it (lib/crowd.ts readPiece). When a busy picture makes it too big for one request, the biggest size is left out.
export function packPiece(seq, d, files) {
  let list = files;
  while (list.length > 1 && list.reduce((a, f) => a + f.bytes.length, 0) > MAX_BYTES - 2048) list = list.slice(1);
  const head = Buffer.from(JSON.stringify({ seq, d, sizes: list.map((f) => [f.size, f.bytes.length]) }));
  const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
  return Buffer.concat([len, head, ...list.map((f) => f.bytes)]);
}

const rows = (csv) => csv.split("\n").filter(Boolean).map((l) => l.split(",")).map(([, from, to]) => Number(to) - Number(from));

// How late the pieces are: the time since the first bytes, less the programme already cut, less the least it has ever been (every stream has
// some: a piece is 4 seconds long, and the encoder holds a little).
export function lateness() {
  let least = Infinity;
  return (wallSeconds, madeSeconds) => { const late = wallSeconds - madeSeconds; least = Math.min(least, late); return late - least; };
}

// dropWhenBehind: stop making 720p when this machine falls behind (Admin → Picture size).
// save(size, bytes, seconds): each piece again, in its biggest size, for the copies saved while the live goes on (save.mjs).
export async function startHls({ upload, save, log, dropWhenBehind = true }) {
  const dir = await mkdtemp(path.join(tmpdir(), "crowd-"));
  const start = (sizes, name) => {
    const ff = spawn("ffmpeg", ffmpegArgs(dir, sizes), { stdio: ["pipe", "ignore", "pipe"] });
    const p = { ff, alive: true };
    ff.stderr.on("data", (d) => log(String(d).slice(0, 300)));
    ff.stdin.on("error", () => { p.alive = false; });
    p.exited = new Promise((res) => ff.on("close", (code) => { p.alive = false; log(`${name} ended ${code}`); res(); }));
    return p;
  };
  const main = start(SIZES.filter((s) => s[0] !== "high"), "main");
  let high = start(SIZES.filter((s) => s[0] === "high"), "720p");
  let next = 0, busy = false, over = false, first = 0, lastWrite = 0, ready = 0;
  const late = lateness();
  const dropHigh = (why) => { if (!high) return; log(`720p stopped for this recording: ${why}`); high.ff.kill("SIGKILL"); high = null; };
  // A piece is whole once every size has listed it (SIZES has 720p first).
  const sweep = async () => {
    if (busy) return;
    busy = true;
    try {
      if (high && !high.alive && !over) dropHigh("its encoder ended");
      const now = Date.now();
      if (high && dropWhenBehind && ready && now - lastWrite < 3_000 && late((now - first) / 1000, ready * PIECE_SECONDS) > BEHIND_SECONDS) dropHigh("this machine is falling behind");
      const lists = await Promise.all(SIZES.map(([name]) => readFile(path.join(dir, `${name}.csv`), "utf8").then(rows, () => [])));
      ready = Math.min(...lists.slice(1).map((l) => l.length));
      const big = lists[0].length;
      if (high && dropWhenBehind && ready - big >= 2) dropHigh("its encoder is falling behind");
      while (next < ready) {
        if (high && !over && big <= next && ready - next < 2) break; // 720p has a few seconds to catch up; the others never wait longer for it
        const i = next++;
        const sizes = SIZES.slice(big > i && high ? 0 : 1);
        const names = sizes.map(([name]) => path.join(dir, `${name}-${i}.ts`));
        if (ready - i <= PIECES_BEHIND) {
          const files = [];
          for (let k = 0; k < sizes.length; k++) files.push({ size: sizes[k][0], bytes: await readFile(names[k]) });
          save?.(files[0].size, files[0].bytes, Math.max(0.1, lists[1][i]));
          await upload(packPiece(i + 1, Math.max(0.1, lists[1][i]), files)).catch((e) => log(`piece ${i + 1} failed: ${e}`));
        } else log(`piece ${i + 1} skipped: too far behind`);
        await Promise.all(SIZES.map(([name]) => rm(path.join(dir, `${name}-${i}.ts`), { force: true })));
      }
    } catch (e) { log(`sweep: ${e}`); } finally { busy = false; }
  };
  const timer = setInterval(sweep, 500);
  return {
    write: (bytes) => { lastWrite = Date.now(); first ||= lastWrite; for (const p of [main, high]) if (p?.alive && p.ff.stdin.writable) p.ff.stdin.write(bytes); },
    end: async () => {
      if (over) return;
      over = true;
      const both = [main, high].filter(Boolean);
      for (const p of both) { try { p.ff.stdin.end(); } catch { /* already gone */ } }
      const kill = setTimeout(() => both.forEach((p) => p.ff.kill("SIGKILL")), 20_000);
      await Promise.all(both.map((p) => p.exited)); clearTimeout(kill); clearInterval(timer);
      while (busy) await new Promise((r) => setTimeout(r, 100));
      await sweep();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
