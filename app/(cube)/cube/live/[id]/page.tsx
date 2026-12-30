import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import EarlierParts from "@/components/cube/EarlierParts";
import { CubeLiveView } from "@/components/cube/CubeLive";
import TubePlace from "@/components/crowd/TubePlace";
import { crowdOn, electionPageInfo, mediaBase, savedParts } from "@/lib/crowd-server";
import { getAdminDb } from "@/lib/firebase-admin";

// A Notes Live on NotesCube at /cube/live/<id> (cube.<domain>/live/<id>; middleware.ts). Owner, 3 Dec 2026. The room is Notes Live's own;
// who may watch is decided by its lobby (/api/lives?live=<id>), so a live that wasn't sent to NotesCube still opens for those allowed.
// An election live is YouTube's player here too while the crowd is on it (components/crowd/TubePlace.tsx).
export const metadata: Metadata = { title: "Live", robots: { index: false, follow: false } };
// Read once a minute for everyone, not for each person who opens it.
const crowdInfo = unstable_cache(async (id: string) => {
  if (!(await crowdOn(getAdminDb(), id))) return null;
  const [{ links, promos, invite }, parts] = await Promise.all([electionPageInfo(getAdminDb()), savedParts(getAdminDb(), id)]);
  return { info: { links, promos, invite }, parts };
}, ["cube-crowd-live"], { revalidate: 60 });

export default async function CubeLivePage({ params }: { params: { id: string } }) {
  const id = String(params.id || "").slice(0, 80), live = <CubeLiveView id={id} />;
  const crowd = !/^[A-Za-z0-9_-]{1,80}$/.test(id) ? null : (await crowdInfo(id).catch(() => null));
  if (!crowd) return live;
  return <TubePlace id={id} place="cube" media={mediaBase()} info={crowd.info} below={<EarlierParts parts={crowd.parts} />}>{live}</TubePlace>;
}
