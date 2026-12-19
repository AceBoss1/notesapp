import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { realDeps, type NanaDeps } from "../nana-server";
import { captionVtt, listCaptions, streamConfigured, uploadCaptions, type StreamCaption } from "../stream";
import { isTranslateLang, vttCues, vttOf, type Cue, type TranslateLang } from "../translate";
import { translateSegments } from "../translate-server";
import { CUBE_CAPTION_LANG } from "./ai";
import { CubeError, type CubeViewer } from "./rules";
import { visibleVideo } from "./watch-server";
import type { CubeChapter } from "./types";

// Server-only. Translate with Nana on NotesCube (Adams, 19 Dec 2026; lib/translate.ts): a video's title, description, AI summary and
// chapters, and its captions. The captions are Stream's generated English track (lib/cube/ai-server.ts), translated line by line with
// their times kept and uploaded to Stream as a track of their own, so the language shows in the player's CC menu for every viewer after
// the first. A language Stream won't take as a track is sent back as lines to read under the video instead.
//   cubeTranslations/{videoId}_{lang}   { source, track, cut, at }   server-only: which captions were made from which English track
// Every piece of words is also kept in nanaTranslations (lib/translate-server.ts), so the next viewer in that language costs nothing.

export const CUE_CHARS_MAX = 60_000; // about two hours of talk; a longer video's captions are translated up to here, and say so

export type CubeTranslation = {
  lang: TranslateLang; title: string; description: string; summary?: string; chapters?: CubeChapter[];
  // captions: "track" = in the player's CC menu; "lines" = sent back here to read; "none" = this video has no captions (yet)
  captions: "track" | "lines" | "none"; lines?: Cue[]; cut?: boolean;
};
export type CubeTranslateDeps = {
  nana: NanaDeps;
  stream: { ready: boolean; list: (uid: string) => Promise<StreamCaption[]>; vtt: (uid: string, lang: string) => Promise<string>; upload: (uid: string, lang: string, vtt: string) => Promise<void> };
};
export const realCubeTranslateDeps = (): CubeTranslateDeps => ({ nana: realDeps(), stream: { ready: streamConfigured(), list: listCaptions, vtt: captionVtt, upload: uploadCaptions } });

const hashOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export async function cubeTranslation(db: Firestore, viewer: CubeViewer | null, id: string, to: unknown, deps: CubeTranslateDeps = realCubeTranslateDeps()): Promise<CubeTranslation> {
  if (!viewer) throw new CubeError(401, "Sign in to translate with Nana.");
  if (!isTranslateLang(to)) throw new CubeError(400, "Choose a language to translate into.");
  const { v } = await visibleVideo(db, viewer, id);
  const showAi = !v.aiOff;
  const chapters = showAi ? v.chapters ?? [] : [];
  const words = [v.title, v.description ?? "", showAi ? v.summary ?? "" : "", ...chapters.map((c) => c.title)];
  const [title, description, summary, ...chapterTitles] = (await translateSegments(db, viewer.uid, words, to, { shared: true }, deps.nana)).texts;
  const out: CubeTranslation = {
    lang: to, title, description,
    ...(showAi && v.summary ? { summary } : {}),
    ...(chapters.length ? { chapters: chapters.map((c, i) => ({ t: c.t, title: chapterTitles[i] || c.title })) } : {}),
    captions: "none",
  };

  // Captions: only videos on Stream with their English track ready.
  if (v.kind || !v.streamUid || !deps.stream.ready) return out;
  let tracks: StreamCaption[];
  try { tracks = await deps.stream.list(v.streamUid); } catch { return out; }
  if (!tracks.some((t) => t.language === CUBE_CAPTION_LANG && t.status === "ready")) return out;
  if (to === CUBE_CAPTION_LANG) return { ...out, captions: "track" };
  const vtt = await deps.stream.vtt(v.streamUid, CUBE_CAPTION_LANG).catch(() => "");
  const all = vttCues(vtt);
  if (!all.length) return out;
  const source = hashOf(vtt);
  const ref = db.doc(`cubeTranslations/${id}_${to}`);
  const kept = (await ref.get()).data();
  const haveTrack = tracks.some((t) => t.language === to && t.status === "ready");
  if (kept?.source === source && kept.track === true && haveTrack) return { ...out, captions: "track", ...(kept.cut ? { cut: true } : {}) };

  const cues: Cue[] = [];
  let n = 0, cut = false;
  for (const c of all) { if (n + c.text.length > CUE_CHARS_MAX) { cut = true; break; } cues.push(c); n += c.text.length; }
  // Pieces of up to SEGMENTS_MAX lines go through one at a time, so a long track is a few rounds, each a few batches at once.
  const translated: string[] = [];
  for (let k = 0; k < cues.length; k += 400) {
    const part = cues.slice(k, k + 400).map((c) => c.text);
    translated.push(...(await translateSegments(db, viewer.uid, part, to, { shared: true }, deps.nana)).texts);
  }
  const lines = cues.map((c, i) => ({ ...c, text: translated[i] || c.text }));
  let track = false;
  try { await deps.stream.upload(v.streamUid, to, vttOf(lines)); track = true; }
  catch (e) { console.error("[cube translate] caption upload", to, e instanceof Error ? e.message : e); }
  await ref.set({ source, track, cut, at: deps.nana.now().toISOString() }).catch(() => {});
  return track ? { ...out, captions: "track", ...(cut ? { cut } : {}) } : { ...out, captions: "lines", lines, ...(cut ? { cut } : {}) };
}
