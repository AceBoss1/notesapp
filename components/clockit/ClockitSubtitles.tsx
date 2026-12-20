"use client";

import { useEffect, useMemo, useState } from "react";
import { CaptionOverlay } from "@/components/moments/CaptionOverlay";
import { clock } from "@/components/moments/tidy-parts";
import { CAPTION_LANGS, CAPTION_PLACES, CAPTION_STYLES, captionLines, editLine, type CaptionLang, type Captions, type Word } from "@/lib/moments-tidy";
import { readSound, saveTidyPrefs, tidyPrefs, tidyStatus, writeCaptions } from "@/lib/moments-tidy-client";
import { CLOCKIT_CAPTION_WORDS } from "@/lib/clockit";
import { subtitleBox } from "./ClockitVideo";

// Subtitles in the ClockIt-Na studio (Adams, 19 Dec 2026: "momemts have awesome subtitle that I want on ClockIt-Na as well"): the
// Moments captions (docs/MOMENTS_TIDY.md). The video's sound is read on this device and sent, a piece at a time, to the same speech
// service Moments uses (/api/moments/captions; the sound isn't kept). The creator reads the lines, fixes any word and picks a look before
// posting; the words and their times go on the post, and the feed draws them with the word being said marked.

export function useSubtitles(file: File | null, on: boolean) {
  const [avail, setAvail] = useState(false);
  const [want, setWantState] = useState(true);
  const [prefs, setPrefs] = useState(tidyPrefs);
  const [words, setWords] = useState<Word[] | null>(null);
  const [writing, setWriting] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setWantState(tidyPrefs().captions); tidyStatus().then((s) => setAvail(s.captions)).catch(() => {}); }, []);
  useEffect(() => { setWords(null); setError(""); setWriting(""); }, [file]);

  const write = async (lang = prefs.lang) => {
    if (!file) return;
    setWriting("Listening…"); setError(""); setWords(null);
    try {
      const sound = await readSound(file);
      const w = await writeCaptions(sound, [[0, sound.duration]], lang, (d, n) => setWriting(n > 1 ? `Writing subtitles… ${d} of ${n}` : "Writing subtitles…"), CLOCKIT_CAPTION_WORDS);
      setWords(w);
      if (!w.length) setError("We didn't hear any speech to write down.");
    } catch (e) { setError(e instanceof Error ? e.message : "Subtitles couldn't be written just now."); }
    finally { setWriting(""); }
  };
  // Written once the details screen is open and subtitles are wanted; not again unless asked (each time uses the speech service).
  const ready = avail && want && on && !!file;
  useEffect(() => { if (ready && !words && !writing && !error) void write(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (c: Parameters<typeof saveTidyPrefs>[0]) => setPrefs(saveTidyPrefs(c));
  const captions: Omit<Captions, "of"> | null = avail && want && words?.length ? { words, style: prefs.style, place: prefs.place } : null;
  return {
    avail, want, prefs, change, words, setWords, writing, error, write, captions,
    setWant: (v: boolean) => { setWantState(v); saveTidyPrefs({ captions: v }); },
  };
}
export type Subtitles = ReturnType<typeof useSubtitles>;

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-crimson" : "bg-white/25"}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} />
    </button>
  );
}

