import { queueMessageEvent } from "./agents/events-server";
import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MESSAGE_MAX, QUICK_COUNT, cleanQuickReactions, packCodesIn, attachmentLabel, attachmentTypeOf, conversationId, groupOwnerOf, type GroupInfo, type GroupScope, type MessageAttachment, type MomentRef, type ThreadMessage } from "./messages-rules";
import { isMomentExpired } from "./moments-rules";
import { notifyBell, sendEmail } from "./email";
import { getAdminDb, getUserEmail } from "./firebase-admin";
import { ELECTION_GROUP_MEMBERS_MAX } from "./election-coverage";
import { isElectionGroup } from "./election-coverage-server";
import { sendPush, type PushPayload } from "./push-server";
import { effectiveTier } from "./users";
import { getTierConfig } from "./tiers";
import { limit } from "./limits-server";
import { stickerById } from "./stickers";
import { lockedPackIn } from "./emoji-packs";
import { setting } from "./config";
import { DEFAULT_CHAT_BACKGROUND, canChooseChatBackground, chatPicturePrefix, cleanChatBackground, type ChatBackground } from "./chat-background";
import { stripFormat } from "./message-format";
import { safeFileName } from "./private-files";
import { SITE_URL } from "@/lib/host";
import { OFFICIAL_PERSON, OFFICIAL_UID, isOfficialUid } from "./official-account";
import type { ScheduledCallCard } from "./scheduled-calls";
import { expiryFor } from "./disappearing";
import { CONTACT_CARD_LABEL, contactCardPreview } from "./contact-card";
import { findContactCard } from "./contact-card-server";

export type Notify = (note: { uid: string; type: "message" | "moment"; linkHref: string; message: string }) => Promise<void>;

// Server side of direct messages. Clients never write messages: every send goes through here so the checks
// (not yourself, recipient exists, neither suspended, not blocked, length) can't be skipped.
export class MessageError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// What happens besides the bell when a burst of messages starts. Injected so it can be tested.
// Muting one conversation: no bell, push or email for new messages in it. Server-only (convMutes/{uid}_{cid}).
export async function setMute(db: Firestore, uid: string, cid: string, muted: boolean): Promise<void> {
  const conv = (await db.doc(`conversations/${cid}`).get()).data();
  if (!conv || !(conv.participants as string[]).includes(uid)) throw new MessageError(404, "That conversation wasn't found.");
  const ref = db.doc(`convMutes/${uid}_${cid}`);
  if (muted) await ref.set({ uid, cid, at: new Date().toISOString() }); else await ref.delete();
}
export async function isMuted(db: Firestore, uid: string, cid: string): Promise<boolean> {
  return (await db.doc(`convMutes/${uid}_${cid}`).get()).exists;
}
export async function mutedAmong(db: Firestore, uids: string[], cid: string): Promise<Set<string>> {
  if (!uids.length) return new Set();
  const snaps = await db.getAll(...uids.map((u) => db.doc(`convMutes/${u}_${cid}`)));
  return new Set(snaps.filter((s) => s.exists).map((s) => String(s.data()?.uid)));
}

export type Alerts = {
  email: (toUid: string, mail: { subject: string; text: string; label: string; url: string }) => Promise<void>;
  push: (toUid: string, payload: PushPayload) => Promise<number>;
};
const siteUrl = () => SITE_URL;
const EMAIL_EVERY_MS = 3_600_000; // at most one message email an hour per member (all conversations together)

// scheduledCall: a scheduled call's card (lib/scheduled-calls-server.ts only, never from a browser's message body).
// contactCard: whose contact card to send ({ uid } or { username }; lib/contact-card.ts), a message of its own like a sticker.
// sentBy: the team member who wrote it, when they message as an organisation they help run (lib/moments-api.ts authed).
export type SendInput = { sentBy?: string; text: string; moment?: MomentRef; attachmentIds?: string[]; sticker?: string; contactCard?: unknown; replyToId?: string; forwarded?: boolean; scheduledCall?: ScheduledCallCard };

