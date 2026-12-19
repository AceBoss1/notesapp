// Disappearing messages (Adams, 19 Dec 2026: borrowed from WhatsApp with the contact info panel, timers of 24 hours, 7 days and 90 days).
// Pure, client-safe; the server side is lib/disappearing-server.ts.
//
// Someone in a one-to-one chat, or an admin of a group, sets a timer on the chat:
//   conversations/{cid}.disappear = { after: "24h" | "7d" | "90d", by: uid, at: ISO }
// From then on every new message in it is written with expireAt (a Timestamp: createdAt + the timer). Messages already sent are left as
// they are, and turning the timer off doesn't bring back or change the ones already timed. The 15-minute job (/api/cron/reminders) deletes
// each message once its time is up, with its files, its kept copies (Saved → From chats) and its translations; Firestore's TTL policy on
// messages.expireAt (firestore.indexes.json) is the backstop. A line in the chat says who turned it on or off.

export const DISAPPEAR = {
  "24h": { label: "24 hours", ms: 24 * 3600_000 },
  "7d": { label: "7 days", ms: 7 * 24 * 3600_000 },
  "90d": { label: "90 days", ms: 90 * 24 * 3600_000 },
} as const;
export type DisappearKey = keyof typeof DISAPPEAR;
export const DISAPPEAR_KEYS = Object.keys(DISAPPEAR) as DisappearKey[];
export const isDisappearKey = (v: unknown): v is DisappearKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(DISAPPEAR, v);

export type DisappearSetting = { after: DisappearKey; by: string; at: string };
export const settingOf = (conv: { disappear?: unknown } | undefined | null): DisappearSetting | null => {
  const d = conv?.disappear as Partial<DisappearSetting> | undefined;
  return d && isDisappearKey(d.after) ? { after: d.after, by: String(d.by ?? ""), at: String(d.at ?? "") } : null;
};

// When a message written now, in a chat with this setting, disappears (null: it stays).
export function expiryFor(conv: { disappear?: unknown } | undefined | null, now: Date): Date | null {
  const s = settingOf(conv);
  return s ? new Date(now.getTime() + DISAPPEAR[s.after].ms) : null;
}

// The line in the chat when the timer changes.
export function noticeText(after: DisappearKey | null, byName: string): string {
  return after ? `${byName} turned on disappearing messages. New messages will disappear ${DISAPPEAR[after].label} after they're sent.` : `${byName} turned off disappearing messages.`;
}

export const DISAPPEARED_TEXT = "⏱ This message disappeared";
