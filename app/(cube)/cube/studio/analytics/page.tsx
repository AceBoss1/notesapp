import type { Metadata } from "next";
import { Suspense } from "react";
import CubeAnalytics from "@/components/cube/CubeAnalytics";
import { CubeAnalyticsFromAddress } from "@/components/cube/FromAddress";

// NotesCube Studio · Analytics (owner, 3 Dec 2026): the channel's views, watch time, audience, sources, subscribers and gifts, and each
// video's retention (?video=<id>, read in the browser so the page is served from cache; Adams, 15 Dec 2026). Private to the creator;
// never indexed.
export const metadata: Metadata = { title: "Analytics", robots: { index: false, follow: false } };

export default function CubeAnalyticsPage() {
  return (
    <Suspense fallback={<CubeAnalytics video="" />}>
      <CubeAnalyticsFromAddress />
    </Suspense>
  );
}
