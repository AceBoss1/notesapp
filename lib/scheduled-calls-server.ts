// Server side of scheduled calls (lib/scheduled-calls.ts). The card is an ordinary message, sent through sendMessage or
// sendGroupMessage so every check of a message applies (blocks, suspensions, teen mode, a group's "only admins can send"), with the
// card on it. scheduledCalls/{id} (server only: no client rules, so the default deny keeps browsers out) is the index the cron reads to
// send reminders, with who is in the conversation and where the card lives. Answers and cancelling change both.
import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MessageError, mutedAmong, sendMessage, type Alerts, type Notify } from "./messages-server";
import { sendGroupMessage, type GroupDeps } from "./groups-server";
import { isGroupId } from "./messages-rules";
import { notifyBell } from "./email";
import { sendPush, type PushPayload } from "./push-server";
import { isAutoFollowed } from "./journals-directory";
import { cardText, cleanSchedule, kindWord, phaseOf, reminderDue, remindWho, startsInWords, REMIND_BEFORE_MS, REMIND_LATE_MS, type Rsvp, type ScheduledCallCard } from "./scheduled-calls";

// alerts and group: what the message send uses for its own bell and push (left out in production, so the usual ones are used).
export type ScheduleDeps = { push: (uid: string, p: PushPayload) => Promise<number>; bell: Notify; alerts?: Alerts; group?: GroupDeps };
const defaultDeps = (db: Firestore): ScheduleDeps => ({ push: (uid, p) => sendPush(db, uid, p), bell: notifyBell });

// scheduledCalls/{id}: the card, plus where it lives and who was in the conversation when it was made.
export type ScheduledCallDoc = ScheduledCallCard & { cid: string; messageId: string; memberUids: string[]; createdAt: string; remindedAt?: string };

const newId = (now: Date) => `sc_${now.getTime().toString(36)}${randomBytes(4).toString("hex")}`;

// Scheduling a one-to-one call needs what calling needs: you follow each other (or one of you is an account everyone follows).
async function mayCallEachOther(db: Firestore, a: string, b: string): Promise<{ ok: boolean; otherName: string }> {
  const [ua, ub] = await db.getAll(db.doc(`users/${a}`), db.doc(`users/${b}`));
  const an = String(ua.data()?.username ?? ""), bn = String(ub.data()?.username ?? "");
  const otherName = String(ub.data()?.displayName ?? "this member");
  if (!an || !bn) return { ok: false, otherName };
  const [f1, f2] = await db.getAll(db.doc(`follows/${a}_${bn}`), db.doc(`follows/${b}_${an}`));
  return { ok: (f1.exists || isAutoFollowed(bn)) && (f2.exists || isAutoFollowed(an)), otherName };
}

// POST { toUid } (one-to-one) or { conversationId } (a group), with kind, startsAt, minutes, topic and an optional replyToId (the message
// it was scheduled from). Returns where the card went.
export async function scheduleCall(db: Firestore, uid: string, raw: Record<string, unknown>, now = new Date(), deps: ScheduleDeps = defaultDeps(db)): Promise<{ id: string; conversationId: string; messageId: string }> {
  const c = cleanSchedule(raw, now);
  if (!c.ok) throw new MessageError(400, c.error);
  const me = (await db.doc(`users/${uid}`).get()).data();
  if (!me || me.suspended === true) throw new MessageError(403, "Your account can't schedule calls right now.");
  const id = newId(now);
  const groupCid = raw.conversationId ? String(raw.conversationId) : "";
  const card: ScheduledCallCard = {
    id, kind: c.value.kind, startsAt: c.value.startsAt, minutes: c.value.minutes, ...(c.value.topic ? { topic: c.value.topic } : {}),
    by: uid, byName: String(me.displayName ?? "A member"), group: !!groupCid, status: "scheduled", rsvp: {},
  };
  const input = { text: cardText(card), scheduledCall: card, replyToId: raw.replyToId ? String(raw.replyToId) : undefined };
  let sent: { conversationId: string; messageId: string };
  if (groupCid) {
    if (groupCid.includes("/") || !isGroupId(groupCid)) throw new MessageError(404, "That group wasn't found.");
    sent = await sendGroupMessage(db, uid, groupCid, input, now, deps.bell, deps.group);
  } else {
    const to = String(raw.toUid ?? "");
    if (!to || to === uid || to.includes("/")) throw new MessageError(400, "Choose who the call is with.");
    const may = await mayCallEachOther(db, uid, to);
    if (!may.ok) throw new MessageError(403, `Calls are for people who follow each other. You and ${may.otherName} need to follow each other first.`);
    sent = await sendMessage(db, uid, to, input, now, deps.bell, deps.alerts);
  }
  const conv = (await db.doc(`conversations/${sent.conversationId}`).get()).data();
  const doc: ScheduledCallDoc = { ...card, cid: sent.conversationId, messageId: sent.messageId, memberUids: (conv?.participants as string[] | undefined) ?? [uid], createdAt: now.toISOString() };
  await db.doc(`scheduledCalls/${id}`).set(doc);
  return { id, ...sent };
}

