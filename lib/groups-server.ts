import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { randomBytes } from "crypto";
import { GROUP_MEMBERS_MAX, GROUP_TITLE_MAX, MESSAGE_MAX, attachmentLabel, newGroupId, packCodesIn, type GroupInfo, type GroupScope } from "./messages-rules";
import { lockedPackIn } from "./emoji-packs";
import { effectiveTier } from "./effective-tier";
import { dropKept } from "./message-kept";
import { MessageError, claimAttachments, contactCardToSend, groupInfoOf, mutedAmong, quoteOf, type FileDeps, type Notify, type SendInput } from "./messages-server";
import { contactCardPreview } from "./contact-card";
import { notifyBell } from "./email";
import { getAdminApp, getAdminDb } from "./firebase-admin";
import { groupMembersMaxOn } from "./election-coverage";
import { isElectionGroup } from "./election-coverage-server";
import { r2PublicUrl } from "./r2";
import { sendPush, type PushPayload } from "./push-server";
import { stickerById } from "./stickers";
import { isAutoFollowed } from "./journals-directory";
import { expiryFor } from "./disappearing";

// Group chats. A group is a `conversations` document with kind "group": a title, its members (`participants`, so the same live listeners and
// security rules as direct messages apply), its admins and a scope. Clients never write; every change goes through here.
//   public: any member's group. You can only add people you follow or who follow you, who haven't blocked you.
//   team:   a staff room or meeting, created from the team hub; only people with the admin claim can be in it.

export type GroupDeps = {
  isAdmin: (uid: string) => Promise<boolean>; // does this account carry the admin claim (injected so it can be tested)
  push: (uid: string, payload: PushPayload) => Promise<number>;
};
const defaultDeps = (): GroupDeps => ({
  isAdmin: async (uid) => (await getAuth(getAdminApp()).getUser(uid).catch(() => null))?.customClaims?.admin === true,
  push: async (uid, payload) => sendPush(getAdminDb(), uid, payload),
});

const cleanTitle = (t: unknown) => {
  const title = String(t ?? "").trim().replace(/\s+/g, " ").slice(0, GROUP_TITLE_MAX);
  if (!title) throw new MessageError(400, "Give the group a name.");
  return title;
};

// Who may be added by this person (public groups): exists, not suspended, hasn't blocked them, and the two are connected by a follow.
async function checkAddable(db: Firestore, adder: { uid: string; username: string }, uids: string[]) {
  const docs = uids.length ? await db.getAll(...uids.map((u) => db.doc(`users/${u}`))) : [];
  for (const d of docs) {
    const u = d.data();
    if (!d.exists || u?.suspended === true) throw new MessageError(404, "One of those members wasn't found.");
    const [blocked, theyFollow, iFollow] = await Promise.all([
      db.doc(`dmBlocks/${d.id}_${adder.uid}`).get(),
      db.doc(`follows/${d.id}_${adder.username}`).get(),
      db.doc(`follows/${adder.uid}_${String(u?.username ?? "-")}`).get(),
    ]);
    if (blocked.exists) throw new MessageError(404, "One of those members wasn't found.");
    // Teen mode (Naija Exam Prep): an under-18 joins a group only when they follow the person adding them.
    if ((u?.teen === true || u?.keepDmFollowers === true) && !theyFollow.exists) throw new MessageError(403, `${u?.displayName ?? "That member"} can only be added by people they follow.`);
    if (!theyFollow.exists && !iFollow.exists && !isAutoFollowed(adder.username) && !isAutoFollowed(String(u?.username ?? ""))) throw new MessageError(403, `You can add people you follow or who follow you. ${u?.displayName ?? "That member"} is neither.`);
  }
}

async function userOf(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u) throw new MessageError(404, "Your account wasn't found.");
  if (u.suspended === true) throw new MessageError(403, "Your account can't do that right now.");
  return { uid, username: String(u.username ?? ""), displayName: String(u.displayName ?? "A member"), tier: effectiveTier({ username: String(u.username ?? ""), role: u.role, accountTier: u.accountTier }) };
}

const GROUP_REPEAT_MS = 2 * 60_000;

