import type { Metadata } from "next";
import CubeYou from "@/components/cube/CubeYou";

// The member's You page on NotesCube (Adams, 15 Dec 2026, with YouTube's You page): their channel, the Accounts switcher, History,
// Playlists and Your videos. A static shell served from cache: everything of theirs loads in the browser with their token, and the
// API answers it reads are never cached (app/api/cube/me/**), so one member's page can never be served to another.
export const metadata: Metadata = { title: "You", robots: { index: false, follow: false } };

export default function CubeYouPage() {
  return <CubeYou />;
}
