import type { Metadata } from "next";
import OutPage from "@/components/viewing/OutPage";

export const metadata: Metadata = { title: "Your time on our live", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { id: string } }) {
  return <div className="mx-auto max-w-md px-4 py-10"><h1 className="font-display text-4xl text-ink">Your time on our live</h1><div className="mt-5"><OutPage id={params.id} /></div></div>;
}
