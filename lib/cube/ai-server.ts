import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { setting } from "../config";
import { captionVtt, generateCaptions, listCaptions, streamConfigured, type StreamCaption } from "../stream";
import {
  AI_SCHEMA, CUBE_AI_EMBED_MODEL, CUBE_AI_TEXT_MODEL, MIN_WORDS, SUMMARY_MAX, chunkLines, cleanChapters, cleanText, joinPrompt, meaningText, normalise,
  packVector, parseVtt, partPrompt, readAnswer, transcriptLines, unpackVector, wordCount, type CubeAiState, type Msg,
} from "./ai";
import { snapVideo, type CubeVideoStored } from "./core-server";
import type { CubeChapter } from "./types";

// NotesCube's captions, AI summaries and chapters, and what each video is about (Adams, 17 Dec 2026, with the Cloudflare for Startups
// credits: "Do 1 to 3"). The pure parts are lib/cube/ai.ts; this does the calls and keeps the state.
//
//   1. captions  when a video turns "ready" (studio-server refreshVideo) its ai.stage is "captions". The first step asks Cloudflare Stream
//                to write English captions (Stream's generated captions); they show in the player's CC menu by themselves.
//   2. write     once Stream says they're ready, the captions are read (WebVTT), cut into parts and sent to Workers AI, which writes the
//                summary and the chapters (lib/cube/ai.ts partPrompt / joinPrompt; kept only after cleanChapters / cleanText).
//   3. meaning   the video's words (title, tags, category, description, summary) become a list of numbers (bge-m3), kept in
//                cubeVectors/{id} for smarter search and Up next (lib/cube/feed-server.ts search, watch-server.ts upNext).
//
// Nothing runs on a timer: Vercel has no frequent cron here. The watch page and the studio see `aiPending` on a video and call POST
// /api/cube/videos/[id]/ai, which moves the work one step (at most one step at a time per video: ai.next is a lease). A video nobody
// opens waits; an admin can move every waiting video along from Admin → Content → NotesCube (backfill), which also starts older videos.
//
//   cubeVectors/{id}  { v: base64 Float32 (length 1), dim, model, channelUid, pub, at }   server-only (firestore.rules)

export type CubeAiDeps = {
  ready: boolean; // Workers AI has its keys
  captions: { ready: boolean; generate: (uid: string, lang: string) => Promise<void>; list: (uid: string) => Promise<StreamCaption[]>; vtt: (uid: string, lang: string) => Promise<string> };
  chat: (messages: Msg[]) => Promise<unknown>;
  embed: (texts: string[]) => Promise<number[][]>;
};

