// Every camera's own recording: the pure rules (lib/camera-recordings.ts). npm run test:camera-recordings
import assert from "node:assert/strict";
import * as K from "../../lib/camera-recordings";
import { LIMITS } from "../../lib/limits";

const at = "2026-12-27T21:54:00.000Z";
assert.equal(K.keepUntilOf(at), "2027-01-26T21:54:00.000Z"); // 30 days
assert.equal(K.daysLeft(K.keepUntilOf(at), Date.parse(at)), 30);
assert.equal(K.daysLeft(K.keepUntilOf(at), Date.parse("2027-01-26T10:00:00Z")), 1);
assert.equal(K.daysLeft(K.keepUntilOf(at), Date.parse("2027-02-01T00:00:00Z")), 0);
assert.equal(K.fitsAllowance(4e9, 1e9, 5), true);
assert.equal(K.fitsAllowance(4.5e9, 1e9, 5), false);
assert.equal(K.fitsAllowance(0, 1, 0), false);
assert.deepEqual(K.cleanCamRecSetting({ on: true, where: "phone" }, "u", at), { on: true, where: "phone", at, by: "u" });
assert.equal(K.cleanCamRecSetting({ on: true, where: "moon" }, "u", at)?.where, "server");
assert.equal(K.cleanCamRecSetting({ where: "phone" }, "u", at), null);
assert.equal(K.camRecType("video/mp4;codecs=avc1"), "video/mp4");
assert.equal(K.camRecType("video/webm;codecs=vp9"), "video/webm");
assert.equal(K.camRecType("text/html"), "video/webm");
assert.equal(K.camRecFileName("Camera 2 · The couple", "Femi", "video/webm"), "Camera-2-The-couple.webm");
assert.equal(K.camRecFileName("", "Tunde (MC)", "video/mp4"), "Tunde-MC.mp4");
assert.equal(K.camRecFileName("", "", "video/mp4"), "camera.mp4");
assert.equal(K.gb(4.2e9), "4.2 GB");
assert.equal(K.gb(720e6), "720 MB");
assert.ok(K.CAMREC_PART_BYTES >= 5 * 1024 * 1024, "R2 wants pieces of 5 MiB or more");
const row = LIMITS.find((l) => l.key === "studioCameraFilesGB");
assert.ok(row && row.defaults.pro === 25 && row.defaults.standard === 5);
const v = K.toView("x", { roomId: "r", hostUid: "h", uid: "u", name: "n", label: "l", title: "t", key: "secret/key", uploadId: "up", type: "video/webm", startedAt: at, size: 1, parts: 1, status: "ready" });
assert.equal("key" in v || "uploadId" in v, false, "producers never see storage keys");
console.log("CAMERA RECORDINGS OK");
