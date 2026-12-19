"use client";

import type { CSSProperties } from "react";
import { useCaptionPrefs } from "@/lib/caption-prefs-client";
import {
  CAPTION_DEFAULTS, CAPTION_FONTS, CAPTION_FONT_LABEL, CAPTION_OPACITIES, CAPTION_POSITIONS, CAPTION_POSITION_LABEL, CAPTION_SIZES,
  CAPTION_SIZE_LABEL, CAPTION_STYLES, CAPTION_STYLE_LABEL, captionLook, captionSummary, type CaptionLook, type CaptionPrefs,
} from "@/lib/caption-prefs";

// The caption settings (Adams, 18 Dec 2026, after Android's Caption preference): a preview that changes as you choose, Show captions,
// Caption size and style, and More options (font, the box behind the words, where they sit). One choice for every NotesApp player that
// draws its own captions (lib/caption-prefs.ts). Shown in NotesDrama's ⋮ menu and Me, Moments' settings, NotesCube under a video, and
// Profile → Account. `onDark`: drawn on a dark screen (the players) rather than a page.

// The style for one line of captions in a player, from the member's look and the app's own size for it (px).
export function captionLineStyle(look: CaptionLook, basePx: number): CSSProperties {
  const s: CSSProperties = { fontSize: `${Math.round(basePx * look.scale * 10) / 10}px` };
  if (look.color) s.color = look.color;
  if (look.fontFamily) s.fontFamily = look.fontFamily;
  if (look.background) { s.background = look.background; s.padding = "0.1em 0.35em"; s.borderRadius = "0.25em"; s.boxDecorationBreak = "clone"; s.WebkitBoxDecorationBreak = "clone"; }
  if (look.color || look.background) s.textShadow = look.shadow ? "0 1px 3px rgba(0,0,0,.9)" : "none";
  return s;
}

const SAMPLE = "Captions look like this. Pick what's easiest for you to read.";

export function CaptionPreview({ prefs, onDark = true }: { prefs: CaptionPrefs; onDark?: boolean }) {
  const look = captionLook(prefs);
  const place = look.place ?? "bottom";
  return (
    <div className={`rounded-3xl p-5 ${onDark ? "bg-white/[0.06]" : "bg-[#1c1c1e]"}`} aria-hidden data-caption-preview>
      <div className="relative mx-auto aspect-video max-w-sm overflow-hidden rounded-2xl border-2 border-white/80 bg-gradient-to-br from-[#2b1b1f] via-[#121214] to-[#0b0b0d]">
        {prefs.show ? (
          <p className={`absolute inset-x-0 px-[12%] text-center leading-snug text-white ${place === "top" ? "top-[10%]" : place === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[10%]"}`}>
            <span style={{ ...captionLineStyle(look, 13), ...(look.color || look.background ? {} : { textShadow: "0 1px 3px rgba(0,0,0,.9)" }) }}>{SAMPLE}</span>
          </p>
        ) : <p className="absolute inset-0 grid place-items-center text-xs text-white/45">Captions are off</p>}
      </div>
    </div>
  );
}

