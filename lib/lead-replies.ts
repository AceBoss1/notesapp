// Answering Admin → Leads (owner, 19 Dec 2026: "We should be able to reply to this either as NotesApp team or myself and the chat appears on
// my chat if I respond to hr inbox or leads inbox as self"). Pure rules here, shared by the page and the server (lib/lead-replies-server.ts)
// and tested in tests/leads/lead-replies.test.ts.
//
// Who a reply is from: "team" is #NotesApp's official account (@na-notesapp) in Messages, or "The #NotesApp team" by email; "me" is the
// staff member's own account, so the conversation is in their own Messages too, or their name on an email.
// How it goes: to a #NotesApp member, by Messages; to anyone else, by email to the address they wrote from. A member goes by email when
// Messages can't reach them from that sender: an under-18 member (teen mode) gets the team's answer by email, and a staff member's own
// answer by Messages only if they follow that staff member (the same rule as every member's messages, lib/messages-server.ts); a block
// either way also means email. The page shows which it will be before anyone sends.

export type LeadReplyAs = "team" | "me";
export type LeadReplyVia = "messages" | "email";
export const isLeadReplyAs = (v: unknown): v is LeadReplyAs => v === "team" || v === "me";

/** One answer, kept on the lead (leads/{id}.replies, server-only) so the team sees what was said, by whom and how. */
export type LeadReply = {
  at: string; byUid: string; byName: string; as: LeadReplyAs; via: LeadReplyVia; text: string;
  conversationId?: string; // via Messages: the conversation (the official account's, or the staff member's own)
};

export const LEAD_REPLY_MAX = 1_800; // leaves room for the line that says what it's about, inside a message's 2,000 characters
export const LEAD_REPLIES_KEPT = 50;
export const cleanLeadReply = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, LEAD_REPLY_MAX) : "");

/** What the server knows about the person who wrote in, for choosing how a reply reaches them. */
export type LeadRecipient = {
  member: boolean; // a #NotesApp account (signed in when they wrote, or an account with that email); never a child profile
  self: boolean; // that account is the staff member's own
  suspended: boolean;
  teen: boolean; // teen mode (under 18)
  followsMe: boolean; // they follow the staff member (what lets a staff member's own message reach a teen)
  keepsToFollowers: boolean; // an adult who kept "messages only from people I follow" (users.keepDmFollowers)
  blockedTeam: boolean; // they've blocked @na-notesapp
  blockedMe: boolean; // either of them has blocked the other
  hasEmail: boolean;
};
export type LeadRoute = { via: LeadReplyVia; note: string } | { via: null; note: string };

/** How a reply from `as` would reach them, and the line the page shows about it. via null: it can't be sent from that sender. */
export function leadReplyRoute(as: LeadReplyAs, r: LeadRecipient): LeadRoute {
  const email = (why: string): LeadRoute => (r.hasEmail ? { via: "email", note: `${why} so this goes by email to the address they wrote from.` } : { via: null, note: `${why} and there's no email address to answer.` });
  if (!r.member) return email("They don't have a #NotesApp account with this email,");
  if (r.suspended) return email("Their account is suspended,");
  if (as === "team") {
    if (r.teen) return email("They're under 18, so the team answers outside Messages:");
    if (r.blockedTeam) return email("They've blocked #NotesApp's account,");
    return { via: "messages", note: "Goes to their Messages from @na-notesapp. Their answer comes to Admin → #NotesApp inbox." };
  }
  if (r.self) return { via: null, note: "This came from your own account, so you can't answer it as yourself." };
  if (r.teen && !r.followsMe) return email("They're under 18 and don't follow you, so Messages can't reach them from your account:");
  if (r.keepsToFollowers && !r.followsMe) return email("They only take messages from people they follow,");
  if (r.blockedMe) return email("Messages can't reach them from your account,");
  return { via: "messages", note: "Goes to their Messages from you, and the chat is in your own Messages too." };
}

/** The message in Messages: a line saying what it answers, then the reply. */
export const leadMessageText = (label: string, text: string) => `About your message to #NotesApp (${label}):\n\n${text}`;

/** The email: hello, the reply, who it's from, how to answer, and the start of what they wrote. From-name stays #NotesApp's. */
export function leadEmail(o: { as: LeadReplyAs; name: string; staffName: string; label: string; text: string; original: string; contact: string; site: string }) {
  const first = o.name.trim().split(/\s+/)[0] || "there";
  const sign = o.as === "team" ? "The #NotesApp team" : `${o.staffName}\n#NotesApp`;
  const original = o.original.trim().length > 600 ? `${o.original.trim().slice(0, 600)}…` : o.original.trim();
  return {
    subject: o.as === "team" ? `Re: your message to #NotesApp (${o.label})` : `${o.staffName} at #NotesApp answered your message`,
    text: `Hello ${first},\n\n${o.text}\n\n${sign}\n\nTo answer, write to ${o.contact} or use ${o.site}/contact.${original ? `\n\nYou wrote:\n${original}` : ""}`,
  };
}
