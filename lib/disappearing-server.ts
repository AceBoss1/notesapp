import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { isKidUid } from "./kids";
import { dropKept } from "./message-kept";
import { MessageError } from "./messages-server";
import { isOfficialUid } from "./official-account";
import { DISAPPEARED_TEXT, isDisappearKey, settingOf, type DisappearKey } from "./disappearing";

// Server-only. Disappearing messages (lib/disappearing.ts): setting the timer on a chat, and the clean-up the 15-minute job runs.

// Someone in a one-to-one chat, or an admin of a group, turns the timer on (after) or off (null). A line in the chat tells everyone.
// Team rooms and #NotesApp's own channel keep their messages.
export async function setDisappear(db: Firestore, uid: string, cid: string, after: unknown, now = new Date()): Promise<{ after: DisappearKey | null }> {
  if (isKidUid(uid)) throw new MessageError(403, "A child profile can't do that.");
  if (!cid || cid.includes("/")) throw new MessageError(404, "That chat wasn't found.");
  if (after !== null && !isDisappearKey(after)) throw new MessageError(400, "Choose 24 hours, 7 days or 90 days, or off.");
  const ref = db.doc(`conversations/${cid}`);
  const at = now.toISOString();
  const messageId = `${String(now.getTime()).padStart(13, "0")}_${randomBytes(4).toString("hex")}`;
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data();
    const parts = (c?.participants as string[] | undefined) ?? [];
    if (!c || !parts.includes(uid)) throw new MessageError(404, "That chat wasn't found.");
    if (c.kind === "group") {
      if (c.scope === "team") throw new MessageError(400, "Team rooms keep their messages.");
      if (!((c.adminUids as string[] | undefined) ?? []).includes(uid)) throw new MessageError(403, "Only a group admin can change disappearing messages.");
    } else if (parts.some(isOfficialUid)) throw new MessageError(400, "Messages with #NotesApp's own account are kept.");
    const was = settingOf(c)?.after ?? null;
    if (was === after) return { after };
    t.update(ref, { disappear: after ? { after, by: uid, at } : FieldValue.delete() });
    t.set(ref.collection("messages").doc(messageId), { from: uid, text: "", notice: { kind: "disappear", after }, createdAt: at });
    return { after };
  });
}

// The 15-minute job: every message whose time is up goes, with its files, kept copies, pins, quotes in replies and the inbox preview.
// Reads only messages that carry expireAt (only messages written while a timer was on do).
export async function sweepDisappeared(db: Firestore, now = new Date(), deleteFile: (key: string) => Promise<void> = async () => {}, max = 400): Promise<{ deleted: number }> {
  const snap = await db.collectionGroup("messages").where("expireAt", "<=", now).limit(max).get();
  let deleted = 0;
  for (const d of snap.docs) {
    const convRef = d.ref.parent.parent;
    if (!convRef || convRef.parent.id !== "conversations") continue;
    const m = d.data();
    for (const f of (m.attachments as { key: string }[] | undefined) ?? []) await deleteFile(String(f.key)).catch(() => {});
    await d.ref.delete();
    deleted++;
    await dropKept(db, d.id).catch(() => {});
    const quotes = await convRef.collection("messages").where("replyTo.id", "==", d.id).get();
    for (const q of quotes.docs) await q.ref.update({ "replyTo.text": DISAPPEARED_TEXT }).catch(() => {});
    const c = (await convRef.get()).data();
    const patch: Record<string, unknown> = {};
    if (c?.lastMessage && c.lastMessage.at === m.createdAt && c.lastMessage.from === m.from) patch["lastMessage.text"] = DISAPPEARED_TEXT;
    if ((c?.pinned as { id: string }[] | undefined)?.some((p) => p.id === d.id)) patch.pinned = (c!.pinned as { id: string }[]).filter((p) => p.id !== d.id);
    if (Object.keys(patch).length) await convRef.update(patch).catch(() => {});
  }
  return { deleted };
}
