import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MessageError, sendSystemMessage, type Notify } from "./messages-server";
import { OFFICIAL_UID } from "./official-account";
import type { UserProfile } from "./users";
import { effectiveTier } from "./effective-tier";
import { paletteRgb } from "./site-themes";
import { readSite } from "./site-server";
import {
  CRIMSON, GUEST_NAME_MAX, GUEST_TEXT_MAX, canHaveChatButton, chatSettingsOf, cleanChatSettings, cleanPhone, onProfilePage, waDigits,
  type ChatButtonSettings, type ChatButtonView,
} from "./chat-button";

// Server side of the NotesChat button (lib/chat-button.ts). Settings live on the member's own doc (chatButtons/{uid}); the public
// view is what a page or public/chat.js needs to draw it; a guest's message reaches the account's NotesChat inbox from #NotesApp's own
// account, with their name and number to reply on WhatsApp or by phone.

export type { ChatButtonView } from "./chat-button";

const hex = (rgb: [number, number, number]) => `#${rgb.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`;

async function byUsername(db: Firestore, username: string): Promise<{ uid: string; p: UserProfile & { accountKind?: string } } | null> {
  const u = String(username ?? "").toLowerCase().replace(/^@/, "");
  if (!/^[a-z0-9._-]{2,40}$/.test(u)) return null;
  const claim = (await db.doc(`usernames/${u}`).get()).data();
  const uid = String(claim?.uid ?? "");
  if (!uid) return null;
  const p = (await db.doc(`users/${uid}`).get()).data() as (UserProfile & { accountKind?: string }) | undefined;
  return p ? { uid, p } : null;
}

// The button as a page draws it. null when this account can't have one or turned it off.
export async function chatButtonView(db: Firestore, username: string): Promise<ChatButtonView | null> {
  const who = await byUsername(db, username);
  if (!who || !canHaveChatButton(who.p)) return null;
  const name = String(who.p.displayName || who.p.username);
  const s = chatSettingsOf((await db.doc(`chatButtons/${who.uid}`).get()).data(), name);
  if (!s.on) return null;
  let colourHex = CRIMSON;
  if (s.colour === "brand") {
    const site = await readSite(db, who.uid).catch(() => null);
    colourHex = hex(paletteRgb(site?.palette, effectiveTier(who.p)).base);
  }
  return { ...s, username: String(who.p.username), name, avatar: String(who.p.avatar ?? ""), colourHex, onProfile: onProfilePage(who.p) };
}

export async function getChatSettings(db: Firestore, uid: string): Promise<{ settings: ChatButtonSettings; allowed: boolean; username: string }> {
  const p = (await db.doc(`users/${uid}`).get()).data() as (UserProfile & { accountKind?: string }) | undefined;
  if (!p) throw new MessageError(404, "Profile not found.");
  const settings = chatSettingsOf((await db.doc(`chatButtons/${uid}`).get()).data(), String(p.displayName || p.username));
  return { settings, allowed: canHaveChatButton(p), username: String(p.username ?? "") };
}

export async function setChatSettings(db: Firestore, uid: string, input: unknown, now = new Date()): Promise<ChatButtonSettings> {
  const p = (await db.doc(`users/${uid}`).get()).data() as (UserProfile & { accountKind?: string }) | undefined;
  if (!p || !canHaveChatButton(p)) throw new MessageError(403, "The NotesChat button comes with a site (Free Basic and above) or an organisation page.");
  const clean = cleanChatSettings(input);
  await db.doc(`chatButtons/${uid}`).set({ ...clean, uid, at: now.toISOString() }, { merge: true });
  return (await getChatSettings(db, uid)).settings;
}

export type GuestInput = { name?: unknown; phone?: unknown; text?: unknown; page?: unknown };

// A visitor who isn't signed in: their name, number and message go to the account's NotesChat inbox from #NotesApp's account.
// Kept in chatLeads too, so the account can find them again. The caller limits how often one visitor can send.
export async function sendGuestMessage(db: Firestore, username: string, input: GuestInput, now = new Date(), notify?: Notify): Promise<{ ok: true }> {
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim().slice(0, GUEST_NAME_MAX);
  const phone = cleanPhone(input.phone);
  const text = String(input.text ?? "").trim().slice(0, GUEST_TEXT_MAX);
  if (name.length < 2) throw new MessageError(400, "Add your name.");
  if (!phone) throw new MessageError(400, "Add a phone number we can pass on, such as 0803 123 4567.");
  if (!text) throw new MessageError(400, "Write your message.");
  const view = await chatButtonView(db, username);
  if (!view) throw new MessageError(404, "This chat isn't available right now.");
  const uid = String((await db.doc(`usernames/${view.username.toLowerCase()}`).get()).data()?.uid ?? "");
  let page = "";
  try { const u = new URL(String(input.page ?? "")); if (u.protocol === "https:" || u.protocol === "http:") page = `${u.host}${u.pathname}`.slice(0, 120); } catch { /* none */ }
  const id = `${now.getTime()}_${randomBytes(3).toString("hex")}`;
  await db.doc(`chatLeads/${id}`).set({ ownerUid: uid, name, phone, text, page, at: now.toISOString() });
  const message = [
    `💬 New chat from your NotesChat button${page ? ` (on ${page})` : ""}`,
    `${name} · ${phone}`,
    "",
    text,
    "",
    `They aren't signed in to #NotesApp. Reply on WhatsApp: https://wa.me/${waDigits(phone)} or call ${phone}. (A reply here goes to the #NotesApp team, not to them.)`,
  ].join("\n");
  await sendSystemMessage(db, OFFICIAL_UID, uid, message, now, notify);
  return { ok: true };
}
