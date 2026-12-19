import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "./firebase-admin";
import { sendEmail } from "./email";
import { CONTACT_EMAIL, SITE_URL } from "./host";
import { isKidUid } from "./kids";
import { OFFICIAL_UID } from "./official-account";
import { LEAD_LABEL, type Lead } from "./leads";
import { LeadError } from "./leads-server";
import {
  LEAD_REPLIES_KEPT, cleanLeadReply, isLeadReplyAs, leadEmail, leadMessageText, leadReplyRoute,
  type LeadRecipient, type LeadReply, type LeadReplyAs, type LeadRoute,
} from "./lead-replies";

// Server-only. Answering a lead from Admin → Leads, as the #NotesApp team or as yourself (lib/lead-replies.ts has the rules; owner, 19 Dec
// 2026: "reply ... either as NotesApp team or myself and the chat appears on my chat if I respond ... as self"). Only staff who can open
// Leads get here (/api/admin/leads: Customer care and growth).
//   - By Messages, to a #NotesApp member: as the team, from @na-notesapp (lib/official-messages-server.ts), so their answer lands in Admin →
//     #NotesApp inbox; as yourself, an ordinary message from your account (lib/messages-server.ts sendMessage, every member rule kept),
//     so the chat is in your own Messages.
//   - By email, to anyone else (or a member Messages can't reach from that sender): to the address they wrote from, through lib/email.ts.
//     The sender's email never reaches a staff browser: the page only learns "by email".
// Every answer is kept on the lead (replies, newest last), so whoever opens it next sees what was said.

type Send = typeof sendEmail;
export type LeadReplyDeps = {
  findUid?: (email: string) => Promise<string | null>;
  send?: Send;
  sendDm?: (db: Firestore, fromUid: string, toUid: string, text: string) => Promise<{ conversationId: string }>;
  sendOfficial?: (db: Firestore, toUid: string, text: string) => Promise<{ conversationId: string }>;
};
const realFindUid = (email: string) => getAuth(getAdminApp()).getUserByEmail(email).then((u) => u.uid).catch(() => null);
const realDm: NonNullable<LeadReplyDeps["sendDm"]> = async (db, fromUid, toUid, text) => (await import("./messages-server")).sendMessage(db, fromUid, toUid, { text });
const realOfficial: NonNullable<LeadReplyDeps["sendOfficial"]> = async (db, toUid, text) => (await import("./official-messages-server")).sendOfficialMessage(db, toUid, text);

async function loadLead(db: Firestore, leadId: unknown): Promise<{ ref: FirebaseFirestore.DocumentReference; lead: Lead }> {
  const id = String(leadId ?? "");
  if (!/^[\w-]{1,64}$/.test(id)) throw new LeadError(400, "Which lead?");
  const ref = db.doc(`leads/${id}`);
  const lead = (await ref.get()).data() as Lead | undefined;
  if (!lead) throw new LeadError(404, "That lead isn't there any more.");
  return { ref, lead };
}

/** Who wrote in, as far as choosing how to answer goes. A child profile is never a member here (children can't be messaged). */
async function recipientFor(db: Firestore, lead: Lead, staffUid: string, findUid: (email: string) => Promise<string | null>): Promise<{ r: LeadRecipient; uid: string | null }> {
  const email = typeof lead.email === "string" && lead.email.includes("@") ? lead.email : "";
  let uid: string | null = lead.uid ? String(lead.uid) : email ? await findUid(email) : null;
  if (uid && isKidUid(uid)) uid = null;
  const none: LeadRecipient = { member: false, self: false, suspended: false, teen: false, followsMe: false, keepsToFollowers: false, blockedTeam: false, blockedMe: false, hasEmail: !!email };
  if (!uid) return { r: none, uid: null };
  const [u, me, blockedTeam, blockedByThem, blockedByMe] = await db.getAll(
    db.doc(`users/${uid}`), db.doc(`users/${staffUid}`), db.doc(`dmBlocks/${uid}_${OFFICIAL_UID}`), db.doc(`dmBlocks/${uid}_${staffUid}`), db.doc(`dmBlocks/${staffUid}_${uid}`),
  );
  const d = u.data();
  if (!d || d.kid === true) return { r: none, uid: null };
  const teen = d.teen === true, keeps = d.keepDmFollowers === true;
  const myUsername = String(me.data()?.username ?? "");
  const followsMe = (teen || keeps) && myUsername ? (await db.doc(`follows/${uid}_${myUsername}`).get()).exists : false;
  return {
    uid,
    r: { ...none, member: true, self: uid === staffUid, suspended: d.suspended === true, teen, keepsToFollowers: keeps, followsMe, blockedTeam: blockedTeam.exists, blockedMe: blockedByThem.exists || blockedByMe.exists },
  };
}

