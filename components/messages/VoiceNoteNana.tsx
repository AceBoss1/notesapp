"use client";

import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { toWav16k } from "@/lib/wav";
import { HTML_LANG, TRANSLATE_LABEL, TRANSLATE_LANGUAGES, isTranslateLang, type TranslateLang } from "@/lib/translate";
import { LanguageSheet } from "@/components/nana/TranslateWithNana";
import { fileQuery } from "./MediaViewer";

let ready: Promise<boolean> | null = null; // whether voice notes can be written down here, asked once per visit
const isReady = () => (ready ??= fetch("/api/nana/voice", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ready === true).catch(() => false));

// What a kept entry is called: the transcript, a language, or an older NKENNEAi one.
const labelOf = (k: string) => k === "transcript" ? "Transcript" : isTranslateLang(k) ? `${TRANSLATE_LANGUAGES[k]} · Nana` : k === "to-english" ? "English" : k === "to-swahili" ? "Kiswahili" : "";
const langOf = (k: string) => (isTranslateLang(k) ? HTML_LANG[k] : k === "to-english" ? "en" : k === "to-swahili" ? "sw" : undefined);

// Under a voice note: Transcript (what was said, written down by the speech model) and Translate with Nana into any of the eight
// languages (lib/translate.ts). Only when someone taps; the words are kept on the message for both people, so nothing is asked twice.
// The note goes as 16 kHz mono WAV, decoded from the copy this site already plays (lib/wav.ts), only when there is no transcript yet.
export default function VoiceNoteNana({ cid, mid, i, mine, kept }: { cid: string; mid: string; i: number; mine: boolean; kept?: Record<string, string> }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [made, setMade] = useState<Record<string, string>>({});
  const [picking, setPicking] = useState(false);
  useEffect(() => { void isReady().then(setOn); }, []);
  const texts: Record<string, string> = { ...kept, ...made };
  const shown = Object.keys(texts).filter((k) => texts[k] && labelOf(k));
  if (!on && !shown.length) return null;

  async function ask(mode: "transcript" | TranslateLang) {
    const u = auth.currentUser;
    if (!u) return;
    setBusy(mode); setError("");
    try {
      const token = await u.getIdToken();
      const fd = new FormData();
      fd.append("cid", cid); fd.append("mid", mid); fd.append("i", String(i)); fd.append("mode", mode);
      if (!texts.transcript) {
        const raw = await fetch(`${fileQuery(cid, { mid, i })}&raw=1`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (!raw.ok) throw new Error("Couldn't get the voice note.");
        fd.append("audio", await toWav16k(await raw.arrayBuffer()), "voice-note.wav");
      }
      const r = await fetch("/api/nana/voice", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "That didn't work.");
      setMade((m) => ({ ...m, ...(j.transcript ? { transcript: String(j.transcript) } : {}), [mode]: String(j.text) }));
    } catch (e) { setError(e instanceof Error ? e.message : "That didn't work."); }
    finally { setBusy(null); }
  }
  const line = mine ? "border-white/30" : "border-rule";
  const chip = `rounded-full border px-2.5 py-0.5 font-ui text-[11.5px] font-semibold disabled:opacity-50 ${mine ? "border-white/50 text-white hover:bg-white/10" : "border-rule text-crimson hover:border-crimson"}`;
  return (
    <div className="mt-1.5 max-w-[16rem]" data-voice-note-nana>
      {shown.map((k) => (
        <div key={k} className={`mt-1.5 border-t pt-1.5 text-[13px] leading-snug ${line}`} lang={langOf(k)}>
          <p className={`font-mono text-[10px] uppercase tracking-eyebrow ${mine ? "text-white/80" : "text-slate"}`}>{labelOf(k)}</p>
          <p>{texts[k]}</p>
        </div>
      ))}
      {on && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {!texts.transcript && <button type="button" disabled={!!busy} onClick={() => void ask("transcript")} className={chip}>{busy === "transcript" ? "Listening…" : "Transcript"}</button>}
          <button type="button" disabled={!!busy} onClick={() => setPicking(true)} className={chip}>{busy && busy !== "transcript" ? "Translating…" : `✨ ${TRANSLATE_LABEL}`}</button>
        </div>
      )}
      {error && <p role="alert" className={`mt-1 text-[11.5px] ${mine ? "text-white" : "text-red-700"}`}>{error}</p>}
      {picking && <LanguageSheet onPick={(l) => { if (texts[l]) return; void ask(l); }} onClose={() => setPicking(false)} />}
    </div>
  );
}