// The contact card a message will carry, checked: anyone's whose card can be shown (as with sharing a profile link), on its own.
export async function contactCardToSend(db: Firestore, input: SendInput, hasOther: boolean): Promise<{ uid: string; name: string } | null> {
  if (input.contactCard === undefined || input.contactCard === null) return null;
  const card = await findContactCard(db, input.contactCard);
  if (!card) throw new MessageError(404, "That contact card can't be shared. Check the username.");
  if (hasOther) throw new MessageError(400, "A contact card is sent on its own, without words or files.");
  return card;
}
// How the server checks an uploaded file really arrived (a HEAD on the private bucket); injected so it can be tested.
export type FileDeps = { head: (key: string) => Promise<{ size: number } | null> };

const tierOf = async (db: Firestore, uid: string) => {
  const u = (await db.doc(`users/${uid}`).get()).data();
  return effectiveTier({ username: u?.username ?? "", role: u?.role ?? "reader", accountTier: u?.accountTier ?? "standard" });
};

// What this member may attach, by plan (admins set the numbers in /admin/limits).
export async function attachmentLimits(db: Firestore, uid: string): Promise<{ maxBytes: number; maxCount: number; maxVoiceSeconds: number }> {
  const tier = await tierOf(db, uid);
  return { maxBytes: (await limit(db, "messageAttachmentMB", tier)) * 1024 * 1024, maxCount: await limit(db, "messageAttachmentsPerMessage", tier), maxVoiceSeconds: await limit(db, "messageVoiceNoteSeconds", tier) };
}

// Step one of attaching a file: checks the type and size against the plan and returns a short-lived upload link. Nothing is attached
// until the message is sent with the returned id; a file never used is cleaned up by sweepMessageUploads.
export async function startMessageAttachment(
  db: Firestore, uid: string, input: { name: unknown; size: unknown; contentType?: unknown; durationSec?: unknown },
  presign: (key: string, contentType: string, size: number) => Promise<string>, now = new Date(),
): Promise<{ id: string; uploadUrl: string; contentType: string }> {
  const name = String(input.name ?? "").trim().slice(0, 200);
  const size = Number(input.size);
  const what = attachmentTypeOf(name);
  if (!what) throw new MessageError(400, "That kind of file can't be sent. Pictures, videos, PDFs, Office files, text and zip files can.");
  if (!Number.isInteger(size) || size <= 0) throw new MessageError(400, "That file looks empty.");
  const { maxBytes, maxVoiceSeconds } = await attachmentLimits(db, uid);
  if (size > maxBytes) throw new MessageError(413, `Files can be up to ${Math.floor(maxBytes / 1048576)} MB on your plan.`);
  // A voice note says how long it is (shown beside the player); it can't be longer than the plan allows.
  let durationSec: number | undefined;
  if (what.kind === "audio" && input.durationSec !== undefined) {
    const d = Number(input.durationSec);
    if (!Number.isFinite(d) || d <= 0) throw new MessageError(400, "We couldn't read how long that recording is.");
    if (d > maxVoiceSeconds + 2) throw new MessageError(413, `Voice notes can be up to ${Math.floor(maxVoiceSeconds / 60)}:${String(maxVoiceSeconds % 60).padStart(2, "0")} on your plan.`);
    durationSec = Math.round(d * 10) / 10;
  }
  const id = randomBytes(8).toString("hex");
  const key = `messages/${uid}/${id}-${safeFileName(name)}`;
  await db.doc(`messageUploads/${id}`).set({ uid, key, name, size, type: what.type, kind: what.kind, ...(durationSec ? { durationSec } : {}), used: false, createdAt: now.toISOString() });
  return { id, uploadUrl: await presign(key, what.type, size), contentType: what.type };
}

export async function claimAttachments(db: Firestore, uid: string, ids: string[], files: FileDeps | undefined): Promise<MessageAttachment[]> {
  const { maxCount, maxBytes } = await attachmentLimits(db, uid);
  if (ids.length > maxCount) throw new MessageError(413, `You can send ${maxCount} file${maxCount === 1 ? "" : "s"} in one message on your plan.`);
  if (!files) throw new MessageError(503, "Sending files isn't set up yet.");
  const out: MessageAttachment[] = [];
  for (const id of ids) {
    const up = (await db.doc(`messageUploads/${id}`).get()).data();
    if (!up || up.uid !== uid) throw new MessageError(400, "One of the files wasn't found. Attach it again.");
    if (up.used) throw new MessageError(400, "One of the files was already sent.");
    const head = await files.head(up.key);
    if (!head || head.size !== up.size || head.size > maxBytes) throw new MessageError(400, "A file didn't upload properly. Attach it again.");
    out.push({ key: up.key, name: up.name, size: up.size, type: up.type, kind: up.kind, ...(up.durationSec ? { durationSec: up.durationSec } : {}) });
  }
  return out;
}

