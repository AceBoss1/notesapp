// The digital card's records (lib/card-contacts.ts): where an open came from, the QR code's address, the totals and the list's words.
// Part of npm run test:chat → "CARD CONTACTS OK".
import assert from "node:assert/strict";
import { cardSource, cardTotals, cleanMetNote, isCardEvent, lastDays, metWhen, metWhere, qrUrl, NOTE_MAX } from "../../lib/card-contacts";

assert.equal(cardSource("qr"), "qr"); assert.equal(cardSource("nfc"), "nfc");
for (const v of [undefined, null, "", "QR", "link", "x", 1]) assert.equal(cardSource(v), "link");
assert.equal(qrUrl("https://naapp.tech/cc/ada"), "https://naapp.tech/cc/ada?s=qr");
assert.equal(qrUrl("https://naapp.tech/cc/ada?x=1"), "https://naapp.tech/cc/ada?x=1&s=qr");
assert.equal(qrUrl(""), "");
assert.equal(metWhere("link"), "card"); assert.equal(metWhere("qr"), "qr"); assert.equal(metWhere("nfc"), "nfc");
assert.ok(isCardEvent("open") && isCardEvent("save") && isCardEvent("exchange") && !isCardEvent("delete"));

const t = cardTotals([{ open: { qr: 2, link: 1 }, save: 1 }, undefined, null, { open: { nfc: 3, qr: -4 }, exchange: 2, save: Number.NaN }]);
assert.deepEqual(t, { days: 30, opens: 6, open: { qr: 2, nfc: 3, link: 1 }, saves: 1, exchanges: 2 });
assert.deepEqual(cardTotals([]).open, { qr: 0, nfc: 0, link: 0 });

const days = lastDays(new Date("2026-12-21T23:00:00Z"));
assert.equal(days.length, 30); assert.equal(days[29], "20261221"); assert.equal(days[0], "20261122");
assert.equal(lastDays(new Date("2026-03-01T01:00:00Z"), 2).join(), "20260228,20260301");

assert.equal(cleanMetNote("  met at\n the  Lagos\tsummit "), "met at the Lagos summit");
assert.equal(cleanMetNote("x".repeat(500)).length, NOTE_MAX);
assert.equal(cleanMetNote(undefined), "");

const now = Date.parse("2026-12-21T12:00:00Z");
assert.equal(metWhen("2026-12-21T08:00:00Z", now), "Today");
assert.equal(metWhen("2026-12-20T08:00:00Z", now), "Yesterday");
assert.equal(metWhen("2026-12-18T08:00:00Z", now), "3 days ago");
assert.equal(metWhen("2026-11-02T08:00:00Z", now), "2 Nov 2026");
assert.equal(metWhen("nonsense", now), "");
console.log("CARD CONTACTS OK");
