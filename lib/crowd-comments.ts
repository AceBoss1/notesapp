// Comments typed on the crowd's page (owner, 30 Dec 2026: "make comments available to be feeded back to original live, because that live is
// only viewed by 100 max not the millions who can even view on there relayed #NigeriaDecides2027 page"). Pure and client-safe; the server
// side is crowdComment in lib/crowd-comments-server.ts. A comment goes into the original live's own chat, marked with where it was typed,
// and the producer picks what goes on air as before.
export const CROWD_COMMENT_MAX = 200;
export const CROWD_COMMENT_EVERY_S = 30; // one person's wait between two
export const CROWD_COMMENTS_A_MINUTE = 60; // about what a producer can read; past it the page says so
export const COMMENTS_BUSY = "Lots of people are commenting right now, so yours didn't go in. Try again in a minute.";

// Invisible and direction-changing characters go; so do line breaks.
const HIDDEN = /[\u0000-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g;
// A link, an address or a phone number: with millions watching these are nearly always a scam, and a private number shouldn't be read out.
const LINK = /(?:https?:|www\.)|\b[\w-]+\.(?:com|net|org|ng|info|biz|xyz|link|site|online|shop|app|me|ly|gl|co|io|tv|top|click)\b|[\w.+-]+@[\w-]+\.\w/i;
const PHONE = /(?:\+?\d[\s().-]?){10,}/;
export function cleanCrowdComment(v: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = (typeof v === "string" ? v : "").replace(HIDDEN, " ").replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, error: "Write something first." };
  if (Array.from(text).length > CROWD_COMMENT_MAX) return { ok: false, error: `Keep it to ${CROWD_COMMENT_MAX} characters.` };
  if (LINK.test(text)) return { ok: false, error: "Links and email addresses can't go in comments here." };
  if (PHONE.test(text)) return { ok: false, error: "Phone and account numbers can't go in comments here." };
  return { ok: true, text };
}

// How many went in this minute (liveCrowds/<id>/state/comments). null: this minute is full.
export type CommentMinute = { m: number; n: number };
export function nextComment(cur: CommentMinute | undefined, now: number): CommentMinute | null {
  const m = Math.floor(now / 60_000);
  if (cur?.m !== m) return { m, n: 1 };
  return cur.n >= CROWD_COMMENTS_A_MINUTE ? null : { m, n: cur.n + 1 };
}
