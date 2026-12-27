// Meta's data deletion callback: checking the signed request (lib/meta-deletion.ts). npm run test:meta-deletion
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import * as M from "../../lib/meta-deletion";

const secret = "app-secret";
const enc = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const make = (payload: object, key = secret) => { const p = enc(JSON.stringify(payload)); return `${enc(createHmac("sha256", key).update(p).digest())}.${p}`; };

assert.deepEqual(M.parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1234567890", issued_at: 1 }), secret), { userId: "1234567890" });
assert.equal(M.parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1" }, "wrong"), secret), null, "another app's signature");
assert.equal(M.parseSignedRequest(make({ algorithm: "none", user_id: "1" }), secret), null);
assert.equal(M.parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "../x" }), secret), null);
assert.equal(M.parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1" }), ""), null, "no secret set");
assert.equal(M.parseSignedRequest("garbage", secret), null);
const good = make({ algorithm: "HMAC-SHA256", user_id: "42" });
assert.equal(M.parseSignedRequest(good.replace(/\.(.)/, (_m, c) => `.${c === "e" ? "f" : "e"}`), secret), null, "payload changed after signing");
const code = M.newConfirmationCode();
assert.ok(M.isConfirmationCode(code));
assert.equal(M.isConfirmationCode("abc"), false);
console.log("META DELETION OK");
