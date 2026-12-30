"use client";

import { auth } from "./firebase";
import { apiError } from "./content-checks";

// Calls /api/work-posts as whoever is signed in (or nobody: the posts are public).
export async function workApi<T>(path: string, body?: unknown): Promise<T> {
  await auth.authStateReady();
  const u = auth.currentUser;
  const res = await fetch(`/api/work-posts${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(u ? { Authorization: `Bearer ${await u.getIdToken()}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(data, "Something went wrong.");
  return data as T;
}
