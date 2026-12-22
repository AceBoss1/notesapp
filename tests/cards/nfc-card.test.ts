// NFC for the digital contact card (lib/nfc-card.ts): the address a tag carries, the NDEF bytes, which tag it fits, when a browser can
// write, and what a failed write says. Run: npm run test:cards → "ALL OK".
import assert from "node:assert/strict";
import { NFC_SUPPORT_TEXT, TAGS, cardUrl, ndefMessageFor, ndefUriRecord, nfcCardUrl, nfcErrorText, nfcSupport, smallestTag, tagBytes, uriPayload } from "../../lib/nfc-card";

// The address: the main site on the visitor's domain, /cc/<username>, ?s=nfc.
assert.equal(nfcCardUrl("https://www.naapp.tech", "emmanuel"), "https://www.naapp.tech/cc/emmanuel?s=nfc");
assert.equal(nfcCardUrl("https://www.naapp.tech/", "@Ada.Obi"), "https://www.naapp.tech/cc/ada.obi?s=nfc");
assert.equal(cardUrl("https://www.notesapp.name.ng", "ada", "print"), "https://www.notesapp.name.ng/cc/ada?s=print");
assert.throws(() => nfcCardUrl("https://www.naapp.tech", "../admin"), /username/);
assert.throws(() => nfcCardUrl("https://www.naapp.tech", ""), /username/);
assert.deepEqual(ndefMessageFor("https://x.ng/cc/a?s=nfc"), { records: [{ recordType: "url", data: "https://x.ng/cc/a?s=nfc" }] });

// The URI record: "https://www." is the prefix code 0x02, "https://" 0x04, anything else 0x00 with the whole address.
const url = "https://www.naapp.tech/cc/emmanuel?s=nfc";
const p = uriPayload(url);
assert.equal(p[0], 0x02);
assert.equal(new TextDecoder().decode(p.slice(1)), "naapp.tech/cc/emmanuel?s=nfc");
assert.equal(uriPayload("https://naapp.tech/cc/a")[0], 0x04);
assert.equal(uriPayload("ftp://x")[0], 0x00);
const rec = ndefUriRecord(url);
assert.deepEqual([...rec.slice(0, 4)], [0xd1, 0x01, p.length, 0x55], "MB|ME|SR, well-known, type length 1, payload length, 'U'");
assert.equal(rec.length, 4 + p.length);
assert.equal(tagBytes(url), rec.length + 3, "TLV tag and length, and the terminator");
// A long address takes a 4-byte length (not a short record).
const long = `https://www.naapp.tech/cc/${"a".repeat(300)}`;
assert.equal(ndefUriRecord(long)[0], 0xc1);
assert.equal(ndefUriRecord(long).length, 7 + uriPayload(long).length);

// Every real card address fits the smallest common chip, NTAG213 (144 bytes), even with the longest username and domain.
assert.equal(smallestTag(url), "NTAG213");
assert.equal(smallestTag(nfcCardUrl("https://www.notesapp.name.ng", "a".repeat(41))), "NTAG213");
assert.equal(smallestTag(`https://www.naapp.tech/cc/${"a".repeat(200)}`), "NTAG215");
assert.equal(smallestTag(`https://www.naapp.tech/cc/${"a".repeat(2000)}`), null);
assert.deepEqual(TAGS.map((t) => t.bytes), [144, 504, 888]);

// Who can write: Chrome on Android over https; never an iPhone or iPad (even if a browser there exposed NDEFReader), a computer, or
// another Android browser.
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
assert.equal(nfcSupport({ hasNDEFReader: true, userAgent: ANDROID_CHROME, secure: true }), "ready");
assert.equal(nfcSupport({ hasNDEFReader: true, userAgent: ANDROID_CHROME, secure: false }), "insecure");
assert.equal(nfcSupport({ hasNDEFReader: false, userAgent: ANDROID_FIREFOX, secure: true }), "android-browser");
assert.equal(nfcSupport({ hasNDEFReader: false, userAgent: IPHONE, secure: true }), "ios");
assert.equal(nfcSupport({ hasNDEFReader: true, userAgent: IPHONE, secure: true }), "ios");
assert.equal(nfcSupport({ hasNDEFReader: false, userAgent: MAC, secure: true, touchPoints: 5 }), "ios", "an iPad says it's a Mac");
assert.equal(nfcSupport({ hasNDEFReader: false, userAgent: MAC, secure: true, touchPoints: 0 }), "desktop");
for (const k of ["ios", "desktop", "android-browser", "insecure"] as const) assert.ok(NFC_SUPPORT_TEXT[k].length > 20);

// What a failed write says, from the browser's error.
assert.match(nfcErrorText({ name: "NotAllowedError" }), /permission/);
assert.match(nfcErrorText({ name: "NotSupportedError" }), /Turn on NFC/);
assert.match(nfcErrorText({ name: "NetworkError" }), /moved away|locked/);
assert.match(nfcErrorText({ name: "AbortError" }), /Nothing was written/);
assert.match(nfcErrorText(new Error("x")), /wasn't written/);
assert.match(nfcErrorText(undefined), /wasn't written/);

console.log("ALL OK");
