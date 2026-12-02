import type { Metadata } from "next";
import { CubeLibrary, type LibraryList } from "@/components/cube/CubeLists";

// The member's NotesCube library (owner, 2 Dec 2026): History (private, with Clear history), Liked videos and Watch later, all three on
// /cube/library or one at a time with ?list=. Guests are asked to sign in.
export const metadata: Metadata = { title: "Library", robots: { index: false, follow: false } };

export default function CubeLibraryPage({ searchParams }: { searchParams: { list?: string } }) {
  const l = searchParams.list;
  const list: LibraryList | null = l === "history" || l === "liked" || l === "watch-later" ? l : null;
  return <CubeLibrary key={list ?? "all"} list={list} />;
}
