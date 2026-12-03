import type { Metadata } from "next";
import CubeAnalytics from "@/components/cube/CubeAnalytics";

// NotesCube Studio · Analytics (owner, 3 Dec 2026): the channel's views, watch time, audience, sources, subscribers and gifts, and each
// video's retention (?video=<id>). Private to the creator; never indexed.
export const metadata: Metadata = { title: "Analytics", robots: { index: false, follow: false } };

export default function CubeAnalyticsPage({ searchParams }: { searchParams: { video?: string } }) {
  return <CubeAnalytics video={typeof searchParams.video === "string" ? searchParams.video : ""} />;
}
