import type { Metadata } from "next";
import { Suspense } from "react";
import { CubeLibrary } from "@/components/cube/CubeLists";
import { CubeLibraryFromAddress } from "@/components/cube/FromAddress";

// The member's NotesCube library (owner, 2 Dec 2026): History (private, with Clear history), Liked videos and Watch later, all three on
// /cube/library or one at a time with ?list= (read in the browser, so the page is served from cache; Adams, 15 Dec 2026). Guests are
// asked to sign in.
export const metadata: Metadata = { title: "Library", robots: { index: false, follow: false } };

export default function CubeLibraryPage() {
  return (
    <Suspense fallback={<CubeLibrary list={null} />}>
      <CubeLibraryFromAddress />
    </Suspense>
  );
}
