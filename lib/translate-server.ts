import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { setting } from "@/lib/config";
import { NanaError } from "./nana";
import { gemModel, realDeps, runAi, type NanaDeps, type SystemBlock } from "./nana-server";
import { memberTier, type Meter } from "./nana-meter";
import { PROMPT_NAMES, TRANSLATE_ENGINE, batches, isTranslateLang, parseNumbered, translateSystem, translateTask, type TranslateLang } from "./translate";

// Server-only. Translate with Nana (lib/translate.ts): pieces of text in, the same pieces in another language out, from Claude through
// runAi (the member's own AI account first, else #NotesApp's Pearl, paid from their Nana allowance and credit).
//
// Public words are kept piece by piece, so a journal, a caption or a drama line costs once per language, whoever asks first:
//   nanaTranslations/{hash}   { to, text, at, expireAt, hits }   server-only; hash = sha256(language + the piece), so the source words
//                                                                 themselves are never stored here, only their translation
// Private words (a message, a voice note) are never kept here: `shared: false`.

const KEEP_DAYS = 120;
const PARALLEL = 8; // a full request (REQUEST_MAX_CHARS) is one round of calls at once, well inside a minute
export const perUserTranslateLimit = () => Math.max(1, Number(setting("NANA_TRANSLATE_DAILY")) || 300); // calls on our account a day (a long video's captions are a few dozen)
// Claude's keys stay as they were first made; another engine's include its name, so moving a language to it starts afresh.
const keyOf = (to: TranslateLang, text: string) => {
  const engine = TRANSLATE_ENGINE[to];
  return createHash("sha256").update(`${engine === "claude" ? "" : `${engine}\u0000`}${to}\u0000${text}`).digest("hex").slice(0, 40);
};

export type TranslateResult = { texts: string[]; kept: number; made: number; via?: "own" | "platform" };

export async function translateSegments(db: Firestore, uid: string, texts: string[], to: unknown, opts: { shared: boolean }, deps: NanaDeps = realDeps()): Promise<TranslateResult> {
  if (!isTranslateLang(to)) throw new NanaError("Choose a language to translate into.");
  const now = deps.now();
  const out: (string | null)[] = texts.map((t) => (t.trim() ? null : ""));
  let kept = 0;
  const refs = texts.map((t) => (t.trim() && opts.shared ? db.doc(`nanaTranslations/${keyOf(to, t)}`) : null));
  if (opts.shared) {
    const want = refs.filter((r): r is NonNullable<typeof r> => !!r);
    const snaps = want.length ? await db.getAll(...want) : [];
    const byPath = new Map(snaps.map((s) => [s.ref.path, s.data()]));
    refs.forEach((r, i) => {
      const d = r ? byPath.get(r.path) : undefined;
      if (d && typeof d.text === "string" && d.to === to) { out[i] = d.text; kept++; }
    });
  }
  const missing = out.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  if (!missing.length) return { texts: out as string[], kept, made: 0 };

  const todo = missing.map((i) => texts[i]);
  const engine = ENGINES[TRANSLATE_ENGINE[to]];
  const made = await engine({ db, uid, to, texts: todo, deps });
  missing.forEach((i, k) => { out[i] = made.texts[k] || texts[i]; });
  if (opts.shared) {
    const expireAt = new Date(now.getTime() + KEEP_DAYS * 86_400_000);
    const batch = db.batch();
    for (const i of missing) batch.set(refs[i]!, { to, text: out[i], at: now.toISOString(), expireAt });
    await batch.commit().catch((e) => console.error("[translate] keeping failed", e instanceof Error ? e.message : e));
  }
  return { texts: out as string[], kept, made: missing.length, via: made.via };
}

// The engines (TRANSLATE_ENGINE in lib/translate.ts): pieces in, the same pieces translated out, in order.
type EngineArgs = { db: Firestore; uid: string; to: TranslateLang; texts: string[]; deps: NanaDeps };
type Engine = (a: EngineArgs) => Promise<{ texts: string[]; via?: "own" | "platform" }>;

// Claude, through runAi: the member's own AI account first, else #NotesApp's Pearl, metered.
const claudeEngine: Engine = async ({ db, uid, to, texts: todo, deps }) => {
  const now = deps.now();
  const res: string[] = todo.map(() => "");
  let via: "own" | "platform" | undefined;
  const system: SystemBlock[] = [{ type: "text", text: translateSystem(), cache_control: { type: "ephemeral" } }];
  const meter: Meter = { uid, tier: await memberTier(db, uid), gem: "pearl", effort: "low" };
  const one = async (group: number[]) => {
    const pieces = group.map((g) => todo[g]);
    const ran = await runAi(db, deps, now, uid, {
      system, messages: [{ role: "user", content: translateTask(to, pieces) }],
      maxTokens: Math.min(16_000, 800 + Math.ceil(pieces.reduce((n, p) => n + p.length, 0) * 1.2)), model: gemModel("pearl"), effort: "low",
    }, perUserTranslateLimit(), meter);
    if (!ran.completion) throw new NanaError(ran.notice ?? "Nana can't translate right now: today's translations are used up. Connect your own AI account on the Nana page for more, or try again tomorrow.", 429);
    via = ran.via;
    let got = ran.completion.refused ? null : parseNumbered(ran.completion.text, pieces.length);
    // A batch that came back broken is asked again a piece at a time, so one odd paragraph doesn't lose the rest.
    if (!got) {
      got = [];
      for (const p of pieces) {
        const again = await runAi(db, deps, now, uid, { system, messages: [{ role: "user", content: translateTask(to, [p]) }], maxTokens: Math.min(8_000, 400 + p.length * 2), model: gemModel("pearl"), effort: "low" }, perUserTranslateLimit(), meter);
        const r = again.completion && !again.completion.refused ? parseNumbered(again.completion.text, 1) : null;
        if (!r) throw new NanaError(`Nana couldn't translate that into ${PROMPT_NAMES[to].split(" (")[0]} just now. Try again in a moment.`, 502);
        got.push(r[0]);
      }
    }
    group.forEach((g, k) => { res[g] = got![k] || todo[g]; });
  };
  // A few batches at once, so a long caption track is minutes of words in seconds, not one call after another.
  const groups = batches(todo);
  for (let k = 0; k < groups.length; k += PARALLEL) await Promise.all(groups.slice(k, k + PARALLEL).map(one));
  return { texts: res, via };
};
const ENGINES: Record<string, Engine> = { claude: claudeEngine };
