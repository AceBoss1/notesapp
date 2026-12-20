"use client";

import { useRef, useState } from "react";
import { cubeApi } from "@/lib/cube/client";
import { formatDuration } from "@/lib/cube/format";
import { HTML_LANG, TRANSLATE_LANGUAGES } from "@/lib/translate";
import type { CubeCaptionsPart, CubeTranslation } from "@/lib/cube/translate-server";
import type { CubeVideoView } from "@/lib/cube/types";
import { LanguageSheet, TranslateButton } from "@/components/nana/TranslateWithNana";
import type { PlayerControl } from "./CubePlayer";

// Translate with Nana on a NotesCube video (lib/cube/translate-server.ts): the title, description, summary and chapters in the language
// chosen, and the captions in that language in the player's CC menu. A language the player can't take as a track comes back as lines to
// read here, each one a tap to that moment.
export default function CubeTranslate({ video, signedIn, tr, onDone }: { video: CubeVideoView; signedIn: boolean; tr: CubeTranslation | null; onDone: (t: CubeTranslation | null) => void }) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const run = useRef(0); // a newer language, or Show original, stops the parts of the older one
  const api = (body: object) => cubeApi<CubeTranslation & CubeCaptionsPart>(`/api/cube/videos/${encodeURIComponent(video.id)}/translate`, { body, signedIn: true });
  // The words first (shown at once), then the captions a part at a time (lib/cube/translate-server.ts), so a long film never runs
  // past one request's time limit. A part that fails can be tried again from where it stopped.
  async function captions(t: CubeTranslation, from: number) {
    const mine = ++run.current;
    let next = from, parts = t.parts ?? 1;
    setProgress({ done: next, of: parts }); setErr("");
    try {
      for (;;) {
        const r = await api({ to: t.lang, part: next });
        if (run.current !== mine) return;
        if (r.captions === "pending" && typeof r.next === "number") { next = r.next; parts = r.parts ?? parts; setProgress({ done: next, of: parts }); continue; }
        onDone({ ...t, captions: r.captions, lines: r.lines, cut: r.cut, next: undefined, parts: undefined });
        break;
      }
      setProgress(null);
    } catch (e) {
      if (run.current !== mine) return;
      setProgress(null);
      onDone({ ...t, captions: "pending", next, parts });
      setErr(`${(e as Error).message} The captions stopped part of the way; tap Try again to carry on.`);
    }
  }
  async function pick(to: string) {
    run.current++;
    setBusy(true); setErr(""); setProgress(null);
    let t: CubeTranslation | null = null;
    try { t = await api({ to }); onDone(t); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
    if (t?.captions === "pending") void captions(t, t.next ?? 0);
  }
  const open = () => { if (!signedIn) { location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; return; } setPicking(true); };
  return (
    <div className="mt-2" data-cube-translate>
      <TranslateButton dark small lang={tr?.lang ?? null} busy={busy} onOpen={open} onOriginal={() => { run.current++; setProgress(null); setErr(""); onDone(null); }} />
      {progress && <p className="mt-1 text-[12px] text-[#a3a3a3]" role="status">Nana is translating the captions: part {Math.min(progress.done + 1, progress.of)} of {progress.of}. You can keep watching.</p>}
      {tr && !busy && !progress && tr.captions !== "pending" && (
        <p className="mt-1 text-[12px] text-[#a3a3a3]">
          {tr.captions === "track" ? `Captions in ${TRANSLATE_LANGUAGES[tr.lang]} are on in the player (CC in its corner to change).`
            : tr.captions === "lines" ? `The player can't show ${TRANSLATE_LANGUAGES[tr.lang]} captions, so they're below.`
            : video.kind ? "" : "This video has no captions to translate yet."}
          {tr.cut ? " Only the first part of a long video's captions was translated." : ""}
        </p>
      )}
      {err && <p role="alert" className="mt-1 text-[12px] text-red-300">{err}</p>}
      {err && tr?.captions === "pending" && !progress && <button type="button" onClick={() => void captions(tr, tr.next ?? 0)} className="cube-focus mt-1 rounded-full border border-white/25 px-2.5 py-0.5 text-[11.5px] font-semibold text-white">Try again</button>}
      {picking && <LanguageSheet dark current={tr?.lang} onPick={(l) => void pick(l)} onClose={() => setPicking(false)} />}
    </div>
  );
}

// The translated captions as lines to read, when the player can't take them as a track.
export function CubeTranslatedLines({ tr, control }: { tr: CubeTranslation; control: PlayerControl | null }) {
  const [all, setAll] = useState(false);
  if (tr.captions !== "lines" || !tr.lines?.length) return null;
  const secs = (t: string) => t.split(":").reduce((n, p) => n * 60 + Number(p), 0);
  const shown = all ? tr.lines : tr.lines.slice(0, 12);
  return (
    <section aria-label={`Captions in ${TRANSLATE_LANGUAGES[tr.lang]}`} lang={HTML_LANG[tr.lang]} className="mt-4 rounded-xl bg-[#1a1a1a] p-3 text-[14px] text-[#e5e5e5]">
      <h2 className="font-semibold text-white">✨ Captions in {TRANSLATE_LANGUAGES[tr.lang]} · Nana</h2>
      <ol className="mt-1 grid gap-0.5">
        {shown.map((c, i) => (
          <li key={`${c.start}-${i}`}>
            <button type="button" onClick={() => control?.seek(secs(c.start))} disabled={!control} className="cube-focus flex w-full items-baseline gap-3 rounded-lg px-2 py-1 text-left hover:bg-[#262626] disabled:cursor-default">
              <span className="w-14 shrink-0 font-mono text-[12px] text-[#e8c77d]">{formatDuration(Math.floor(secs(c.start)))}</span>
              <span className="min-w-0 break-words">{c.text}</span>
            </button>
          </li>
        ))}
      </ol>
      {tr.lines.length > 12 && <button type="button" onClick={() => setAll((a) => !a)} aria-expanded={all} className="cube-focus mt-1 rounded text-[13px] font-semibold text-white">{all ? "Show fewer" : `All ${tr.lines.length} lines`}</button>}
    </section>
  );
}