export async function createGroup(
  db: Firestore, creatorUid: string, input: { title: unknown; memberUids: unknown; scope?: GroupScope; meetingId?: string; id?: string },
  now = new Date(), deps: GroupDeps = defaultDeps(),
): Promise<{ id: string }> {
  const scope: GroupScope = input.scope === "team" ? "team" : "public";
  const title = cleanTitle(input.title);
  const me = await userOf(db, creatorUid);
  const members = Array.from(new Set((Array.isArray(input.memberUids) ? input.memberUids : []).map(String).filter((u) => u && u !== creatorUid)));
  if (members.length + 1 > GROUP_MEMBERS_MAX) throw new MessageError(413, `A group can have up to ${GROUP_MEMBERS_MAX} members.`);
  if (scope === "team") {
    for (const u of [creatorUid, ...members]) if (!(await deps.isAdmin(u))) throw new MessageError(403, "Team rooms are for the team only.");
  } else {
    if (!members.length) throw new MessageError(400, "Add at least one person.");
    await checkAddable(db, me, members);
  }
  const createdAt = now.toISOString();
  const everyone = [creatorUid, ...members];
  const doc = (id: string) => ({
    kind: "group", scope, title, participants: everyone, adminUids: [creatorUid], createdBy: creatorUid, createdAt, lastMessageAt: createdAt,
    unread: Object.fromEntries(everyone.map((u) => [u, 0])),
    ...(input.meetingId ? { meetingId: input.meetingId } : {}),
  });
  if (input.id) { await db.doc(`conversations/${input.id}`).set(doc(input.id)); return { id: input.id }; }
  // The same group asked for twice within two minutes (a double tap, or a slow connection sending it again) opens the first one.
  const key = `${title.toLowerCase()}|${[...members].sort().join(",")}`;
  const lastRef = db.doc(`groupCreates/${creatorUid}`);
  return db.runTransaction(async (t) => {
    const last = (await t.get(lastRef)).data();
    if (last && last.key === key && now.getTime() - Date.parse(String(last.at)) < GROUP_REPEAT_MS && (await t.get(db.doc(`conversations/${last.id}`))).exists) return { id: String(last.id) };
    const id = newGroupId(randomBytes(8).toString("hex"));
    t.set(db.doc(`conversations/${id}`), doc(id));
    t.set(lastRef, { key, id, at: createdAt });
    return { id };
  });
}

async function groupOf(db: Firestore, cid: string, uid: string) {
  const ref = db.doc(`conversations/${cid}`);
  const c = (await ref.get()).data();
  if (!c || c.kind !== "group" || !(c.participants as string[]).includes(uid)) throw new MessageError(404, "That group wasn't found.");
  return { ref, c, info: groupInfoOf(c) };
}
const requireAdmin = (info: GroupInfo, uid: string) => {
  if (!info.adminUids.includes(uid)) throw new MessageError(403, "Only a group admin can do that.");
};

