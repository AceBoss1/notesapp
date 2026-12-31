// The New Year 2027 announcement (lib/announcements.ts NEW_YEAR_DRAFT): the owner's "Abuja was not built in a day" message with our own graphic.
// It passes the composer's checks, has its own seed, carries the owner's lines, the launches, the linked graphic and the signature.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { ANNOUNCEMENT_LIMITS, NEW_YEAR_DRAFT as d, NEW_YEAR_SEED, BOXING_DAY_SEED, CHRISTMAS_SEED, ANNIVERSARY_SEED, bodyHtml, bodyText, checkAnnouncement, personalise } from "../../lib/announcements";

assert.ok(checkAnnouncement(d).ok, "the composer accepts it");
assert.ok(d.bell.length <= ANNOUNCEMENT_LIMITS.bell && d.subject.length <= ANNOUNCEMENT_LIMITS.subject && d.preheader.length <= ANNOUNCEMENT_LIMITS.preheader);
assert.equal(new Set<string>([NEW_YEAR_SEED, BOXING_DAY_SEED, CHRISTMAS_SEED, ANNIVERSARY_SEED]).size, 4, "its own seed: a new draft beside the others");
assert.equal(d.linkUrl, "/challenge");
for (const s of ["Abuja was not built in a day", "In 1981, it was land, vision and a masterplan. But today, January 2027, it is a capital city.", "everyone believed in that vision and played their part",
  "Vision drew the map. People built the city.", "We are building a digital city, together.", "jungle must mature for the hustler", "Rome wasn't built in a day",
  "the best is still under construction", "#1MillionNairaNotesAppChallenge", "over 2,000", "{name}", "**Notes Tasks**"]) assert.ok(d.body.includes(s), s);
assert.equal((d.body.match(/^- \*\*/gm) ?? []).length, 7, "seven lines of launches");
assert.ok(d.body.trim().endsWith("http://notesapp.name.ng | http://naapp.tech\n\n#NotesApp #HappyNewYear #2027 #BuildingInAfrica"), "signed, with the hashtags");
const html = bodyHtml(d.body);
assert.ok(!html.includes("**"), "every bold run closes");
assert.ok(/<a href="[^"]*\/challenge"[^>]*><img src="[^"]*\/images\/brand\/new-year-2027-email\.jpg"/.test(html), "our graphic, linked");
for (const f of ["new-year-2027-email.jpg", "new-year-2027-social.jpg"]) assert.ok(existsSync(`public/images/brand/${f}`), f);
assert.ok(!bodyText(d.body).includes("!["), "the plain-text email leaves the picture out");
// Each member's own card and link (owner, 31 Dec 2026), and what someone with no username sees on the web page instead.
assert.ok(/^\{card\}$/m.test(d.body) && d.body.includes("Your link: {link}") && d.body.includes("₦25,000 a month"), "the invite section");
const mine = personalise(d.body, "Ada", "adaokafor", "https://www.notesapp.name.ng");
assert.ok(mine.includes("Your link: https://www.notesapp.name.ng/r/adaokafor"), "their own link");
assert.ok(/<a href="https:\/\/www\.notesapp\.name\.ng\/r\/adaokafor"[^>]*><img src="[^"]*\/api\/og\/connect\/adaokafor"/.test(bodyHtml(mine)), "their own card, linked to their link");
const page = personalise(d.body, "there", undefined, "https://www.notesapp.name.ng");
assert.ok(!page.includes("{card}") && !page.includes("/api/og/connect/") && page.includes("Your link: https://www.notesapp.name.ng/referrals"), "the web page: no card, the Referrals page");
console.log("NEW YEAR ANNOUNCEMENT OK");
