"use client";

import { auth } from "@/lib/firebase";
import { apiError } from "@/lib/content-checks";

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
// resumable tus upload in 50 MB pieces (protocol "tus"), so a long video survives a dropped piece: each piece is retried up to 3 times
// from the offset Stream says it has.
export function sendVideoToStream(uploadUrl: string, file: File, onProgress: (fraction: number) => void, protocol: "basic" | "tus" = "basic"): { done: Promise<void>; cancel: () => void } {
  let x = new XMLHttpRequest();
  let cancelled = false;
  if (protocol === "tus") {
    const CHUNK = 50 * 1024 * 1024;
    const req = (method: string, headers: Record<string, string>, body?: Blob, base = 0) => new Promise<XMLHttpRequest>((resolve, reject) => {
      x = new XMLHttpRequest();
      x.open(method, uploadUrl);
      x.setRequestHeader("Tus-Resumable", "1.0.0");
      for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
      if (body) x.upload.onprogress = (e) => onProgress(Math.min(1, (base + e.loaded) / file.size));
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x) : reject(new Error("The video upload failed. Try again.")));
      x.onerror = () => reject(new Error("The video upload failed. Check your connection and try again."));
      x.onabort = () => reject(new Error("Upload cancelled."));
      x.send(body ?? null);
    });
    const done = (async () => {
      let offset = 0, tries = 0;
      while (offset < file.size) {
        if (cancelled) throw new Error("Upload cancelled.");
        try {
          const r = await req("PATCH", { "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" }, file.slice(offset, offset + CHUNK), offset);
          offset = Number(r.getResponseHeader("Upload-Offset")) || offset + CHUNK;
          tries = 0;
        } catch (e) {
          if (cancelled || ++tries > 3) throw e;
          const h = await req("HEAD", {}).catch(() => null); // where Stream got to
          const o = Number(h?.getResponseHeader("Upload-Offset"));
          if (Number.isFinite(o) && o >= 0) offset = o;
        }
      }
      onProgress(1);
    })();
    return { done, cancel: () => { cancelled = true; x.abort(); } };
  }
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
