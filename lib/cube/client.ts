"use client";

import { auth } from "@/lib/firebase";
import { apiError } from "@/lib/content-checks";
import { STREAM_TUS_LINK_HOURS } from "@/lib/stream-config";
import { runTus, tusOffset, type TusReply, type TusState, type TusTransport } from "./tus";

// The NotesCube pages' one way to call app/api/cube/** (the routes and shapes are in lib/cube/types.ts). Like lib/moments-client.ts
// api(), with one difference: guests may browse public videos (owner, 2 Dec 2026), so the Bearer token is sent when someone is signed
// in and left off otherwise, unless the call needs it (`signedIn: true`), which then fails with "Sign in first." before anything is sent.
// Errors come back as Error with the server's own words; pages show them in their error states and never crash on a missing route.
export async function cubeApi<T>(path: string, init: { method?: string; body?: unknown; signedIn?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const user = auth.currentUser;
  if (init.signedIn && !user) throw new Error("Sign in first.");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: init.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error("We couldn't reach NotesCube. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = apiError(data, res.status === 404 ? "We couldn't find that." : "Something went wrong. Try again.") as Error & { status?: number };
    err.status = res.status; // a page tells "not there" (404/403) from "try again" by this
    throw err;
  }
  return data as T;
}

// Sends the picked file straight to Cloudflare Stream at the one-time address POST /api/cube/studio/upload gave, with progress from 0
// to 1. Our server never carries the video's bytes. Up to 200 MB it's a basic form post (like Media's sendToStream); bigger files are a
// resumable tus upload (protocol "tus", lib/cube/tus.ts): 16 MB pieces, a piece that stops moving is dropped and sent again from where
// Stream says it got to, and the upload waits while the device is offline. `start` carries on an upload begun earlier (the page was
// closed and the same file picked again: resumeRecord below); `onState` says when it is reconnecting or waiting for a connection.
export function sendVideoToStream(
  uploadUrl: string, file: File, onProgress: (fraction: number) => void, protocol: "basic" | "tus" = "basic",
  opts: { start?: number; onState?: (s: TusState) => void } = {},
): { done: Promise<void>; cancel: () => void } {
  if (protocol === "tus") {
    let cancelled = false;
    const t = xhrTus(uploadUrl);
    const done = runTus({ size: file.size, slice: (a, b) => file.slice(a, b), transport: t.transport, start: opts.start, onProgress, onState: opts.onState, cancelled: () => cancelled });
    return { done, cancel: () => { cancelled = true; t.abort(); } };
  }
  const x = new XMLHttpRequest();
  const done = new Promise<void>((resolve, reject) => {
    x.open("POST", uploadUrl);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error("The video upload failed. Try again.")));
    x.onerror = () => reject(new Error("The video upload failed. Check your connection and try again."));
    x.onabort = () => reject(new Error("Upload cancelled."));
    const form = new FormData();
    form.append("file", file);
    x.send(form);
  });
  return { done, cancel: () => x.abort() };
}

// A piece that has sent nothing (and got no answer) for this long is treated as a dropped connection. Phones on slow data still send
// something every few seconds; a connection that died while the screen was off sends nothing at all.
const STALL_MS = 45_000;
const HEAD_MS = 20_000;