// Removes files that were uploaded but never sent (or whose message never went out), after a day.
export async function sweepMessageUploads(db: Firestore, remove: (key: string) => Promise<void>, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const snap = await db.collection("messageUploads").where("createdAt", "<", cutoff).limit(200).get();
  let n = 0;
  for (const d of snap.docs) {
    if (d.data().used !== true) { await remove(String(d.data().key)).catch(() => {}); n++; }
    await d.ref.delete();
  }
  return n;
}

// A reply quotes one earlier message of this conversation: who wrote it and the start of what it said.
export async function quoteOf(db: Firestore, cid: string, messageId: string): Promise<{ id: string; from: string; text: string }> {
  const orig = (await db.doc(`conversations/${cid}/messages/${messageId}`).get()).data();
  if (!orig) throw new MessageError(400, "The message you're replying to wasn't found.");
  const what = orig.text ? stripFormat(String(orig.text)) : orig.attachments?.length ? attachmentLabel(orig.attachments) : orig.sticker ? "🖼 Sticker" : orig.contactCard ? CONTACT_CARD_LABEL : "";
  return { id: messageId, from: String(orig.from), text: what.slice(0, 140) };
}

export async function sendMessage(db: Firestore, fromUid: string, toUid: string, input: SendInput, now = new Date(), notify: Notify = notifyBell, alerts?: Alerts, files?: FileDeps): Promise<{ conversationId: string; messageId: string }> {
  const text = String(input.text ?? "").trim();
  const ids = Array.isArray(input.attachmentIds) ? input.attachmentIds.map(String) : [];
  const sticker = input.sticker ? String(input.sticker) : "";
  if (sticker && !stickerById(sticker)) throw new MessageError(400, "That sticker isn't available.");
  const card = await contactCardToSend(db, input, !!(text || ids.length || sticker));
  if (!text && !ids.length && !sticker && !card) throw new MessageError(400, "Write a message first.");
  if (text.length > MESSAGE_MAX) throw new MessageError(413, `Messages can be up to ${MESSAGE_MAX} characters.`);
  if (!toUid || toUid === fromUid) throw new MessageError(400, "Pick someone else to message.");
  // #NotesApp's official account (@na-notesapp) takes replies only: see officialReplyCheck.
  const official = isOfficialUid(toUid);
  if (official) await officialReplyCheck(db, fromUid, ids);
  if (official && card) throw new MessageError(400, "Only written replies reach the #NotesApp team here.");

  const [from, to, blocked, iBlocked] = await Promise.all([
    db.doc(`users/${fromUid}`).get(),
    db.doc(`users/${toUid}`).get(),
    db.doc(`dmBlocks/${toUid}_${fromUid}`).get(), // recipient has blocked sender
    db.doc(`dmBlocks/${fromUid}_${toUid}`).get(), // sender has blocked recipient
  ]);
  if (!to.exists && !official) throw new MessageError(404, "That member wasn't found.");
  if (from.data()?.suspended === true) throw new MessageError(403, "Your account can't send messages right now.");
  const sender = from.data();
  const locked = sender ? lockedPackIn(text, effectiveTier({ username: String(sender.username ?? ""), role: sender.role, accountTier: sender.accountTier }), packCodesIn) : null;
  if (locked) throw new MessageError(403, `The ${locked.name} emojis come with Pro, Business and Enterprise. Unlock them on the Pricing page.`);
  if (to.data()?.suspended === true) throw new MessageError(404, "That member wasn't found.");
  // Same message as a missing account, so a block doesn't tell the sender they were blocked.
  if (blocked.exists) throw new MessageError(404, "That member wasn't found.");
  if (iBlocked.exists) throw new MessageError(403, "You've blocked this member. Unblock them to send a message.");
  // Teen mode (Naija Exam Prep): an under-18 gets messages only from people they follow.
  // (Turning 18, they may keep it: users.keepDmFollowers.)
  if (to.data()?.teen === true || to.data()?.keepDmFollowers === true) {
    const fromUsername = String(from.data()?.username ?? "");
    const follows = fromUsername ? await db.doc(`follows/${toUid}_${fromUsername}`).get() : null;
    if (!follows?.exists) throw new MessageError(403, "This member only gets messages from people they follow.");
  }

  const attachments = ids.length ? await claimAttachments(db, fromUid, ids, files) : [];
  return deliverDirect(db, fromUid, toUid, from.data(), to.data(), { text, attachments, ids, sticker, ...(card ? { contactCard: card } : {}), sentBy: input.sentBy, replyToId: input.replyToId, moment: input.moment, forwarded: input.forwarded, scheduledCall: input.scheduledCall }, now, notify, alerts);
}

