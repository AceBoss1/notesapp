"use client";

import { auth } from "@/lib/firebase";
import { REQUEST_MAX_CHARS, SEGMENTS_MAX, SEGMENT_MAX, isTranslateLang, type TranslateLang } from "./translate";

// Translate with Nana, in the browser (lib/translate.ts). The language last chosen is remembered on this device and shared by every
// place Nana translates (chats too), so a member picks it once.
const LAST = "notesapp:translateTo";
export function lastLang(): TranslateLang | null {
  try { const v = localStorage.getItem(LAST); return isTranslateLang(v) ? v : null; } catch { return null; }
}
export function rememberLang(l: TranslateLang) { try { localStorage.setItem(LAST, l); } catch { /* private mode */ } }

// What has been translated on this visit, so going back and forth between languages costs nothing.
const seen = new Map<string, Promise<string[]>>();

// The pieces in the language chosen, through /api/nana/translate (signed-in members).
export function translateTexts(texts: string[], to: TranslateLang): Promise<string[]> {
  const key = `${to}\u0000${texts.join("\u0001")}`;
  const have = seen.get(key);
  if (have) return have;
  const p = (async () => {
    const u = auth.currentUser;
    if (!u) throw new Error("Sign in to translate with Nana.");
    const r = await fetch("/api/nana/translate", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await u.getIdToken()}` }, body: JSON.stringify({ texts, to }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Nana couldn't translate that just now.");
    return (j.texts as string[]) ?? [];
  })();
  p.catch(() => seen.delete(key));
  seen.set(key, p);
  return p;
}

// More pieces than one request carries (a long NotesDrama episode): sent in parts, in order.
export async function translateMany(texts: string[], to: TranslateLang): Promise<string[]> {
  const out: string[] = [];
  let part: string[] = [], n = 0;
  const send = async () => { if (part.length) out.push(...(part.some((t) => t.trim()) ? await translateTexts(part, to) : part)); part = []; n = 0; };
  for (const t0 of texts) {
    const t = t0.slice(0, SEGMENT_MAX);
    if (part.length && (part.length >= SEGMENTS_MAX || n + t.length > REQUEST_MAX_CHARS)) await send();
    part.push(t); n += t.length;
  }
  await send();
  return out;
}
