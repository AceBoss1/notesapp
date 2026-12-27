"use client";
// /studio/recordings/{roomId}: every camera's file for one show, after it has ended (components/studio/CameraFilesPanel.tsx).
import Link from "@/components/IntentLink";
import { useAuthUser } from "@/components/jobs/useAuthUser";
import { CameraFiles } from "./CameraFilesPanel";

export default function CameraFilesPage({ roomId }: { roomId: string }) {
  const user = useAuthUser();
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <p className="font-ui text-xs font-semibold uppercase tracking-eyebrow text-crimson">Media Studio Pro</p>
      <h1 className="mt-1 font-display text-3xl text-ink">Camera files</h1>
      <p className="mt-1 text-sm text-slate">Every camera&apos;s own recording of this show, without graphics. Kept 30 days, then deleted for good.</p>
      <div className="mt-5 overflow-hidden rounded-2xl bg-[#14101A]">
        {user === undefined ? <p className="p-4 font-ui text-xs text-white/60">Loading…</p>
          : user ? <CameraFiles roomId={roomId} canSet={false} />
          : <p className="p-4 font-ui text-sm text-white">Sign in as the host or a producer of this show to see its camera files. <Link href={`/login?next=/studio/recordings/${encodeURIComponent(roomId)}`} className="font-bold underline">Sign in</Link></p>}
      </div>
      <p className="mt-4 text-sm"><Link href={`/live/${encodeURIComponent(roomId)}`} className="font-semibold text-crimson underline">Back to the show</Link> · <Link href="/help/studio-camera-recordings" className="font-semibold text-crimson underline">How camera files work</Link></p>
    </div>
  );
}
