import type { Metadata } from "next";
import CubeEditVideo from "@/components/cube/CubeEditVideo";

// Editing one of the member's NotesCube videos (owner, 2 Dec 2026). Private to them; never indexed.
export const metadata: Metadata = { title: "Edit video", robots: { index: false, follow: false } };

export default function CubeEditVideoPage({ params }: { params: { id: string } }) {
  return <CubeEditVideo key={params.id} id={String(params.id)} />;
}
