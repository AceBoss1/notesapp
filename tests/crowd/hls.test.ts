// The recorder's delayed stream (services/room-recorder/hls.mjs) with the real ffmpeg: a made-up programme goes in as WebM, and what comes
// out is read back as the app reads it: whole pieces of 4 seconds in every size, numbered from 1, each starting on a full picture, and the
// playlists made from them play from start to end. Without ffmpeg on the machine it says so and stops, green.
// Run: npm run test:crowd-hls → "ALL OK".
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CROWD_SIZE, CROWD_SIZES, masterPlaylist, mediaPlaylist, readPiece, takePiece, type CrowdState, type PieceUpload } from "../../lib/crowd";

(async () => {
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) { console.log("no ffmpeg here: skipped"); return; }
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore plain JavaScript, from the recorder service
  const { startHls } = await import("../../services/room-recorder/hls.mjs");
  const webm = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=25", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "14",
    "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "2M", "-c:a", "libopus", "-f", "webm", "pipe:1"], { maxBuffer: 1 << 28 });
  // The same live saved in lengths while it goes on (save.mjs): here 8 seconds each.
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore plain JavaScript, from the recorder service
  const { startSaver } = await import("../../services/room-recorder/save.mjs");
  const saved = new Map<string, Buffer[]>(), whole: [string, number][] = [];
  const saver = startSaver({
    rid: "r1", seconds: 8, log: (x: string) => said.push(x),
    chunk: async (rid: string, seq: number, b: Buffer) => { const l = saved.get(rid) ?? []; assert.equal(seq, l.length + 1, "in order"); saved.set(rid, [...l, b]); },
    done: async (rid: string, secs: number) => { whole.push([rid, secs]); },
  });
  const got: PieceUpload[] = [], said: string[] = [];
  let fails = 1;
  const hls = await startHls({
    save: saver.piece,
    upload: async (b: Buffer) => { const p = readPiece(b); assert.ok(p, "the app can read what the recorder packs"); if (p.seq === 2 && fails-- > 0) { got.push(p); throw new Error("a slow network"); } got.push(p); },
    log: (x: string) => said.push(x),
  });
  for (let i = 0; i < webm.length; i += 65_536) hls.write(webm.subarray(i, i + 65_536));
  await hls.end();
  await saver.end();
  assert.deepEqual(whole.map(([rid]) => rid), ["r1_s1", "r1_s2"]);
  const savedDir = mkdtempSync(path.join(tmpdir(), "crowd-saved-"));
  for (const [rid, secs] of whole) {
    const f = path.join(savedDir, `${rid}.ts`); writeFileSync(f, Buffer.concat(saved.get(rid)!));
    const plays = execFileSync("ffmpeg", ["-loglevel", "error", "-i", f, "-map", "0:v", "-f", "null", "-progress", "pipe:1", "-"]).toString();
    assert.ok(Math.abs(Number(/frame=(\d+)\D*$/.exec(plays.slice(0, plays.lastIndexOf("fps=")))?.[1]) / 25 - secs) < 0.3, `${rid} plays from start to end`);
  }
  rmSync(savedDir, { recursive: true, force: true });
  assert.deepEqual(got.map((p) => p.seq), [1, 2, 3, 4], `every piece once and in order (${said.join(" | ")})`);
  assert.ok(got.slice(0, 3).every((p) => Math.abs(p.d - 4) < 0.1), "four seconds each");
  assert.ok(got.every((p) => p.files.map((f) => f.size).join() === CROWD_SIZES.join()));
  const kb = (s: string) => got[1].files.find((f) => f.size === s)!.bytes.byteLength / 1024;
  assert.ok(kb("high") > kb("mid") && kb("mid") > kb("low") && kb("low") > kb("sound"));
  for (const s of CROWD_SIZES) assert.ok((kb(s) * 8) / 4 < CROWD_SIZE[s].bandwidth / 1000 * 1.15, `${s} keeps to what the playlist promises (${Math.round((kb(s) * 8) / 4)} kbps)`);

  const dir = mkdtempSync(path.join(tmpdir(), "crowd-test-"));
  let st: CrowdState | null = null;
  for (const p of got) {
    const t = takePiece(st, { rid: "r1", seq: p.seq, d: p.d, sizes: p.files.map((f) => f.size) });
    assert.ok(t); st = t.state;
    for (const f of p.files) { mkdirSync(path.join(dir, f.size), { recursive: true }); writeFileSync(path.join(dir, f.size, `${t.piece.n}.ts`), f.bytes); }
  }
  for (const s of CROWD_SIZES) writeFileSync(path.join(dir, `${s}.m3u8`), mediaPlaylist(st!, s, true));
  writeFileSync(path.join(dir, "master.m3u8"), masterPlaylist([...CROWD_SIZES]));
  for (const s of CROWD_SIZES) {
    const out = JSON.parse(execFileSync("ffprobe", ["-loglevel", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", path.join(dir, `${s}.m3u8`)]).toString());
    assert.ok(Math.abs(Number(out.format.duration) - 14) < 0.5, `${s} plays for its whole length (${out.format.duration})`);
    const v = out.streams.find((x: { codec_type: string }) => x.codec_type === "video");
    assert.equal(!!v, s !== "sound");
    if (v) assert.equal(v.height, CROWD_SIZE[s].height);
    const read = spawnSync("ffmpeg", ["-v", "error", "-i", path.join(dir, `${s}.m3u8`), "-f", "null", "-"]);
    assert.equal(read.stderr.toString().trim(), "", `${s} has no broken joins`);
  }
  const frame = execFileSync("ffprobe", ["-loglevel", "error", "-select_streams", "v", "-read_intervals", "%+#1", "-show_entries", "frame=pict_type", "-of", "csv=p=0", path.join(dir, "mid", "3.ts")]).toString();
  assert.match(frame, /^I/, "someone joining half way starts on a full picture");
  rmSync(dir, { recursive: true, force: true });
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
