// A member's other #NotesApp profiles, the pure parts (lib/platform-links.ts; Adams, 22 Dec 2026): which links a profile shows, where each
// goes, never the surface you're on, nothing for a suspended member or a child profile, only #NotesApp when the profile is hidden, and the
// links from NotesDrama's and NotesCube's own addresses going to the main site. Run: npm run test:platforms → "PLATFORM LINKS OK".
import assert from "node:assert/strict";
import { PLATFORM_LABEL, PLATFORM_ORDER, cleanPlatforms, offSiteHref, pickPlatforms, platformHref, standsAlone } from "../../lib/platform-links";
import { ROOT_DOMAIN } from "../../lib/host";

const all = { clockit: true, cube: true, drama: true };
const none = { clockit: false, cube: false, drama: false };
const keys = (o: Parameters<typeof pickPlatforms>[0]) => pickPlatforms(o).map((l) => l.key);

// Where each goes
assert.equal(platformHref("notesapp", "ada"), "/u/ada");
assert.equal(platformHref("clockit", "@ada"), "/clockit/u/ada");
assert.equal(platformHref("cube", "ada"), "/cube/channel/ada");
assert.equal(platformHref("drama", "ada"), "/drama/u/ada");
assert.deepEqual([...PLATFORM_ORDER], ["notesapp", "clockit", "cube", "drama"]);
assert.ok(PLATFORM_ORDER.every((k) => PLATFORM_LABEL[k].length > 0));

// Only where there's something, never the surface you're on
assert.deepEqual(keys({ username: "ada", from: "drama", shown: true, visible: true, has: all }), ["notesapp", "clockit", "cube"]);
assert.deepEqual(keys({ username: "ada", from: "notesapp", shown: true, visible: true, has: all }), ["clockit", "cube", "drama"], "no #NotesApp link on the #NotesApp profile");
assert.deepEqual(keys({ username: "ada", from: "clockit", shown: true, visible: true, has: all }), ["notesapp", "cube", "drama"]);
assert.deepEqual(keys({ username: "ada", from: "cube", shown: true, visible: true, has: all }), ["notesapp", "clockit", "drama"]);
assert.deepEqual(keys({ username: "ada", from: "messages", shown: true, visible: true, has: all }), ["notesapp", "clockit", "cube", "drama"], "a chat links to every surface");
assert.deepEqual(keys({ username: "ada", from: "cube", shown: true, visible: true, has: { clockit: false, cube: true, drama: true } }), ["notesapp", "drama"]);
assert.deepEqual(keys({ username: "ada", from: "notesapp", shown: true, visible: true, has: none }), [], "nothing posted anywhere: no row");

// Hidden profiles and members with no profile
assert.deepEqual(keys({ username: "ada", from: "drama", shown: true, visible: false, has: all }), ["notesapp"], "hidden: only #NotesApp");
assert.deepEqual(keys({ username: "ada", from: "notesapp", shown: true, visible: false, has: all }), []);
assert.deepEqual(keys({ username: "ada", from: "clockit", shown: false, visible: true, has: all }), [], "suspended or a child profile: nothing");
assert.deepEqual(keys({ username: "", from: "clockit", shown: true, visible: true, has: all }), [], "no username: nothing");

// What the browser keeps from a response
assert.deepEqual(cleanPlatforms([{ key: "cube", href: "/cube/channel/ada" }, { key: "evil", href: "/x" }, { key: "drama", href: "https://evil.test/" }, { key: "clockit", href: "//evil.test" }, null]), [{ key: "cube", href: "/cube/channel/ada" }]);
assert.deepEqual(cleanPlatforms(undefined), []);

// From NotesDrama's and NotesCube's own addresses, to the main site of the same family; elsewhere a site path
assert.equal(standsAlone(`drama.${ROOT_DOMAIN}`), true);
assert.equal(standsAlone(`cube.${ROOT_DOMAIN}`), true);
assert.equal(standsAlone(`www.${ROOT_DOMAIN}`), false);
assert.equal(standsAlone("localhost"), false);
assert.equal(offSiteHref(`drama.${ROOT_DOMAIN}`, "/u/ada"), `https://www.${ROOT_DOMAIN}/u/ada`);
assert.equal(offSiteHref(`cube.${ROOT_DOMAIN}`, "/drama/u/ada"), `https://www.${ROOT_DOMAIN}/drama/u/ada`);
assert.equal(offSiteHref(`www.${ROOT_DOMAIN}`, "/clockit/u/ada"), "/clockit/u/ada");
assert.equal(offSiteHref("", "/u/ada"), "/u/ada", "before the browser knows its host: a site path");

console.log("PLATFORM LINKS OK");
