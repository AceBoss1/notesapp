// NotesCube's resumable upload loop (lib/cube/tus.ts; Adams, 18 Dec 2026: "Why is this upload hanging at 73% for over 1hr"), against a
// fake Stream: pieces that stall, drops, the device going offline, a hidden offset header, a link that ran out, carrying on from an
// offset, cancelling. Run: npm run test:cube → "CUBE TUS OK".
import assert from "node:assert/strict";
import { runTus, tusBackoff, tusOffset, TusCancelledError, TusGoneError, TUS_CHUNK, type TusReply, type TusState, type TusTransport } from "../../lib/cube/tus";

type Step = "ok" | "drop" | "partial" | "hidden" | "gone" | "refuse" | "conflict";
// A fake Stream that keeps the offset it has, and a script of what happens to each PATCH (then "ok" for the rest).
function fake(size: number, script: Step[] = [], o: { offline?: boolean[]; headFails?: number } = {}) {
  let stored = 0, online = true, headFails = o.headFails ?? 0;
  const log = { patches: [] as number[], heads: 0, sleeps: [] as number[], waits: 0, states: [] as TusState[], progress: [] as number[] };
  const offline = [...(o.offline ?? [])];
  const t: TusTransport = {
    async patch(offset, body, onSent) {
      log.patches.push(offset);
      const step = script.shift() ?? "ok";
      if (offline.length && offline.shift()) { online = false; throw new Error("connection failed"); }
      if (offset !== stored && step !== "gone") return { status: 409, offset: null };
      if (step === "drop") { onSent(Math.floor(body.size / 2)); throw new Error("connection stalled"); }
      if (step === "partial") { stored = offset + 5 * 1024 * 1024; onSent(body.size); throw new Error("connection failed"); }
      if (step === "gone") return { status: 410, offset: null };
      if (step === "refuse") return { status: 400, offset: null };
      if (step === "conflict") return { status: 409, offset: null };
      onSent(body.size);
      stored = offset + body.size;
      return { status: 204, offset: step === "hidden" ? null : stored };
    },
    async head(): Promise<TusReply> {
      log.heads++;
      if (headFails > 0) { headFails--; throw new Error("connection failed"); }
      return { status: 200, offset: stored, length: size };
    },
    online: () => online,
    async waitOnline() { log.waits++; online = true; },
    async sleep(ms) { log.sleeps.push(ms); },
  };
  return { t, log, stored: () => stored };
}
const blob = (n: number) => ({ size: n }) as unknown as Blob;
const run = (size: number, t: TusTransport, log: { states: TusState[]; progress: number[] }, extra: Partial<Parameters<typeof runTus>[0]> = {}) =>
  runTus({ size, slice: (a, b) => blob(b - a), transport: t, onProgress: (f) => log.progress.push(f), onState: (s) => log.states.push(s), cancelled: () => false, ...extra });

// ── Pieces follow Stream's rules ──
{
  assert.equal(TUS_CHUNK % (256 * 1024), 0, "a multiple of 256 KiB");
  assert.ok(TUS_CHUNK >= 5_242_880 && TUS_CHUNK <= 209_715_200, "between Stream's 5 MB and 200 MB");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9].map(tusBackoff), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(tusOffset("1024", 2048), 1024);
  assert.equal(tusOffset(null, 2048), null, "a hidden header is not 0");
  assert.equal(tusOffset("", 2048), null);
  assert.equal(tusOffset("4096", 2048), null, "past the end");
  assert.equal(tusOffset("-1", 2048), null);
  assert.equal(tusOffset("12.5", 2048), null);
}

