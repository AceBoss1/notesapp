// Whose name a journal goes out under (lib/journal-byline.ts) and My journal's list (lib/my-journal-server.ts).
// Run: npx -y tsx tests/authors/byline.test.ts → "ALL OK".
import assert from "node:assert/strict";
import { keepsWritersByline, planBylineRepair, type BylineProfile } from "../../lib/journal-byline";
import { mergeMyEntries } from "../../lib/my-journal-server";

// The admin editor keeps a member's byline, and lets an admin pick an identity only for the admin identities' own journals.
assert.equal(keepsWritersByline(undefined), false); // a new entry from Admin → Journals → New
assert.equal(keepsWritersByline({ author: "Ada Obi", authorUid: "u_ada", authorUsername: "ada" }), true);
assert.equal(keepsWritersByline({ author: "Ada Obi", authorUid: "u_ada" }), true); // older: no username yet
assert.equal(keepsWritersByline({ author: "Ada Obi" }), true);
assert.equal(keepsWritersByline({ author: "Acme Ltd", authorUid: "org1", authorUsername: "acme", writerUid: "u_ada" }), true);
assert.equal(keepsWritersByline({ author: "Emmanuel Adams", authorUsername: "emmanuel" }), false);
assert.equal(keepsWritersByline({ author: "Emmanuel Adams", authorUid: "u_emma", authorUsername: "emmanuel" }), false);
assert.equal(keepsWritersByline({ author: "NotesApp", authorUsername: "na-notesapp" }), false);
assert.equal(keepsWritersByline({ author: "Chimdinma Onwuegbu" }), false);

const people: Record<string, BylineProfile> = {
  u_ada: { username: "ada", displayName: "Ada Obi", avatar: "/a.png", roleLabel: "Basic Publisher", organisation: false },
  u_emma: { username: "emmanuel", displayName: "Emmanuel Adams", avatar: "/e.png", roleLabel: "Founder", organisation: false },
  org1: { username: "acme", displayName: "Acme Ltd", avatar: "/o.png", roleLabel: "Business Publisher", organisation: true },
  u_blank: { username: "", displayName: "", avatar: "", roleLabel: "Viewer", organisation: false },
};
const profileOf = async (uid: string) => people[uid] ?? null;

(async () => {
  // a member's journal an admin published under "Emmanuel Adams": back to Ada
  assert.deepEqual(
    (await planBylineRepair({ author: "Emmanuel Adams", authorUid: "u_ada", authorUsername: "emmanuel", author_role: "Business Development Lead", author_avatar: "/images/headshots/emmanuel-adams-1.jpeg" }, profileOf)).set,
    { author: "Ada Obi", authorUsername: "ada", author_avatar: "/a.png", author_role: "Basic Publisher" },
  );
  // under @na-notesapp
  assert.deepEqual((await planBylineRepair({ author: "NotesApp", authorUid: "u_ada", authorUsername: "na-notesapp" }, profileOf)).set.authorUsername, "ada");
  // an organisation's post (written by a team member) goes back to the organisation
  assert.deepEqual(
    (await planBylineRepair({ author: "Chimdinma Onwuegbu", authorUid: "org1", authorUsername: "chimdinma", writerUid: "u_ada" }, profileOf)).set,
    { author: "Acme Ltd", authorUsername: "acme", author_avatar: "/o.png", author_role: "Organisation channel" },
  );
  // the founder's own journal, and the backfilled admin-identity journals: left alone
  assert.deepEqual(await planBylineRepair({ author: "Emmanuel Adams", authorUid: "u_emma", authorUsername: "emmanuel" }, profileOf), { set: {}, unsure: [] });
  assert.deepEqual(await planBylineRepair({ author: "Emmanuel Adams", authorUsername: "emmanuel" }, profileOf), { set: {}, unsure: [] });
  // a member's journal under their own name: nothing to do
  assert.deepEqual(await planBylineRepair({ author: "Ada Obi", authorUid: "u_ada", authorUsername: "ada" }, profileOf), { set: {}, unsure: [] });
  // no profile, or no username: listed for a person
  assert.match((await planBylineRepair({ author: "NotesApp", authorUid: "gone", authorUsername: "na-notesapp" }, profileOf)).unsure[0], /no profile/);
  assert.match((await planBylineRepair({ author: "NotesApp", authorUid: "u_blank", authorUsername: "na-notesapp" }, profileOf)).unsure[0], /no username/);

  // My journal: own, team and co-authored entries, each once, newest first; an entry with no text or title still lists.
  const rows = mergeMyEntries([
    { kind: "own", docs: [{ id: "a", data: { title: "Old", date: "2026-01-01T00:00:00.000Z", status: "published", slug: "old", viewCount: 4 } }, { id: "b", data: { date: "2026-12-01T00:00:00.000Z", status: "draft" } }] },
    { kind: "team", docs: [{ id: "c", data: { title: "For Acme", date: "2026-06-01T00:00:00.000Z", status: "draft", authorUid: "org1", writerUid: "u_ada", author: "Acme Ltd" } }, { id: "a", data: { title: "dupe" } }] },
    { kind: "coauthor", docs: [{ id: "d", data: { title: "Shared", date: { seconds: 1_790_000_000 }, status: "draft", author: "Tola" } }] },
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.kind]), [["b", "own"], ["d", "coauthor"], ["c", "team"], ["a", "own"]]);
  assert.equal(rows[0].title, "(untitled)");
  assert.equal(rows[0].status, "draft");
  assert.equal(rows[3].viewCount, 4);
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
