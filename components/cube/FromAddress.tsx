"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import CubeHome, { type CubeTab } from "@/components/cube/CubeHome";
import CubeChannelView from "@/components/cube/CubeChannelView";
import CubeWatch from "@/components/cube/CubeWatch";
import CubeAnalytics from "@/components/cube/CubeAnalytics";
import { CubeLibrary, CubeSearch, type LibraryList } from "@/components/cube/CubeLists";
import { CubePlaylistView } from "@/components/cube/CubePlaylists";
import { CUBE_CATEGORIES, CUBE_NAME } from "@/lib/cube/types";
import { channelTab } from "@/lib/cube/gifts";

// NotesCube's pages read their ?tab=, ?category=, ?list=, ?q=, ?video= and ?t= here, in the browser, and not on the server (Adams,
// 15 Dec 2026: "Make NotesCube load from cache except live"). A page that reads the address on the server is built again on every
// visit, which is a Vercel function call each time; read here, the page itself is built once and served from Vercel's cache, and
// the videos still load in the browser as before. Each page wraps these in <Suspense> (useSearchParams needs one on a cached page),
// with the same view at its defaults as the fallback, as CubeShell does. The live pages (cube/live/[id]) are left as they were.

function useCubeTitle(title: string | null) {
  // The tab's or the search's own title in the browser tab, which the cached page can no longer set from the address.
  useEffect(() => {
    if (title) document.title = `${title} · ${CUBE_NAME}`;
  }, [title]);
}

export function CubeHomeFromAddress() {
  const sp = useSearchParams();
  const t = sp.get("tab");
  const tab: CubeTab = t === "trending" || t === "latest" || t === "near" ? t : "home";
  const c = sp.get("category") || "";
  const category = (CUBE_CATEGORIES as readonly string[]).includes(c) ? c : "";
  useCubeTitle(tab === "trending" ? "Trending" : tab === "latest" ? "Latest" : tab === "near" ? "Near you" : null);
  return <CubeHome key={`${tab}|${category}`} tab={tab} category={category} />;
}

export function CubeLibraryFromAddress() {
  const l = useSearchParams().get("list");
  const list: LibraryList | null = l === "history" || l === "liked" || l === "watch-later" ? l : null;
  return <CubeLibrary key={list ?? "all"} list={list} />;
}

export function CubePlaylistFromAddress() {
  const id = String(useSearchParams().get("id") || "").slice(0, 64);
  return <CubePlaylistView key={id} id={id} />;
}

export function CubeSearchFromAddress() {
  const q = String(useSearchParams().get("q") || "").trim().slice(0, 120);
  useCubeTitle(q ? `${q} - Search` : null);
  return <CubeSearch key={q} q={q} />;
}

export function CubeAnalyticsFromAddress() {
  return <CubeAnalytics video={useSearchParams().get("video") || ""} />;
}

export function CubeChannelFromAddress({ username }: { username: string }) {
  return <CubeChannelView key={username} username={username} tab={channelTab(useSearchParams().get("tab") || undefined)} />;
}

export function CubeWatchFromAddress({ id }: { id: string }) {
  const start = Math.max(0, Math.floor(Number(useSearchParams().get("t")) || 0));
  return <CubeWatch key={id} id={id} startAt={start} />;
}
