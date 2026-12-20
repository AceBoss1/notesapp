import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { realDeps, type NanaDeps } from "../nana-server";
import { captionVtt, listCaptions, streamConfigured, uploadCaptions, type StreamCaption } from "../stream";
import { isTranslateLang, TRANSLATE_LANGS, vttCues, vttOf, type Cue, type TranslateLang } from "../translate";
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
// Captions go in parts, one request each, so a feature-length film never runs past a request's time limit (Adams, 19 Dec 2026: LOVE
// CIRCLE failed with "Something went wrong" when its whole track went in one request). Each part's lines are kept as they are made
// (nanaTranslations), so a part that fails is asked again without paying twice, and the last part puts the kept lines together.
export const CUE_PART = 250;

export type CubeTranslation = {
  lang: TranslateLang; title: string; description: string; summary?: string; chapters?: CubeChapter[];
  // captions: "track" = in the player's CC menu; "lines" = sent back here to read; "none" = this video has no captions (yet);
  // "pending" = being translated: ask for part `next` of `parts` (POST { to, part }) until it says otherwise
  captions: "track" | "lines" | "none" | "pending"; lines?: Cue[]; cut?: boolean; next?: number; parts?: number;
};
export type CubeCaptionsPart = Pick<CubeTranslation, "captions" | "lines" | "cut" | "next" | "parts">;
export type CubeTranslateDeps = {
  nana: NanaDeps;
  stream: { ready: boolean; list: (uid: string) => Promise<StreamCaption[]>; vtt: (uid: string, lang: string) => Promise<string>; upload: (uid: string, lang: string, vtt: string) => Promise<void> };
};
export const realCubeTranslateDeps = (): CubeTranslateDeps => ({ nana: realDeps(), stream: { ready: streamConfigured(), list: listCaptions, vtt: captionVtt, upload: uploadCaptions } });

const hashOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

type Source = { uid: string; cues: Cue[]; cut: boolean; source: string; haveTrack: boolean } | "none" | "same";
// The video's English captions, cut at CUE_CHARS_MAX; "none" when there are none, "same" when the language is English (the track itself).
async function captionSource(v: { kind?: string; streamUid?: string }, to: TranslateLang, deps: CubeTranslateDeps): Promise<Source> {
  if (v.kind || !v.streamUid || !deps.stream.ready) return "none";
  let tracks: StreamCaption[];
  try { tracks = await deps.stream.list(v.streamUid); } catch { return "none"; }
  if (!tracks.some((t) => t.language === CUBE_CAPTION_LANG && t.status === "ready")) return "none";
  if (to === CUBE_CAPTION_LANG) return "same";
  const vtt = await deps.stream.vtt(v.streamUid, CUBE_CAPTION_LANG).catch(() => "");
  const all = vttCues(vtt);
  if (!all.length) return "none";
  const cues: Cue[] = [];
  let n = 0, cut = false;
  for (const c of all) { if (n + c.text.length > CUE_CHARS_MAX) { cut = true; break; } cues.push(c); n += c.text.length; }
  return { uid: v.streamUid, cues, cut, source: hashOf(vtt), haveTrack: tracks.some((t) => t.language === to && t.status === "ready") };
}

// First request: the words under the video, and where its captions stand.
export async function cubeTranslation(db: Firestore, viewer: CubeViewer | null, id: string, to: unknown, deps: CubeTranslateDeps = realCubeTranslateDeps()): Promise<CubeTranslation> {
  if (!viewer) throw new CubeError(401, "Sign in to translate with Nana.");
  if (!isTranslateLang(to)) throw new CubeError(400, "Choose a language to translate into.");
  const { v } = await visibleVideo(db, viewer, id);
  const showAi = !v.aiOff;
  const chapters = showAi ? v.chapters ?? [] : [];
  const words = [v.title, v.description ?? "", showAi ? v.summary ?? "" : "", ...chapters.map((c) => c.title)];
  const [[title, description, summary, ...chapterTitles], src] = await Promise.all([
    translateSegments(db, viewer.uid, words, to, { shared: true }, deps.nana).then((r) => r.texts),
    captionSource(v, to, deps),
  ]);
  const out: CubeTranslation = {
    lang: to, title, description,
    ...(showAi && v.summary ? { summary } : {}),
    ...(chapters.length ? { chapters: chapters.map((c, i) => ({ t: c.t, title: chapterTitles[i] || c.title })) } : {}),
    captions: "none",
  };
  if (src === "none") return out;
  if (src === "same") return { ...out, captions: "track" };
  const kept = (await db.doc(`cubeTranslations/${id}_${to}`).get()).data();
  if (kept?.source === src.source && kept.track === true && src.haveTrack) return { ...out, captions: "track", ...(kept.cut ? { cut: true } : {}) };
  return { ...out, captions: "pending", next: 0, parts: Math.ceil(src.cues.length / CUE_PART) };
}