// On the "Post your ClockIt" screen: the switch, how the writing is going, and the way into checking them.
export function SubtitlesBlock({ subs, onCheck }: { subs: Subtitles; onCheck: () => void }) {
  if (!subs.avail) return null;
  const lines = subs.words ? captionLines(subs.words).length : 0;
  return (
    <div className="mt-4 rounded-2xl bg-white/10 p-3">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1"><b className="block font-ui text-[13.5px]">Subtitles</b><span className="block text-xs text-white/60">Shows each word as you say it, like on Moments</span></span>
        <Switch label="Subtitles" on={subs.want} onChange={subs.setWant} />
      </div>
      {subs.want && (
        <div className="mt-2.5 text-sm">
          {subs.writing ? <p role="status" className="text-white/80">{subs.writing} Only the sound is sent, and it isn&apos;t kept.</p>
            : subs.words?.length ? (
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 text-white/80">{lines === 1 ? "1 line" : `${lines} lines`} written. Read them through before you post.</span>
                <button type="button" onClick={onCheck} className="shrink-0 rounded-full bg-white px-4 py-2 font-ui text-[13px] font-bold text-[#1a0b10]">Check subtitles</button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-white/80">{subs.error || "No subtitles yet."}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 font-ui text-[13px]">I&apos;m speaking
                    <select value={subs.prefs.lang} onChange={(e) => subs.change({ lang: e.target.value as CaptionLang })} className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm text-white">
                      {CAPTION_LANGS.map((l) => <option key={l.id} value={l.id} className="text-ink">{l.label}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => void subs.write()} className="rounded-full bg-white/15 px-4 py-1.5 font-ui text-[13px] font-bold">Try again</button>
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}

// Check your subtitles: the video with them on it, every line to tap and fix, the look and where they sit.
export function SubtitlesCheck({ subs, url, onDone }: { subs: Subtitles; url: string; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [editing, setEditing] = useState(-1);
  const [draft, setDraft] = useState("");
  // For checking, whole sentences read better than the short lines shown on the video.
  const lines = useMemo(() => (subs.words ? captionLines(subs.words, 64) : []), [subs.words]);
  const caps = subs.captions;
  const chip = (on: boolean) => `h-11 flex-1 rounded-full font-ui text-[13.5px] font-bold ${on ? "bg-white text-[#1a0b10]" : "bg-white/15 text-white"}`;
  return (
    <div className="flex h-full flex-col">
      <div className="relative h-[46%] shrink-0 bg-black">
        <video src={url} controls playsInline onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onSeeked={(e) => setAt(e.currentTarget.currentTime)} className="h-full w-full object-contain" />
        {caps && <CaptionOverlay captions={{ ...caps, of: "video" }} time={at} box={subtitleBox} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3">
        <p className="text-[13px] text-white/70">Tap a line to fix a word. Names and places are the usual slips; underlined words are ones the AI wasn&apos;t sure of.</p>
        <div className="mt-2 space-y-1.5">
          {lines.map((l, i) => editing === i ? (
            <form key={i} onSubmit={(e) => { e.preventDefault(); subs.setWords(editLine(subs.words!, l, draft, CLOCKIT_CAPTION_WORDS)); setEditing(-1); }} className="flex gap-2 rounded-2xl border-2 border-crimson bg-white/10 p-1.5">
              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} aria-label={`Subtitle at ${clock(l.s)}`} className="min-w-0 flex-1 bg-transparent px-2 text-[15px] text-white outline-none" />
              <button type="submit" className="rounded-full bg-crimson px-4 py-1.5 font-ui text-sm font-bold">Save</button>
            </form>
          ) : (
            <button key={i} type="button" onClick={() => { setEditing(i); setDraft(l.words.map((w) => w.w).join(" ")); }} className="flex w-full items-start gap-3 rounded-2xl bg-white/10 px-3 py-2.5 text-left">
              <small className="w-9 shrink-0 pt-0.5 font-ui text-[12px] text-white/55">{clock(l.s)}</small>
              <span className="text-[15px] leading-snug">{l.words.map((w, j) => <span key={j} className={w.u ? "underline decoration-white/70 underline-offset-4" : ""}>{w.w}{" "}</span>)}</span>
            </button>
          ))}
          {!lines.length && <p className="text-sm text-white/70">Every line has been taken out, so this video will post without subtitles.</p>}
        </div>
        <p className="mt-4 font-ui text-[12.5px] font-bold">Look</p>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {CAPTION_STYLES.map((s) => (
            <button key={s} type="button" aria-pressed={subs.prefs.style === s} onClick={() => subs.change({ style: s })}
              className={`h-11 rounded-2xl bg-white/10 font-ui text-[13.5px] font-extrabold ${subs.prefs.style === s ? "outline outline-[3px] outline-crimson" : ""}`}>
              {s === "clean" ? "Clean" : <>{s === "bold" ? "Bold " : "Colour "}<span className={s === "bold" ? "rounded-md bg-[#FFD23F] px-1.5 py-0.5 text-[#1A1210]" : "text-[#FFD23F]"}>word</span></>}
            </button>
          ))}
        </div>
        <p className="mt-4 font-ui text-[12.5px] font-bold">Where</p>
        <div className="mt-1.5 flex gap-2">
          {CAPTION_PLACES.map((p) => <button key={p} type="button" aria-pressed={subs.prefs.place === p} onClick={() => subs.change({ place: p })} className={chip(subs.prefs.place === p)}>{p === "middle" ? "Middle" : "Lower third"}</button>)}
        </div>
        <p className="mt-4 rounded-2xl bg-white/10 px-3.5 py-2.5 text-[12.5px] text-white/80">Subtitles are written by AI and can be wrong. You are posting them, so please read them through. You can take them off the video later from ⋯ More.</p>
        <button type="button" onClick={onDone} className="mt-4 w-full rounded-full bg-crimson py-3.5 font-ui text-[15px] font-bold">Done</button>
      </div>
    </div>
  );
}