// How many messages a member can send @na-notesapp before the team has read them: a reply, a correction and a few more, not a flood
// (the per-minute limit in app/api/messages still applies on top).
export const OFFICIAL_UNREAD_MAX = 10;

/**
 * Members may write to #NotesApp's official account (@na-notesapp, NA_UID) only as a reply, in a conversation it started: winners
 * answer "reply here to confirm your details" (owner, 24 Nov 2026: "Set OFFICIAL_MESSAGES_USERNAME is #NotesApp:
 * naapp.tech/u/na-notesapp"). Nobody can open a new conversation with it (there's no "message #NotesApp" flow to reuse: questions go
 * through /contact, Admin → Leads), so it can't be used to reach the team uninvited. Only sendSystemMessage creates such a
 * conversation, so one existing proves the account wrote first. The team reads it in Admin → #NotesApp inbox, which shows text and
 * stickers, so files aren't taken; and at most OFFICIAL_UNREAD_MAX messages wait unread there, so one member can't flood it.
 */
async function officialReplyCheck(db: Firestore, fromUid: string, attachmentIds: string[]): Promise<void> {
  const conv = (await db.doc(`conversations/${conversationId(fromUid, OFFICIAL_UID)}`).get()).data();
  if (!conv) throw new MessageError(403, "#NotesApp's account can't be messaged directly. To reach the team, use the Contact page.");
  if (attachmentIds.length) throw new MessageError(400, "Only written replies reach the #NotesApp team here. Send files when they ask for them.");
  if (((conv.unread?.[OFFICIAL_UID] as number | undefined) ?? 0) >= OFFICIAL_UNREAD_MAX) throw new MessageError(429, "The #NotesApp team hasn't read your last messages yet. They'll answer here, so please wait for them.");
}

/**
 * A system message from #NotesApp's own account (lib/official-messages-server.ts), never from a member: no API route takes it from a
 * browser. Narrow on purpose (owner, 24 Nov 2026: "telling winners in Messages"): plain text only, and it skips just the two checks that
 * are about one member writing to another: "messages only from people they follow" (users.keepDmFollowers; callers don't send it to
 * teens at all) and the sender's plan (emoji packs). Everything else stands: the recipient must exist and not be suspended, the sender's
 * account must exist and not be suspended, and a member who blocked the account doesn't get it.
 */
export async function sendSystemMessage(db: Firestore, fromUid: string, toUid: string, textRaw: string, now = new Date(), notify: Notify = notifyBell, alerts?: Alerts): Promise<{ conversationId: string; messageId: string }> {
  const text = String(textRaw ?? "").trim();
  if (!text) throw new MessageError(400, "Write a message first.");
  if (text.length > MESSAGE_MAX) throw new MessageError(413, `Messages can be up to ${MESSAGE_MAX} characters.`);
  if (!toUid || toUid === fromUid) throw new MessageError(400, "Pick someone else to message.");
  const [from, to, blocked] = await Promise.all([db.doc(`users/${fromUid}`).get(), db.doc(`users/${toUid}`).get(), db.doc(`dmBlocks/${toUid}_${fromUid}`).get()]);
  // @na-notesapp has no `users` doc (no login, never suspended); the recipient's push names the channel.
  const official = isOfficialUid(fromUid);
  if (!official && (!from.exists || from.data()?.suspended === true)) throw new MessageError(503, "#NotesApp's own account can't send messages right now.");
  if (!to.exists || to.data()?.suspended === true) throw new MessageError(404, "That member wasn't found.");
  if (blocked.exists) throw new MessageError(403, "That member has blocked #NotesApp's account.");
  const fromData = official ? { displayName: OFFICIAL_PERSON.displayName, username: OFFICIAL_PERSON.username } : from.data();
  return deliverDirect(db, fromUid, toUid, fromData, to.data(), { text, attachments: [], ids: [], sticker: "" }, now, notify, alerts);
}

