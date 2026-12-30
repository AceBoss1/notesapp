// New-job posts, the pure parts (lib/work-posts.ts; Adams, 30 Dec 2026): when a save is news, a typo that isn't, who may post, and
// cleaning. Run: npm run test:work-posts → "WORK POSTS OK".
import assert from "node:assert/strict";
import { cleanWorkComment, cleanWorkWords, currentRoles, onlyATypo, postRefusal, reactRefusal, sameWords, workCursor, workNews } from "../../lib/work-posts";

const w = (jobTitle = "", workplace = "", experience: unknown[] = []) => ({ jobTitle, workplace, experience });
const x = (title: string, org: string, current = true) => ({ title, org, from: "", to: "", current });

// ── Typos ──
for (const [a, b] of [["Manger", "Manager"], ["head of product design", "Head of Product Design"], ["Acme", "ACME Ltd."], ["Software Enginere", "Software Engineer"], ["Café Zuma", "Cafe Zuma"], ["Acountant", "Accountant"], ["Research & Development", "Research and Development"]]) assert.ok(onlyATypo(a, b), `${a} → ${b} is a typo`);
for (const [a, b] of [["CEO", "CTO"], ["Lecturer I", "Lecturer II"], ["Senior Engineer", "Junior Engineer"], ["Nurse", "Matron"], ["Level 7 Officer", "Level 8 Officer"], ["Product Designer", "Senior Product Designer"], ["Acme", "Zuma Foods"], ["", "CEO"]]) assert.ok(!onlyATypo(a, b), `${a} → ${b} is a change`);
assert.ok(sameWords("The Acme Company", "Acme")); assert.ok(sameWords("Limited", "limited")); assert.ok(!sameWords("Limited", "Acme"));

// ── News ──
const role = (title: string, org: string) => ({ title, org });
assert.equal(workNews(w("CEO", "Acme"), w("CEO", "Acme")), null, "nothing changed");
assert.equal(workNews(w("Manger", "Acme"), w("Manager", "Acme Ltd")), null, "a typo put right");
assert.equal(workNews(w("CEO", "Acme"), w("", "")), null, "taken off");
assert.equal(workNews(w("CEO", "Acme"), w("CEO", "")), null, "only the workplace taken off");
assert.equal(workNews(w("CEO", "Acme"), w("", "Acme")), null, "only the role taken off");
assert.deepEqual(workNews(w(), w("CEO", "Acme")), { role: role("CEO", "Acme"), suggest: "work" }, "first time: we can't know that it's a new job");
assert.deepEqual(workNews(w("Designer", "Acme"), w("Head of Design", "Zuma")), { role: role("Head of Design", "Zuma"), suggest: "new_job" });
assert.deepEqual(workNews(w("Designer", "Acme"), w("Designer", "Zuma")), { role: role("Designer", "Zuma"), suggest: "new_job" });
assert.deepEqual(workNews(w("Lecturer I", "Eastlake"), w("Lecturer II", "Eastlake")), { role: role("Lecturer II", "Eastlake"), suggest: "promotion" });
assert.deepEqual(workNews(w("CEO"), w("CEO", "Acme")), { role: role("CEO", "Acme"), suggest: "work" }, "a workplace added");
assert.deepEqual(workNews(w("CEO", "Acme"), w("CEO", "Acme", [x("Lecturer", "Eastlake")])), { role: role("Lecturer", "Eastlake"), suggest: "new_job" }, "a second job");
assert.equal(workNews(w("CEO", "Acme"), w("CEO", "Acme", [x("Lecturer", "Eastlake", false)])), null, "a past job isn't news");
assert.equal(workNews(w("CEO", "Acme", [x("Lecturer", "Eastlake")]), w("Lecturer", "Eastlake", [x("CEO", "Acme")])), null, "two roles swapped");
assert.equal(workNews(w("Designer", "Acme"), w("", "", [x("Designer", "Acme")])), null, "moved down to More roles");
assert.equal(workNews({}, {}), null);
assert.deepEqual(currentRoles(w("CEO", "Acme", [x("Lecturer", "Eastlake"), x("Clerk", "Old Place", false)])), [role("CEO", "Acme"), role("Lecturer", "Eastlake")]);

// ── Who may post, and who may answer ──
const adult = { username: "ada" };
assert.equal(postRefusal(adult, true), null);
for (const o of [{ teen: true }, { kid: true }, { keepHidden: true }, { suspended: true }, { accountKind: "organisation" }]) assert.ok(postRefusal({ ...adult, ...o }, true), JSON.stringify(o));
assert.ok(postRefusal(adult, false)); assert.ok(postRefusal(undefined, true));
const v = { uid: "b", kid: false, suspended: false, emailVerified: true };
const base = { viewer: v, ownerUid: "a", blocked: false, ownerHearsOnlyFollowed: false, ownerFollowsViewer: false };
assert.equal(reactRefusal({ ...base, comment: true }), null);
assert.match(reactRefusal({ ...base, viewer: null })!, /Sign in/);
assert.ok(reactRefusal({ ...base, viewer: { ...v, kid: true } })); assert.ok(reactRefusal({ ...base, viewer: { ...v, suspended: true } })); assert.ok(reactRefusal({ ...base, blocked: true }));
assert.ok(reactRefusal({ ...base, ownerHearsOnlyFollowed: true })); assert.equal(reactRefusal({ ...base, ownerHearsOnlyFollowed: true, ownerFollowsViewer: true }), null);
assert.ok(reactRefusal({ ...base, viewer: { ...v, emailVerified: false }, comment: true })); assert.equal(reactRefusal({ ...base, viewer: { ...v, emailVerified: false } }), null, "a like needs no verified email");

// ── Cleaning ──
assert.equal(cleanWorkWords("  Day one\r\n\n\n\ndone  "), "Day one\n\ndone"); assert.equal(cleanWorkWords(undefined), ""); assert.throws(() => cleanWorkWords("x".repeat(281)));
assert.throws(() => cleanWorkComment("  ")); assert.throws(() => cleanWorkComment("x".repeat(501))); assert.equal(cleanWorkComment("Well deserved 🙌"), "Well deserved 🙌");
assert.deepEqual(workCursor("t:2026-12-30T10:00:00.000Z|abc"), { at: "2026-12-30T10:00:00.000Z", id: "abc" }); assert.equal(workCursor("t:x|abc"), null); assert.equal(workCursor("t:2026-12-30T10:00:00.000Z|../x"), null);
console.log("WORK POSTS OK");
