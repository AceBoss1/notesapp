"use client";

import { useGoLive } from "@/components/lives/useGoLive";
import { useMainSiteUrl } from "@/lib/use-family-url";

// Go live from the NotesCube Studio (owner, 2 Dec 2026): opens the existing Notes Live Studio on #NotesApp (/lives/start) with NotesCube
// already ticked as a destination (?to=cube), so the live shows on NotesCube too and its replay comes back here (docs/CUBE_LIVE.md).
// Going live is for whoever may go live on #NotesApp (the team while the staff test pass is on); everyone else sees it's coming.
export default function CubeGoLive({ className = "" }: { className?: string }) {
  const allowed = useGoLive();
  const href = useMainSiteUrl("/lives/start?to=cube");
  if (allowed === null) return null;
  if (!allowed) return <span className={`cube-btn cube-btn-ghost cursor-default opacity-60 ${className}`} title="Going live opens to everyone soon" aria-disabled="true"><LiveDot /> Go live · soon</span>;
  return <a href={href} className={`cube-btn cube-btn-ghost ${className}`} data-cube-golive title="With your camera, or voice only with a cover picture"><LiveDot /> Go live</a>;
}
const LiveDot = () => <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-[#e5484d] shadow-[0_0_0_3px_rgba(229,72,77,0.25)]" />;
