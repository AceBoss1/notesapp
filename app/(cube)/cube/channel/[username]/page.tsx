import type { Metadata } from "next";
import { Suspense } from "react";
import CubeChannelView from "@/components/cube/CubeChannelView";
import { cubePublicGet } from "@/lib/cube/page-fetch";
import type { CubeChannel } from "@/lib/cube/types";
import { CubeChannelFromAddress } from "@/components/cube/FromAddress";

// A NotesCube channel at /cube/channel/<username> (cube.<domain>/@<username> too; middleware.ts). Owner, 2 Dec 2026. The title and share
// card are the channel's; the page itself loads in the browser (CubeChannelView), and ?tab= is read there too. So each channel's page is
// built on its first visit and then served from Vercel's cache, built again at most every 5 minutes (Adams, 15 Dec 2026: "Make NotesCube
// load from cache except live"), and a new title or picture shows within that time.
export const revalidate = 300;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const username = decodeURIComponent(String(params.username || "")).slice(0, 40);
  const d = await cubePublicGet<{ channel: CubeChannel }>(`/api/cube/channels/${encodeURIComponent(username)}`);
  const c = d?.channel;
  if (!c) return { title: `@${username}`, alternates: { canonical: `/cube/channel/${encodeURIComponent(username)}` } };
  const description = (c.about || `${c.name} on NotesCube: ${c.videos} ${c.videos === 1 ? "video" : "videos"}.`).replace(/\s+/g, " ").slice(0, 200);
  return {
    title: `${c.name} (@${c.handle})`,
    description,
    alternates: { canonical: `/cube/channel/${encodeURIComponent(c.username)}` },
    openGraph: { type: "profile", siteName: "NotesCube", title: c.name, description, images: c.avatar ? [c.avatar] : undefined },
    twitter: { card: "summary", title: c.name, description, images: c.avatar ? [c.avatar] : undefined },
  };
}

export default function CubeChannelPage({ params }: { params: { username: string } }) {
  const username = decodeURIComponent(String(params.username || ""));
  return (
    <Suspense fallback={<CubeChannelView key={username} username={username} tab="videos" />}>
      <CubeChannelFromAddress username={username} />
    </Suspense>
  );
}