async function load(db: Firestore, uid: string, id: unknown) {
  const sid = String(id ?? "");
  if (!sid || sid.includes("/")) throw new MessageError(400, "Choose a call.");
  const ref = db.doc(`scheduledCalls/${sid}`);
  const d = (await ref.get()).data() as ScheduledCallDoc | undefined;
  // Someone who has left the group (or was never in the chat) can't see or answer it.
  const conv = d ? (await db.doc(`conversations/${d.cid}`).get()).data() : undefined;
  if (!d || !conv || !((conv.participants as string[] | undefined) ?? []).includes(uid)) throw new MessageError(404, "That call wasn't found.");
  const msgRef = db.doc(`conversations/${d.cid}/messages/${d.messageId}`);
  const msg = (await msgRef.get()).data();
  if (!msg || msg.deleted || msg.removed) throw new MessageError(404, "That call was taken out of the chat.");
  return { ref, d, msgRef, participants: conv.participants as string[] };
}

// Accept or decline. The organiser is going (they made it); anyone else in the chat answers, and can change their answer until it ends.
export async function answerCall(db: Firestore, uid: string, id: unknown, answer: unknown, now = new Date(), deps: ScheduleDeps = defaultDeps(db)): Promise<{ rsvp: Rsvp }> {
  if (answer !== "yes" && answer !== "no") throw new MessageError(400, "Say yes or no.");
  const { ref, d, msgRef } = await load(db, uid, id);
  if (d.by === uid) throw new MessageError(400, "You scheduled this call, so you're going.");
  const phase = phaseOf(d, now.getTime());
  if (phase === "cancelled") throw new MessageError(409, "This call was cancelled.");
  if (phase === "over") throw new MessageError(409, "This call has finished.");
  if (d.rsvp?.[uid] === answer) return { rsvp: answer };
  await Promise.all([ref.update({ [`rsvp.${uid}`]: answer }), msgRef.update({ [`scheduledCall.rsvp.${uid}`]: answer })]);
  // The organiser hears about it once per answer (a bell, and a push unless they muted the chat).
  const name = String((await db.doc(`users/${uid}`).get()).data()?.displayName ?? "Someone");
  const what = `${name} ${answer === "yes" ? "accepted" : "can't make"} your ${kindWord(d.kind).toLowerCase()}`;
  await deps.bell({ uid: d.by, type: "message", linkHref: `/messages/${d.cid}`, message: what }).catch(() => {});
  if (!(await mutedAmong(db, [d.by], d.cid)).has(d.by)) await deps.push(d.by, { title: answer === "yes" ? "Call accepted" : "Call declined", body: what, url: `/messages/${d.cid}` }).catch(() => 0);
  return { rsvp: answer };
}

