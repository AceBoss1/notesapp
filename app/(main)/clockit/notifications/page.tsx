import type { Metadata } from "next";
import { CLOCKIT_NAME } from "@/lib/clockit";
import ClockitNotices from "@/components/clockit/ClockitNotices";

// 👌 Your ClockIt-Na notifications (/clockit/notifications; lib/clockit-notices.ts), opened from the bell on ClockIt-Na's top bar.
// ?tab=followers opens New followers. Only you see them, once you're signed in, so the page itself holds nothing private. Never indexed.
export const metadata: Metadata = {
  title: `Notifications · ${CLOCKIT_NAME}`,
  robots: { index: false, follow: false },
  icons: { icon: "/images/brand/clockit-favicon-48.png", apple: "/images/brand/clockit-apple-touch-180.png" },
};

export default function ClockitNotificationsPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  return <ClockitNotices tab={searchParams.tab === "followers" ? "followers" : "activity"} />;
}
