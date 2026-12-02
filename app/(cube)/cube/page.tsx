import type { Metadata } from "next";
import CubeHome, { type CubeTab } from "@/components/cube/CubeHome";
import { CUBE_CATEGORIES } from "@/lib/cube/types";

// NotesCube Home at /cube (and cube.<domain>/; middleware.ts). Owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not
// youtube shorts yet)". The tab and category come from the address; anything unknown falls back to Home / All.
export function generateMetadata({ searchParams }: { searchParams: { tab?: string } }): Metadata {
  const tab = searchParams.tab;
  return {
    title: tab === "trending" ? "Trending" : tab === "latest" ? "Latest" : { absolute: "NotesCube" },
    alternates: { canonical: "/cube" },
  };
}

export default function CubeHomePage({ searchParams }: { searchParams: { tab?: string; category?: string } }) {
  const tab: CubeTab = searchParams.tab === "trending" || searchParams.tab === "latest" ? searchParams.tab : "home";
  const category = (CUBE_CATEGORIES as readonly string[]).includes(searchParams.category || "") ? (searchParams.category as string) : "";
  return <CubeHome key={`${tab}|${category}`} tab={tab} category={category} />;
}
