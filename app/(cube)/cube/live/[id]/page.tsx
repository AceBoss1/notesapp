import type { Metadata } from "next";
import { CubeLiveView } from "@/components/cube/CubeLive";

// A Notes Live on NotesCube at /cube/live/<id> (cube.<domain>/live/<id>; middleware.ts). Owner, 3 Dec 2026. The room is Notes Live's own;
// who may watch is decided by its lobby (/api/lives?live=<id>), so a live that wasn't sent to NotesCube still opens for those allowed.
export const metadata: Metadata = { title: "Live", robots: { index: false, follow: false } };

export default function CubeLivePage({ params }: { params: { id: string } }) {
  return <CubeLiveView id={String(params.id || "").slice(0, 80)} />;
}
