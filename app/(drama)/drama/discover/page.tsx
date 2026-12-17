import type { Metadata } from "next";
import DramaDiscover from "@/components/drama/DramaDiscover";

export const metadata: Metadata = { title: "Discover", description: "Swipe through NotesDrama's short drama series, one a screen, and start any of them from episode 1." };

export default function DramaDiscoverPage() {
  return <DramaDiscover />;
}
