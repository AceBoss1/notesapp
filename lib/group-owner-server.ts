import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { nameMatches } from "./confirm-name";
import { GROUP_MEMBERS_MAX, groupOwnerOf } from "./messages-rules";
import { MessageError } from "./messages-server";
import { dropKept } from "./message-kept";
import { endGroupCall } from "./group-calls-server";

// A group chat's owner (Adams, 27 Dec 2026: people can delete a group they made, or one its creator handed to them). The person who made a
// group owns it until they hand it to another member, who can then delete it or hand it on; the old owner stays an admin and can't.
// Deleting takes the group from every member at once (the conversation goes first, so nobody can read or write in it), then clears what was
// in it: messages, their files, copies members kept, and its scheduled calls. deletedGroups/{id} remembers one still being cleared, so the
// cron finishes it if this request is cut short. Reports keep their own copy (lib/reports-server.ts) and stay with the #NotesApp team.

export type DeleteFile = (key: string) => Promise<void>;
const noFiles: DeleteFile = async () => {};
type Person = { name: string; username: string; avatar: string };
export async function personOf(db: Firestore, uid: string): Promise<Person> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  return { name: String(u.displayName || u.username || "A member"), username: String(u.username ?? ""), avatar: String(u.avatar ?? "") };
}
// One bell, as lib/email.ts notifyBell writes it (written here so it can go in the same batch as what it's about).
export const bellDoc = (to: string, type: "message" | "community", message: string, linkHref: string, by: Person, at: string) => ({
  recipientUid: to, type, message: message.slice(0, 280), read: false, createdAt: at, linkHref, actorUsername: by.username, actorDisplayName: by.name, actorAvatar: by.avatar,
});

const groupRef = (db: Firestore, cid: string) => db.doc(`conversations/${cid}`);
function requireOwner(c: FirebaseFirestore.DocumentData | undefined, uid: string, what: string): FirebaseFirestore.DocumentData {
  if (!c || c.kind !== "group" || !(c.participants as string[]).includes(uid)) throw new MessageError(404, "That group wasn't found.");
  if (c.scope === "team" || c.meetingId || c.interviewId) throw new MessageError(400, `This room can't be ${what}.`);
  if (groupOwnerOf(c) !== uid) throw new MessageError(403, `Only the group's owner can ${what === "deleted" ? "delete it" : "hand it over"}.`);
  return c;
}

// The owner makes another member the owner, straight away. The old owner stays an admin.
export async function makeGroupOwner(db: Firestore, uid: string, cid: string, toUid: string, now = new Date()): Promise<void> {
  if (toUid === uid) throw new MessageError(400, "You already own this group.");
  if (!toUid || toUid.includes("/")) throw new MessageError(404, "That member isn't in the group.");
  const by = await personOf(db, uid);
  await db.runTransaction(async (t) => {
    const ref = groupRef(db, cid);
    const c = requireOwner((await t.get(ref)).data(), uid, "handed over");
    const to = (await t.get(db.doc(`users/${toUid}`))).data();
    if (!(c.participants as string[]).includes(toUid) || !to) throw new MessageError(404, "That member isn't in the group.");
    if (to.suspended === true) throw new MessageError(409, `${to.displayName ?? "That member"} can't own a group right now.`);
    t.update(ref, { ownerUid: toUid, adminUids: FieldValue.arrayUnion(uid, toUid) });
    t.set(db.collection("notifications").doc(), bellDoc(toUid, "message", `${by.name} made you the owner of the group ${String(c.title ?? "Group")}.`, `/messages/${cid}`, by, now.toISOString()));
  });
}

// The owner deletes the group, for everyone. They type its name first, so nobody deletes one by mistake.
export async function deleteGroup(db: Firestore, uid: string, cid: string, typedName: unknown, deleteFile: DeleteFile = noFiles, now = new Date()): Promise<void> {
  const by = await personOf(db, uid);
  const call = await db.runTransaction(async (t) => {
    const ref = groupRef(db, cid);
    const c = requireOwner((await t.get(ref)).data(), uid, "deleted");
    const title = String(c.title ?? "Group");
    if (!nameMatches(typedName, title)) throw new MessageError(400, `Type the group's name, ${title}, to delete it.`);
    t.delete(ref);
    t.set(db.doc(`deletedGroups/${cid}`), { at: now.toISOString() });
    for (const u of (c.participants as string[]).slice(0, GROUP_MEMBERS_MAX * 4)) if (u !== uid) t.set(db.collection("notifications").doc(), bellDoc(u, "message", `${by.name} deleted the group ${title}.`, "/messages", by, now.toISOString()));
    return String((c.liveCall as { id?: string } | undefined)?.id ?? "");
  });
  if (call) await endGroupCall(db, call, now).catch((e) => console.error("[groups] call at delete", e)); // anyone still on a call in it is dropped
  await clearNow("group", eraseGroupChat(db, cid, deleteFile, Date.now() + CLEAR_MS));
}

// The last person left: nobody to tell, so it's only cleared.
export async function eraseEmptyGroup(db: Firestore, cid: string, deleteFile: DeleteFile = noFiles, now = new Date()): Promise<void> {
  const b = db.batch();
  b.set(db.doc(`deletedGroups/${cid}`), { at: now.toISOString() });
  b.delete(groupRef(db, cid));
  await b.commit();
  await clearNow("group", eraseGroupChat(db, cid, deleteFile, Date.now() + CLEAR_MS));
}

// By now it's gone for everyone, so clearing what it held never fails the request: it stops after CLEAR_MS, or on an error, and the cron
// goes on from there.
export const CLEAR_MS = 40_000;
export async function clearNow(what: string, clearing: Promise<unknown>): Promise<void> {
  await clearing.catch((e) => console.error(`[${what}] clearing stopped, the cron will finish it`, e));
}

const PAGE = 200;
// Clears what a deleted group held. Safe to run again: each page is gone before the next is read, and the record goes last.
export async function eraseGroupChat(db: Firestore, cid: string, deleteFile: DeleteFile = noFiles, until = Infinity): Promise<void> {
  const ref = groupRef(db, cid);
  if ((await ref.get()).exists) return; // never a group that's still there
  for (let more = true; more;) {
    if (Date.now() > until) return;
    const page = await ref.collection("messages").limit(PAGE).get();
    for (let i = 0; i < page.docs.length; i += 20) {
      await Promise.all(page.docs.slice(i, i + 20).map(async (d) => {
        for (const f of (d.data().attachments as { key?: string }[] | undefined) ?? []) if (f.key) await deleteFile(String(f.key)).catch(() => {});
        await dropKept(db, d.id);
      }));
    }
    if (page.size) { const b = db.batch(); page.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
    more = page.size === PAGE;
  }
  await db.recursiveDelete(ref); // "…typing" marks and anything else under it
  const calls = await db.collection("scheduledCalls").where("cid", "==", cid).limit(400).get();
  if (calls.size) { const b = db.batch(); calls.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
  await db.doc(`deletedGroups/${cid}`).delete();
}

// The cron: groups whose clearing was cut short (started more than 10 minutes ago).
export async function sweepDeletedGroups(db: Firestore, deleteFile: DeleteFile = noFiles, now = new Date()): Promise<number> {
  const due = await db.collection("deletedGroups").where("at", "<", new Date(now.getTime() - 10 * 60_000).toISOString()).limit(5).get();
  for (const d of due.docs) await clearNow("group", eraseGroupChat(db, d.id, deleteFile, Date.now() + CLEAR_MS));
  return due.size;
}
