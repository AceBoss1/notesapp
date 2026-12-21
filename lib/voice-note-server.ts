import type { Firestore } from "firebase-admin/firestore";
import { setting } from "@/lib/config";
import { NanaError } from "./nana";
import { realDeps, type NanaDeps } from "./nana-server";
import { speechReady } from "./moments-captions-server";
import { isTranslateLang, type TranslateLang } from "./translate";
import { translateSegments } from "./translate-server";
import { splitWav, wavSeconds } from "./wav";

// Server-only. Voice notes in words (Adams, 19 Dec 2026, Translate with Nana in place of NKENNEAi): a transcript of what was said, from
// the speech model on Cloudflare Workers AI (the one Moments captions and Notes Live Studio subtitles use), then Translate with Nana into
// any of the eight languages (lib/translate.ts). Only when someone in the conversation taps; the sound is not kept, and the words are
// kept on the message for both people, so nothing is asked twice:
//   conversations/{cid}/messages/{mid}.voiceText.{i}.{transcript | en | pcm | yo | ig | ha | sw | lg | fr}
// (older notes may also hold "to-english" / "to-swahili" from NKENNEAi; they still show.)

export const VOICE_MAX_SECONDS = 120; // a 16 kHz WAV of two minutes is under 4 MB, inside a request's limit
const PIECE_SECONDS = 30;
const DEFAULT_MODEL = "@cf/openai/whisper-large-v3-turbo";
const account = () => (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
const token = () => (setting("CLOUDFLARE_AI_TOKEN") || "").trim();
export const voiceWordsReady = () => speechReady();

export type Transcribe = (wav: ArrayBuffer) => Promise<string>;
// The model hears the language for itself (no `language`), so a note in Yorùbá or Kiswahili is written down as said.
const realTranscribe: Transcribe = async (wav) => {
  const model = (setting("VOICE_NOTE_MODEL") || setting("MOMENT_CAPTIONS_MODEL") || "").trim() || DEFAULT_MODEL;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account()}/ai/run/${model}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ audio: Buffer.from(wav).toString("base64"), task: "transcribe", vad_filter: true }),
    signal: AbortSignal.timeout(40_000),
  });
  const j = (await res.json().catch(() => null)) as { result?: { text?: unknown }; success?: boolean } | null;
  if (!res.ok || !j || j.success === false) throw new Error(`speech service answered ${res.status}`);
  return String(j.result?.text ?? "").trim();
};
export type VoiceDeps = { transcribe: Transcribe; nana: NanaDeps; ready: boolean };
export const realVoiceDeps = (): VoiceDeps => ({ transcribe: realTranscribe, nana: realDeps(), ready: voiceWordsReady() });

export type VoiceMode = "transcript" | TranslateLang;
const isMode = (m: unknown): m is VoiceMode => m === "transcript" || isTranslateLang(m);

async function transcriptOf(wav: ArrayBuffer | null, deps: VoiceDeps): Promise<string> {
  if (!deps.ready) throw new NanaError("Voice notes can't be written down yet: the speech service isn't set up.", 503);
  if (!wav) throw new NanaError("Send the voice note as audio.");
  const seconds = wavSeconds(wav);
  if (seconds === null) throw new NanaError("That recording couldn't be read. Play it once, then try again.");
  if (seconds > VOICE_MAX_SECONDS + 1) throw new NanaError(`Voice notes up to ${VOICE_MAX_SECONDS / 60} minutes can be written down and translated.`, 413);
  const said: string[] = [];
  try { for (const piece of splitWav(wav, PIECE_SECONDS)) said.push(await deps.transcribe(piece)); }
  catch (e) {
    console.error("[voice note]", e instanceof Error ? e.message : e);
    throw new NanaError("The voice note couldn't be written down just now. Try again in a moment.", 502);
  }
  const text = said.filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 4_000);
  if (!text) throw new NanaError("Nothing could be heard in that voice note.", 422);
  return text;
}

export async function voiceNoteWords(db: Firestore, me: string, input: { cid: string; mid: string; i: number; mode: unknown; wav: ArrayBuffer | null }, deps: VoiceDeps = realVoiceDeps()): Promise<{ text: string; transcript: string; fromKept: boolean }> {
  const { cid, mid, i, mode } = input;
  if (!isMode(mode)) throw new NanaError("Choose the transcript or a language.");
  if (!cid || !mid || cid.includes("/") || mid.includes("/") || !Number.isInteger(i) || i < 0) throw new NanaError("Which voice note?");
  const conv = (await db.doc(`conversations/${cid}`).get()).data();
  if (!conv || !(conv.participants as string[] | undefined)?.includes(me)) throw new NanaError("That voice note wasn't found.", 404);
  const msgRef = db.doc(`conversations/${cid}/messages/${mid}`);
  const msg = (await msgRef.get()).data();
  const a = (msg?.attachments as { kind?: string }[] | undefined)?.[i];
  if (!msg || msg.deleted || msg.removed || a?.kind !== "audio") throw new NanaError("That voice note wasn't found.", 404);
  const kept = (msg.voiceText as Record<string, Record<string, string>> | undefined)?.[String(i)] ?? {};
  if (kept[mode]) return { text: kept[mode], transcript: kept.transcript ?? "", fromKept: true };
  const transcript = kept.transcript || await transcriptOf(input.wav, deps);
  if (!kept.transcript) await msgRef.update({ [`voiceText.${i}.transcript`]: transcript });
  if (mode === "transcript") return { text: transcript, transcript, fromKept: false };
  // A private message: translated for this conversation only, never put in the shared store.
  const [text] = (await translateSegments(db, me, [transcript], mode, { shared: false }, deps.nana)).texts;
  await msgRef.update({ [`voiceText.${i}.${mode}`]: text });
  return { text, transcript, fromKept: false };
}
