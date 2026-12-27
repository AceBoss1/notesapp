"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
<<<<<<< HEAD
import type { PublicValentine } from "@/lib/valentine-server";

// The Valentine challenge in the browser (GET /api/valentine, cached a minute at the edge): one request per page load. Until it answers,
// and while the pages are switched off, everything reads as "hidden" and shows nothing.
=======
import { notYet } from "@/lib/valentine";
import type { PublicValentine } from "@/lib/valentine-server";

// The Valentine challenge in the browser (GET /api/valentine, cached a minute at the edge): one request per page load. Until it answers,
// and while the pages are switched off or only say what's coming, everything reads as "hidden" and shows nothing.
>>>>>>> push/valentine-visible
let asked: Promise<PublicValentine | null> | null = null;
export function valentineStatus(): Promise<PublicValentine | null> {
  asked ??= fetch("/api/valentine").then((r) => (r.ok ? (r.json() as Promise<PublicValentine>) : null)).catch(() => null);
  return asked;
}
export function useValentine(): PublicValentine | null {
  const [s, setS] = useState<PublicValentine | null>(null);
  useEffect(() => { let on = true; void valentineStatus().then((v) => on && setS(v)); return () => { on = false; }; }, []);
<<<<<<< HEAD
  return s && s.phase !== "hidden" ? s : null;
=======
  return s && !notYet(s.phase) ? s : null;
>>>>>>> push/valentine-visible
}
export async function valentineCall<T>(user: User | null | undefined, path: string, body?: Record<string, unknown>): Promise<T> {
  const r = await fetch(path, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { ...(user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
  return j as T;
}
