// Switching to an organisation you help run (lib/acting-as-server.ts) against the Firestore emulator: who may switch (admins and
// writers of an organisation whose plan has team publishing; not staff, not outsiders, not a suspended or downgraded organisation),
// and a journal comment posted while switched (shown as the organisation, the member kept in postedBy, the journal's author told
// in the organisation's name). Run: npm run test:team-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { canActFor } from "../../lib/acting-as-server";
import { postComment } from "../../lib/comments-server";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, re: RegExp) => { await assert.rejects(p, (e: unknown) => e instanceof Error && re.test(e.message)); };

(async () => {
  const org = "org_clickam1", ada = "u_ada_admin", wale = "u_wale_writer", sam = "u_sam_staff", tola = "u_tola_out", author = "u_author1";
  await Promise.all([
    db.doc(`users/${org}`).set({ username: "clickam", displayName: "ClickAM Nigeria Ltd", avatar: "https://x/a.png", accountKind: "organisation", accountTier: "business" }),
    ...[ada, wale, sam, tola, author].map((u) => db.doc(`users/${u}`).set({ username: u.slice(2), displayName: u.slice(2), avatar: "" })),
    db.doc(`orgMembers/${org}_${ada}`).set({ orgUid: org, memberUid: ada, role: "admin" }),
    db.doc(`orgMembers/${org}_${wale}`).set({ orgUid: org, memberUid: wale, role: "writer" }),
    db.doc(`orgMembers/${org}_${sam}`).set({ orgUid: org, memberUid: sam, role: "staff" }),
    db.doc("notes/n_acting1").set({ title: "Our launch", slug: "our-launch", status: "published", authorUid: author, authorUsername: "author1" }),
  ]);

  assert.equal(await canActFor(db, ada, ""), null);
  assert.equal(await canActFor(db, ada, ada), null);
  const a = await canActFor(db, ada, org);
  assert.equal(a?.username, "clickam"); assert.equal(a?.role, "admin"); assert.equal(a?.by.uid, ada);
  assert.equal((await canActFor(db, wale, org))?.role, "writer");
  await fails(canActFor(db, sam, org), /admin or writer/);
  await fails(canActFor(db, tola, org), /admin or writer/);
  await fails(canActFor(db, ada, "bad uid!"), /Switch back/);
  await db.doc(`users/${org}`).update({ accountTier: "standard" });
  await fails(canActFor(db, ada, org), /plan/);
  await db.doc(`users/${org}`).update({ accountTier: "business", suspended: true });
  await fails(canActFor(db, ada, org), /can't be used/);
  await db.doc(`users/${org}`).update({ suspended: false });
  console.log("who may switch ok");

  const { id } = await postComment(db, wale, { noteId: "n_acting1", content: "Congratulations from all of us" }, false, await canActFor(db, wale, org));
  const c = (await db.doc(`notes/n_acting1/comments/${id}`).get()).data()!;
  assert.equal(c.authorUsername, "clickam"); assert.equal(c.authorDisplayName, "ClickAM Nigeria Ltd");
  assert.equal(c.authorUid, wale); assert.equal(c.asOrgUid, org); assert.equal(c.postedBy.uid, wale);
  const bell = (await db.collection("notifications").where("recipientUid", "==", author).where("type", "==", "comment").get()).docs[0]?.data();
  assert.match(String(bell?.message), /^ClickAM Nigeria Ltd commented/);
  const mine = (await postComment(db, ada, { noteId: "n_acting1", content: "And from me" }, false, null));
  assert.equal((await db.doc(`notes/n_acting1/comments/${mine.id}`).get()).data()!.authorUsername, "ada_admin");
  console.log("comment as the organisation ok");
  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