const account = () => (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
const token = () => (setting("CLOUDFLARE_AI_TOKEN") || "").trim();
const textModel = () => (setting("CUBE_AI_TEXT_MODEL") || "").trim() || CUBE_AI_TEXT_MODEL;
const embedModel = () => (setting("CUBE_AI_EMBED_MODEL") || "").trim() || CUBE_AI_EMBED_MODEL;

async function workersAi(model: string, body: unknown, ms: number): Promise<unknown> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account())}/ai/run/${model}`, {
    method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
  });
  const j = (await res.json().catch(() => null)) as { result?: unknown; success?: boolean; errors?: { message?: unknown }[] } | null;
  if (!res.ok || !j || j.success === false) throw new Error(`Workers AI answered ${res.status}: ${String(j?.errors?.[0]?.message ?? "").slice(0, 160)}`);
  return j.result ?? j;
}

export function cubeAiDeps(): CubeAiDeps {
  return {
    ready: !!account() && !!token(),
    captions: { ready: streamConfigured(), generate: generateCaptions, list: listCaptions, vtt: captionVtt },
    chat: async (messages) => {
      const r = (await workersAi(textModel(), { messages, max_tokens: 1200, temperature: 0.2, response_format: { type: "json_schema", json_schema: AI_SCHEMA } }, 60_000)) as { response?: unknown };
      return r && typeof r === "object" && "response" in r ? r.response : r;
    },
    embed: async (texts) => {
      const r = (await workersAi(embedModel(), { text: texts }, 20_000)) as { data?: unknown; response?: unknown };
      const rows = Array.isArray(r?.data) ? r.data : Array.isArray(r?.response) ? r.response : [];
      return (rows as unknown[]).map((row) => (Array.isArray(row) ? row.map(Number) : []));
    },
  };
}

const MIN = 60_000;
const LEASE = 3 * MIN; // one step at a time: a step that dies leaves the lease, and the next call after it tries again
const CAPTION_TRIES = 60; // about 30 minutes of looks while Stream writes captions (a long video takes longer to transcribe)
const WRITE_TRIES = 4;

// ── One step ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Takes the lease (a transaction on ai.next), does the step outside it, and saves where the work got to. Returns the state after, or
// the state as it was when there's nothing to do now (done, failed, or another call holds the lease).
export async function advanceAi(db: Firestore, id: string, deps: CubeAiDeps, now = new Date()): Promise<CubeAiState | null> {
  const ref = db.doc(`cubeVideos/${id}`);
  const claimed = await db.runTransaction(async (tx) => {
    const v = snapVideo(await tx.get(ref));
    if (!v?.ai || v.status !== "ready") return { v, go: false };
    if (v.ai.stage !== "captions" && v.ai.stage !== "write") return { v, go: false };
    if (Date.parse(v.ai.next) > now.getTime()) return { v, go: false };
    tx.update(ref, { "ai.next": new Date(now.getTime() + LEASE).toISOString(), "ai.tries": v.ai.tries + 1 });
    return { v: { ...v, ai: { ...v.ai, tries: v.ai.tries + 1 } }, go: true };
  });
  const v = claimed.v;
  if (!v?.ai) return null;
  if (!claimed.go) return v.ai;
  const save = async (ai: CubeAiState, extra: Record<string, unknown> = {}) => { await ref.update({ ai, ...extra }); return ai; };
  const at = now.toISOString(), soon = (ms: number) => new Date(now.getTime() + ms).toISOString();
  const ai = v.ai;

  if (v.kind === "audio" || !v.streamUid) return save({ ...ai, stage: "skipped", why: "audio", next: at, at });
  if (!deps.captions.ready) return save({ ...ai, next: soon(30 * MIN) }); // no Stream token on this server: try much later

  if (ai.stage === "captions") {
    let tracks: StreamCaption[] = [];
    try { tracks = await deps.captions.list(v.streamUid); } catch { return save({ ...ai, next: soon(MIN) }); }
    const mine = tracks.find((t) => t.language === ai.lang);
    if (mine?.status === "ready") return save({ ...ai, stage: "write", tries: 0, next: at, at });
    if (mine?.status === "error") return save({ ...ai, stage: "failed", why: "captions", next: at, at });
    if (ai.tries > CAPTION_TRIES) return save({ ...ai, stage: "failed", why: "captions took too long", next: at, at });
    if (!mine) { try { await deps.captions.generate(v.streamUid, ai.lang); } catch { /* asked again on the next look */ } }
    return save({ ...ai, next: soon(30_000) });
  }

  // ai.stage === "write"
  if (!deps.ready) return save({ ...ai, next: soon(30 * MIN) }); // Workers AI not set up: captions still show; summary later
  try {
    const out = await writeSummary(v, deps);
    const ok = await save({ ...ai, stage: "done", tries: 0, next: at, at }, { summary: out.summary || FieldValue.delete(), chapters: out.chapters.length ? out.chapters : FieldValue.delete(), vecStale: true });
    await freshenMeaning(db, id, deps, now).catch((e) => console.error("[cube-ai] meaning", (e as Error).message));
    return ok;
  } catch (e) {
    console.error("[cube-ai] write", id, (e as Error).message);
    return ai.tries >= WRITE_TRIES ? save({ ...ai, stage: "failed", why: "summary", next: at, at }) : save({ ...ai, next: soon(2 * MIN * ai.tries) });
  }
}

// The summary and chapters of one video, from its captions. A video with almost nothing said (music, silence) gets neither.
export async function writeSummary(v: Pick<CubeVideoStored, "title" | "durationSec" | "streamUid">, deps: Pick<CubeAiDeps, "captions" | "chat">, lang = "en"): Promise<{ summary: string; chapters: CubeChapter[] }> {
  const cues = parseVtt(await deps.captions.vtt(String(v.streamUid), lang));
  const lines = transcriptLines(cues);
  if (lines.reduce((n, l) => n + wordCount(l.replace(/^\[[^\]]*\]\s*/, "")), 0) < MIN_WORDS) return { summary: "", chapters: [] };
  const chunks = chunkLines(lines);
  const durationSec = Number(v.durationSec) || 0;
  const parts: { summary: string; chapters: { start: unknown; title: unknown }[] }[] = [];
  // Four at a time: a 4-hour talk is about 8 parts, done in two rounds well inside the route's two minutes.
  for (let i = 0; i < chunks.length; i += 4) {
    const round = await Promise.all(chunks.slice(i, i + 4).map((lines, j) => deps.chat(partPrompt({ title: v.title, lines, part: i + j, parts: chunks.length, durationSec })).then(readAnswer)));
    parts.push(...round);
  }
  let summary = parts.length === 1 ? parts[0].summary : "";
  if (parts.length > 1) summary = readAnswer(await deps.chat(joinPrompt({ title: v.title, parts: parts.map((p) => cleanText(p.summary, 600)).filter(Boolean) }))).summary;
  return { summary: cleanText(summary, SUMMARY_MAX), chapters: cleanChapters(parts.flatMap((p) => p.chapters), durationSec) };
}

// ── What a video is about ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Read again when its words, category, visibility or summary changed (vecStale) or never read. Only published, public, ready videos
// of an adult channel are in the pool search reads (pub); the rest keep no vector at all.
export async function freshenMeaning(db: Firestore, id: string, deps: CubeAiDeps, now = new Date()): Promise<boolean> {
  const v = snapVideo(await db.doc(`cubeVideos/${id}`).get());
  if (!v) return false;
  const vref = db.doc(`cubeVectors/${id}`);
  const pub = v.status === "ready" && v.visibility === "public" && !!v.publishedAt && !v.young;
  if (!pub) { await vref.delete().catch(() => undefined); if (v.vecStale) await db.doc(`cubeVideos/${id}`).update({ vecStale: false }); return false; }
  if (!deps.ready || (v.vecAt && !v.vecStale)) return false;
  const [vec] = await deps.embed([meaningText({ ...v, summary: v.aiOff ? "" : v.summary ?? "" })]);
  if (!vec?.length) return false;
  await vref.set({ v: packVector(normalise(vec)), dim: vec.length, model: embedModel(), channelUid: v.channelUid, pub: true, at: now.toISOString() });
  await db.doc(`cubeVideos/${id}`).update({ vecAt: now.toISOString(), vecStale: false });
  poolAt = 0;
  return true;
}

// The pool search and Up next read: up to 3,000 public videos' vectors, read at most every 10 minutes per server.
type PoolRow = { id: string; channelUid: string; vec: Float32Array };
let poolRows: PoolRow[] = [], poolAt = 0, poolLoad: Promise<PoolRow[]> | null = null;
export async function meaningPool(db: Firestore): Promise<PoolRow[]> {
  if (poolAt && Date.now() - poolAt < 10 * MIN) return poolRows;
  const load = poolLoad ?? db.collection("cubeVectors").where("pub", "==", true).limit(3000).get()
    .then((snap) => {
      poolRows = snap.docs.map((d) => ({ id: d.id, channelUid: String(d.get("channelUid") ?? ""), vec: unpackVector(String(d.get("v") ?? "")) })).filter((r) => r.vec.length > 0);
      poolAt = Date.now();
      return poolRows;
    })
    .catch(() => poolRows)
    .finally(() => { poolLoad = null; });
  poolLoad = load;
  return load;
}
export async function videoVector(db: Firestore, id: string): Promise<Float32Array | null> {
  const hit = (await meaningPool(db)).find((r) => r.id === id);
  if (hit) return hit.vec;
  const d = await db.doc(`cubeVectors/${id}`).get();
  return d.exists ? unpackVector(String(d.get("v") ?? "")) : null;
}

// A search's words as numbers, kept a little so a page of results and the next page ask once.
const queries = new Map<string, { at: number; vec: Float32Array | null }>();
export async function queryVector(q: string, deps: CubeAiDeps): Promise<Float32Array | null> {
  const key = q.trim().toLowerCase().slice(0, 200);
  if (!deps.ready || key.length < 3) return null;
  const hit = queries.get(key);
  if (hit && Date.now() - hit.at < 30 * MIN) return hit.vec;
  const [vec] = await deps.embed([key]).catch(() => [[] as number[]]);
  const out = vec?.length ? normalise(vec) : null;
  if (queries.size >= 500) queries.delete(queries.keys().next().value as string);
  queries.set(key, { at: Date.now(), vec: out });
  return out;
}

// ── Older videos (admin) ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Starts captions for ready videos that have never had them, and moves a few waiting ones a step. Bounded so one press stays inside the
// route's time; the admin presses again until nothing is left.
export async function backfillAi(db: Firestore, deps: CubeAiDeps, now = new Date(), max = 25): Promise<{ started: number; moved: number; meaning: number; left: number }> {
  const snap = await db.collection("cubeVideos").where("status", "==", "ready").limit(1000).get();
  const vids = snap.docs.map((d) => snapVideo(d)!).filter((v) => v.kind !== "audio");
  let started = 0, moved = 0, meaning = 0;
  for (const v of vids) {
    if (started + moved >= max) break;
    if (!v.ai) { await db.doc(`cubeVideos/${v.id}`).update({ ai: { stage: "captions", lang: "en", next: now.toISOString(), tries: 0, at: now.toISOString() } }); started++; continue; }
    if (v.ai.stage === "captions" || v.ai.stage === "write") { await advanceAi(db, v.id, deps, now).catch(() => null); moved++; }
  }
  for (const v of snap.docs.map((d) => snapVideo(d)!)) {
    if (meaning >= max) break;
    if (v.visibility === "public" && v.publishedAt && (!v.vecAt || v.vecStale)) { if (await freshenMeaning(db, v.id, deps, now).catch(() => false)) meaning++; }
  }
  const left = vids.filter((v) => !v.ai || v.ai.stage === "captions" || v.ai.stage === "write").length - started;
  return { started, moved, meaning, left: Math.max(0, left) };
}

// What the admin page shows: how many videos are at each stage.
export async function aiCounts(db: Firestore): Promise<Record<string, number>> {
  const snap = await db.collection("cubeVideos").where("status", "==", "ready").select("ai", "kind").limit(2000).get();
  const out: Record<string, number> = { none: 0, captions: 0, write: 0, done: 0, failed: 0, skipped: 0 };
  for (const d of snap.docs) {
    const st = (d.get("ai") as CubeAiState | undefined)?.stage ?? (d.get("kind") === "audio" ? "skipped" : "none");
    out[st] = (out[st] ?? 0) + 1;
  }
  return out;
}