// tsx runs this file as CommonJS, which has no top-level await: the async cases run inside main().
async function main() {
// ── A clean upload: every piece once, progress to 1 ──
{
  const size = TUS_CHUNK * 3 + 1234;
  const f = fake(size);
  await run(size, f.t, f.log);
  assert.deepEqual(f.log.patches, [0, TUS_CHUNK, TUS_CHUNK * 2, TUS_CHUNK * 3]);
  assert.equal(f.stored(), size);
  assert.equal(f.log.progress.at(-1), 1);
  assert.deepEqual(f.log.states, ["uploading"]);
}

// ── The 73% case: a piece stops moving; it is sent again from where Stream got to, and the upload finishes ──
{
  const size = TUS_CHUNK * 4;
  const f = fake(size, ["ok", "ok", "drop", "drop"]);
  await run(size, f.t, f.log);
  assert.equal(f.stored(), size);
  assert.deepEqual(f.log.patches, [0, TUS_CHUNK, TUS_CHUNK * 2, TUS_CHUNK * 2, TUS_CHUNK * 2, TUS_CHUNK * 3]);
  assert.deepEqual(f.log.sleeps, [1000, 2000], "waits grow between tries");
  assert.equal(f.log.heads, 2, "asks Stream where it got to after each drop");
  assert.deepEqual(f.log.states, ["uploading", "reconnecting", "uploading"]);
}

// ── Stream kept part of a dropped piece: carry on from its offset ──
{
  const size = TUS_CHUNK * 2;
  const f = fake(size, ["partial"]);
  await run(size, f.t, f.log);
  assert.equal(f.stored(), size);
  assert.deepEqual(f.log.patches, [0, 5 * 1024 * 1024, 5 * 1024 * 1024 + TUS_CHUNK]);
}

// ── Offline: waits for the connection without counting it as a failure ──
{
  const size = TUS_CHUNK * 2;
  const f = fake(size, [], { offline: [false, true] });
  await run(size, f.t, f.log, { maxFailures: 0 });
  assert.equal(f.stored(), size);
  assert.equal(f.log.waits, 1);
  assert.deepEqual(f.log.sleeps, [], "no failure counted");
  assert.ok(f.log.states.includes("offline"));
}

// ── Stream's offset header hidden: the next piece follows on, and a drop never restarts from 0 ──
{
  const size = TUS_CHUNK * 3;
  const f = fake(size, ["hidden", "hidden"]);
  await run(size, f.t, f.log);
  assert.deepEqual(f.log.patches, [0, TUS_CHUNK, TUS_CHUNK * 2]);
}

// ── HEAD fails too: the same piece is tried again, and a 409 asks again ──
{
  const size = TUS_CHUNK * 2;
  const f = fake(size, ["ok", "drop", "conflict"], { headFails: 1 });
  await run(size, f.t, f.log);
  assert.equal(f.stored(), size);
}

// ── Carrying on after the page closed: starts at the offset given ──
{
  const size = TUS_CHUNK * 3;
  const f = fake(size);
  await f.t.patch(0, blob(TUS_CHUNK), () => {});
  f.log.patches.length = 0;
  await run(size, f.t, f.log, { start: TUS_CHUNK });
  assert.deepEqual(f.log.patches, [TUS_CHUNK, TUS_CHUNK * 2]);
  assert.equal(f.log.progress[0], 1 / 3);
}

// ── The link ran out (410): stops at once with plain words ──
{
  const size = TUS_CHUNK * 2;
  const f = fake(size, ["ok", "gone"]);
  await assert.rejects(run(size, f.t, f.log), (e: Error) => e instanceof TusGoneError && /ran out/.test(e.message));
}

// ── Stream refuses outright (400): no endless retries ──
{
  const size = TUS_CHUNK;
  const f = fake(size, ["refuse"]);
  await assert.rejects(run(size, f.t, f.log), /refused/);
  assert.equal(f.log.patches.length, 1);
}

// ── A connection that never comes back gives up after the limit, saying how to carry on ──
{
  const size = TUS_CHUNK;
  const f = fake(size, Array(20).fill("drop"));
  await assert.rejects(run(size, f.t, f.log, { maxFailures: 3 }), /same file again/);
  assert.equal(f.log.patches.length, 4);
}

// ── Cancel stops it ──
{
  const size = TUS_CHUNK * 3;
  const f = fake(size);
  let stop = false;
  const p = run(size, f.t, { states: [], progress: [] }, { cancelled: () => stop, onProgress: (x) => { if (x > 0.3) stop = true; } });
  await assert.rejects(p, (e: Error) => e instanceof TusCancelledError);
  assert.ok(f.log.patches.length < 3);
}

}

main().then(() => console.log("CUBE TUS OK"), (e) => { console.error(e); process.exit(1); });
