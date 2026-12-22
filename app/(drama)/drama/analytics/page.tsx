import type { Metadata } from "next";
import DramaCreatorAnalytics from "@/components/drama/DramaCreatorAnalytics";
import { cleanDramaPeriod, isDramaAnalyticsTab } from "@/lib/drama-profile";

// Your NotesDrama analytics (drama.<domain>/analytics; middleware.ts), opened from 📊 Analytics on your own profile. Only you see your own:
// /api/drama/analytics checks it on the server. lib/drama-analytics-server.ts says what's counted and what isn't recorded.
export const metadata: Metadata = { title: "Analytics", robots: { index: false } };

export default function DramaAnalyticsPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const tab = typeof searchParams.tab === "string" ? searchParams.tab : undefined;
  return <DramaCreatorAnalytics tab={isDramaAnalyticsTab(tab) ? tab : "overview"} days={cleanDramaPeriod(searchParams.days)} />;
}
