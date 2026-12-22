"use client";
import { useEffect, useState } from "react";
import { mainSiteUrl } from "@/lib/host";

// NotesDrama's own paths: on drama.<domain> the app owns the root (drama.naapp.tech/studio), on the main site it lives under /drama.
// middleware.ts maps the short paths to the /drama pages. Starts with /drama (what the server renders), then switches on the drama host.
export function useDramaHref() {
  const [own, setOwn] = useState(false);
  useEffect(() => setOwn(window.location.hostname.startsWith("drama.")), []);
  return (path: string) => (own ? path.replace(/^\/drama(?=\/|$)/, "") || "/" : path);
}

// A #NotesApp page (a member's profile, their ClockIt-Na profile or NotesCube channel) from a NotesDrama page. On drama.<domain> it goes to
// the main site of the same family (lib/host.ts mainSiteUrl), since the short paths there are NotesDrama's own (/u/<username> is the
// NotesDrama profile); on the main site it stays a site-relative path.
export function useOffDramaHref() {
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.hostname.startsWith("drama.") ? window.location.hostname : ""), []);
  return (path: string) => (host ? mainSiteUrl(host, path) : path);
}