export default function CaptionSettings({ onDark = true, title = true }: { onDark?: boolean; title?: boolean }) {
  const [prefs, change] = useCaptionPrefs();
  const t = onDark
    ? { text: "text-white", sub: "text-white/55", card: "bg-white/[0.06]", line: "divide-white/10", on: "bg-white text-black", off: "border border-white/20 text-white/80", track: "bg-white/20" }
    : { text: "text-ink", sub: "text-slate", card: "bg-card border border-rule", line: "divide-rule", on: "bg-ink text-paper", off: "border border-rule text-ink", track: "bg-rule" };
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-xs font-semibold ${on ? t.on : t.off}`;
  const boxless = prefs.style === "app" || prefs.style === "white-clear";
  return (
    <div className={`space-y-3 ${t.text}`} data-caption-settings>
      {title && <p className="font-ui text-lg font-bold">Captions</p>}
      <CaptionPreview prefs={prefs} onDark={onDark} />

      <div className={`rounded-3xl ${t.card}`}>
        <button type="button" role="switch" aria-checked={prefs.show} onClick={() => change({ show: !prefs.show })} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
          <span className="text-[15px] font-semibold">Show captions</span>
          <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${prefs.show ? "bg-[#2f7bf6]" : t.track}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${prefs.show ? "left-6" : "left-1"}`} /></span>
        </button>
      </div>

      <div className={`divide-y rounded-3xl ${t.card} ${t.line}`}>
        <div className="px-5 py-4">
          <p className="text-[15px] font-semibold">Caption size and style</p>
          <p className="text-sm text-[#2f7bf6]">{captionSummary(prefs)}</p>
          <p className={`mt-3 text-xs ${t.sub}`}>Size</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Caption size">
            {CAPTION_SIZES.map((s) => <button key={s} type="button" role="radio" aria-checked={prefs.size === s} onClick={() => change({ size: s })} className={chip(prefs.size === s)}>{CAPTION_SIZE_LABEL[s]}</button>)}
          </div>
          <p className={`mt-3 text-xs ${t.sub}`}>Style</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Caption style">
            {CAPTION_STYLES.map((s) => {
              const look = captionLook({ ...prefs, style: s, opacity: s === "app" ? prefs.opacity : 100, size: "normal", font: "app" });
              return (
                <button key={s} type="button" role="radio" aria-checked={prefs.style === s} onClick={() => change({ style: s })} className={`${chip(prefs.style === s)} inline-flex items-center gap-1.5`}>
                  {s !== "app" && <span aria-hidden className="rounded px-1 text-[11px] font-bold" style={{ color: look.color ?? undefined, background: look.background ?? "#555" }}>Aa</span>}
                  {CAPTION_STYLE_LABEL[s]}
                </button>
              );
            })}
          </div>
        </div>
        <details className="group px-5 py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold">More options<span aria-hidden className={`${t.sub} transition group-open:rotate-90`}>›</span></summary>
          <p className={`mt-3 text-xs ${t.sub}`}>Font</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Caption font">
            {CAPTION_FONTS.map((f) => <button key={f} type="button" role="radio" aria-checked={prefs.font === f} onClick={() => change({ font: f })} className={chip(prefs.font === f)} style={f === "app" ? undefined : { fontFamily: captionLook({ ...prefs, font: f }).fontFamily ?? undefined }}>{CAPTION_FONT_LABEL[f]}</button>)}
          </div>
          <p className={`mt-3 text-xs ${t.sub}`}>Box behind the words{boxless ? " (pick a style with a box first)" : ""}</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="How see-through the box is">
            {CAPTION_OPACITIES.map((o) => <button key={o} type="button" role="radio" disabled={boxless} aria-checked={prefs.opacity === o} onClick={() => change({ opacity: o })} className={`${chip(prefs.opacity === o)} disabled:opacity-40`}>{o === 0 ? "None" : o === 100 ? "Solid" : `${o}%`}</button>)}
          </div>
          <p className={`mt-3 text-xs ${t.sub}`}>Where they sit</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Caption position">
            {CAPTION_POSITIONS.map((p) => <button key={p} type="button" role="radio" aria-checked={prefs.position === p} onClick={() => change({ position: p })} className={chip(prefs.position === p)}>{CAPTION_POSITION_LABEL[p]}</button>)}
          </div>
          <button type="button" onClick={() => change({ ...CAPTION_DEFAULTS })} className={`mt-4 text-xs font-semibold underline ${t.sub}`}>Back to the usual look</button>
        </details>
      </div>
      <p className={`px-1 text-xs ${t.sub}`}>Used in NotesDrama and Moments, and on this account on every device. NotesCube follows Show captions; its own player sets the look.</p>
    </div>
  );
}

// A sheet over a player with the settings in it.
export function CaptionSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[300] flex flex-col justify-end bg-black/60" onClick={onClose} role="dialog" aria-modal="true" aria-label="Captions" data-caption-sheet>
      <div className="mx-auto max-h-[88%] w-full max-w-lg overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#111] px-4 pb-6 pt-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />
        <div className="mb-1 flex items-center justify-between"><p className="font-ui text-lg font-bold">Captions</p>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-white/10">×</button></div>
        <CaptionSettings title={false} />
      </div>
    </div>
  );
}