type Delivery = { sentBy?: string; text: string; attachments: MessageAttachment[]; ids: string[]; sticker: string; contactCard?: { uid: string; name: string }; replyToId?: string; moment?: MomentRef; forwarded?: boolean; scheduledCall?: ScheduledCallCard };

// Writes one direct message once its checks have passed (sendMessage's for members, sendSystemMessage's for #NotesApp's own account),
// then the bell, push and email for a new burst.
async function deliverDirect(db: Firestore, fromUid: string, toUid: string, fromData: FirebaseFirestore.DocumentData | undefined, toData: FirebaseFirestore.DocumentData | undefined, d: Delivery, now: Date, notify: Notify, alerts?: Alerts): Promise<{ conversationId: string; messageId: string }> {
  const { text, attachments, ids, sticker } = d;
  const input = { moment: d.moment, forwarded: d.forwarded, replyToId: d.replyToId };
  const preview = (text || (attachments.length ? attachmentLabel(attachments) : d.contactCard ? contactCardPreview(d.contactCard.name) : "🖼 Sticker")).slice(0, 120);
  const cid = conversationId(fromUid, toUid);
  // A reply quotes one earlier message of this conversation: who wrote it and the start of what it said.
  const replyTo = input.replyToId ? await quoteOf(db, cid, String(input.replyToId)) : undefined;
  const messageId = `${String(now.getTime()).padStart(13, "0")}_${randomBytes(4).toString("hex")}`;
  const convRef = db.doc(`conversations/${cid}`);
  const msgRef = convRef.collection("messages").doc(messageId);
  const createdAt = now.toISOString();

  let prevUnread = 0; // what the recipient hadn't read before this message
  await db.runTransaction(async (t) => {
    const conv = await t.get(convRef);
    prevUnread = (conv.data()?.unread?.[toUid] as number | undefined) ?? 0;
    if (!conv.exists) {
      t.set(convRef, { participants: [fromUid, toUid].sort(), createdAt, unread: { [fromUid]: 0, [toUid]: 0 } });
    }
    // Disappearing messages (lib/disappearing.ts): written with the time it goes, when the chat has a timer on.
    const expireAt = expiryFor(conv.data(), now);
    t.set(msgRef, { from: fromUid, text, createdAt, ...(d.sentBy ? { sentBy: d.sentBy } : {}), ...(expireAt ? { expireAt } : {}), ...(attachments.length ? { attachments } : {}), ...(sticker ? { sticker } : {}), ...(d.contactCard ? { contactCard: d.contactCard.uid } : {}), ...(replyTo ? { replyTo } : {}), ...(input.moment ? { momentRef: input.moment } : {}), ...(input.forwarded ? { forwarded: true } : {}), ...(d.scheduledCall ? { scheduledCall: d.scheduledCall } : {}) });
    t.update(convRef, {
      lastMessage: { from: fromUid, text: preview, at: createdAt, ...(input.moment ? { moment: true } : {}) },
      lastMessageAt: createdAt,
      [`unread.${toUid}`]: FieldValue.increment(1),
      [`unread.${fromUid}`]: 0,
    });
  });
  for (const id of ids) await db.doc(`messageUploads/${id}`).update({ used: true }).catch(() => {});
  // A reply to @na-notesapp: no Nana, bell, push or email (it has no login, devices or plan). unread.na-notesapp, counted above, is
  // what Admin → #NotesApp inbox shows (lib/official-inbox-server.ts).
  if (isOfficialUid(toUid)) return { conversationId: cid, messageId };
  // Nana's operator (Business and Enterprise, switched on by the recipient): the first message of a burst is queued for Nana to draft a
  // reply in Nana's inbox (lib/agents/events-server.ts). Written text only; never blocks sending.
  if (prevUnread === 0 && text) await queueMessageEvent(db, { toUid, to: toData, fromUid, cid, messageId }, now).catch((e) => console.error("[nana] queue failed", e instanceof Error ? e.message : e));
  // One bell, one push and (at most hourly, unless switched off) one email per burst: nothing new while the last message is still
  // unread. None of them carries what was written, only who it's from.
  if (prevUnread === 0 && !(await isMuted(db, toUid, cid))) {
    const name = String(fromData?.displayName ?? "A member");
    const what = input.moment ? `${name} replied to your moment` : `New message from ${name}`;
    await notify({ uid: toUid, type: input.moment ? "moment" : "message", linkHref: `/messages/${cid}`, message: what }).catch(() => {});
    const a = alerts ?? defaultAlerts();
    await a.push(toUid, { title: input.moment ? "Reply to your moment" : "New message", body: `${name}`, url: `/messages/${cid}` }).catch(() => 0);
    // Email is off unless the member switched it on, and only Business and Enterprise can: it uses our sending quota. At most one an hour.
    const prefs = (await db.doc(`userPrefs/${toUid}`).get()).data();
    const last = prefs?.lastMessageEmailAt as string | undefined;
    if (prefs?.emailMessages === true && (!last || now.getTime() - new Date(last).getTime() >= EMAIL_EVERY_MS) && (await emailsAllowed(db, toUid))) {
      await db.doc(`userPrefs/${toUid}`).set({ lastMessageEmailAt: now.toISOString() }, { merge: true }).catch(() => {});
      await a.email(toUid, {
        subject: what, label: "Open your messages", url: `${siteUrl()}/messages/${cid}`,
        text: `${what} on #NotesApp. Open your messages to read it and reply.\n\nYou can turn these emails off in your Messages settings.`,
      }).catch(() => {});
    }
  }
  return { conversationId: cid, messageId };
}