export async function sendGroupMessage(
  db: Firestore, fromUid: string, cid: string, input: SendInput, now = new Date(), notify: Notify = notifyBell,
  deps: GroupDeps = defaultDeps(), files?: FileDeps,
): Promise<{ conversationId: string; messageId: string }> {
  const text = String(input.text ?? "").trim();
  const ids = Array.isArray(input.attachmentIds) ? input.attachmentIds.map(String) : [];
  const sticker = input.sticker ? String(input.sticker) : "";
  if (sticker && !stickerById(sticker)) throw new MessageError(400, "That sticker isn't available.");
  const card = await contactCardToSend(db, input, !!(text || ids.length || sticker));
  if (!text && !ids.length && !sticker && !card) throw new MessageError(400, "Write a message first.");
  if (text.length > MESSAGE_MAX) throw new MessageError(413, `Messages can be up to ${MESSAGE_MAX} characters.`);
  const me = await userOf(db, fromUid);
  const locked = lockedPackIn(text, me.tier, packCodesIn);
  if (locked) throw new MessageError(403, `The ${locked.name} emojis come with Pro, Business and Enterprise. Unlock them on the Pricing page.`);
  const { ref, c, info } = await groupOf(db, cid, fromUid);
  if (info.sendLocked && !info.adminUids.includes(fromUid)) throw new MessageError(403, "Only group admins can send messages in this group right now.");

  const attachments = ids.length ? await claimAttachments(db, fromUid, ids, files) : [];
  const preview = (text || (attachments.length ? attachmentLabel(attachments) : card ? contactCardPreview(card.name) : "🖼 Sticker")).slice(0, 120);
  const replyTo = input.replyToId ? await quoteOf(db, cid, String(input.replyToId)) : undefined;
  const messageId = `${String(now.getTime()).padStart(13, "0")}_${randomBytes(4).toString("hex")}`;
  const createdAt = now.toISOString();
  const others = (c.participants as string[]).filter((u) => u !== fromUid);

  const wasQuiet: string[] = []; // members with nothing unread before this message: they get the bell and push
  await db.runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data();
    if (!fresh || !(fresh.participants as string[]).includes(fromUid)) throw new MessageError(404, "That group wasn't found.");
    if (fresh.sendLocked === true && !((fresh.adminUids as string[] | undefined) ?? []).includes(fromUid)) throw new MessageError(403, "Only group admins can send messages in this group right now.");
    for (const u of fresh.participants as string[]) if (u !== fromUid && ((fresh.unread?.[u] as number | undefined) ?? 0) === 0) wasQuiet.push(u);
    const expireAt = expiryFor(fresh, now); // disappearing messages (lib/disappearing.ts)
    t.set(ref.collection("messages").doc(messageId), { from: fromUid, text, createdAt, ...(expireAt ? { expireAt } : {}), ...(attachments.length ? { attachments } : {}), ...(sticker ? { sticker } : {}), ...(card ? { contactCard: card.uid } : {}), ...(replyTo ? { replyTo } : {}), ...(input.forwarded ? { forwarded: true } : {}), ...(input.scheduledCall ? { scheduledCall: input.scheduledCall } : {}) });
    const patch: Record<string, unknown> = { lastMessage: { from: fromUid, fromName: me.displayName, text: preview, at: createdAt }, lastMessageAt: createdAt, [`unread.${fromUid}`]: 0 };
    for (const u of others) patch[`unread.${u}`] = FieldValue.increment(1);
    t.update(ref, patch);
  });
  for (const id of ids) await db.doc(`messageUploads/${id}`).update({ used: true }).catch(() => {});
  // One bell and one push per member when a burst starts, never carrying what was written.
  const muted = await mutedAmong(db, wasQuiet, cid);
  await Promise.all(wasQuiet.filter((u) => !muted.has(u)).map(async (u) => {
    await notify({ uid: u, type: "message", linkHref: `/messages/${cid}`, message: `${me.displayName} in ${info.title}` }).catch(() => {});
    await deps.push(u, { title: info.title, body: me.displayName, url: `/messages/${cid}` }).catch(() => 0);
  }));
  return { conversationId: cid, messageId };
}

// ---- group picture, who may send, and bans (public groups; admins only) ----

// The picture is uploaded the usual way (the avatar upload) and the address handed here; it must be one of the admin's own uploads.
export async function setGroupAvatar(db: Firestore, uid: string, cid: string, url: unknown): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (info.scope === "team") throw new MessageError(400, "The team room keeps the #NotesApp look.");
  const u = String(url ?? "");
  if (!u) { await ref.update({ avatar: FieldValue.delete() }); return; }
  if (!u.startsWith(r2PublicUrl(`avatars/${uid}/`)) || u.length > 400) throw new MessageError(400, "Upload the picture first, then save it.");
  await ref.update({ avatar: u });
}

// Off: only admins can write; everyone else can still read. On: anyone in the group can write.
export async function setSendLocked(db: Firestore, uid: string, cid: string, locked: boolean): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (info.scope === "team") throw new MessageError(400, "The team room is always open to the team.");
  await ref.update({ sendLocked: locked });
}

// Ban removes someone and stops them being added again; unban only lifts that (they have to be added back). Admins can't be banned (make them a member first).
export async function banGroupMember(db: Firestore, uid: string, cid: string, targetUid: string, ban: boolean): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (info.scope === "team") throw new MessageError(400, "The team room follows the team automatically.");
  if (targetUid === uid) throw new MessageError(400, "You can't ban yourself.");
  if (!ban) { await ref.update({ bannedUids: FieldValue.arrayRemove(targetUid) }); return; }
  if (targetUid === info.ownerUid) throw new MessageError(403, "The group's owner can't be banned.");
  if (info.adminUids.includes(targetUid)) throw new MessageError(400, "Remove their admin role first, then ban them.");
  const left = info.memberUids.filter((u) => u !== targetUid);
  await ref.update({
    bannedUids: FieldValue.arrayUnion(targetUid), participants: left, [`unread.${targetUid}`]: FieldValue.delete(), [`readMarker.${targetUid}`]: FieldValue.delete(),
  });
}

