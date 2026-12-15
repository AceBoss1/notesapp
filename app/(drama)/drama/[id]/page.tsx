import type { Metadata } from "next";
import DramaPlayer from "@/components/drama/DramaPlayer";
import { previewMetadata, sharePreview } from "@/lib/share-preview-server";

// A series at /drama/<id> (drama.<domain>/<id>; middleware.ts), or one of its episodes at ?ep=<n> (from 1). The link preview is the
// series' or episode's own: its title, its logline and its cover (Adams, 15 Dec 2026), or the plain NotesDrama card for a draft.
const epOf = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null; };

export async function generateMetadata({ params, searchParams }: { params: { id: string }; searchParams: { ep?: string } }): Promise<Metadata> {
  const id = String(params.id || "").slice(0, 64);
  const ep = epOf(searchParams.ep);
  const p = await sharePreview("drama", ep ? `${id}~${ep}` : id);
  return p ? previewMetadata(p, `/drama/${id}${ep ? `?ep=${ep}` : ""}`) : { title: { absolute: "NotesDrama" } };
}

export default function WatchDrama({ params, searchParams }: { params: { id: string }; searchParams: { ep?: string } }) {
  const ep = epOf(searchParams.ep);
  return <DramaPlayer id={params.id} startEp={ep === null ? null : ep - 1} />;
}
