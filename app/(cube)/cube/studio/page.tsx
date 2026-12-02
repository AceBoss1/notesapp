import type { Metadata } from "next";
import CubeStudio from "@/components/cube/CubeStudio";

// NotesCube Studio (owner, 2 Dec 2026): the member's videos and channel settings. Private to them; never indexed.
export const metadata: Metadata = { title: "Studio", robots: { index: false, follow: false } };

export default function CubeStudioPage() {
  return <CubeStudio />;
}
