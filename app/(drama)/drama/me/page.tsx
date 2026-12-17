import type { Metadata } from "next";
import DramaMe from "@/components/drama/DramaMe";

export const metadata: Metadata = { title: "Me", description: "Your NotesDrama: your NotesApp Credit, saved series and history, and how dramas play on this device." };

export default function DramaMePage() {
  return <DramaMe />;
}
