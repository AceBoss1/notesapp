"use client";
import { useEffect, useState } from "react";

// NotesDrama's own paths: on drama.<domain> the app owns the root (drama.naapp.tech/studio), on the main site it lives under /drama.
// middleware.ts maps the short paths to the /drama pages. Starts with /drama (what the server renders), then switches on the drama host.
export function useDramaHref() {
  const [own, setOwn] = useState(false);
  useEffect(() => setOwn(window.location.hostname.startsWith("drama.")), []);
  return (path: string) => (own ? path.replace(/^\/drama(?=\/|$)/, "") || "/" : path);
}
