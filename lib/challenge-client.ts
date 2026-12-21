"use client";

import { useEffect, useState } from "react";
import type { PublicStatus } from "@/lib/challenge-server";

// The challenge's public status in the browser (GET /api/challenge, cached 5 minutes at the edge): one request per page load, shared by
// the banner, the home hero and /challenge. Until it answers (or if it fails), everything reads as "coming soon".
let asked: Promise<PublicStatus | null> | null = null;
export function challengeStatus(): Promise<PublicStatus | null> {
  asked ??= fetch("/api/challenge").then((r) => (r.ok ? (r.json() as Promise<PublicStatus>) : null)).catch(() => null);
  return asked;
}
export function useChallengeStatus(): PublicStatus | null {
  const [s, setS] = useState<PublicStatus | null>(null);
  useEffect(() => { let on = true; void challengeStatus().then((v) => on && setS(v)); return () => { on = false; }; }, []);
  return s;
}
