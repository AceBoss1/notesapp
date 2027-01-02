"use client";

import Link from "@/components/IntentLink";
import { cubeHref, playbackOf } from "@/lib/cube/format";
import { CubeIcon } from "./icons";
import { CubeEmpty, CubeError, CubeSignIn } from "./ui";
import CubePlayer from "./CubePlayer";
import CubeVideoDetails, { detailsFrom } from "./CubeVideoDetails";
import { StudioAiCard } from "./CubeAiSummary";
import { useStudio } from "./CubeStudio";
import { ScheduledLiveManage } from "./CubeScheduleLive";
import CubeReplace from "./CubeReplace";

// Editing one NotesCube video in the studio at /cube/studio/videos/<id> (owner, 2 Dec 2026): a preview, the same details form as the
// upload page, and its numbers. The video comes from the member's studio list (GET /api/cube/studio), which includes private and unlisted
// ones; the preview plays it from Stream by its id, like Media (lib/media-rules streamPlayer). While it is still processing the page keeps re-reading it so Publish unlocks on its own.
export default function CubeEditVideo({ id }: { id: string }) {
  const { user, data, setData, error, reload } = useStudio((d) => d.videos.some((v) => v.id === id && (v.status === "uploading" || v.status === "processing" || !!v.replace)), 5000);
  if (user === null) return <CubeSignIn icon="studio" title="NotesCube Studio">Sign in to edit your videos.</CubeSignIn>;
  if (error && !data) return <div className="px-4"><CubeError message={error} onRetry={reload} /></div>;
  if (!data) return <div className="mx-auto max-w-[1200px] space-y-4 px-3 py-6 sm:px-6" aria-busy="true" aria-label="Loading"><div className="cube-shimmer h-8 w-60 rounded" /><div className="cube-shimmer h-80 rounded-2xl" /></div>;
  const v = data.videos.find((x) => x.id === id);
  if (!v) return <CubeEmpty title="That video isn't in your studio" action={<Link href="/cube/studio" className="cube-btn cube-btn-maroon">Back to Studio</Link>}>It may have been deleted, or it belongs to another channel.</CubeEmpty>;

  // A scheduled live (lib/cube/upcoming-server.ts) has no file: its link, its time, Go live now, and its words and cover.
  if (v.kind === "live") {
    return (
      <div className="mx-auto max-w-[1200px] px-3 py-4 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Link href="/cube/studio" className="cube-iconbtn" aria-label="Back to Studio"><CubeIcon name="back" /></Link>
          <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold text-white">Scheduled live</h1>
        </div>
        {v.publishedAt ? <ScheduledLiveManage v={v} onSaved={(nv) => setData((d) => d && { ...d, videos: d.videos.map((x) => (x.id === nv.id ? nv : x)) })} />
          : <p className="cube-card p-4 text-[14px] text-[#d6d6d6]">{v.status === "failed" ? "This live was taken down by our content check. See your account page to ask for a review." : "Our content check is looking at this live's words and cover. It goes up once that's done."}</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href="/cube/studio" className="cube-iconbtn" aria-label="Back to Studio"><CubeIcon name="back" /></Link>
        <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold text-white">Video details</h1>
        {v.publishedAt && v.status === "ready" && <Link href={cubeHref.watch(v.id)} className="cube-btn cube-btn-ghost"><CubeIcon name="play" size={18} /> Watch</Link>}
      </div>
      <div className="mb-6 grid gap-4 md:grid-cols-[minmax(0,420px)_1fr] md:items-start">
        <CubePlayer video={{ ...v, channel: { uid: data.channel.uid, username: data.channel.username, name: data.channel.name, handle: data.channel.handle, avatar: data.channel.avatar, verified: data.channel.verified, subscribers: data.channel.subscribers }, ...playbackOf(v), ...(v.thumbnail ? { thumbnail: v.thumbnail } : {}) }} />
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([["Views", v.views], ["Likes", v.likes], ["Dislikes", v.dislikes], ["Comments", v.comments]] as const).map(([k, n]) => (
            <div key={k} className="cube-card p-3"><dt className="text-[12px] text-[#8f8f8f]">{k}</dt><dd className="text-[20px] font-bold tabular-nums text-white">{n.toLocaleString("en-NG")}</dd></div>
          ))}
          <div className="col-span-full text-[12px] text-[#7d7d7d]">Only you see the dislike count.</div>
        </dl>
      </div>
      <CubeReplace v={v} limits={data.limits} onChange={(nv) => setData((d) => d && { ...d, videos: d.videos.map((x) => (x.id === nv.id ? nv : x)) })} />
      <CubeVideoDetails key={v.id} videoId={v.id} video={v} initial={detailsFrom(v)} onSaved={(nv) => { if (nv) setData((d) => d && { ...d, videos: d.videos.map((x) => (x.id === nv.id ? nv : x)) }); }} />
      <StudioAiCard video={v} onSaved={(nv) => setData((d) => d && { ...d, videos: d.videos.map((x) => (x.id === nv.id ? nv : x)) })} />
    </div>
  );
}