// The tus transport for lib/cube/tus.ts, made of XMLHttpRequests (the browser's own upload progress, which fetch() doesn't give).
function xhrTus(uploadUrl: string): { transport: TusTransport; abort: () => void } {
  let current: XMLHttpRequest | null = null;
  const send = (method: "PATCH" | "HEAD", headers: Record<string, string>, body: Blob | null, onSent?: (bytes: number) => void) => new Promise<TusReply>((resolve, reject) => {
    const x = new XMLHttpRequest();
    current = x;
    let last = Date.now(), stalled = false;
    const timer = setInterval(() => { if (Date.now() - last > (body ? STALL_MS : HEAD_MS)) { stalled = true; x.abort(); } }, 2000);
    const end = () => { clearInterval(timer); if (current === x) current = null; };
    x.open(method, uploadUrl);
    x.setRequestHeader("Tus-Resumable", "1.0.0");
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    if (body) x.upload.onprogress = (e) => { last = Date.now(); onSent?.(e.loaded); };
    x.onprogress = () => { last = Date.now(); };
    x.onreadystatechange = () => { last = Date.now(); };
    x.onload = () => {
      end();
      resolve({ status: x.status, offset: tusOffset(x.getResponseHeader("Upload-Offset"), Number.MAX_SAFE_INTEGER), length: tusOffset(x.getResponseHeader("Upload-Length"), Number.MAX_SAFE_INTEGER) });
    };
    x.onerror = () => { end(); reject(new Error("connection failed")); };
    x.onabort = () => { end(); reject(new Error(stalled ? "connection stalled" : "aborted")); };
    x.send(body);
  });
  return {
    transport: {
      patch: (offset, body, onSent) => send("PATCH", { "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" }, body, onSent),
      head: () => send("HEAD", {}, null),
      online: () => typeof navigator === "undefined" || navigator.onLine !== false,
      waitOnline: () => new Promise<void>((resolve) => {
        const go = () => { window.removeEventListener("online", go); clearInterval(poll); resolve(); };
        // The "online" event, and a look every 10 seconds in case a browser misses it.
        const poll = setInterval(() => { if (navigator.onLine !== false) go(); }, 10_000);
        window.addEventListener("online", go);
      }),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
    abort: () => current?.abort(),
  };
}

// Where Stream got to with an upload begun earlier, or null when it can't be carried on (the link ran out, the video was deleted, it's a
// different file, or Stream can't be reached).
export async function tusUploadedSoFar(uploadUrl: string, size: number): Promise<number | null> {
  try {
    const r = await xhrTus(uploadUrl).transport.head();
    if (r.status < 200 || r.status >= 300) return null;
    if (r.length !== null && r.length !== undefined && r.length !== size) return null;
    const at = tusOffset(r.offset, size);
    return at !== null && at < size ? at : null;
  } catch {
    return null;
  }
}

// A big upload the page was closed in the middle of: remembered on this device by the file's name and size, so picking the same file
// again carries on (Stream keeps the part already sent until the link runs out, STREAM_TUS_LINK_HOURS after it was made).
export type ResumeRecord = { videoId: string; uploadUrl: string; at: number };
const resumeKey = (f: { name: string; size: number }) => `cube-upload:${f.size}:${f.name}`;
export function readResume(f: { name: string; size: number }): ResumeRecord | null {
  try {
    const r = JSON.parse(localStorage.getItem(resumeKey(f)) ?? "null") as ResumeRecord | null;
    if (!r?.videoId || !r.uploadUrl || !(Date.now() - r.at < STREAM_TUS_LINK_HOURS * 3600_000 - 5 * 60_000)) return null;
    return r;
  } catch {
    return null;
  }
}
export function saveResume(f: { name: string; size: number }, r: Omit<ResumeRecord, "at">) {
  try { localStorage.setItem(resumeKey(f), JSON.stringify({ ...r, at: Date.now() })); } catch { /* private mode: no carrying on */ }
}
export function clearResume(f: { name: string; size: number }) {
  try { localStorage.removeItem(resumeKey(f)); } catch { /* nothing kept */ }
}

// A video file's length in seconds, read by the browser before uploading (the server and Stream check it again).
export function readVideoLength(file: File): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    const url = URL.createObjectURL(file);
    const finish = (d: number) => { URL.revokeObjectURL(url); resolve(d); };
    v.onloadedmetadata = () => finish(Number.isFinite(v.duration) ? v.duration : NaN);
    v.onerror = () => finish(NaN);
    v.src = url;
  });
}

// An audio file's length in seconds (the same way, with an <audio> element).
export function readAudioLength(file: File): Promise<number> {
  return new Promise((resolve) => {
    const a = document.createElement("audio");
    a.preload = "metadata";
    const url = URL.createObjectURL(file);
    const finish = (d: number) => { URL.revokeObjectURL(url); resolve(d); };
    a.onloadedmetadata = () => finish(Number.isFinite(a.duration) ? a.duration : NaN);
    a.onerror = () => finish(NaN);
    a.src = url;
  });
}

// Some phones and desktops leave an audio file's type blank (or say application/octet-stream): read it from the name instead.
const AUDIO_BY_EXT: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/opus", flac: "audio/flac" };
export function audioTypeOf(file: File): string {
  if (file.type.startsWith("audio/")) return file.type === "audio/x-m4a" || file.type === "audio/m4a" ? "audio/mp4" : file.type;
  return AUDIO_BY_EXT[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? file.type;
}

// A presigned PUT straight to our storage (an audio file, its cover), with progress. The Content-Type must match what was signed.
export function putFile(url: string, file: Blob, contentType: string, onProgress?: (fraction: number) => void): { done: Promise<void>; cancel: () => void } {
  const x = new XMLHttpRequest();
  const done = new Promise<void>((resolve, reject) => {
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", contentType);
    if (onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error("The upload failed. Try again.")));
    x.onerror = () => reject(new Error("The upload failed. Check your connection and try again."));
    x.onabort = () => reject(new Error("Upload cancelled."));
    x.send(file);
  });
  return { done, cancel: () => x.abort() };
}
