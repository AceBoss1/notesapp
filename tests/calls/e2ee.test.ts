// End-to-end encryption on the relay (lib/e2ee-frame.ts, lib/e2ee-keys.ts): the frame format (what stays in clear, the IV, the key id),
// encrypting and decrypting frames, tampering, keeping only VP8 on the relay, the key exchange between devices, and the safety code from
// the public keys. Run: npm run test:calls → "ALL OK".
import assert from "node:assert/strict";
import {
  IV_BYTES, KEEP_OLD_KEY_MS, MAX_COUNTER, TAG_BYTES, TRAILER_BYTES, VP8_DELTA_CLEAR, VP8_KEY_CLEAR,
  clearBytes, decryptFrame, encryptFrame, fromB64, importFrameKey, keepOnlyVp8, makeIv, newSalt, packFrame, parseFrame, toB64,
} from "../../lib/e2ee-frame";
import {
  isPublicKey, isWrapIv, isWrapped, newIdentity, newMediaKey, pairMediaKey, pairWrapKey, relaySafetyCode, shareAad, unwrapMediaKey, wrapMediaKey,
} from "../../lib/e2ee-keys";

const frame = (n: number, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 0xff);

(async () => {
  // ── what stays in clear ──
  assert.equal(VP8_KEY_CLEAR, 10); assert.equal(VP8_DELTA_CLEAR, 1);
  assert.equal(clearBytes("audio", false, 120), 0, "Opus is encrypted whole");
  assert.equal(clearBytes("audio", true, 120), 0);
  assert.equal(clearBytes("video", true, 900), 10, "VP8 key frame: 10 bytes");
  assert.equal(clearBytes("video", false, 900), 1, "VP8 delta frame: 1 byte");
  assert.equal(clearBytes("video", true, 4), 4, "never more than the frame");
  assert.equal(clearBytes("video", false, 0), 0);

  // ── the IV: salt then a big-endian counter ──
  const salt = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...makeIv(salt, 0x01020304)], [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4]);
  assert.equal(makeIv(salt, MAX_COUNTER).length, IV_BYTES);
  assert.throws(() => makeIv(salt, MAX_COUNTER + 1));
  assert.throws(() => makeIv(salt, -1));
  assert.throws(() => makeIv(salt.subarray(0, 4), 0), /8 bytes/);
  assert.notDeepEqual([...newSalt()], [...newSalt()], "each sender picks its own salt");

  // ── the layout: header, sealed, IV, header length, key id ──
  const packed = packFrame(Uint8Array.from([9, 9]), new Uint8Array(20).fill(7), makeIv(salt, 5), 42);
  assert.equal(packed.length, 2 + 20 + TRAILER_BYTES);
  assert.equal(packed[packed.length - 1], 42); assert.equal(packed[packed.length - 2], 2);
  const parsed = parseFrame(packed)!;
  assert.deepEqual([...parsed.header], [9, 9]); assert.equal(parsed.sealed.length, 20); assert.equal(parsed.keyId, 42);
  assert.deepEqual([...parsed.iv], [...makeIv(salt, 5)]);
  assert.equal(parseFrame(new Uint8Array(TRAILER_BYTES + TAG_BYTES - 1)), null, "too short to be encrypted");
  const lying = packFrame(new Uint8Array(0), new Uint8Array(TAG_BYTES), makeIv(salt, 1), 0); lying[lying.length - 2] = 200;
  assert.equal(parseFrame(lying), null, "a header longer than the frame");
  assert.throws(() => packFrame(new Uint8Array(0), new Uint8Array(16), makeIv(salt, 1), 256), /byte/);

  // ── encrypting and decrypting ──
  const raw = newMediaKey(), raw2 = newMediaKey();
  assert.equal(raw.length, 32);
  const k1 = await importFrameKey(raw), k2 = await importFrameKey(raw2);
  const keys = new Map<number, CryptoKey>([[1, k1]]);
  const keyFor = (id: number) => keys.get(id);
  const key = frame(600, 3);
  const encKey = await encryptFrame(k1, key, { kind: "video", isKeyFrame: true, keyId: 1, iv: makeIv(salt, 1) });
  assert.equal(encKey.length, key.length + TAG_BYTES + TRAILER_BYTES);
  assert.deepEqual([...encKey.subarray(0, 10)], [...key.subarray(0, 10)], "a key frame's first 10 bytes stay readable");
  assert.notDeepEqual([...encKey.subarray(10, 40)], [...key.subarray(10, 40)], "the rest is ciphertext");
  assert.deepEqual([...(await decryptFrame(keyFor, encKey))!], [...key]);
  const delta = frame(300, 5);
  const encDelta = await encryptFrame(k1, delta, { kind: "video", isKeyFrame: false, keyId: 1, iv: makeIv(salt, 2) });
  assert.equal(encDelta[0], delta[0]); assert.equal(encDelta[encDelta.length - 2], 1);
  assert.deepEqual([...(await decryptFrame(keyFor, encDelta))!], [...delta]);
  const audio = frame(80, 9);
  const encAudio = await encryptFrame(k1, audio, { kind: "audio", isKeyFrame: false, keyId: 1, iv: makeIv(salt, 3) });
  assert.equal(encAudio[encAudio.length - 2], 0, "nothing of an audio frame in clear");
  assert.notEqual(Buffer.from(encAudio).indexOf(Buffer.from(audio.subarray(0, 8))), 0);
  assert.deepEqual([...(await decryptFrame(keyFor, encAudio))!], [...audio]);
  const empty = await encryptFrame(k1, new Uint8Array(0), { kind: "video", isKeyFrame: false, keyId: 1, iv: makeIv(salt, 4) });
  assert.equal((await decryptFrame(keyFor, empty))!.length, 0, "an empty frame survives");

  // Tampering, a wrong key, an unknown key id, or a frame that was never encrypted: dropped (null), never played.
  const flip = (b: Uint8Array, i: number) => { const c = new Uint8Array(b); c[i] ^= 1; return c; };
  assert.equal(await decryptFrame(keyFor, flip(encKey, 3)), null, "the clear header is authenticated");
  assert.equal(await decryptFrame(keyFor, flip(encKey, 50)), null, "the ciphertext is authenticated");
  assert.equal(await decryptFrame(keyFor, flip(encKey, encKey.length - 5)), null, "the IV is authenticated");
  const otherHdr = new Uint8Array(encKey); otherHdr[otherHdr.length - 2] = 9;
  assert.equal(await decryptFrame(keyFor, otherHdr), null, "the header length is authenticated");
  const moved = new Uint8Array(encKey); moved[moved.length - 1] = 2; keys.set(2, k1);
  assert.equal(await decryptFrame(keyFor, moved), null, "the key id is authenticated");
  keys.delete(2);
  assert.equal(await decryptFrame((id) => (id === 1 ? k2 : undefined), encKey), null, "someone else's key");
  assert.equal(await decryptFrame(keyFor, await encryptFrame(k2, audio, { kind: "audio", isKeyFrame: false, keyId: 7, iv: makeIv(salt, 1) })), null, "unknown key id");
  assert.equal(await decryptFrame(keyFor, audio), null, "a frame sent in clear isn't played");
  // During a rekey both keys decrypt: frames carry their key id.
  keys.set(2, k2);
  assert.deepEqual([...(await decryptFrame(keyFor, await encryptFrame(k2, audio, { kind: "audio", isKeyFrame: false, keyId: 2, iv: makeIv(salt, 1) })))!], [...audio]);
  assert.deepEqual([...(await decryptFrame(keyFor, encAudio))!], [...audio], "the old key still opens late frames");
  assert.ok(KEEP_OLD_KEY_MS >= 2000 && KEEP_OLD_KEY_MS <= 30_000);

  // ── only VP8 on the relay ──
  const offer = [
    "v=0", "o=- 1 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0 1",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111 63", "a=mid:0", "a=rtpmap:111 opus/48000/2", "a=fmtp:111 minptime=10;useinbandfec=1", "a=rtpmap:63 red/48000/2",
    "m=video 9 UDP/TLS/RTP/SAVPF 96 97 98 99 45 46 100", "a=mid:1", "a=rtcp-fb:* transport-cc",
    "a=rtpmap:96 VP8/90000", "a=rtcp-fb:96 nack", "a=rtpmap:97 rtx/90000", "a=fmtp:97 apt=96",
    "a=rtpmap:98 H264/90000", "a=rtcp-fb:98 nack pli", "a=fmtp:98 profile-level-id=42e01f", "a=rtpmap:99 rtx/90000", "a=fmtp:99 apt=98",
    "a=rtpmap:45 AV1/90000", "a=rtpmap:46 rtx/90000", "a=fmtp:46 apt=45", "a=rtpmap:100 red/90000", "",
  ].join("\r\n");
  const vp8 = keepOnlyVp8(offer);
  assert.match(vp8, /\r\nm=video 9 UDP\/TLS\/RTP\/SAVPF 96 97\r\n/);
  assert.ok(vp8.includes("a=rtpmap:96 VP8/90000") && vp8.includes("a=fmtp:97 apt=96") && vp8.includes("a=rtcp-fb:96 nack") && vp8.includes("a=rtcp-fb:* transport-cc"));
  for (const gone of ["H264", "AV1", "a=fmtp:99", "a=rtpmap:100", "a=rtcp-fb:98", "profile-level-id"]) assert.ok(!vp8.includes(gone), `${gone} removed`);
  assert.ok(vp8.includes("m=audio 9 UDP/TLS/RTP/SAVPF 111 63") && vp8.includes("a=rtpmap:63 red/48000/2"), "audio untouched");
  assert.ok(vp8.endsWith("\r\n"), "line endings kept");
  const noVp8 = offer.replace("a=rtpmap:96 VP8/90000", "a=rtpmap:96 VP9/90000");
  assert.equal(keepOnlyVp8(noVp8), noVp8, "without VP8 the description is left alone");

  // ── base64 ──
  assert.deepEqual([...fromB64(toB64(Uint8Array.from([0, 255, 128, 7])))], [0, 255, 128, 7]);

  // ── keys between devices ──
  const alice = await newIdentity(), bob = await newIdentity(), mallory = await newIdentity();
  assert.ok(isPublicKey(alice.pub) && isPublicKey(bob.pub));
  assert.equal(fromB64(alice.pub).length, 65);
  for (const bad of ["", "abc", toB64(new Uint8Array(65)), toB64(new Uint8Array(33).fill(2)), alice.pub + "!", 42, null]) assert.equal(isPublicKey(bad), false, `not a key: ${String(bad).slice(0, 10)}`);
  await assert.rejects(globalThis.crypto.subtle.exportKey("pkcs8", alice.privateKey), "the private half can't leave the device");

  // One-to-one: both derive the same media key; another call or another person gives another key.
  const ab = await pairMediaKey(alice.privateKey, bob.pub, "call1"), ba = await pairMediaKey(bob.privateKey, alice.pub, "call1");
  assert.deepEqual([...ab], [...ba]); assert.equal(ab.length, 32);
  assert.notDeepEqual([...(await pairMediaKey(alice.privateKey, bob.pub, "call2"))], [...ab], "bound to the call");
  assert.notDeepEqual([...(await pairMediaKey(alice.privateKey, mallory.pub, "call1"))], [...ab]);
  await assert.rejects(pairMediaKey(alice.privateKey, "not a key", "call1"));

  // A group: the leader wraps the media key for each person; only that person unwraps it, for this call and this key id.
  const media = newMediaKey();
  const aad = shareAad("g1", 3, "alice", "bob");
  const share = await wrapMediaKey(await pairWrapKey(alice.privateKey, bob.pub, "g1"), media, aad);
  assert.ok(isWrapped(share.wrapped) && isWrapIv(share.iv), "shapes the server accepts");
  assert.equal(isWrapped("x"), false); assert.equal(isWrapIv("short"), false);
  const opened = await unwrapMediaKey(await pairWrapKey(bob.privateKey, alice.pub, "g1"), share.wrapped, share.iv, aad);
  assert.deepEqual([...opened], [...media]);
  await assert.rejects(unwrapMediaKey(await pairWrapKey(mallory.privateKey, alice.pub, "g1"), share.wrapped, share.iv, aad), "someone else can't");
  await assert.rejects(unwrapMediaKey(await pairWrapKey(bob.privateKey, alice.pub, "g1"), share.wrapped, share.iv, shareAad("g1", 4, "alice", "bob")), "another key id");
  await assert.rejects(unwrapMediaKey(await pairWrapKey(bob.privateKey, alice.pub, "g2"), share.wrapped, share.iv, shareAad("g2", 3, "alice", "bob")), "another call");
  await assert.rejects(unwrapMediaKey(await pairWrapKey(bob.privateKey, mallory.pub, "g1"), share.wrapped, share.iv, aad), "a swapped public key");

  // The safety code: the same on both phones; different when a public key was swapped by someone in the middle.
  const onA = await relaySafetyCode(alice.pub, bob.pub), onB = await relaySafetyCode(bob.pub, alice.pub);
  assert.equal(onA, onB);
  assert.match(onA, /^\d{3} \d{3} \d{3} \d{3}$/);
  assert.notEqual(await relaySafetyCode(alice.pub, mallory.pub), onA);
  assert.notEqual(await relaySafetyCode(alice.pub, mallory.pub), await relaySafetyCode(bob.pub, mallory.pub));
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
