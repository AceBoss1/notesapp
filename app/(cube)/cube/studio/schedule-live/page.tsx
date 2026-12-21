import type { Metadata } from "next";
import CubeScheduleLive from "@/components/cube/CubeScheduleLive";

// Scheduling a live on NotesCube (Adams, 19 Dec 2026): a title, a cover and a time, and a link people can share, like and comment on
// before it starts (components/cube/CubeScheduleLive.tsx, lib/cube/upcoming-server.ts). Private to the creator; never indexed.
export const metadata: Metadata = { title: "Schedule a live", robots: { index: false, follow: false } };

export default function CubeScheduleLivePage() {
  return <CubeScheduleLive />;
}