const defaultAlerts = (): Alerts => ({
  email: async (toUid, m) => {
    const to = await getUserEmail(toUid);
    if (to) await sendEmail({ to, subject: m.subject, text: m.text, action: { label: m.label, url: m.url } });
  },
  push: async (toUid, payload) => sendPush(getAdminDb(), toUid, payload), // async: a missing config rejects instead of throwing here
});

export type ConversationRow = { id: string; kind: "direct" | "group"; withUid: string; lastText: string; lastAt: string; lastFromMe: boolean; unread: number; moment: boolean; group?: { title: string; scope: GroupScope; memberCount: number; lastFromName?: string } };

export async function listConversations(db: Firestore, uid: string): Promise<ConversationRow[]> {
  // array-contains only (no orderBy) so no composite index is needed; sorted here.
  const snap = await db.collection("conversations").where("participants", "array-contains", uid).limit(100).get();
  return snap.docs
    .map((d) => {
      const c = d.data();
      const isGroup = c.kind === "group";
      const withUid = isGroup ? "" : (c.participants as string[]).find((p) => p !== uid) ?? uid;
      return {
        id: d.id, kind: isGroup ? "group" as const : "direct" as const, withUid,
        ...(isGroup ? { group: { title: String(c.title ?? "Group"), scope: (c.scope === "team" ? "team" : "public") as GroupScope, memberCount: (c.participants as string[]).length, ...(c.lastMessage?.fromName ? { lastFromName: String(c.lastMessage.fromName) } : {}) } } : {}),
        lastText: c.lastMessage?.text ?? "", lastAt: c.lastMessageAt ?? c.createdAt ?? "",
        lastFromMe: c.lastMessage?.from === uid, unread: (c.unread?.[uid] as number | undefined) ?? 0, moment: c.lastMessage?.moment === true,
      };
    })
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}

export async function getThread(db: Firestore, uid: string, cid: string, now = new Date(), limit = 100): Promise<{ kind: "direct" | "group"; withUid: string; group?: GroupInfo; messages: ThreadMessage[] }> {
  const convRef = db.doc(`conversations/${cid}`);
  const conv = (await convRef.get()).data();
  if (!conv || !(conv.participants as string[]).includes(uid)) throw new MessageError(404, "That conversation wasn't found.");
  const snap = await convRef.collection("messages").orderBy("createdAt", "desc").limit(limit).get();
  const messages: ThreadMessage[] = snap.docs.reverse().map((d) => {
    const m = d.data();
    const ref = m.momentRef as MomentRef | undefined;
    return {
      id: d.id, from: m.from, text: m.text, createdAt: m.createdAt, ...(m.sentBy ? { sentBy: String(m.sentBy) } : {}), ...(m.readAt ? { readAt: m.readAt } : {}), ...(m.sticker ? { sticker: m.sticker } : {}), ...(m.contactCard ? { contactCard: String(m.contactCard) } : {}), ...(m.replyTo ? { replyTo: m.replyTo } : {}),
      ...(m.removed ? { removed: m.removed } : {}), ...(m.call ? { call: m.call } : {}), ...(m.scheduledCall ? { scheduledCall: m.scheduledCall } : {}), ...(m.reactions && Object.keys(m.reactions).length ? { reactions: m.reactions } : {}), ...(m.forwarded ? { forwarded: true } : {}),
      ...(m.attachments ? { attachments: (m.attachments as MessageAttachment[]).map(({ key: _k, ...info }) => info) } : {}),
      // Only whether it has expired — never the moment's content.
      ...(ref ? { moment: { momentId: ref.momentId, expired: isMomentExpired(ref.expiresAt, now) } } : {}),
    };
  });
  await stampRead(db, convRef, uid, now).catch(() => {});
  if (conv.kind === "group") return { kind: "group", withUid: "", group: { ...groupInfoOf(conv), ...(await isElectionGroup(db, convRef.id, now) ? { membersMax: ELECTION_GROUP_MEMBERS_MAX } : {}) }, messages };
  return { kind: "direct", withUid: (conv.participants as string[]).find((p) => p !== uid) ?? uid, messages };
}

