// Scheduled journals against the emulator (lib/scheduled-posts-server.ts): a draft not yet due is left alone; a due one passes the
// content check and is published with today's date, its time cleared, the writer told, followers, @mentions and the webhook run once;
// a run again does nothing; a draft the check stops stays a draft with the reason and its time cleared; a journal already published by
// hand only has its time cleared; an org post is checked as its writer. Run: npm run test:scheduled-posts-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore, type DocumentData } from "firebase-admin/firestore";
import { publishScheduledNotes, type ScheduleDeps } from "../../lib/scheduled-posts-server";
import { ContentCheckError } from "../../lib/content-checks";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date();
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();

const calls = { gate: [] as string[], bells: [] as { uid: string; message: string; type: string }[], followers: [] as string[], mentions: [] as string[], hooks: [] as string[] };
const deps: ScheduleDeps = {
  gate: (async (_db: Firestore, uid: string, n: DocumentData) => {
    calls.gate.push(`${uid}:${n.title}`);
    if (String(n.content).includes("BAD")) throw new ContentCheckError(422, { outcome: "blocked", title: "This can't be published", message: "It looks like it breaks the community rules." });
    return { status: "pass" };
  }) as unknown as ScheduleDeps["gate"],
  bell: async (b) => { calls.bells.push({ uid: String(b.uid), message: b.message, type: b.type }); },
  followers: async (_db, id) => { calls.followers.push(id); return { sent: 1 }; },
  mentions: async (_db, s) => { calls.mentions.push(s.sourceId); return { sent: 1 }; },
  webhook: async (uid, ev) => { calls.hooks.push(`${uid}:${ev}`); },
};

(async () => {
  const base = { authorUid: "w1", author: "Ada", authorUsername: "ada", status: "draft", date: ago(60 * 24), content: "Hello", slug: "x" };
  await db.doc("notes/due").set({ ...base, title: "Due", slug: "due", content: "Hi @bola", publishAt: ago(1) });
  await db.doc("notes/later").set({ ...base, title: "Later", slug: "later", publishAt: new Date(now.getTime() + 3_600_000).toISOString() });
  await db.doc("notes/bad").set({ ...base, title: "Bad", slug: "bad", content: "BAD words", publishAt: ago(5) });
  await db.doc("notes/done").set({ ...base, title: "Done", slug: "done", status: "published", publishAt: ago(10) });
  await db.doc("notes/org").set({ ...base, authorUid: "org1", writerUid: "w2", title: "Org", slug: "org", publishAt: ago(2) });
  await db.doc("notes/plain").set({ ...base, title: "Plain", slug: "plain" });

  const r = await publishScheduledNotes(db, now, deps);
  assert.deepEqual(r, { published: 2, stopped: 1, skipped: 1 });

  const due = (await db.doc("notes/due").get()).data()!;
  assert.equal(due.status, "published");
  assert.equal(due.date, now.toISOString());
  assert.equal(due.publishAt, undefined);
  assert.equal(due.publishingAt, undefined);
  assert.ok(calls.bells.some((b) => b.uid === "w1" && /“Due” is published/.test(b.message)));
  assert.deepEqual(calls.followers.sort(), ["due", "org"]);
  assert.deepEqual(calls.mentions, ["due"]); // only the one with an @
  assert.deepEqual(calls.hooks.sort(), ["org1:post.published", "w1:post.published"]);

  // An org post is checked as the team member who wrote it, and its writer is told.
  assert.ok(calls.gate.includes("w2:Org"));
  assert.ok(calls.bells.some((b) => b.uid === "w2" && /“Org” is published/.test(b.message)));
  assert.equal((await db.doc("notes/org").get()).data()!.status, "published");

  // Stopped by the content check: still a draft, the reason kept, not tried again.
  const bad = (await db.doc("notes/bad").get()).data()!;
  assert.equal(bad.status, "draft");
  assert.equal(bad.publishAt, undefined);
  assert.match(bad.scheduleError, /community rules/);
  assert.ok(calls.bells.some((b) => b.uid === "w1" && b.type === "content_check" && /still a draft/.test(b.message)));

  // Not due yet, and published by hand before its time.
  const later = (await db.doc("notes/later").get()).data()!;
  assert.equal(later.status, "draft");
  assert.ok(later.publishAt);
  const done = (await db.doc("notes/done").get()).data()!;
  assert.equal(done.status, "published");
  assert.equal(done.publishAt, undefined);
  assert.equal(calls.gate.includes("w1:Done"), false);
  assert.equal((await db.doc("notes/plain").get()).data()!.status, "draft");

  // Running again changes nothing and tells nobody twice.
  const before = { ...calls, bells: calls.bells.length, followers: calls.followers.length };
  assert.deepEqual(await publishScheduledNotes(db, now, deps), { published: 0, stopped: 0, skipped: 0 });
  assert.equal(calls.bells.length, before.bells);
  assert.equal(calls.followers.length, before.followers);

  // Its time comes: the later one is published on a later run.
  assert.deepEqual(await publishScheduledNotes(db, new Date(now.getTime() + 2 * 3_600_000), deps), { published: 1, stopped: 0, skipped: 0 });
  assert.equal((await db.doc("notes/later").get()).data()!.status, "published");

  // A checker that can't answer (not a content-check error) leaves it for the next run.
  await db.doc("notes/flaky").set({ ...base, title: "Flaky", slug: "flaky", publishAt: ago(1) });
  const flaky: ScheduleDeps = { ...deps, gate: (async () => { throw new Error("timeout"); }) as unknown as ScheduleDeps["gate"] };
  assert.deepEqual(await publishScheduledNotes(db, now, flaky), { published: 0, stopped: 0, skipped: 1 });
  const f = (await db.doc("notes/flaky").get()).data()!;
  assert.equal(f.status, "draft");
  assert.ok(f.publishAt);
  assert.equal(f.publishingAt, undefined);
  assert.deepEqual(await publishScheduledNotes(db, now, deps), { published: 1, stopped: 0, skipped: 0 });

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