// Takes one message out of a conversation: its text, files and sticker go, and a "removed" line stays in its place (so the thread still
// reads in order). Quotes of it in replies, and the inbox preview if it was the last message, are updated too. Used by group admins and
// by #NotesApp staff acting on a report.
export async function wipeMessage(db: Firestore, cid: string, messageId: string, by: "admin" | "notesapp", deleteFile: (key: string) => Promise<void> = async () => {}, now = new Date()): Promise<boolean> {
  if (!messageId || messageId.includes("/")) throw new MessageError(400, "Choose a message.");
  const convRef = db.doc(`conversations/${cid}`);
  const ref = convRef.collection("messages").doc(messageId);
  const m = (await ref.get()).data();
  if (!m) throw new MessageError(404, "That message wasn't found.");
  if (m.removed || m.call) return false;
  for (const f of (m.attachments as { key: string }[] | undefined) ?? []) await deleteFile(String(f.key)).catch(() => {});
  const at = now.toISOString();
  await ref.update({ text: "", removed: { by, at }, attachments: FieldValue.delete(), sticker: FieldValue.delete(), contactCard: FieldValue.delete(), momentRef: FieldValue.delete(), replyTo: FieldValue.delete(), reactions: FieldValue.delete() });
  await dropKept(db, ref.id).catch(() => {}); // kept copies go with it
  const label = by === "admin" ? "Message removed by a group admin" : "Message removed by #NotesApp";
  const quotes = await convRef.collection("messages").where("replyTo.id", "==", messageId).get();
  for (const q of quotes.docs) await q.ref.update({ "replyTo.text": label }).catch(() => {});
  const conv = (await convRef.get()).data();
  if (conv?.lastMessage && conv.lastMessage.at === m.createdAt && conv.lastMessage.from === m.from) await convRef.update({ "lastMessage.text": `🚫 ${label}` });
  return true;
}

// A group admin removes a message (anyone's, their own included).
export async function removeGroupMessage(db: Firestore, uid: string, cid: string, messageId: string, deleteFile?: (key: string) => Promise<void>, now = new Date()): Promise<void> {
  const { info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  await wipeMessage(db, cid, messageId, "admin", deleteFile, now);
}

export type MemberInfo = { uid: string; username: string; displayName: string; avatar: string; admin: boolean };
export async function bannedMembers(db: Firestore, info: GroupInfo): Promise<MemberInfo[]> {
  const ids = info.bannedUids ?? [];
  if (!ids.length) return [];
  const docs = await db.getAll(...ids.map((u) => db.doc(`users/${u}`)));
  return docs.map((d) => ({ uid: d.id, username: d.data()?.username ?? "", displayName: d.data()?.displayName ?? "Member", avatar: d.data()?.avatar ?? "", admin: false }));
}

export async function groupMembers(db: Firestore, info: GroupInfo): Promise<MemberInfo[]> {
  const docs = await db.getAll(...info.memberUids.map((u) => db.doc(`users/${u}`)));
  return docs.map((d) => ({ uid: d.id, username: d.data()?.username ?? "", displayName: d.data()?.displayName ?? "Member", avatar: d.data()?.avatar ?? "", admin: info.adminUids.includes(d.id) }));
}

export async function renameGroup(db: Firestore, uid: string, cid: string, title: unknown): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (info.scope === "team" && info.meetingId) throw new MessageError(400, "A meeting takes its name from the team hub.");
  await ref.update({ title: cleanTitle(title) });
}

export async function addGroupMembers(db: Firestore, uid: string, cid: string, newUids: unknown): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (info.scope === "team") throw new MessageError(400, "The team room is kept in step with the team automatically.");
  const add = Array.from(new Set((Array.isArray(newUids) ? newUids : []).map(String).filter((u) => u && !info.memberUids.includes(u))));
  if (add.some((u) => (info.bannedUids ?? []).includes(u))) throw new MessageError(403, "Someone you're adding is banned from this group. Unban them first.");
  if (!add.length) return;
  // A group on the election list holds more while the dates run (lib/election-coverage.ts); nobody is removed when they end.
  const most = info.memberUids.length + add.length > GROUP_MEMBERS_MAX ? groupMembersMaxOn(await isElectionGroup(db, cid)) : GROUP_MEMBERS_MAX;
  if (info.memberUids.length + add.length > most) throw new MessageError(413, `A group can have up to ${most} members.`);
  await checkAddable(db, await userOf(db, uid), add);
  await ref.update({ participants: FieldValue.arrayUnion(...add), ...Object.fromEntries(add.map((u) => [`unread.${u}`, 0])) });
}

