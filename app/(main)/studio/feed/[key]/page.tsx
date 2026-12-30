import type { Metadata } from "next";
import FeedPhone from "@/components/studio/FeedPhone";

// /studio/feed/{key}: what the flying phone opens from the producer's QR code (components/studio/FeedPhone.tsx). A private link.
export const metadata: Metadata = { title: "Send this phone's screen", description: "A private link to send a drone's or a phone's screen to a show on #NotesApp.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { key: string } }) {
  return <div className="mx-auto max-w-lg px-4 py-8"><FeedPhone code={params.key} /></div>;
}
