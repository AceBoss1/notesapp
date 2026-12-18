import type { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { clientIp } from "./rate-limit";
import { setting } from "./config";
import { isLocalHost } from "./host";
import { GUEST_COOKIE, GUEST_COOKIE_DAYS, cleanGuestId, guestUnlockKey, looksLikeBot } from "./guest-viewers";

// Signed-out visitors on ClockIt-Na and NotesDrama (lib/guest-viewers.ts has the rules). NotesCube keeps its own (lib/cube/api.ts
// visitorKey), which works the same way.

const salt = () => setting("AD_HASH_SALT") || "notesapp";
const hash = (s: string, n: number) => createHash("sha256").update(`${s}|${salt()}`).digest("hex").slice(0, n);

export const isBotRequest = (req: NextRequest) => looksLikeBot(req.headers.get("user-agent"));

// Who a view is from, for counting it once a day: a member by their account, a visitor by their address and browser, hashed with the
// salt so neither is kept.
export const viewVisitor = (req: NextRequest, uid: string | null | undefined) =>
  hash(uid ? `member|${uid}` : `guest|${clientIp(req)}|${req.headers.get("user-agent") || ""}`, 24);

// A visitor's NotesDrama unlock key from their guest cookie (null: no cookie yet, or one we didn't make).
export function guestUnlockKeyOf(req: NextRequest): string | null {
  const id = cleanGuestId(req.cookies.get(GUEST_COOKIE)?.value);
  return id ? guestUnlockKey(hash(`guest-cookie|${id}`, 32)) : null;
}
// A new guest cookie, for a visitor's first unlock ad: its value and the key their unlocks go under.
export function newGuestId(): { id: string; key: string } {
  const id = randomBytes(24).toString("base64url");
  return { id, key: guestUnlockKey(hash(`guest-cookie|${id}`, 32)) };
}
// Only the NotesDrama API reads it, so it's sent nowhere else.
export function setGuestCookie(req: NextRequest, res: NextResponse, id: string) {
  res.cookies.set(GUEST_COOKIE, id, { httpOnly: true, secure: !isLocalHost(req.nextUrl.hostname), sameSite: "lax", path: "/api/drama", maxAge: GUEST_COOKIE_DAYS * 86_400 });
}
