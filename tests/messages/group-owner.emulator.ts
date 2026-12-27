// Owning, handing over and deleting a group chat (lib/group-owner-server.ts, lib/groups-server.ts) against the Firestore emulator: only the
// owner deletes or hands over, the old owner can't, and a deleted group takes its messages, files, kept copies and scheduled calls with it.
// Part of npm run test:messages → "GROUP OWNER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { MessageError, getThread } from "../../lib/messages-server";
import { banGroupMember, createGroup, removeGroupMember, sendGroupMessage, setGroupAdmin } from "../../lib/groups-server";
import { deleteGroup, eraseGroupChat, makeGroupOwner, sweepDeletedGroups } from "../../lib/group-owner-server";
import { keepMessage } from "../../lib/message-forward";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof MessageError && e.status === status && (!re || re.test(e.message)) ? true : (console.error(e), false));
const quiet = async () => {};
const deps = { isAdmin: async () => false, push: async () => 0 };
const bells = async (uid: string) => (await db.collection("notifications").where("recipientUid", "==", uid).get()).docs.map((d) => String(d.data().message));
const has = async (path: string) => (await db.doc(path).get()).exists;

(async () => {
  for (const u of ["goada", "gotunde", "gozainab", "gokofi"]) await db.doc(`users/${u}`).set({ username: u, displayName: `${u.slice(2)} P` });
  for (const u of ["gotunde", "gozainab", "gokofi"]) await db.doc(`follows/${u}_goada`).set({ at: "2026-12-01T00:00:00Z" });
  const t0 = new Date("2026-12-27T10:00:00Z");
  const { id } = await createGroup(db, "goada", { title: "Friday tutorial", memberUids: ["gotunde", "gozainab", "gokofi"] }, t0, deps);
  const owner = async () => (await getThread(db, "gozainab", id)).group!.ownerUid;
  assert.equal(await owner(), "goada", "whoever makes it owns it");

  // Other admins can't take the owner out, and nobody but the owner deletes it or hands it over.
  await setGroupAdmin(db, "goada", id, "gotunde", true);
  await rejects(removeGroupMember(db, "gotunde", id, "goada"), 403, /owner/);
  await rejects(banGroupMember(db, "gotunde", id, "goada", true), 403, /owner/);
  await rejects(setGroupAdmin(db, "gotunde", id, "goada", false), 403, /owner/);
  await rejects(deleteGroup(db, "gotunde", id, "Friday tutorial"), 403, /owner/);
  await rejects(makeGroupOwner(db, "gotunde", id, "gotunde"), 400);
  await rejects(makeGroupOwner(db, "gotunde", id, "gokofi"), 403, /owner/);
  await rejects(deleteGroup(db, "stranger", id, "Friday tutorial"), 404);
  await rejects(removeGroupMember(db, "goada", id, "goada"), 409, /takes over/);

  // Handing over: straight away, to a member. The old owner stays an admin and can't delete it or take it back.
  await rejects(makeGroupOwner(db, "goada", id, "nobody"), 404);
  await makeGroupOwner(db, "goada", id, "gozainab", t0);
  assert.equal(await owner(), "gozainab");
  const g = (await getThread(db, "goada", id)).group!;
  assert.ok(g.adminUids.includes("goada") && g.adminUids.includes("gozainab"));
  assert.ok((await bells("gozainab")).some((m) => /made you the owner of the group Friday tutorial/.test(m)));
  await rejects(deleteGroup(db, "goada", id, "Friday tutorial"), 403, /owner/);
  await rejects(makeGroupOwner(db, "goada", id, "goada"), 400);
  await removeGroupMember(db, "goada", id, "goada"); // and can leave
  assert.equal(await owner(), "gozainab");

  // Deleting: the name typed (capitals, spaces and curly quotes don't matter), then everything in it goes.
  const m1 = await sendGroupMessage(db, "gotunde", id, { text: "See you there" }, t0, quiet, deps);
  await db.doc(`conversations/${id}/messages/photo1`).set({ from: "gokofi", text: "", createdAt: t0.toISOString(), attachments: [{ key: "messages/gokofi/a.webp", name: "a.webp", size: 1, type: "image/webp", kind: "image" }] });
  await keepMessage(db, "gokofi", id, m1.messageId, true, t0);
  await db.doc("scheduledCalls/goc1").set({ cid: id, startsAt: "2027-01-02T10:00:00Z" });
  await db.doc("scheduledCalls/goc2").set({ cid: "another", startsAt: "2027-01-02T10:00:00Z" });
  await db.doc("groupCalls/golive").set({ cid: id, kind: "audio", title: "Friday tutorial", startedBy: "gokofi", startedByName: "Kofi", memberUids: ["gokofi"], joined: {}, status: "live", createdAt: t0.toISOString() });
  await db.doc(`conversations/${id}`).update({ liveCall: { id: "golive", kind: "audio" } });
  await db.doc("reports/gor1").set({ kind: "conversation", targetId: id, evidence: { messages: [{ text: "See you there" }] } });
  await rejects(deleteGroup(db, "gozainab", id, ""), 400, /Friday tutorial/);
  await rejects(deleteGroup(db, "gozainab", id, "Friday"), 400);
  assert.ok(await has(`conversations/${id}`), "a wrong name deletes nothing");
  const files: string[] = [];
  await deleteGroup(db, "gozainab", id, "  friday   Tutorial ", async (k) => { files.push(k); }, t0);
  await rejects(getThread(db, "gozainab", id), 404);
  assert.equal((await db.collection(`conversations/${id}/messages`).get()).size, 0);
  assert.deepEqual(files, ["messages/gokofi/a.webp"]);
  assert.equal(await has(`keptMessages/gokofi_${m1.messageId}`), false, "kept copies go too");
  assert.equal(await has("scheduledCalls/goc1"), false); assert.ok(await has("scheduledCalls/goc2"), "another chat's call stays");
  assert.equal((await db.doc("groupCalls/golive").get()).data()!.status, "ended");
  assert.ok(await has("reports/gor1"), "reports stay with the team");
  assert.equal(await has(`deletedGroups/${id}`), false, "nothing left to clear");
  for (const u of ["gotunde", "gokofi"]) assert.ok((await bells(u)).some((m) => /^zainab P deleted the group Friday tutorial\.$/.test(m)), u);
  assert.ok(!(await bells("gozainab")).some((m) => /deleted the group/.test(m)), "not the person who did it");
  await rejects(sendGroupMessage(db, "gotunde", id, { text: "Hello?" }, t0, quiet, deps), 404);

  // Rooms that aren't a member's own group have no owner: a team room, a meeting, an interview.
  for (const [rid, extra] of [["team_x", { scope: "team" }], ["meeting_x", { meetingId: "m1" }], ["interview_x", { interviewId: "i1" }]] as const) {
    await db.doc(`conversations/${rid}`).set({ kind: "group", title: "Room", participants: ["goada", "gokofi"], adminUids: ["goada"], createdBy: "goada", createdAt: "x", ...(extra as Record<string, string>) });
    assert.equal((await getThread(db, "goada", rid)).group!.ownerUid, "");
    await rejects(deleteGroup(db, "goada", rid, "Room"), 400);
  }
  // A group whose maker left before owners existed: no one can delete it, and an admin still can't.
  await db.doc("conversations/g_old").set({ kind: "group", scope: "public", title: "Old", participants: ["gotunde", "gokofi"], adminUids: ["gotunde"], createdBy: "goada", createdAt: "x", unread: {} });
  await rejects(deleteGroup(db, "gotunde", "g_old", "Old"), 403);

  // The same group made again right after deleting it is a new one, not a link to the deleted one.
  const again = await createGroup(db, "goada", { title: "Friday tutorial", memberUids: ["gotunde", "gozainab", "gokofi"] }, new Date(t0.getTime() + 30_000), deps);
  assert.notEqual(again.id, id);

  // The last person out clears it, and a clearing cut short is finished by the cron. A group that's still there is never cleared.
  const solo = await createGroup(db, "goada", { title: "Two of us", memberUids: ["gotunde"] }, t0, deps);
  await sendGroupMessage(db, "goada", solo.id, { text: "Hi" }, t0, quiet, deps);
  await removeGroupMember(db, "goada", solo.id, "gotunde");
  await removeGroupMember(db, "goada", solo.id, "goada");
  assert.equal((await db.collection(`conversations/${solo.id}/messages`).get()).size, 0);
  await db.doc("conversations/g_cut/messages/m1").set({ from: "goada", text: "left behind", createdAt: "x" });
  await db.doc("deletedGroups/g_cut").set({ at: t0.toISOString() });
  assert.equal(await sweepDeletedGroups(db, undefined, new Date(t0.getTime() + 5 * 60_000)), 0, "not while it may still be running");
  assert.equal(await sweepDeletedGroups(db, undefined, new Date(t0.getTime() + 15 * 60_000)), 1);
  assert.equal(await has("conversations/g_cut/messages/m1"), false);
  // Out of time: the group is gone for everyone, its record stays, and the cron goes on from there.
  await db.doc("conversations/g_late/messages/m1").set({ from: "goada", text: "x", createdAt: "x" });
  await db.doc("deletedGroups/g_late").set({ at: t0.toISOString() });
  await eraseGroupChat(db, "g_late", undefined, Date.now() - 1);
  assert.ok(await has("deletedGroups/g_late"));
  assert.equal(await sweepDeletedGroups(db, undefined, new Date(t0.getTime() + 15 * 60_000)), 1);
  assert.equal(await has("deletedGroups/g_late") || await has("conversations/g_late/messages/m1"), false);
  await eraseGroupChat(db, again.id);
  assert.ok(await has(`conversations/${again.id}`));

  console.log("GROUP OWNER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
