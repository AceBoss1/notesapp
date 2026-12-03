import type { Metadata } from "next";
import CubeChannelView from "@/components/cube/CubeChannelView";
import { cubePublicGet } from "@/lib/cube/page-fetch";
import type { CubeChannel } from "@/lib/cube/types";
import { channelTab } from "@/lib/cube/gifts";

// A NotesCube channel at /cube/channel/<username> (cube.<domain>/@<username> too; middleware.ts). Owner, 2 Dec 2026. The title and share
// card are the channel's; the page itself loads in the browser (CubeChannelView).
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

export default function CubeChannelPage({ params, searchParams }: { params: { username: string }; searchParams: { tab?: string } }) {
  const username = decodeURIComponent(String(params.username || ""));
  return <CubeChannelView key={username} username={username} tab={channelTab(searchParams.tab)} />;
}
