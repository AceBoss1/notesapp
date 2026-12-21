"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TRANSLATE_LABEL, TRANSLATE_LANGS, TRANSLATE_LANGUAGES, type TranslateLang } from "@/lib/translate";
import { lastLang, rememberLang, translateTexts } from "@/lib/translate-client";

// Translate with Nana (lib/translate.ts), the same in every product: a ✨ button, then a sheet of the eight languages (English, Pidgin,
// Yorùbá, Igbo, Hausa, Kiswahili, Luganda, French). `dark` for NotesCube, NotesDrama and ClockIt-Na; light elsewhere.

export function LanguageSheet({ onPick, onClose, dark = false, current, note }: { onPick: (l: TranslateLang) => void; onClose: () => void; dark?: boolean; current?: TranslateLang | null; note?: string }) {
  const [last, setLast] = useState<TranslateLang | null>(null);
  useEffect(() => setLast(current ?? lastLang()), [current]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const box = dark ? "bg-[#141010] text-white" : "bg-card text-ink";
  const chip = (on: boolean) => dark
    ? `rounded-xl border px-4 py-3 text-left font-ui text-sm font-semibold ${on ? "border-[#d4a64a] bg-[#d4a64a]/15 text-[#e8c879]" : "border-white/15 text-white hover:bg-white/10"}`
    : `rounded-xl border px-4 py-3 text-left font-ui text-sm font-semibold ${on ? "border-crimson bg-crimson/10 text-crimson" : "border-rule text-ink hover:bg-paper"}`;
  return createPortal(
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/40 sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} data-translate-sheet>
      <div role="dialog" aria-modal="true" aria-label={TRANSLATE_LABEL} className={`w-full max-w-md rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl ${box}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-2xl"><span aria-hidden="true">✨</span>{TRANSLATE_LABEL}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={`flex h-9 w-9 items-center justify-center rounded-full text-xl ${dark ? "hover:bg-white/10" : "hover:bg-paper"}`}>×</button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {TRANSLATE_LANGS.map((l) => (
            <button key={l} type="button" onClick={() => { rememberLang(l); onPick(l); onClose(); }} aria-pressed={last === l} className={chip(last === l)} data-lang={l}>{TRANSLATE_LANGUAGES[l]}</button>
          ))}
        </div>
        <p className={`mt-3 text-xs ${dark ? "text-white/55" : "text-slate"}`}>{note ?? "Translated by Nana, our AI helper. Machine translation can miss nuance."}</p>
      </div>
    </div>,
    document.body,
  );
}

// The button itself: "✨ Translate with Nana", or the language shown and "Show original" once translated.
export function TranslateButton({ lang, busy, onOpen, onOriginal, dark = false, small = false }: { lang: TranslateLang | null; busy: boolean; onOpen: () => void; onOriginal: () => void; dark?: boolean; small?: boolean }) {
  const base = small ? "px-2.5 py-0.5 text-[11.5px]" : "px-3.5 py-1.5 text-sm";
  const look = dark ? "border-white/25 bg-black/30 text-white hover:bg-white/10" : "border-rule bg-card text-ink hover:border-crimson";
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-translate-with-nana>
      <button type="button" disabled={busy} onClick={onOpen} className={`inline-flex items-center gap-1.5 rounded-full border font-ui font-semibold disabled:opacity-60 ${base} ${look}`}>
        <span aria-hidden="true">✨</span>{busy ? "Translating…" : lang ? `${TRANSLATE_LANGUAGES[lang]} · Nana` : TRANSLATE_LABEL}
      </button>
      {lang && !busy && <button type="button" onClick={onOriginal} className={`font-ui font-semibold hover:underline ${small ? "text-[11.5px]" : "text-sm"} ${dark ? "text-[#e8c879]" : "text-crimson"}`}>Show original</button>}
    </span>
  );
}

// The words a page shows, and their translation once a language is picked. `texts` must stay the same array between renders
// (useMemo) or the translation is dropped.
export function useNanaTranslate(texts: string[]) {
  const [lang, setLang] = useState<TranslateLang | null>(null);
  const [out, setOut] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setLang(null); setOut(null); setError(""); }, [texts]);
  const pick = useCallback(async (l: TranslateLang) => {
    setBusy(true); setError("");
    try { const r = await translateTexts(texts, l); setOut(r); setLang(l); }
    catch (e) { setError(e instanceof Error ? e.message : "Nana couldn't translate that just now."); }
    finally { setBusy(false); }
  }, [texts]);
  const original = useCallback(() => { setLang(null); setOut(null); setError(""); }, []);
  return { lang, out, busy, error, pick, original };
}
