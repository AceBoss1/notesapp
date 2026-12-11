import type { Metadata } from "next";
import ClockitFeed from "@/components/clockit/ClockitFeed";
import { CLOCKIT_NAME, cleanDays, isClockitFeed } from "@/lib/clockit";

export const metadata: Metadata = {
  title: `${CLOCKIT_NAME}: short videos on #NotesApp`,
  description: "👌 ClockIt-Na: short videos from #NotesApp creators, full screen. Each one plays to its end and the next comes up; swipe to move on, remix what you like, and make your own.",
};

// 👌 ClockIt-Na (lib/clockit.ts, docs/CLOCKIT.md). ?feed=following|trending, ?u=<username> (one creator's videos), ?v=<post> (open on it).
export default function ClockitPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => { const v = searchParams[k]; return typeof v === "string" ? v : undefined; };
  const f = one("feed");
  const username = one("u")?.replace(/^@/, "") || null;
  return <ClockitFeed feed={isClockitFeed(f) && f !== "creator" ? f : "foryou"} username={username} start={one("v") ?? null} days={cleanDays(one("days"))} />;
}