// Only the organiser cancels. Everyone in the chat who hadn't said no gets a bell and a push (unless they muted the chat).
export async function cancelCall(db: Firestore, uid: string, id: unknown, now = new Date(), deps: ScheduleDeps = defaultDeps(db)): Promise<{ ok: true }> {
  const { ref, d, msgRef, participants } = await load(db, uid, id);
  if (d.by !== uid) throw new MessageError(403, "Only the person who scheduled this call can cancel it.");
  const phase = phaseOf(d, now.getTime());
  if (phase === "cancelled") return { ok: true };
  if (phase === "over") throw new MessageError(409, "This call has finished.");
  const at = now.toISOString();
  await Promise.all([ref.update({ status: "cancelled", cancelledAt: at }), msgRef.update({ "scheduledCall.status": "cancelled", "scheduledCall.cancelledAt": at })]);
  const tell = remindWho(participants, d).filter((u) => u !== uid);
  const muted = await mutedAmong(db, tell, d.cid);
  const what = `${d.byName} cancelled the ${kindWord(d.kind).toLowerCase()}${d.topic ? `: ${d.topic}` : ""}`;
  await Promise.all(tell.map(async (u) => {
    await deps.bell({ uid: u, type: "message", linkHref: `/messages/${d.cid}`, message: what }).catch(() => {});
    if (!muted.has(u)) await deps.push(u, { title: "Call cancelled", body: what, url: `/messages/${d.cid}` }).catch(() => 0);
  }));
  return { ok: true };
}

// The cron (every ~15 minutes): one reminder per call, in the run that falls in the 15 minutes before it starts (or just after, if the
// scheduler ran late), to everyone in the chat who hasn't said no. Someone who muted the chat gets it only if they said yes. One range
// on one field (startsAt), so no composite index is needed; the rest is filtered here.
export async function sendScheduledCallReminders(db: Firestore, now = new Date(), deps: ScheduleDeps = defaultDeps(db)): Promise<number> {
  const t = now.getTime();
  const snap = await db.collection("scheduledCalls")
    .where("startsAt", ">=", new Date(t - REMIND_LATE_MS).toISOString())
    .where("startsAt", "<=", new Date(t + REMIND_BEFORE_MS).toISOString())
    .limit(300).get();
  let sent = 0;
  for (const s of snap.docs) {
    const d = s.data() as ScheduledCallDoc;
    if (d.status !== "scheduled" || d.remindedAt || !reminderDue(d.startsAt, t)) continue;
    // Claim it first, so two overlapping runs can't both send.
    const claimed = await db.runTransaction(async (tx) => {
      const fresh = (await tx.get(s.ref)).data() as ScheduledCallDoc | undefined;
      if (!fresh || fresh.remindedAt || fresh.status !== "scheduled") return null;
      tx.update(s.ref, { remindedAt: now.toISOString() });
      return fresh;
    });
    if (!claimed) continue;
    const [conv, msg] = await db.getAll(db.doc(`conversations/${d.cid}`), db.doc(`conversations/${d.cid}/messages/${d.messageId}`));
    const m = msg.data();
    if (!conv.exists || !m || m.deleted || m.removed) continue;
    const members = remindWho((conv.data()?.participants as string[] | undefined) ?? d.memberUids, claimed);
    const muted = await mutedAmong(db, members, d.cid);
    const title = conv.data()?.kind === "group" ? String(conv.data()?.title ?? "Your group") : "";
    const when = startsInWords(d.startsAt, t);
    await Promise.all(members.filter((u) => !muted.has(u) || claimed.rsvp?.[u] === "yes" || u === claimed.by).map(async (u) => {
      const withWhom = title || (u === claimed.by ? await otherName(db, conv.data()?.participants as string[], u) : claimed.byName);
      const body = `${kindWord(claimed.kind)} with ${withWhom} starts ${when}${claimed.topic ? ` · ${claimed.topic}` : ""}`;
      await deps.bell({ uid: u, type: "message", linkHref: `/messages/${d.cid}`, message: body }).catch(() => {});
      await deps.push(u, { title: when === "now" ? "Your call is starting" : "Call starting soon", body, url: `/messages/${d.cid}` }).catch(() => 0);
    }));
    sent++;
  }
  return sent;
}

async function otherName(db: Firestore, participants: string[] | undefined, me: string): Promise<string> {
  const other = (participants ?? []).find((u) => u !== me);
  if (!other) return "them";
  return String((await db.doc(`users/${other}`).get()).data()?.displayName ?? "them");
}
