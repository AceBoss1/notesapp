// Media Studio Pro: going live on Facebook, YouTube or another stream address (lib/stream-destinations.ts, docs/MEDIA_STUDIO_PRO.md).
// Run: npm run test:stream-destinations → "STREAM DESTINATIONS OK".
import assert from "node:assert/strict";
import { STREAMS_MAX, cleanChosenStreams, cleanStreamKey, cleanStreamUrl, maskKey, streamTarget, streamsText } from "../../lib/stream-destinations";

// Keys: the marks real keys use pass (Facebook's carry ?s_bl=…&…); spaces, | [ ] \ and short strings don't.
assert.equal(cleanStreamKey("  abcd-efgh-ijkl-mnop  "), "abcd-efgh-ijkl-mnop");
assert.equal(cleanStreamKey("FB-123456789?s_bl=1&s_ps=1&a=Abc"), "FB-123456789?s_bl=1&s_ps=1&a=Abc");
assert.equal(cleanStreamKey("short"), null);
assert.equal(cleanStreamKey("abcd efgh ijkl"), null);
assert.equal(cleanStreamKey("abcd|efgh|ijkl"), null);
assert.equal(cleanStreamKey(undefined), null);

// Stream addresses: rtmp(s) on a public host only; never inside a network.
assert.equal(cleanStreamUrl("rtmps://live.example.com/app/"), "rtmps://live.example.com/app");
assert.equal(cleanStreamUrl("rtmp://ingest.example.org:1935/live"), "rtmp://ingest.example.org:1935/live");
for (const bad of ["https://example.com/live", "rtmp://localhost/live", "rtmp://127.0.0.1/live", "rtmp://10.0.0.5/live", "rtmp://192.168.1.2/x",
  "rtmp://172.20.0.1/x", "rtmp://169.254.169.254/x", "rtmp://metadata.google.internal/x", "rtmp://printer.local/x", "rtmp://intranet/x",
  "rtmp://ex ample.com/x", "rtmp://example.com/a|b", "rtmp://example.com:99999/x", "rtmp://999.1.1.1/x"]) assert.equal(cleanStreamUrl(bad), null, bad);
assert.equal(cleanStreamUrl("rtmp://8.8.8.8/live"), "rtmp://8.8.8.8/live", "a public address is fine");

// The address the recorder sends to.
assert.equal(streamTarget("youtube", "abcd-efgh-ijkl"), "rtmp://a.rtmp.youtube.com/live2/abcd-efgh-ijkl");
assert.equal(streamTarget("facebook", "FB-12345678?s_bl=1"), "rtmps://live-api-s.facebook.com:443/rtmp/FB-12345678?s_bl=1");
assert.equal(streamTarget("custom", "key-12345678", "rtmps://live.example.com/app/"), "rtmps://live.example.com/app/key-12345678");
assert.equal(streamTarget("custom", "key-12345678", "rtmp://localhost/app"), null);
assert.equal(streamTarget("youtube", "bad key"), null);

// Only the last four are ever shown.
assert.equal(maskKey("abcd-efgh-x7k2"), "••••x7k2");

// Choices: only saved kinds, each once, at most STREAMS_MAX, and none until the recorder and key store are ready.
const saved = { facebook: true, youtube: true, custom: true };
assert.deepEqual(cleanChosenStreams(["youtube", "facebook", "youtube", "tiktok"], saved, true), ["youtube", "facebook"]);
assert.deepEqual(cleanChosenStreams(["youtube"], { facebook: true }, true), []);
assert.deepEqual(cleanChosenStreams(["youtube"], saved, false), []);
assert.deepEqual(cleanChosenStreams("youtube", saved, true), []);
assert.equal(cleanChosenStreams(["facebook", "youtube", "custom"], saved, true).length, STREAMS_MAX);

assert.equal(streamsText(["facebook"]), "Facebook");
assert.equal(streamsText(["facebook", "youtube", "custom"]), "Facebook, YouTube and your stream address");

console.log("STREAM DESTINATIONS OK");
