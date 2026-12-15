import type { Metadata } from "next";
import CubeEditVideo from "@/components/cube/CubeEditVideo";

// Editing one of the member's NotesCube videos (owner, 2 Dec 2026). Private to them; never indexed. Everything loads in the browser with
// their token, so the page is the same for everyone and is served from cache (Adams, 15 Dec 2026).
export const revalidate = false;
export function generateStaticParams() {
  return [];
}
export const metadata: Metadata = { title: "Edit video", robots: { index: false, follow: false } };

export default function CubeEditVideoPage({ params }: { params: { id: string } }) {
  return <CubeEditVideo key={params.id} id={String(params.id)} />;
}
