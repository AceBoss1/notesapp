// A contact card's data, shaped from a profile (lib/contact-card.ts). Part of npm run test:chat → "CONTACT CARD DATA OK".
import assert from "node:assert/strict";
import { contactCardFrom, contactCardPreview, contactCardTarget, contactLinks, latestRole, roleLine } from "../../lib/contact-card";

const O = "https://www.notesapp.name.ng";
// the role: the main one (the line under the name) first; else the latest current role; never a past one
assert.deepEqual(latestRole({ jobTitle: "CEO", workplace: "Acme", experience: [{ title: "Lecturer", org: "Unilag", current: true }] }), { title: "CEO", org: "Acme" });
assert.deepEqual(latestRole({ workplace: "Acme" }), { title: "", org: "Acme" });
assert.deepEqual(latestRole({ experience: [{ title: "Intern", org: "Old Co", from: "2019-01", to: "2020-01" }, { title: "Analyst", org: "Bank", from: "2021-01", current: true }, { title: "Advisor", org: "NGO", from: "2023-05", current: true }] }), { title: "Advisor", org: "NGO" }, "the latest current role");
assert.deepEqual(latestRole({ experience: [{ title: "Intern", org: "Old Co", from: "2019-01", to: "2020-01" }] }), { title: "", org: "" }, "a past role isn't put on the card");
assert.deepEqual(latestRole({ jobTitle: "<b>CEO</b>", workplace: "  Acme\n Ltd " }), { title: "CEO", org: "Acme Ltd" }, "tidied");
assert.equal(roleLine({ title: "CEO", org: "Acme" }), "CEO · Acme");
assert.equal(roleLine({ title: "", org: "Acme" }), "Acme");

// the links: #NotesApp first always, then Facebook, LinkedIn, X, Instagram, TikTok, WhatsApp, website; unreadable ones left out
const links = contactLinks("ada", { website: "ada.ng", linkedin: "in/ada", twitter: "@ada", facebook: "ada.okafor", instagram: "javascript:alert(1)", whatsapp: "0803 123 4567" }, O);
assert.deepEqual(links.map((l) => l.key), ["notesapp", "facebook", "linkedin", "twitter", "whatsapp", "website"]);
assert.equal(links[0].href, `${O}/u/ada`);
assert.equal(links.find((l) => l.key === "linkedin")!.href, "https://www.linkedin.com/in/ada");
assert.equal(links.find((l) => l.key === "whatsapp")!.href, "https://wa.me/2348031234567");
assert.ok(links.every((l) => l.href.startsWith("https://")));
assert.deepEqual(contactLinks("ada", undefined, O).map((l) => l.key), ["notesapp"]);
assert.deepEqual(contactLinks("ada", "nonsense", O).map((l) => l.key), ["notesapp"]);

// the card: only for a profile that can be shown
const c = contactCardFrom("u1", { username: "Ada", displayName: "Ada Okafor", avatar: "/a.webp", accountKind: "organisation", jobTitle: "CEO", social: { facebook: "ada" } }, O)!;
assert.deepEqual(c, { uid: "u1", username: "ada", name: "Ada Okafor", avatar: "/a.webp", isOrg: true, title: "CEO", org: "", profilePath: "/u/ada", cardPath: "/cc/ada", links: [{ key: "notesapp", label: "#NotesApp", href: `${O}/u/ada` }, { key: "facebook", label: "Facebook", href: "https://facebook.com/ada" }] });
assert.equal(contactCardFrom("u1", { username: "ada", displayName: "  " }, O)!.name, "@ada");
assert.equal(contactCardFrom("u1", { username: "ada", suspended: true }, O), null);
assert.equal(contactCardFrom("u1", { displayName: "No handle" }, O), null);
assert.equal(contactCardFrom("u1", undefined, O), null);
assert.equal(contactCardFrom("kid_1", { username: "kiddo" }, O), null, "a child's profile never has a card");
assert.equal(Object.keys(contactCardFrom("u1", { username: "ada", email: "a@b.c", phone: "0803" } as never, O)!).some((k) => k === "email" || k === "phone"), false);

// whose card was asked for
assert.deepEqual(contactCardTarget({ uid: "abc_123" }), { uid: "abc_123" });
assert.deepEqual(contactCardTarget({ username: " @Ada.O " }), { username: "ada.o" });
assert.equal(contactCardTarget({ uid: "a/b" }), null);
assert.equal(contactCardTarget({ username: "bad name" }), null);
assert.equal(contactCardTarget("u1"), null);
assert.equal(contactCardTarget(null), null);

assert.equal(contactCardPreview("Ada"), "👤 Contact card: Ada");
assert.equal(contactCardPreview(), "👤 Contact card");
console.log("CONTACT CARD DATA OK");

// The digital card's address (owner, 21 Dec 2026): the QR code and the card's footer lead to /cc/<username>, shown without https:// or www.
import { shortAddress } from "../../lib/contact-card";
assert.equal(shortAddress("https://www.naapp.tech/cc/ada"), "naapp.tech/cc/ada");
assert.equal(shortAddress("https://www.notesapp.name.ng/cc/ada/"), "notesapp.name.ng/cc/ada");
