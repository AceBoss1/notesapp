import type { Metadata } from "next";
import CentresTry from "@/components/viewing/CentresTry";

export const metadata: Metadata = { title: "Viewing centres, with made-up people", robots: { index: false } };
// The real screens with sample centres and people: nothing is saved, and nobody can sign up from here (components/viewing/CentresTry.tsx).
export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <h1 className="font-display text-4xl text-ink">Viewing centres</h1>
      <p className="mt-2 max-w-2xl text-slate">Try the screens with made-up centres and people. Nothing here is saved, and nobody can sign up from this page.</p>
      <div className="mt-8"><CentresTry /></div>
    </div>
  );
}
