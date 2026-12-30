// The text of WHIP offers and answers (lib/whip.ts) and what a feed looks like to the studio (lib/studio-crew.ts). Run: npm run test:studio-feeds → "ALL OK".
import assert from "node:assert/strict";
import { capped, larixLink, partsOf, playable } from "../../lib/whip";
import { INPUT_KINDS, INPUT_LOST_MS, cropsOf, feedState, lostAfter, sendsItself } from "../../lib/studio-crew";

const offer = [
  "v=0", "o=- 1 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0 1",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111", "c=IN IP4 0.0.0.0", "a=mid:0", "a=rtpmap:111 opus/48000/2", "a=sendonly",
  "m=video 9 UDP/TLS/RTP/SAVPF 96 97 98 99 100", "c=IN IP4 0.0.0.0", "a=mid:1", "a=sendonly",
  "a=rtpmap:96 H265/90000", "a=rtcp-fb:96 nack pli", "a=rtpmap:97 rtx/90000", "a=fmtp:97 apt=96",
  "a=rtpmap:98 H264/90000", "a=fmtp:98 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f", "a=rtpmap:99 rtx/90000", "a=fmtp:99 apt=98", "a=rtpmap:100 AV1/90000", "",
].join("\r\n");
const p = playable(offer);
assert.ok(p.ok); assert.equal(p.mid, "1"); assert.equal(p.sound, "0");
assert.match(p.sdp, /m=video 9 UDP\/TLS\/RTP\/SAVPF 98 99\r\n/); assert.ok(!/H265|AV1|apt=96|rtcp-fb:96/.test(p.sdp)); assert.match(p.sdp, /a=rtpmap:98 H264/); assert.match(p.sdp, /opus/);
assert.ok(p.sdp.endsWith("\r\n") && !p.sdp.includes("\n\n"));
assert.equal(playable(offer.replace("H264", "H265")).ok, false, "an app set to H.265 only is told so");
assert.equal(playable(offer.split("m=video")[0]).mid, "", "sound alone isn't a feed");
assert.equal(playable("v=0\nm=video 9 X 96\na=mid:v\na=rtpmap:96 VP8/90000\n").ok, true, "plain line ends too");

const a = capped(["v=0", "s=-", "m=audio 9 X 111", "a=mid:0", "m=video 9 X 98", "c=IN IP4 0.0.0.0", "b=AS:9000", "a=mid:1", ""].join("\r\n"), 1500.4);
assert.deepEqual(partsOf(a).parts.find((x) => x.kind === "video")!.lines, ["m=video 9 X 98", "c=IN IP4 0.0.0.0", "b=AS:1500", "a=mid:1"]);
assert.ok(!partsOf(a).parts[0].lines.some((l) => l.startsWith("b=")));

const l = larixLink({ url: "https://notesapp.name.ng/api/studio/whip", key: "abc", name: "Drone & team", kbps: 1500, fps: 24, height: 720 });
const q = new URLSearchParams(l.split("?")[1]);
assert.ok(l.startsWith("larix://set/v1?conn[][url]=https%3A%2F%2F")); assert.equal(q.get("conn[][token]"), "abc"); assert.equal(q.get("conn[][name]"), "Drone & team"); assert.equal(q.get("conn[][mode]"), "v"); assert.equal(q.get("enc[vid][res]"), "1280x720"); assert.equal(q.get("enc[vid][format]"), "avc");

assert.ok(sendsItself("phone") && !sendsItself("screen") && !sendsItself("hidden")); assert.ok(lostAfter("phone") > lostAfter("screen")); assert.equal(lostAfter("sound"), INPUT_LOST_MS);
assert.ok(INPUT_KINDS.some((k) => k.id === "phone"));
const f = { owner: "h", kind: "phone" as const, label: "Drone", at: "" }, crop = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
assert.equal(feedState({ inputs: { s: f } }, "s"), "waiting"); assert.equal(feedState({ inputs: { s: { ...f, up: "x" } } }, "s"), "lost"); assert.equal(feedState({ inputs: { s: f }, videoOn: { s: "x" } }, "s"), "on");
assert.deepEqual(cropsOf({ inputs: { s: { ...f, crop }, t: f } }), { s: crop }); assert.deepEqual(cropsOf(null), {});
console.log("ALL OK");