// One part of the captions. The last part puts every line together, uploads the track and says where it ended up.
export async function cubeCaptionsPart(db: Firestore, viewer: CubeViewer | null, id: string, to: unknown, part: unknown, deps: CubeTranslateDeps = realCubeTranslateDeps()): Promise<CubeCaptionsPart> {
  if (!viewer) throw new CubeError(401, "Sign in to translate with Nana.");
  if (!isTranslateLang(to)) throw new CubeError(400, "Choose a language to translate into.");
  const { v } = await visibleVideo(db, viewer, id);
  const src = await captionSource(v, to, deps);
  if (src === "none") return { captions: "none" };
  if (src === "same") return { captions: "track" };
  const parts = Math.ceil(src.cues.length / CUE_PART);
  const k = Number(part);
  if (!Number.isInteger(k) || k < 0 || k >= parts) throw new CubeError(400, "That part of the captions doesn't exist.");
  await translateSegments(db, viewer.uid, src.cues.slice(k * CUE_PART, (k + 1) * CUE_PART).map((c) => c.text), to, { shared: true }, deps.nana);
  if (k + 1 < parts) return { captions: "pending", next: k + 1, parts };
  // Every part is kept by now: reading them back costs no call (a part someone skipped is made here).
  const translated: string[] = [];
  for (let i = 0; i < src.cues.length; i += CUE_PART) {
    translated.push(...(await translateSegments(db, viewer.uid, src.cues.slice(i, i + CUE_PART).map((c) => c.text), to, { shared: true }, deps.nana)).texts);
  }
  const lines = src.cues.map((c, i) => ({ ...c, text: translated[i] || c.text }));
  let track = false;
  try { await deps.stream.upload(src.uid, to, vttOf(lines)); track = true; }
  catch (e) { console.error("[cube translate] caption upload", to, e instanceof Error ? e.message : e); }
  await db.doc(`cubeTranslations/${id}_${to}`).set({ source: src.source, track, cut: src.cut, at: deps.nana.now().toISOString() }).catch(() => {});
  const cut = src.cut ? { cut: true } : {};
  return track ? { captions: "track", ...cut } : { captions: "lines", lines, ...cut };
}

// The caption languages a video's player has (Adams, 20 Dec 2026: "CC seems to have been totally removed"): Stream's own CC button
// sits in its control bar, which hides while the video plays and on some phones doesn't show, so the player also has a CC button of
// ours (components/cube/CubePlayer.tsx) that lists these and opens the player on the one picked. English first, then the eight
// Translate with Nana languages in their order, then any other track; only tracks Stream has ready.
export async function cubeCaptionTracks(db: Firestore, viewer: CubeViewer | null, id: string, deps: Pick<CubeTranslateDeps, "stream"> = realCubeTranslateDeps()): Promise<{ tracks: string[] }> {
  const { v } = await visibleVideo(db, viewer, id);
  if (v.kind || !v.streamUid || !deps.stream.ready) return { tracks: [] };
  let rows: StreamCaption[];
  try { rows = await deps.stream.list(v.streamUid); } catch { return { tracks: [] }; }
  const langs = [...new Set(rows.filter((r) => r.status === "ready" && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(r.language)).map((r) => r.language))];
  const rank = (l: string) => { const i = (TRANSLATE_LANGS as string[]).indexOf(l); return l === CUBE_CAPTION_LANG ? -1 : i < 0 ? 99 : i; };
  return { tracks: langs.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)) };
}
