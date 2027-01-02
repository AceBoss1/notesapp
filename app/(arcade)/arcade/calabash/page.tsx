import type { Metadata } from "next";
import CalabashGame from "@/components/games/CalabashGame";
import { ENTRY as game } from "@/lib/arcade/calabash.entry";

export const metadata: Metadata = {
  title: { absolute: `${game.name} · Notes Arcade` },
  description: game.description,
  openGraph: { title: `${game.name} · Notes Arcade`, description: game.blurb, images: [`/images/arcade/${game.slug}.png`] },
};

export default function Page() {
  return <CalabashGame />;
}