/** How a reply as the team and as yourself would reach this person, for the page to show before anyone writes. */
export async function leadReplyOptions(db: Firestore, leadId: unknown, staffUid: string, deps: LeadReplyDeps = {}): Promise<{ team: LeadRoute; me: LeadRoute; member: boolean }> {
  const { lead } = await loadLead(db, leadId);
  const { r } = await recipientFor(db, lead, staffUid, deps.findUid ?? realFindUid);
  return { team: leadReplyRoute("team", r), me: leadReplyRoute("me", r), member: r.member };
}

/** Send one answer and keep it on the lead. Marks a new lead read. */
export async function replyToLead(db: Firestore, leadId: unknown, staff: { uid: string; name: string }, input: { as?: unknown; text?: unknown }, deps: LeadReplyDeps = {}, now = new Date()): Promise<{ reply: LeadReply; note: string }> {
  if (!isLeadReplyAs(input.as)) throw new LeadError(400, "Choose who it's from: the #NotesApp team or you.");
  const as: LeadReplyAs = input.as;
  const text = cleanLeadReply(input.text);
  if (!text) throw new LeadError(400, "Write your answer first.");
  const { ref, lead } = await loadLead(db, leadId);
  if ((lead.replies?.length ?? 0) >= LEAD_REPLIES_KEPT) throw new LeadError(409, "This lead has had a lot of answers already. Carry on in Messages or by email.");
  const { r, uid } = await recipientFor(db, lead, staff.uid, deps.findUid ?? realFindUid);
  const route = leadReplyRoute(as, r);
  if (!route.via) throw new LeadError(409, route.note);
  const label = LEAD_LABEL[lead.category] || "Contact";
  let conversationId: string | undefined;
  try {
    if (route.via === "messages") {
      const body = leadMessageText(label, text);
      conversationId = (as === "team" ? await (deps.sendOfficial ?? realOfficial)(db, uid!, body) : await (deps.sendDm ?? realDm)(db, staff.uid, uid!, body)).conversationId;
    } else {
      const mail = leadEmail({ as, name: String(lead.name ?? ""), staffName: staff.name, label, text, original: String(lead.message ?? ""), contact: CONTACT_EMAIL, site: SITE_URL });
      const ok = await (deps.send ?? sendEmail)({ to: lead.email, subject: mail.subject, text: mail.text });
      if (!ok) throw new LeadError(502, "The email didn't go out (email may not be set up). Nothing was sent; try again later.");
    }
  } catch (e) {
    if (e instanceof LeadError) throw e;
    const status = (e as { status?: number }).status;
    throw new LeadError(typeof status === "number" ? status : 502, e instanceof Error ? `It wasn't sent: ${e.message}` : "It wasn't sent. Try again.");
  }
  const reply: LeadReply = { at: now.toISOString(), byUid: staff.uid, byName: staff.name, as, via: route.via, text, ...(conversationId ? { conversationId } : {}) };
  await ref.update({ replies: FieldValue.arrayUnion(reply), ...(lead.status === "new" ? { status: "read" } : {}) });
  return { reply, note: route.via === "messages" ? (as === "team" ? "Sent to their Messages from @na-notesapp." : "Sent. The chat is in your Messages.") : "Sent by email." };
}
