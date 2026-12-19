// Translate messages, per chat (Adams, 19 Dec 2026, from WhatsApp's contact info: "Translate messages"). Pure, client-safe; the server
// side is lib/chat-translate-server.ts, the switch is kept on this device by lib/chat-translate-client.ts.
//
// With the switch on, the other person's messages in that chat show in the language you chose, through Translate with Nana
// (lib/translate.ts, the same eight languages and the same Claude path as everywhere else), with Show original under each. Your own
// messages stay as you wrote them. A translation is kept on its message for both people, like a voice note's words:
//   conversations/{cid}/messages/{mid}.nanaText.{lang} = { h, text, at }
// where h is a short fingerprint of the words it was made from, so an edited message is translated afresh.

import { stripFormat } from "./message-format";
import { isTranslateLang, type TranslateLang } from "./translate";

export const CHAT_TRANSLATE_MAX = 30; // messages in one request
export const CHAT_TRANSLATE_RECENT = 60; // how far back the switch reaches when it's turned on

// FNV-1a, 32 bits, as hex: the same on the server and in the browser.
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export type NanaText = { h: string; text: string; at?: string };
export type Translatable = { id: string; from: string; text: string; deleted?: unknown; removed?: unknown; call?: unknown; scheduledCall?: unknown; pendingRequest?: unknown; nanaText?: Partial<Record<string, NanaText>> };

// The words a message is translated from: its text without **bold** and _italic_ marks. A call line, a sticker, a scheduled call card
// or a deleted message has none.
export const wordsOf = (m: Translatable) => (m.deleted || m.removed || m.call || m.scheduledCall ? "" : stripFormat(m.text || "").trim());

// The kept translation of a message into a language, when it was made from the words it has now.
export function keptTranslation(m: Translatable, lang: TranslateLang): string | null {
  const w = wordsOf(m);
  const k = m.nanaText?.[lang];
  return w && k && typeof k.text === "string" && k.h === textHash(w) ? k.text : null;
}

// Only worth showing when it says something different (a message already in that language comes back the same).
const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();
export const differs = (a: string, b: string) => norm(a) !== norm(b);

// Which of the other person's recent messages still need translating, newest first, at most CHAT_TRANSLATE_MAX.
export function toTranslate(messages: Translatable[], me: string, lang: TranslateLang, asked: Set<string>, recent = CHAT_TRANSLATE_RECENT): string[] {
  const out: string[] = [];
  for (const m of messages.slice(-recent).reverse()) {
    if (out.length >= CHAT_TRANSLATE_MAX) break;
    if (m.from === me || asked.has(`${lang}:${m.id}`)) continue;
    const w = wordsOf(m);
    if (!w || keptTranslation(m, lang) !== null) continue;
    out.push(m.id);
  }
  return out;
}

// The request's body, checked: message ids (no slashes, no repeats, at most CHAT_TRANSLATE_MAX) and a language.
export function cleanRequest(b: unknown): { ids: string[]; to: TranslateLang } | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (!isTranslateLang(o.to) || !Array.isArray(o.messageIds)) return null;
  const ids = Array.from(new Set(o.messageIds.map((x) => String(x ?? "").trim()).filter((x) => x && x.length <= 128 && !x.includes("/"))));
  if (!ids.length || ids.length > CHAT_TRANSLATE_MAX) return null;
  return { ids, to: o.to };
}
