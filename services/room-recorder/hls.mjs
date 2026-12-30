// The delayed stream for a big crowd (lib/crowd.ts in the app; docs/ELECTION_COVERAGE.md). One ffmpeg reads the programme (WebM, as the page
// records it) and cuts it into 4-second pieces in every size at once; each piece, all its sizes together, goes up to the app, which puts
// them in the public bucket and writes the playlists. Pieces go one at a time and in order. If the app or the network is slow, pieces
// more than PIECES_BEHIND old are skipped, so viewers come back to now, not to a growing delay.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const PIECE_SECONDS = 4;
const FPS = 25;
const PIECES_BEHIND = 6;
export const MAX_BYTES = 4 * 1024 * 1024; // one request to the app (Vercel's limit is 4.5 MB)
// name, height, the picture's kbps, the sound's kbps
export const SIZES = [["high", 720, 1500, 96], ["mid", 480, 700, 64], ["low", 240, 220, 48], ["sound", 0, 0, 64]];

export function ffmpegArgs(dir) {
  const video = SIZES.filter((s) => s[1]);
  const graph = `[0:v]fps=${FPS},split=${video.length}${video.map((s) => `[i${s[0]}]`).join("")};` + video.map((s) => `[i${s[0]}]scale=-2:${s[1]}[v${s[0]}]`).join(";");
  const out = (name) => ["-f", "segment", "-segment_time", String(PIECE_SECONDS), "-segment_format", "mpegts", "-segment_list", path.join(dir, `${name}.csv`), "-segment_list_type", "csv", path.join(dir, `${name}-%d.ts`)];
  return ["-loglevel", "error", "-fflags", "+genpts", "-i", "pipe:0", "-filter_complex", graph, ...SIZES.flatMap(([name, h, v, a]) => [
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

export async function startHls({ upload, log }) {
  const dir = await mkdtemp(path.join(tmpdir(), "crowd-"));
  const ff = spawn("ffmpeg", ffmpegArgs(dir), { stdio: ["pipe", "ignore", "pipe"] });
  let alive = true, next = 0, busy = false, over = false;
  ff.stderr.on("data", (d) => log(String(d).slice(0, 300)));
  ff.stdin.on("error", () => { alive = false; });
  const exited = new Promise((res) => ff.on("close", (code) => { alive = false; log(`ended ${code}`); res(); }));
  // A piece is whole once every size has listed it.
  const sweep = async () => {
    if (busy) return;
    busy = true;
    try {
      const lists = await Promise.all(SIZES.map(([name]) => readFile(path.join(dir, `${name}.csv`), "utf8").then(rows, () => [])));
      const ready = Math.min(...lists.map((l) => l.length));
      while (next < ready) {
        const i = next++;
        const names = SIZES.map(([name]) => path.join(dir, `${name}-${i}.ts`));
        if (ready - i <= PIECES_BEHIND) {
          const files = [];
          for (let k = 0; k < SIZES.length; k++) files.push({ size: SIZES[k][0], bytes: await readFile(names[k]) });
          await upload(packPiece(i + 1, Math.max(0.1, lists[0][i]), files)).catch((e) => log(`piece ${i + 1} failed: ${e}`));
        } else log(`piece ${i + 1} skipped: too far behind`);
        await Promise.all(names.map((n) => rm(n, { force: true })));
      }
    } catch (e) { log(`sweep: ${e}`); } finally { busy = false; }
  };
  const timer = setInterval(sweep, 500);
  return {
    write: (bytes) => { if (alive && ff.stdin.writable) ff.stdin.write(bytes); },
    end: async () => {
      if (over) return;
      over = true;
      try { ff.stdin.end(); } catch { /* already gone */ }
      const kill = setTimeout(() => ff.kill("SIGKILL"), 20_000);
      await exited; clearTimeout(kill); clearInterval(timer);
      while (busy) await new Promise((r) => setTimeout(r, 100));
      await sweep();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
