import type { Metadata } from "next";
import ClockitFeed from "@/components/clockit/ClockitFeed";
import { CLOCKIT_NAME, cleanDays, clockitHref, isClockitFeed } from "@/lib/clockit";
import { previewMetadata, sharePreview } from "@/lib/share-preview-server";

// ClockIt-Na's own tab icon (Adams, 21 Dec 2026 brand sheet), on the feed and on a shared video's page.
const ICONS: Metadata["icons"] = { icon: "/images/brand/clockit-favicon-48.png", apple: "/images/brand/clockit-apple-touch-180.png" };
const PLAIN: Metadata = {
  icons: ICONS,
  title: `${CLOCKIT_NAME}: short videos on #NotesApp`,
  description: "👌 ClockIt-Na: short videos from #NotesApp creators, full screen. Each one plays to its end and the next comes up; swipe to move on, remix what you like, and make your own.",
};
// A shared video (?v=<post>) previews as itself: its caption, its creator and its picture (Adams, 15 Dec 2026), when it's public.
export async function generateMetadata({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }): Promise<Metadata> {
  const v = typeof searchParams.v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(searchParams.v) ? searchParams.v : null;
  const p = v ? await sharePreview("media", v) : null;
  return p ? { ...previewMetadata(p, clockitHref({ start: v! })), icons: ICONS } : PLAIN;
}

// 👌 ClockIt-Na (lib/clockit.ts, docs/CLOCKIT.md). ?feed=following|trending, ?u=<username> (one creator's videos), ?remixes=<post> (every remix of one video), ?v=<post> (open on it), &comments=1 (with its comments open: from a notification).
export default function ClockitPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => { const v = searchParams[k]; return typeof v === "string" ? v : undefined; };
  const f = one("feed");
  const username = one("u")?.replace(/^@/, "") || null;
  const remixesOf = one("remixes") || null;
  return <ClockitFeed feed={isClockitFeed(f) && f !== "creator" && f !== "remixes" ? f : "foryou"} username={username} remixesOf={remixesOf} start={one("v") ?? null} days={cleanDays(one("days"))} openComments={!!one("v") && one("comments") === "1"} />;
}
