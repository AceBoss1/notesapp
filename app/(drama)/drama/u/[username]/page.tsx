import type { Metadata } from "next";
import { getAdminDb } from "@/lib/firebase-admin";
import { previewImage } from "@/lib/share-preview-server";
import { dramaProfilePreview } from "@/lib/drama-profile-server";
import { DRAMA_PROFILE_PATH, isDramaProfileTab, isDramaProfileView } from "@/lib/drama-profile";
import DramaProfile from "@/components/drama/DramaProfile";

// A creator's NotesDrama profile (/drama/u/<username>; drama.<domain>/u/<username> and /@<username>, middleware.ts). lib/drama-profile.ts
// has the rules. Opened from the writer's name and picture on any series. ?view=fans|gifts|followers|following|friends opens a list, ?tab=
// a tab. Everything a viewer may see is decided by /api/drama/profile once they're known, so the page itself holds nothing private; the
// link preview (title, description, picture) is the creator's own public card.
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);
const nameOf = (raw: string) => decodeURIComponent(String(raw || "")).replace(/^@/, "").toLowerCase().slice(0, 40);

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const username = nameOf(params.username);
  const p = await within((async () => dramaProfilePreview(getAdminDb(), username))(), 4000).catch(() => null);
  if (!p) return { title: "Profile not found", robots: { index: false } };
  const canonical = `${DRAMA_PROFILE_PATH}/${encodeURIComponent(p.username)}`;
  const image = previewImage(p.image);
  const images = image ? [image] : undefined;
  return {
    title: { absolute: p.title },
    description: p.description,
    alternates: { canonical },
    openGraph: { type: "profile", siteName: "NotesDrama", title: p.title, description: p.description, url: canonical, ...(images ? { images } : {}) },
    twitter: { card: "summary", title: p.title, description: p.description, ...(images ? { images } : {}) },
  };
}

export default function DramaProfilePage({ params, searchParams }: { params: { username: string }; searchParams: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => { const v = searchParams[k]; return typeof v === "string" ? v : undefined; };
  const view = one("view");
  const tab = one("tab");
  return <DramaProfile username={nameOf(params.username)} view={isDramaProfileView(view) ? view : null} tab={isDramaProfileTab(tab) ? tab : "series"} />;
}
