import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CrowdPage from "@/components/crowd/CrowdPage";
import { crowdOn, mediaBase } from "@/lib/crowd-server";
import CrowdSample from "@/components/crowd/CrowdSample";
import { SAMPLE_ID } from "@/lib/crowd-sample";
import { electionHref } from "@/lib/election-page";
import { getAdminDb } from "@/lib/firebase-admin";
import { livePreview, openToGuests } from "@/lib/live-guests";
import type { RoomDoc } from "@/lib/rooms";

// /watch/[id]: a live on the election list, for a big crowd (lib/crowd.ts). No account needed. One copy of the page is made a minute and
// shared by everyone; what changes (the count, the comments, on or ended) the page reads from the live's own file beside the video.
// Outside the site's own frame on purpose: nothing here waits for an account, a menu or a prompt. /watch/sample shows it with made-up words
// (components/crowd/CrowdSample.tsx).
export const revalidate = 60;
export const dynamicParams = true;
export const generateStaticParams = () => [];

const readLive = async (id: string): Promise<RoomDoc | null> => {
  if (id === SAMPLE_ID || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
  try {
    const r = (await getAdminDb().doc(`communityRooms/${id}`).get()).data() as RoomDoc | undefined;
    return r && openToGuests(r, { guestsOn: 1 }) ? r : null; // nobody else's live is described to the world
  } catch { return null; }
};
export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const base: Metadata = { title: "Watch live", robots: { index: false } };
  const r = await readLive(params.id);
  if (!r) return base;
  const p = livePreview(r, true), image = r.poster || r.joined?.[r.hostUid]?.avatar || "/images/brand/og-default.jpg";
  return { ...base, title: p.title, description: p.description, openGraph: { title: p.title, description: p.description, images: [image], type: "video.other" }, twitter: { card: "summary_large_image", title: p.title, description: p.description, images: [image] } };
}
export default async function Page({ params }: { params: { id: string } }) {
  const sample = params.id === SAMPLE_ID;
  // An election live's own link leads to the election's one address, while it's on and after it has ended.
  if (!sample && /^[A-Za-z0-9_-]{1,80}$/.test(params.id) && (await (async () => crowdOn(getAdminDb(), params.id))().catch(() => false))) redirect(electionHref(params.id));
  const r = sample ? null : await readLive(params.id);
  if (sample) return <CrowdSample />;
  return <CrowdPage id={params.id} media={mediaBase()} title={r?.title ?? ""} poster={r?.poster ?? ""} />;
}
