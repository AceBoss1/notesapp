import type { Metadata } from "next";
import BlockIndustryGame from "@/components/games/BlockIndustryGame";
import { ENTRY as game } from "@/lib/arcade/blockindustry.entry";

export const metadata: Metadata = {
  title: { absolute: `${game.name} · Notes Arcade` },
  description: game.description,
  openGraph: { title: `${game.name} · Notes Arcade`, description: game.blurb, images: [`/images/arcade/${game.slug}.png`] },
};

export default function Page() {
  return <BlockIndustryGame />;
}
