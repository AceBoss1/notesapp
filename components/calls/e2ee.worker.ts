// The call's frame encryption worker (lib/e2ee-frame.ts): every audio and video frame a phone sends on the relay is encrypted here, and
// every frame it receives is decrypted here, off the page's main thread. Started by components/calls/e2ee-client.ts.
// Frames arrive two ways: RTCRtpScriptTransform (Safari, Firefox, newer Chrome) fires rtctransform here; older Chromium hands over the
// streams from createEncodedStreams() in a message. Either way the same pipe runs.
// A sender with no key yet drops its frames: nothing is ever sent in clear. A receiver drops frames it can't open.
import { KEEP_OLD_KEY_MS, MAX_COUNTER, decryptFrame, encryptFrame, importFrameKey, makeIv, newSalt, type MediaKind } from "@/lib/e2ee-frame";

type Options = { op: "encrypt" | "decrypt"; kind: MediaKind };
type EncodedFrame = { data: ArrayBuffer; type?: "key" | "delta" | "empty" };
type Transformer = { readable: ReadableStream<EncodedFrame>; writable: WritableStream<EncodedFrame>; options?: Options; sendKeyFrameRequest?: () => Promise<void>; generateKeyFrame?: () => Promise<unknown> };
type Msg = { type: "key"; keyId: number; raw: ArrayBuffer; send: boolean } | { type: "stream"; readable: ReadableStream<EncodedFrame>; writable: WritableStream<EncodedFrame>; options: Options };
const scope = self as unknown as { onmessage: ((e: MessageEvent<Msg>) => void) | null; onrtctransform: ((e: { transformer: Transformer }) => void) | null };

// keyId → key; a replaced key is kept a little while (until), for frames sealed just before the change.
const keys = new Map<number, { key: CryptoKey; until: number }>();
let sendId: number | null = null;
const encoders = new Set<Transformer>(); // senders that can be asked for a key frame when the key changes
const keyFor = (id: number) => { const k = keys.get(id); return k && k.until > Date.now() ? k.key : undefined; };

// Keys are taken in the order they came, one at a time.
let chain: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === "stream") { pipe(m.readable, m.writable, m.options); return; }
  if (m.type !== "key") return;
  chain = chain.then(async () => {
    keys.set(m.keyId, { key: await importFrameKey(new Uint8Array(m.raw)), until: Infinity });
    if (m.send && sendId !== m.keyId) {
      const old = sendId === null ? undefined : keys.get(sendId);
      if (old) old.until = Date.now() + KEEP_OLD_KEY_MS;
      sendId = m.keyId;
      encoders.forEach((t) => { void t.generateKeyFrame?.().catch(() => {}); }); // receivers who missed frames get a fresh picture
    }
    for (const [id, k] of keys) if (k.until <= Date.now()) keys.delete(id);
  }).catch(() => {});
};
scope.onrtctransform = (e) => { const t = e.transformer; pipe(t.readable, t.writable, t.options ?? { op: "decrypt", kind: "audio" }, t); };

function pipe(readable: ReadableStream<EncodedFrame>, writable: WritableStream<EncodedFrame>, o: Options, t?: Transformer) {
  let salt = newSalt(), counter = 0, saltFor: number | null = null, asked = 0;
  if (t && o.op === "encrypt" && o.kind === "video") encoders.add(t);
  const transform = new TransformStream<EncodedFrame, EncodedFrame>({
    async transform(frame, out) {
      const data = new Uint8Array(frame.data);
      if (o.op === "encrypt") {
        const id = sendId, key = id === null ? undefined : keys.get(id)?.key;
        if (id === null || !key) return; // no key yet: drop
        if (saltFor !== id || counter > MAX_COUNTER) { salt = newSalt(); counter = 0; saltFor = id; }
        frame.data = (await encryptFrame(key, data, { kind: o.kind, isKeyFrame: frame.type === "key", keyId: id, iv: makeIv(salt, counter++) })).buffer;
        out.enqueue(frame);
        return;
      }
      const plain = await decryptFrame(keyFor, data);
      if (!plain) {
        // Lost frames leave the picture broken until the next key frame: ask the sender for one (at most once a second).
        if (o.kind === "video" && t?.sendKeyFrameRequest && Date.now() - asked > 1000) { asked = Date.now(); void t.sendKeyFrameRequest().catch(() => {}); }
        return;
      }
      frame.data = plain.buffer;
      out.enqueue(frame);
    },
  });
  readable.pipeThrough(transform).pipeTo(writable).catch(() => {}).finally(() => { if (t) encoders.delete(t); });
}
