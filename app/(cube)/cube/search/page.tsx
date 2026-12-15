import type { Metadata } from "next";
import { Suspense } from "react";
import { CubeSearch } from "@/components/cube/CubeLists";
import { CubeSearchFromAddress } from "@/components/cube/FromAddress";

// NotesCube search at /cube/search?q= (owner, 2 Dec 2026). The search is read in the browser, which also puts it in the tab's title, so
// the page is served from cache (Adams, 15 Dec 2026). Results pages stay out of search engines.
export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

export default function CubeSearchPage() {
  return (
    <Suspense fallback={<CubeSearch q="" />}>
      <CubeSearchFromAddress />
    </Suspense>
  );
}
