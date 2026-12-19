// Chat lock (Adams, 19 Dec 2026, from WhatsApp's contact info: "Lock and hide this chat on this device"). Pure, client-safe; the
// browser side is lib/chat-lock-client.ts.
//
// A locked chat leaves the inbox on this device and sits behind a secret code: a "Locked chats" row at the top of Messages opens them,
// or, with that row hidden, typing the code in the search box. Opening a locked chat by its link asks for the code too, and a device
// notification for it says "New message" without the sender's name.
//
// It is a screen lock on this device only. Nothing changes on the server: the messages, who can read them (firestore.rules) and the other
// person's view stay exactly as they are, and the chat is open as usual on any other device signed in to the account. A child profile
// never has Messages (lib/kids.ts), so it never has a chat lock either.

export const CODE_MIN = 4;
export const CODE_MAX = 8;
export const OPEN_FOR_MS = 10 * 60_000; // unlocked until 10 minutes after the last time you used a locked chat, or the tab closes
export const FREE_TRIES = 5; // wrong codes before a wait
export const RESET_WINDOW_MS = 15 * 60_000; // forgot the code: sign out, sign in again, and within 15 minutes set a new one

export type ChatLockState = {
  v: 1;
  salt: string; // hex
  hash: string; // hex, PBKDF2-SHA-256 of the code
  setAt: string; // ISO, when the code was set
  cids: string[]; // the locked chats
  hideRow?: boolean; // no "Locked chats" row: type the code in the search box instead
  wrong?: number; // wrong codes in a row
  waitUntil?: string; // ISO: no tries before this
};

export const isCodeShape = (v: string) => new RegExp(`^\\d{${CODE_MIN},${CODE_MAX}}$`).test(v);

// A new code: digits only, 4 to 8 of them, and not one anybody would guess first.
export function codeProblem(code: string, again?: string): string | null {
  if (!isCodeShape(code)) return `Use ${CODE_MIN} to ${CODE_MAX} numbers.`;
  if (/^(\d)\1+$/.test(code)) return "Pick a code that's harder to guess than that.";
  const up = "0123456789012345", down = "9876543210987654";
  if (up.includes(code) || down.includes(code)) return "Pick a code that's harder to guess than that.";
  if (again !== undefined && again !== code) return "The two codes aren't the same.";
  return null;
}

// After FREE_TRIES wrong codes, a wait that doubles each time: 30 seconds, 1 minute, 2 … up to 15 minutes.
export function waitAfter(wrong: number): number {
  if (wrong < FREE_TRIES) return 0;
  return Math.min(15 * 60_000, 30_000 * 2 ** (wrong - FREE_TRIES));
}
export function waitLeft(s: Pick<ChatLockState, "waitUntil">, now: number): number {
  const t = s.waitUntil ? Date.parse(s.waitUntil) : NaN;
  return Number.isFinite(t) && t > now ? t - now : 0;
}

// Forgot the code: allowed only just after a fresh sign-in that came after the code was set (Firebase's lastSignInTime changes on a
// real sign-in, not when a session is merely kept). Knowing the account's sign-in stands in for the code.
export function mayReset(s: Pick<ChatLockState, "setAt">, lastSignInTime: string | undefined | null, now: number): boolean {
  const signedIn = lastSignInTime ? Date.parse(lastSignInTime) : NaN;
  const setAt = Date.parse(s.setAt);
  return Number.isFinite(signedIn) && Number.isFinite(setAt) && signedIn > setAt && now - signedIn >= 0 && now - signedIn < RESET_WINDOW_MS;
}

export const isLocked = (s: ChatLockState | null, cid: string | undefined) => !!s && !!cid && s.cids.includes(cid);
export function withChat(s: ChatLockState, cid: string, lock: boolean): ChatLockState {
  const cids = s.cids.filter((c) => c !== cid);
  return { ...s, cids: lock ? [...cids, cid] : cids };
}

// The inbox: the rows to show in the main list, and the locked ones (shown only once the code is in).
export function splitLocked<T extends { id: string }>(rows: T[], s: ChatLockState | null): { open: T[]; locked: T[] } {
  if (!s || !s.cids.length) return { open: rows, locked: [] };
  return { open: rows.filter((r) => !s.cids.includes(r.id)), locked: rows.filter((r) => s.cids.includes(r.id)) };
}

// What a device notification for a locked chat says: nothing about who or what.
export const LOCKED_PUSH = { title: "#NotesApp", body: "New message" };

export const toHex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

// Read what is kept on the device, refusing anything that isn't a chat lock.
export function parseState(raw: string | null): ChatLockState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<ChatLockState>;
    if (s?.v !== 1 || typeof s.salt !== "string" || typeof s.hash !== "string" || typeof s.setAt !== "string" || !Array.isArray(s.cids)) return null;
    return { v: 1, salt: s.salt, hash: s.hash, setAt: s.setAt, cids: s.cids.map(String).filter((c) => c && !c.includes("/")).slice(0, 500), ...(s.hideRow ? { hideRow: true } : {}), ...(Number(s.wrong) > 0 ? { wrong: Number(s.wrong) } : {}), ...(typeof s.waitUntil === "string" ? { waitUntil: s.waitUntil } : {}) };
  } catch { return null; }
}