export function groupInfoOf(conv: FirebaseFirestore.DocumentData): GroupInfo {
  return { title: String(conv.title ?? "Group"), scope: conv.scope === "team" ? "team" : "public", memberUids: conv.participants as string[], adminUids: (conv.adminUids as string[] | undefined) ?? [], createdBy: String(conv.createdBy ?? ""), ownerUid: groupOwnerOf(conv), ...(conv.meetingId ? { meetingId: String(conv.meetingId) } : {}), ...(conv.avatar ? { avatar: String(conv.avatar) } : {}), ...(conv.sendLocked === true ? { sendLocked: true } : {}), bannedUids: (conv.bannedUids as string[] | undefined) ?? [] };
}

// Who you have bookings or store orders with (either side), so the inbox can show those chats under Bookings and Orders. Four one-field
// queries, newest 500 of each; only the other person's id comes back.
export async function chatContexts(db: Firestore, uid: string): Promise<{ bookings: string[]; orders: string[] }> {
  const pick = async (col: string, mine: string, other: string) =>
    (await db.collection(col).where(mine, "==", uid).select(other).limit(500).get()).docs.map((d) => String(d.data()[other] ?? "")).filter((u) => u && u !== uid);
  const [b1, b2, o1, o2] = await Promise.all([
    pick("bookings", "publisherUid", "clientUid"), pick("bookings", "clientUid", "publisherUid"),
    pick("storeOrders", "sellerUid", "buyerUid"), pick("storeOrders", "buyerUid", "sellerUid"),
  ].map((p) => p.catch(() => [] as string[])));
  return { bookings: Array.from(new Set([...b1, ...b2])), orders: Array.from(new Set([...o1, ...o2])) };
}

// Total unread across conversations (the number beside "Messages" in the menu).
export async function unreadTotal(db: Firestore, uid: string): Promise<number> {
  return (await listConversations(db, uid)).reduce((n, c) => n + c.unread, 0);
}

export async function myBlocks(db: Firestore, uid: string): Promise<string[]> {
  const snap = await db.collection("dmBlocks").where("blocker", "==", uid).get();
  return snap.docs.map((d) => d.data().blocked as string);
}

// Blocking: they can't message you or see your moments, and you won't see theirs or be able to message them until you unblock.
export async function setBlock(db: Firestore, uid: string, otherUid: string, block: boolean, now = new Date()): Promise<void> {
  if (!otherUid || otherUid === uid) throw new MessageError(400, "Pick someone else.");
  const ref = db.doc(`dmBlocks/${uid}_${otherUid}`);
  if (block) await ref.set({ blocker: uid, blocked: otherUid, at: now.toISOString() });
  else await ref.delete();
}

export async function markRead(db: Firestore, uid: string, cid: string, now = new Date()): Promise<void> {
  const ref = db.doc(`conversations/${cid}`);
  const c = (await ref.get()).data();
  if (!c || !(c.participants as string[]).includes(uid)) throw new MessageError(404, "That conversation wasn't found.");
  await stampRead(db, ref, uid, now);
}

