"use client";

import { useEffect, useState } from "react";
import { SONG, SONGS, type Song } from "./songs";

// Every song anyone may use (house songs and approved artist songs), fetched once a visit. House songs are there at once, so pickers and
// players never wait on the network for them.
let cache: Promise<Song[]> | null = null;
let known: Song[] = SONGS;
export function loadSongs(): Promise<Song[]> {
  if (!cache) cache = fetch("/api/sounds").then((r) => (r.ok ? r.json() : { songs: SONGS })).then((j: { songs?: Song[] }) => { known = j.songs?.length ? j.songs : SONGS; return known; }).catch(() => { cache = null; return SONGS; });
  return cache;
}
export function useSongs(): Song[] {
  const [songs, setSongs] = useState<Song[]>(known);
  useEffect(() => { let on = true; void loadSongs().then((s) => { if (on) setSongs(s); }); return () => { on = false; }; }, []);
  return songs;
}
// One song by id (a house song at once; an artist song once the list is in). An Original sound that isn't in the list (it lists only the
// most used ones, lib/original-sounds.ts) is asked for on its own, once a visit.
const single = new Map<string, Promise<Song | null>>();
function loadOne(id: string): Promise<Song | null> {
  let p = single.get(id);
  if (!p) {
    p = fetch(`/api/sounds/${encodeURIComponent(id)}?head=1`).then((r) => (r.ok ? r.json() : null)).then((j: { song?: Song } | null) => j?.song ?? null).catch(() => null);
    single.set(id, p);
  }
  return p;
}
export function useSong(id: string | undefined): Song | undefined {
  const songs = useSongs();
  const [extra, setExtra] = useState<Song | null>(null);
  const listed = id ? SONG(id) ?? songs.find((s) => s.id === id) : undefined;
  useEffect(() => {
    if (!id || listed) return;
    let on = true;
    // Only once the full list is in (else every artist song would be asked for on its own).
    void loadSongs().then((all) => (all.some((s) => s.id === id) ? null : loadOne(id))).then((s) => { if (on && s) setExtra(s); });
    return () => { on = false; };
  }, [id, listed]);
  return listed ?? (extra && extra.id === id ? extra : undefined);
}
