// The Boxing Day 2026 announcement (lib/announcements.ts BOXING_DAY_DRAFT): the Christmas message rethemed as gifts boxed for creators.
// It passes the composer's checks, has its own seed, keeps the challenge, the graphic, Notes Tasks' own line and the owner's signature.
import assert from "node:assert/strict";
import { ANNOUNCEMENT_LIMITS, BOXING_DAY_DRAFT as d, BOXING_DAY_SEED, CHRISTMAS_SEED, ANNIVERSARY_SEED, bodyHtml, bodyText, checkAnnouncement } from "../../lib/announcements";

assert.ok(checkAnnouncement(d).ok, "the composer accepts it");
assert.ok(d.bell.length <= ANNOUNCEMENT_LIMITS.bell && d.subject.length <= ANNOUNCEMENT_LIMITS.subject && d.preheader.length <= ANNOUNCEMENT_LIMITS.preheader);
assert.ok(new Set<string>([BOXING_DAY_SEED, CHRISTMAS_SEED, ANNIVERSARY_SEED]).size === 3, "its own seed: a new draft beside the Christmas one");
assert.equal(d.linkUrl, "/challenge");
assert.ok(!/christmas/i.test(d.title + d.bell + d.subject + d.preheader), "titled for Boxing Day, not Christmas");
for (const s of ["Boxing Day", "boxed", "1 January 2027", "#1MillionNairaNotesAppChallenge", "over 2,000", "{name}"]) assert.ok(d.body.includes(s), s);
assert.ok(/^- \*\*A box for getting paid to help:\*\* \*\*Notes Tasks\*\*/m.test(d.body), "Notes Tasks has its own box");
assert.equal((d.body.match(/^- \*\*A box for /gm) ?? []).length, 9, "nine gift boxes");
assert.ok(d.body.trim().endsWith("Emmanuel Adams\nPresident, NotesApp Inc\nCEO/CTO, NotesApp Technologies Ltd\nhttp://notesapp.name.ng | http://naapp.tech"), "signed");
const html = bodyHtml(d.body);
assert.ok(!html.includes("**"), "every bold run closes");
assert.ok(/<a href="[^"]*\/challenge"[^>]*><img src="[^"]*\/images\/brand\/challenge-email\.jpg"/.test(html), "the challenge graphic, linked");
assert.ok(html.indexOf("challenge-email.jpg") > html.indexOf("The biggest box opens in January"), "under the January heading");
assert.ok(!bodyText(d.body).includes("!["), "the plain-text email leaves the picture out");
console.log("BOXING DAY ANNOUNCEMENT OK");
