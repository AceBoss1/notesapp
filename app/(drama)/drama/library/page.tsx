import type { Metadata } from "next";
import DramaLibrary from "@/components/drama/DramaLibrary";

export const metadata: Metadata = { title: "Library", description: "The NotesDrama series you saved and the ones you've watched, with how far you got." };

export default function DramaLibraryPage() {
  return <DramaLibrary />;
}
