// The call's frame encryption worker (components/calls/e2ee.worker.ts), run in Node with a stand-in for the worker's `self`: a sender
// with no key sends nothing, frames go out encrypted and come back as they were, a new key takes over while the old one still opens late
// frames, a receiver drops what it can't open, and both ways frames reach it (RTCRtpScriptTransform and createEncodedStreams).
// Run: npm run test:calls → "ALL OK".
import assert from "node:assert/strict";
import { TRAILER_BYTES, TAG_BYTES } from "../../lib/e2ee-frame";
import { newMediaKey } from "../../lib/e2ee-keys";

type Frame = { data: ArrayBuffer; type?: "key" | "delta" };
type Scope = { onmessage: ((e: { data: unknown }) => void) | null; onrtctransform: ((e: { transformer: unknown }) => void) | null };
// Two phones, each with its own worker: A sends, B receives.
const A: Scope = { onmessage: null, onrtctransform: null }, B: Scope = { onmessage: null, onrtctransform: null };
async function load(scope: Scope, tag: string) {
  (globalThis as unknown as { self: Scope }).self = scope;
  await import(`../../components/calls/e2ee.worker.ts?${tag}`);
}

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
// One transform: frames go in through `push`, what comes out is collected in `out`.
function lane(scope: Scope, op: "encrypt" | "decrypt", kind: "audio" | "video", via: "script" | "streams") {
  const input = new TransformStream<Frame, Frame>();
  const out: Frame[] = [];
  const writable = new WritableStream<Frame>({ write(f) { out.push(f); } });
  const asked: string[] = [];
  if (via === "script") scope.onrtctransform!({ transformer: { readable: input.readable, writable, options: { op, kind }, sendKeyFrameRequest: async () => { asked.push("pli"); }, generateKeyFrame: async () => { asked.push("key"); } } });
  else scope.onmessage!({ data: { type: "stream", readable: input.readable, writable, options: { op, kind } } });
  const w = input.writable.getWriter();
  return { out, asked, push: (data: Uint8Array, type?: "key" | "delta") => w.write({ data: new Uint8Array(data).buffer, ...(type ? { type } : {}) }) };
}
const setKey = (scope: Scope, keyId: number, raw: Uint8Array, send = true) => scope.onmessage!({ data: { type: "key", keyId, raw: new Uint8Array(raw).buffer, send } });
const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 0xff);
const same = (f: Frame, b: Uint8Array, why?: string) => assert.deepEqual([...new Uint8Array(f.data)], [...b], why);

(async () => {
  await load(A, "a"); await load(B, "b");
  assert.ok(A.onmessage && A.onrtctransform && B.onmessage && A.onmessage !== B.onmessage, "each phone's worker listens both ways");

  const up = lane(A, "encrypt", "video", "script"), down = lane(B, "decrypt", "video", "script");
  const upA = lane(A, "encrypt", "audio", "streams"), downA = lane(B, "decrypt", "audio", "streams");
  // No key yet: nothing leaves, nothing in clear.
  await up.push(bytes(500, 1), "key"); await upA.push(bytes(60, 2));
  await tick();
  assert.equal(up.out.length, 0, "no key: the frame is dropped, never sent in clear");
  assert.equal(upA.out.length, 0);

  const k0 = newMediaKey();
  setKey(A, 0, k0); setKey(B, 0, k0);
  await tick();
  assert.ok(up.asked.includes("key"), "a fresh key frame is asked for when the key is set");
  const kf = bytes(500, 3), df = bytes(200, 4), af = bytes(60, 5);
  await up.push(kf, "key"); await up.push(df, "delta"); await upA.push(af);
  await tick();
  assert.equal(up.out.length, 2); assert.equal(upA.out.length, 1);
  assert.equal(up.out[0].data.byteLength, kf.length + TAG_BYTES + TRAILER_BYTES);
  assert.deepEqual([...new Uint8Array(up.out[0].data).subarray(0, 10)], [...kf.subarray(0, 10)], "VP8 key frame header in clear");
  assert.notDeepEqual([...new Uint8Array(up.out[0].data).subarray(10, 30)], [...kf.subarray(10, 30)]);
  assert.equal(up.out[0].type, "key", "the frame keeps its type");
  // Through the "relay" to a receiver with the same key: the same frames come out.
  for (const f of up.out) await down.push(new Uint8Array(f.data), f.type);
  await downA.push(new Uint8Array(upA.out[0].data));
  await tick();
  same(down.out[0], kf); same(down.out[1], df); same(downA.out[0], af);
  // Two frames never share an IV.
  const ivOf = (f: Frame) => Buffer.from(new Uint8Array(f.data).subarray(f.data.byteLength - TRAILER_BYTES, f.data.byteLength - 2)).toString("hex");
  assert.notEqual(ivOf(up.out[0]), ivOf(up.out[1]));

  // A frame sent in clear, or tampered with, is dropped (and a video receiver asks for a new key frame).
  await down.push(bytes(300, 6), "delta");
  const bad = new Uint8Array(up.out[1].data.slice(0)); bad[40] ^= 1;
  await down.push(bad, "delta");
  await tick();
  assert.equal(down.out.length, 2, "nothing more came out");
  assert.ok(down.asked.includes("pli"));

  // A rekey: frames go out under key 1; frames sealed under key 0 just before still open for a while.
  const lateUnder0 = new Uint8Array(up.out[1].data);
  const k1 = newMediaKey();
  setKey(A, 1, k1);
  await tick();
  await up.push(df, "delta");
  await tick();
  const k1Frame = up.out[2];
  assert.equal(new Uint8Array(k1Frame.data)[k1Frame.data.byteLength - 1], 1, "sealed under key 1");
  await down.push(new Uint8Array(k1Frame.data), "delta");
  await tick();
  assert.equal(down.out.length, 2, "the receiver doesn't have key 1 yet: dropped");
  setKey(B, 1, k1);
  await tick();
  await down.push(new Uint8Array(k1Frame.data), "delta");
  await down.push(lateUnder0, "delta");
  await tick();
  same(down.out[2], df);
  same(down.out[3], df, "a frame sealed under the old key just before the change still opens");
  // A sender that hasn't got key 1 yet doesn't stop the receiver hearing it: B keeps key 0 for a while.
  const upB = lane(B, "encrypt", "audio", "script"), downAtA = lane(A, "decrypt", "audio", "script");
  await upB.push(af);
  await tick();
  assert.equal(new Uint8Array(upB.out[0].data)[upB.out[0].data.byteLength - 1], 1, "B now sends under key 1 too");
  await downAtA.push(new Uint8Array(upB.out[0].data));
  await tick();
  same(downAtA.out[0], af);
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
