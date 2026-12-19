// Admin → Leads replies, the pure rules (lib/lead-replies.ts): how an answer as the #NotesApp team or as yourself reaches the person who
// wrote in (Messages for a member, email otherwise, and email when Messages can't reach them from that sender), and what the message
// and email say. Also the HR inbox's copy into Messages (lib/app-replies.ts messagesCopyText). Run: npm run test:leads
import assert from "node:assert/strict";
import { LEAD_REPLY_MAX, cleanLeadReply, isLeadReplyAs, leadEmail, leadMessageText, leadReplyRoute, type LeadRecipient } from "../../lib/lead-replies";
import { messagesCopyText } from "../../lib/app-replies";

const base: LeadRecipient = { member: true, self: false, suspended: false, teen: false, followsMe: false, keepsToFollowers: false, blockedTeam: false, blockedMe: false, hasEmail: true };
const r = (o: Partial<LeadRecipient> = {}) => ({ ...base, ...o });

// A member: both by Messages, and the page says where the answer comes back.
assert.equal(leadReplyRoute("team", r()).via, "messages");
assert.match(leadReplyRoute("team", r()).note, /@na-notesapp.*#NotesApp inbox/);
assert.equal(leadReplyRoute("me", r()).via, "messages");
assert.match(leadReplyRoute("me", r()).note, /your own Messages/);
// Not a member: email both ways; with no address, nothing can go.
assert.deepEqual([leadReplyRoute("team", r({ member: false })).via, leadReplyRoute("me", r({ member: false })).via], ["email", "email"]);
assert.equal(leadReplyRoute("team", r({ member: false, hasEmail: false })).via, null);
assert.equal(leadReplyRoute("me", r({ suspended: true })).via, "email");
// Under 18: the team answers by email; you by Messages only if they follow you.
assert.equal(leadReplyRoute("team", r({ teen: true })).via, "email");
assert.match(leadReplyRoute("team", r({ teen: true })).note, /under 18/);
assert.equal(leadReplyRoute("team", r({ teen: true, followsMe: true })).via, "email", "following a staff member doesn't open the team's Messages to a teen");
assert.equal(leadReplyRoute("me", r({ teen: true })).via, "email");
assert.match(leadReplyRoute("me", r({ teen: true })).note, /under 18 and don't follow you/);
assert.equal(leadReplyRoute("me", r({ teen: true, followsMe: true })).via, "messages");
// An adult who kept "followers only", and blocks.
assert.equal(leadReplyRoute("me", r({ keepsToFollowers: true })).via, "email");
assert.equal(leadReplyRoute("me", r({ keepsToFollowers: true, followsMe: true })).via, "messages");
assert.equal(leadReplyRoute("team", r({ keepsToFollowers: true })).via, "messages", "the team's account isn't a member writing to a member");
assert.equal(leadReplyRoute("team", r({ blockedTeam: true })).via, "email");
assert.equal(leadReplyRoute("me", r({ blockedTeam: true })).via, "messages");
assert.equal(leadReplyRoute("me", r({ blockedMe: true })).via, "email");
// Your own lead: only as the team.
assert.equal(leadReplyRoute("me", r({ self: true })).via, null);
assert.equal(leadReplyRoute("team", r({ self: true })).via, "messages");

assert.ok(isLeadReplyAs("team") && isLeadReplyAs("me") && !isLeadReplyAs("hr") && !isLeadReplyAs(undefined));
assert.equal(cleanLeadReply("  a\r\nb  "), "a\nb");
assert.equal(cleanLeadReply("x".repeat(5000)).length, LEAD_REPLY_MAX);
assert.equal(cleanLeadReply(7), "");
assert.ok(leadMessageText("General support", "x".repeat(LEAD_REPLY_MAX)).length <= 2000, "fits one message");
assert.equal(leadMessageText("General support", "Hello"), "About your message to #NotesApp (General support):\n\nHello");

const e = { name: "Ada Obi", staffName: "Kemi Ade", label: "General support", text: "We can help.", original: "My order is late.", contact: "hello@example.test", site: "https://example.test" };
const team = leadEmail({ ...e, as: "team" });
assert.equal(team.subject, "Re: your message to #NotesApp (General support)");
assert.equal(team.text, "Hello Ada,\n\nWe can help.\n\nThe #NotesApp team\n\nTo answer, write to hello@example.test or use https://example.test/contact.\n\nYou wrote:\nMy order is late.");
const me = leadEmail({ ...e, as: "me" });
assert.equal(me.subject, "Kemi Ade at #NotesApp answered your message");
assert.ok(me.text.includes("We can help.\n\nKemi Ade\n#NotesApp\n\n"));
assert.ok(leadEmail({ ...e, as: "team", original: "y".repeat(900) }).text.endsWith(`${"y".repeat(600)}…`));
assert.ok(leadEmail({ ...e, as: "team", name: "" }).text.startsWith("Hello there,"));

assert.equal(messagesCopyText("Campus Ambassador", "Hi"), "About your application for Campus Ambassador:\n\nHi");
const long = messagesCopyText("Campus Ambassador", "z".repeat(2000));
assert.equal(long.length, 2000);
assert.ok(long.endsWith("… (the rest is on your application)"));

console.log("LEAD REPLIES RULES OK");
