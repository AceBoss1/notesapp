import type { Metadata } from "next";
import { Suspense } from "react";
import { CubePlaylistView } from "@/components/cube/CubePlaylists";
import { CubePlaylistFromAddress } from "@/components/cube/FromAddress";

// One of the member's own playlists, /cube/playlist?id= (private to them; Adams, 15 Dec 2026). The id is read in the browser, so the
// page is a cached shell and the playlist loads with their token.
export const metadata: Metadata = { title: "Playlist", robots: { index: false, follow: false } };

export default function CubePlaylistPage() {
  return (
    <Suspense fallback={<CubePlaylistView id="" />}>
      <CubePlaylistFromAddress />
    </Suspense>
  );
}
