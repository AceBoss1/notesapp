import type { Metadata } from "next";
import ShowSetup from "@/components/lives/ShowSetup";

export const metadata: Metadata = { title: "Set up your show · Media Studio Pro", robots: { index: false } };

// /lives/show/[id]: Go live with Media Studio Pro, set up off air (components/lives/ShowSetup.tsx, lib/live-shows.ts).
export default function Page({ params }: { params: { id: string } }) {
  return <div className="px-4 py-8 sm:px-6"><ShowSetup id={params.id} /></div>;
}
