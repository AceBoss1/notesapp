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

// Sends the picked file straight to Cloudflare Stream at the one-time address POST /api/cube/studio/upload gave (a basic direct upload,
// like Media's lib/media-client.ts sendToStream), with progress from 0 to 1. Our server never carries the video's bytes.
export function sendVideoToStream(uploadUrl: string, file: File, onProgress: (fraction: number) => void): { done: Promise<void>; cancel: () => void } {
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