// Reading a conversation: clears your unread count and stamps `readAt` on what the other person sent that you hadn't opened yet, so
// they see the double tick and the time. `readMarker.<uid>` remembers the newest message already stamped, so each message gets its
// time exactly once (opening the conversation again later doesn't move it).
export async function stampRead(db: Firestore, ref: ReturnType<Firestore["doc"]>, uid: string, now: Date): Promise<void> {
  const conv = (await ref.get()).data();
  const marker = (conv?.readMarker?.[uid] as string | undefined) ?? "";
  const snap = await ref.collection("messages").where("createdAt", ">", marker).orderBy("createdAt").limit(500).get();
  const batch = db.batch();
  // Direct conversations show the sender a double tick and time; a group has no single reader, so it only clears your own count.
  if (conv?.kind !== "group") for (const d of snap.docs) if (d.data().from !== uid && !d.data().readAt) batch.update(d.ref, { readAt: now.toISOString() });
  const newest = snap.empty ? marker : String(snap.docs[snap.docs.length - 1].data().createdAt);
  batch.update(ref, { [`unread.${uid}`]: 0, [`readMarker.${uid}`]: newest });
  await batch.commit();
}

// Whether this member's plan includes email for new messages (Business and Enterprise). Read at send time, so a plan that lapses stops them.
export async function emailsAllowed(db: Firestore, uid: string): Promise<boolean> {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || u.suspended === true) return false;
  return getTierConfig(effectiveTier({ username: u.username ?? "", role: u.role ?? "reader", accountTier: u.accountTier ?? "standard" })).messageEmails === true;
}

export type MessagePrefs = { emailMessages: boolean; emailAllowed: boolean; quickReactions: string[] | null; chatBackground: ChatBackground; chatBackgroundAllowed: boolean };
async function tierOfUid(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  return u ? effectiveTier({ username: u.username ?? "", role: u.role ?? "reader", accountTier: u.accountTier ?? "standard" }) : undefined;
}
export async function getPrefs(db: Firestore, uid: string): Promise<MessagePrefs> {
  const [emailAllowed, p, tier] = await Promise.all([emailsAllowed(db, uid), db.doc(`userPrefs/${uid}`).get().then((d) => d.data()), tierOfUid(db, uid)]);
  // Off unless switched on, and never on for a plan that doesn't include it. quickReactions: null = the default set.
  // A chat background chosen on Pro or above goes back to the pattern if the plan lapses (it's kept, and comes back with the plan).
  const chatBackgroundAllowed = canChooseChatBackground(tier);
  const chatBackground = (chatBackgroundAllowed && cleanChatBackground(p?.chatBackground)) || DEFAULT_CHAT_BACKGROUND;
  return { emailMessages: emailAllowed && p?.emailMessages === true, emailAllowed, quickReactions: cleanQuickReactions(p?.quickReactions), chatBackground, chatBackgroundAllowed };
}
export async function setPrefs(db: Firestore, uid: string, prefs: { emailMessages?: unknown; quickReactions?: unknown; chatBackground?: unknown }): Promise<void> {
  if (prefs.chatBackground !== undefined) {
    if (!canChooseChatBackground(await tierOfUid(db, uid))) throw new MessageError(403, "Your own chat background comes with Pro, Business and Enterprise.");
    const media = setting("NEXT_PUBLIC_R2_PUBLIC_URL") || "";
    const bg = cleanChatBackground(prefs.chatBackground, media ? chatPicturePrefix(media, uid) : "no-media-bucket:"); // without a bucket no picture can match
    if (!bg) throw new MessageError(400, "Choose a background from the list, or one of your own pictures.");
    await db.doc(`userPrefs/${uid}`).set({ chatBackground: bg }, { merge: true });
  }
  if (prefs.quickReactions !== undefined) {
    // null puts the default set back.
    const list = prefs.quickReactions === null ? null : cleanQuickReactions(prefs.quickReactions);
    if (prefs.quickReactions !== null && !list) throw new MessageError(400, `Choose ${QUICK_COUNT} different emojis.`);
    await db.doc(`userPrefs/${uid}`).set({ uid, quickReactions: list ?? FieldValue.delete() }, { merge: true });
  }
  if (typeof prefs.emailMessages !== "boolean") return;
  if (prefs.emailMessages && !(await emailsAllowed(db, uid))) throw new MessageError(403, "Email for new messages comes with the Business and Enterprise plans.");
  await db.doc(`userPrefs/${uid}`).set({ uid, emailMessages: prefs.emailMessages }, { merge: true });
}
