import type { Firestore } from "firebase-admin/firestore";
import { isKidUid } from "./kids";
import { MessageError } from "./messages-server";
import { realDeps, type NanaDeps } from "./nana-server";
import { textHash, wordsOf, keptTranslation, type Translatable } from "./chat-translate";
import type { TranslateLang } from "./translate";
import { translateSegments } from "./translate-server";

// Server-only. Translate messages in a chat (lib/chat-translate.ts): the other person's messages, by id, into the language chosen, in one
// call to Translate with Nana (lib/translate-server.ts, Claude, paid from the member's Nana allowance or their own AI account). Private
// words: never put in the shared store (`shared: false`), only kept on their own message, which only the people in the chat can read
// (firestore.rules: conversations/{cid}/messages, written by the server alone).

export type ChatTranslateResult = { texts: Record<string, string>; made: number };

export async function translateChatMessages(db: Firestore, uid: string, cid: string, ids: string[], to: TranslateLang, deps: NanaDeps = realDeps()): Promise<ChatTranslateResult> {
  if (isKidUid(uid)) throw new MessageError(403, "A child profile can't do that.");
  if (!cid || cid.includes("/")) throw new MessageError(404, "That chat wasn't found.");
  const conv = (await db.doc(`conversations/${cid}`).get()).data();
  if (!conv || !(conv.participants as string[] | undefined)?.includes(uid)) throw new MessageError(404, "That chat wasn't found.");
  const refs = ids.map((id) => db.doc(`conversations/${cid}/messages/${id}`));
  const snaps = await db.getAll(...refs);
  const texts: Record<string, string> = {};
  const todo: { id: string; words: string }[] = [];
  for (const s of snaps) {
    const d = s.data();
    if (!d) continue;
    const m: Translatable = { id: s.id, from: String(d.from ?? ""), text: String(d.text ?? ""), deleted: d.deleted, removed: d.removed, call: d.call, scheduledCall: d.scheduledCall, nanaText: d.nanaText };
    if (m.from === uid) continue; // your own words stay as you wrote them
    const words = wordsOf(m);
    if (!words) continue;
    const kept = keptTranslation(m, to);
    if (kept !== null) { texts[s.id] = kept; continue; }
    todo.push({ id: s.id, words });
  }
  if (!todo.length) return { texts, made: 0 };
  const r = await translateSegments(db, uid, todo.map((t) => t.words), to, { shared: false }, deps);
  const at = deps.now().toISOString();
  const batch = db.batch();
  todo.forEach((t, i) => {
    const text = r.texts[i] ?? t.words;
    texts[t.id] = text;
    batch.update(db.doc(`conversations/${cid}/messages/${t.id}`), { [`nanaText.${to}`]: { h: textHash(t.words), text, at } });
  });
  await batch.commit().catch((e) => console.error("[chat translate] keeping failed", e instanceof Error ? e.message : e));
  return { texts, made: todo.length };
}
