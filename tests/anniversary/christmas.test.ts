// The Christmas 2026 announcement (lib/announcements.ts CHRISTMAS_DRAFT): it passes the composer's checks, the bell fits, it names the
// challenge's start date and links, carries the owner's signature, and keeps every bold run and link well formed in the email.
import assert from "node:assert/strict";
import { ANNOUNCEMENT_LIMITS, CHRISTMAS_DRAFT as d, CHRISTMAS_SEED, ANNIVERSARY_SEED, bodyHtml, bodyText, checkAnnouncement } from "../../lib/announcements";
import { existsSync } from "node:fs";

const c = checkAnnouncement(d);
assert.ok(c.ok, "the composer accepts it");
assert.ok(d.bell.length <= ANNOUNCEMENT_LIMITS.bell && d.subject.length <= ANNOUNCEMENT_LIMITS.subject && d.preheader.length <= ANNOUNCEMENT_LIMITS.preheader);
assert.notEqual(CHRISTMAS_SEED, ANNIVERSARY_SEED, "its own seed, so it's written once alongside the anniversary draft");
assert.equal(d.linkUrl, "/challenge");
for (const s of ["1 January 2027", "#1MillionNairaNotesAppChallenge", "2,000", "{name}"]) assert.ok(d.body.includes(s), s);
assert.ok(d.body.trim().endsWith("Emmanuel Adams\nPresident, NotesApp Inc\nCEO/CTO, NotesApp Technologies Ltd\nhttp://notesapp.name.ng | http://naapp.tech"), "signed");
const html = bodyHtml(d.body);
assert.ok(!html.includes("**"), "every bold run closes");
assert.ok(html.includes('href="https://www.naapp.tech/challenge"'), "the challenge link");
assert.ok(html.includes("Emmanuel Adams<br>President, NotesApp Inc<br>"), "the signature keeps its lines");
// Notes Tasks has its own line; the challenge graphic sits under the January heading, linked to the challenge page.
assert.ok(/^- \*\*Notes Tasks\*\*: /m.test(d.body), "Notes Tasks has its own line");
assert.ok(/<a href="[^"]*\/challenge"[^>]*><img src="[^"]*\/images\/brand\/challenge-email\.jpg"/.test(html), "the challenge graphic, linked");
assert.ok(html.indexOf("challenge-email.jpg") > html.indexOf("Watch out in January"), "under the January heading");
assert.ok(existsSync("public/images/brand/challenge-email.jpg") && existsSync("public/images/brand/email-logo-xmas.png"));
assert.ok(!bodyText(d.body).includes("!["), "the plain-text email leaves the picture out");
// Only our own pictures: anything else stays as text.
assert.ok(!bodyHtml("![x](https://evil.example/a.png)").includes("<img") && !bodyHtml("![x](/images/../x.png)\n").includes("src=\"https://evil"));
void import("../../lib/email").then(({ emailLogoPath }) => {
  assert.equal(emailLogoPath(Date.UTC(2026, 11, 25, 12)), "/images/brand/email-logo-xmas.png", "the Christmas logo at Christmas");
  assert.equal(emailLogoPath(Date.UTC(2027, 2, 10, 12)), "/images/brand/email-logo.png", "the usual logo after the season");
  console.log("CHRISTMAS ANNOUNCEMENT OK");
});
