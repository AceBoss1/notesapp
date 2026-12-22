import type { Metadata } from "next";
import { CLOCKIT_NAME } from "@/lib/clockit";
import { cleanPeriod, isAnalyticsTab } from "@/lib/clockit-analytics";
import ClockitAnalytics from "@/components/clockit/ClockitAnalytics";

// 👌 Your ClockIt-Na analytics (/clockit/analytics; lib/clockit-analytics.ts, approved mockup 6 in docs/mockups/clockit-profile). Opened
// from 📊 Analytics on your own ClockIt-Na profile. ?tab=clockits|lives|followers|earnings opens a tab, ?days=28|60 a longer period. Only
// you see it: everything comes from /api/clockit/analytics once you're signed in, so the page holds nothing private. Never indexed.
export const metadata: Metadata = {
  title: `Your analytics · ${CLOCKIT_NAME}`,
  robots: { index: false, follow: false },
  icons: { icon: "/images/brand/clockit-favicon-48.png", apple: "/images/brand/clockit-apple-touch-180.png" },
};

export default function ClockitAnalyticsPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => { const v = searchParams[k]; return typeof v === "string" ? v : undefined; };
  const tab = one("tab");
  return <ClockitAnalytics tab={isAnalyticsTab(tab) ? tab : "overview"} days={cleanPeriod(one("days"))} />;
}
