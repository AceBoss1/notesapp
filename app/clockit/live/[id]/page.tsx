import type { Metadata } from "next";
import TubePlace, { ToElectionPage } from "@/components/crowd/TubePlace";
import { electionPageInfo, mediaBase } from "@/lib/crowd-server";
import { getAdminDb } from "@/lib/firebase-admin";

// An election live opened from ClockIt-Na while the crowd watches YouTube's player (components/crowd/TubePlace.tsx). One copy of the page is
// made a minute and shared; what changes is read by the page itself. Outside the site's own frame, as /watch is: nothing there may come in
// front of YouTube's player.
export const metadata: Metadata = { title: "Live on ClockIt-Na", robots: { index: false, follow: false } };
export const revalidate = 60;
export const dynamicParams = true;
export const generateStaticParams = () => [];

export default async function ClockitLivePage({ params }: { params: { id: string } }) {
  const id = String(params.id || "").slice(0, 80);
  const { links, promos, invite } = await electionPageInfo(getAdminDb()).catch(() => ({ links: {}, promos: [], invite: false }));
  return (
    <div className="min-h-[100dvh] bg-black text-white">
      <p className="mx-auto max-w-5xl px-3 pt-4 font-ui font-bold sm:px-5"><a href="/clockit">ClockIt-Na</a></p>
      <TubePlace id={id} place="clockit" media={mediaBase()} info={{ links, promos, invite }}><ToElectionPage id={id} /></TubePlace>
    </div>
  );
}
