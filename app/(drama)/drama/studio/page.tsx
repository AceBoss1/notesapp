import type { Metadata } from "next";
import DramaStudio from "@/components/drama/DramaStudio";

export const metadata: Metadata = { title: "Studio", robots: { index: false } };
export default function StudioPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-bold">Notes<span className="text-[#e2463f]">Drama</span> studio</h1>
      <p className="mb-6 mt-1 text-sm text-white/60">You and Nana, as much of each as you like.</p>
      <DramaStudio />
    </div>
  );
}
