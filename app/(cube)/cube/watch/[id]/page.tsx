import type { Metadata } from "next";
import { Suspense } from "react";
import CubeWatch from "@/components/cube/CubeWatch";
import { CubeWatchFromAddress } from "@/components/cube/FromAddress";
import { cubePublicGet } from "@/lib/cube/page-fetch";
import { previewImage, previewMetadata, sharePreview } from "@/lib/share-preview-server";
import type { CubeMyState, CubeVideoView } from "@/lib/cube/types";

// The NotesCube watch page at /cube/watch/<id> (cube.<domain>/watch/<id>; middleware.ts). Owner, 2 Dec 2026. The title, description and
// share picture are the video's (its thumbnail), read from the public API as a guest; a private, unlisted-and-unknown or 18+ video,
// or an API that isn't answering, gets the plain NotesCube card instead. Everything on the page loads in the browser (CubeWatch), where
// the member's own state (subscribed, liked, saved, resume point) comes with their token.
// The ?t= start time is read in the browser too, so each video's page is built on its first visit and then served from Vercel's cache,
// built again at most every 5 minutes (Adams, 15 Dec 2026: "Make NotesCube load from cache except live"). A new title, a new picture or a
// video made private shows in its share card within that time; the video itself is always checked in the browser.
export const revalidate = 300;
export function generateStaticParams() {
  return [];
}

type VideoResponse = { video: CubeVideoView; me?: CubeMyState; upNext: CubeVideoView[] };

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const id = String(params.id || "").slice(0, 80);
  // Read straight from the database (lib/share-preview-server.ts, Adams, 15 Dec 2026): asking our own API over HTTP could time out
  // while a link preview waited, and WhatsApp then showed the plain NotesCube card. The public API is the fallback.
  const p = await sharePreview("cube", id);
  if (p) return previewMetadata(p, `/cube/watch/${id}`);
  const d = await cubePublicGet<VideoResponse>(`/api/cube/videos/${encodeURIComponent(id)}`);
  const v = d?.video;
  if (!v || v.ageRestricted) return { title: "Watch", alternates: { canonical: `/cube/watch/${id}` } };
  const description = (v.description || `${v.title}, by ${v.channel.name} on NotesCube.`).replace(/\s+/g, " ").slice(0, 200);
  const image = previewImage(v.thumbnail || v.playback?.poster);
  return {
    title: v.title,
    description,
    alternates: { canonical: `/cube/watch/${id}` },
    robots: v.visibility === "public" ? undefined : { index: false, follow: false },
    openGraph: { type: "video.other", siteName: "NotesCube", title: v.title, description, ...(image ? { images: [{ url: image, width: 1280, height: 720 }] } : {}) },
    twitter: { card: "summary_large_image", title: v.title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default function CubeWatchPage({ params }: { params: { id: string } }) {
  const id = String(params.id);
  return (
    <Suspense fallback={<CubeWatch key={id} id={id} startAt={0} />}>
      <CubeWatchFromAddress id={id} />
    </Suspense>
  );
}
