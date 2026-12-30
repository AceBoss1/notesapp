import type { Metadata } from "next";
import ObserversTry from "@/components/observers/ObserversTry";

export const metadata: Metadata = { title: "The observers' page, with made-up people", robots: { index: false } };
// The real screens with sample people: nothing is saved, and nobody can enrol from here (components/observers/ObserversTry.tsx).
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="font-display text-4xl text-ink">The observers&apos; page</h1>
      <p className="mt-2 max-w-2xl text-slate">Try the steps with made-up people and places. Nothing here is saved, and nobody can enrol from this page.</p>
      <div className="mt-8"><ObserversTry /></div>
    </div>
  );
}
