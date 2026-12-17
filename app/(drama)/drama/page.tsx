import type { Metadata } from "next";
import DramaHome from "@/components/drama/DramaHome";

export const metadata: Metadata = {
  title: { absolute: "NotesDrama" },
  description: "Short drama series made for your phone: swipe through African stories, episode by episode. Drop an idea and Nana develops the plot, the characters and the scenes with you, and draws every scene.",
};

// The home page: search, For you, Top charts, New, Categories and Made with Nana (components/drama/DramaHome.tsx).
export default function DramaHomePage() {
  return (
    <>
      <h1 className="sr-only">NotesDrama: short drama series</h1>
      <DramaHome />
    </>
  );
}
