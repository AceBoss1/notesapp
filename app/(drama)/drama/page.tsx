import Image from "next/image";
import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import DramaFeed, { DramaMyListRow } from "@/components/drama/DramaFeed";

export const metadata: Metadata = {
  title: { absolute: "NotesDrama" },
  description: "Short drama series made for your phone: swipe through African stories, episode by episode. Drop an idea and Nana develops the plot, the characters and the scenes with you, and draws every scene.",
};

export default function DramaHome() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <header className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
        <Image src="/drama/icon.webp" alt="" width={96} height={96} priority />
        <div className="flex-1">
          <h1 className="text-3xl font-bold">Notes<span className="text-[#e2463f]">Drama</span></h1>
          <p className="mt-1 text-sm uppercase tracking-[0.2em] text-[#d8b45a]">Short series · yours, with Nana if you like</p>
          <p className="mt-2 max-w-xl text-white/70">Swipe through short drama series, episode by episode. Got a story? Drop an idea and Nana builds it with you, paste a story you've already written, or upload the episodes you've shot.</p>
        </div>
        <Link href="/drama/studio" className="rounded-full bg-[#9b1b1b] px-5 py-2.5 font-semibold text-white">Create a series</Link>
      </header>
      <DramaMyListRow />
      <section className="mt-10">
        <h2 className="mb-4 text-lg font-semibold">New series</h2>
        <DramaFeed />
      </section>
    </div>
  );
}
