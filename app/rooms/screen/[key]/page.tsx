import type { Metadata } from "next";
import ScreenPage from "@/components/studio/ScreenPage";

// A live's finished picture for one screen, by a private link (lib/screen-link.ts): an event's LED screen, a viewing centre, or OBS. No links
// lead here, it isn't indexed, and it shows nothing without a key that works.
export const metadata: Metadata = { title: "Screen", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page({ params }: { params: { key: string } }) {
  return <ScreenPage linkKey={params.key} />;
}
