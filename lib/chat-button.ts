// The NotesChat button (owner, 24 Dec 2026: "NotesChat button in addition to external usage should be on by default on any
// ../s/username and business or organisation page"; sample: docs/mockups/owner-asks-24dec section 2).
// A floating button with a greeting bubble. Visitors type a message and continue in NotesChat: signed-in members message the account
// straight away; anyone else can sign in or leave their name and number, which reaches the account's NotesChat inbox from #NotesApp.
// Where it shows: on every member site (/s/<username>), on Business, Enterprise and organisation pages (/u/<username>), and on any
// other website through one line (public/chat.js) or the link /chat/<username>. On by default; the member can turn it off.
import type { UserProfile } from "./users";
import { effectiveTier } from "./effective-tier";
import { meetsTier } from "./site-themes";

export type ChatColour = "crimson" | "brand";
export type ChatSide = "right" | "left";
export type ChatButtonSettings = { on: boolean; greeting: string; colour: ChatColour; side: ChatSide };
export type ChatButtonView = ChatButtonSettings & { username: string; name: string; avatar: string; colourHex: string; onProfile: boolean };
export const GREETING_MAX = 160;
export const GUEST_NAME_MAX = 60;
export const GUEST_TEXT_MAX = 1000;
export const CRIMSON = "#7a0026";

export const defaultGreeting = (name: string) => `Hi, welcome to ${name || "us"} 👋 How can we help you today?`;

type Who = Pick<UserProfile, "username" | "role" | "accountTier"> & { accountKind?: string; displayName?: string; suspended?: boolean };

// A site (Free Basic and above), or a Business, Enterprise or organisation page.
export const canHaveChatButton = (p: Who) => !p.suspended && !!p.username && (p.accountKind === "organisation" || meetsTier(effectiveTier(p), "basic"));
// The button on their #NotesApp profile page too: Business, Enterprise and organisations.
export const onProfilePage = (p: Who) => p.accountKind === "organisation" || meetsTier(effectiveTier(p), "business");

export function chatSettingsOf(raw: unknown, name: string): ChatButtonSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const greeting = typeof r.greeting === "string" && r.greeting.trim() ? r.greeting.trim().slice(0, GREETING_MAX) : defaultGreeting(name);
  return { on: r.on !== false, greeting, colour: r.colour === "brand" ? "brand" : "crimson", side: r.side === "left" ? "left" : "right" };
}

// What the member may change, cleaned. Unknown keys are dropped.
export function cleanChatSettings(input: unknown): Partial<ChatButtonSettings> {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: Partial<ChatButtonSettings> = {};
  if (typeof r.on === "boolean") out.on = r.on;
  if (typeof r.greeting === "string") out.greeting = r.greeting.replace(/\s+/g, " ").trim().slice(0, GREETING_MAX);
  if (r.colour === "crimson" || r.colour === "brand") out.colour = r.colour;
  if (r.side === "right" || r.side === "left") out.side = r.side;
  return out;
}

// A Nigerian or international phone number a guest leaves, kept as digits with an optional +; null when it isn't one.
export function cleanPhone(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/[\s()-]/g, "");
  if (!/^\+?\d{7,15}$/.test(s)) return null;
  return s;
}
// wa.me wants international digits: 0803… becomes 234803….
export function waDigits(phone: string): string {
  const d = phone.replace(/^\+/, "");
  return d.startsWith("0") && d.length === 11 ? `234${d.slice(1)}` : d;
}

export const embedCode = (origin: string, username: string) => `<script src="${origin}/chat.js" data-user="${username}" async></script>`;
export const chatLink = (origin: string, username: string) => `${origin}/chat/${username}`;
