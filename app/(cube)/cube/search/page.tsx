import type { Metadata } from "next";
import { CubeSearch } from "@/components/cube/CubeLists";

// NotesCube search at /cube/search?q= (owner, 2 Dec 2026). Results pages stay out of search engines.
export function generateMetadata({ searchParams }: { searchParams: { q?: string } }): Metadata {
  const q = String(searchParams.q || "").trim().slice(0, 120);
  return { title: q ? `${q} - Search` : "Search", robots: { index: false, follow: true } };
}

export default function CubeSearchPage({ searchParams }: { searchParams: { q?: string } }) {
  const q = String(searchParams.q || "").trim().slice(0, 120);
  return <CubeSearch key={q} q={q} />;
}