// An admin removes someone, or anyone leaves. A group always keeps an admin (the longest-standing member takes over), and an empty group is deleted.
// Nobody removes the owner, and an owner with others still in the group hands it over or deletes it before leaving (lib/group-owner-server.ts).
export async function removeGroupMember(db: Firestore, uid: string, cid: string, targetUid: string, deleteFile?: (key: string) => Promise<void>, now = new Date()): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  if (info.scope === "team") throw new MessageError(400, "The team room is kept in step with the team automatically.");
  if (targetUid !== uid) requireAdmin(info, uid);
  if (!info.memberUids.includes(targetUid)) return;
  if (targetUid === info.ownerUid && targetUid !== uid) throw new MessageError(403, "The group's owner can't be removed.");
  const left = info.memberUids.filter((u) => u !== targetUid);
  if (!left.length) { const { eraseEmptyGroup } = await import("./group-owner-server"); await eraseEmptyGroup(db, cid, deleteFile, now); return; }
  if (targetUid === info.ownerUid) throw new MessageError(409, "You own this group. Choose who takes over, or delete it, before you leave.");
  let admins = info.adminUids.filter((u) => u !== targetUid);
  if (!admins.length) admins = [left[0]];
  await ref.update({ participants: left, adminUids: admins, [`unread.${targetUid}`]: FieldValue.delete(), [`readMarker.${targetUid}`]: FieldValue.delete() });
}

export async function setGroupAdmin(db: Firestore, uid: string, cid: string, targetUid: string, admin: boolean): Promise<void> {
  const { ref, info } = await groupOf(db, cid, uid);
  requireAdmin(info, uid);
  if (!info.memberUids.includes(targetUid)) throw new MessageError(404, "That member isn't in the group.");
  if (!admin && targetUid === info.ownerUid) throw new MessageError(403, "The group's owner is always an admin.");
  if (!admin && info.adminUids.length <= 1) throw new MessageError(400, "A group needs at least one admin.");
  await ref.update({ adminUids: admin ? FieldValue.arrayUnion(targetUid) : FieldValue.arrayRemove(targetUid) });
}

// Team rooms: the standing "Team room" (everyone with the admin claim) and one room per meeting. Kept in step with who is on the team.
export const TEAM_ROOM_ID = "team_room";
export async function syncTeamRoom(db: Firestore, ownerUid: string, teamUids: string[], now = new Date(), deps: GroupDeps = defaultDeps()): Promise<string> {
  const ref = db.doc(`conversations/${TEAM_ROOM_ID}`);
  const snap = await ref.get();
  if (!snap.exists) {
    await createGroup(db, ownerUid, { title: "Team room", memberUids: teamUids, scope: "team", id: TEAM_ROOM_ID }, now, deps);
    return TEAM_ROOM_ID;
  }
  await syncMembers(db, TEAM_ROOM_ID, teamUids);
  return TEAM_ROOM_ID;
}

// Makes a team conversation's members exactly the team (new admins come in with nothing unread; people who lost access go out).
export async function syncMembers(db: Firestore, cid: string, teamUids: string[]): Promise<void> {
  const ref = db.doc(`conversations/${cid}`);
  const c = (await ref.get()).data();
  if (!c) return;
  const current = c.participants as string[];
  const adds = teamUids.filter((u) => !current.includes(u));
  const gone = current.filter((u) => !teamUids.includes(u));
  if (!adds.length && !gone.length) return;
  const admins = ((c.adminUids as string[] | undefined) ?? []).filter((u) => !gone.includes(u));
  await ref.update({
    participants: teamUids,
    adminUids: admins.length ? admins : teamUids.slice(0, 1),
    ...Object.fromEntries(adds.map((u) => [`unread.${u}`, 0])),
    ...Object.fromEntries(gone.flatMap((u) => [[`unread.${u}`, FieldValue.delete()], [`readMarker.${u}`, FieldValue.delete()]])),
  });
}
