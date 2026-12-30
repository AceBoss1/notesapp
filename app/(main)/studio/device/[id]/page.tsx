import type { Metadata } from "next";
import CallPhone from "@/components/studio/CallPhone";

export const metadata: Metadata = { title: "Call phone", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { id: string } }) {
  return <div className="px-4 py-8"><CallPhone id={params.id} /></div>;
}
