import type { Metadata } from "next";
import { getAdminDb } from "./firebase-admin";
import { resolveShareCard } from "./share-targets-server";
import type { ShareKind } from "./share-targets";
import { upcomingLabel } from "./cube/format";

// Link previews for one thing (Adams, 15 Dec 2026: "When a drama series is shared or a cube video, the share image and description
// should reflect the item shared not notesdrama or cube image and description… Same with ClockIt-Na"). WhatsApp, X, Facebook and
// the rest read the page's og: and twitter: tags, so a series, an episode, a NotesCube video and a ClockIt-Na video each give their own
// title, words and picture. Built from the same card as Share to Moments (lib/share-targets-server.ts), so a draft, a private or 18+
// video, or anything a guest can't see falls back to the plain product card. Gives up after a few seconds and never throws.

export type Preview = { title: string; description: string; image?: string; siteName: string; type?: "video.other" | "website" };

// A big picture on our own picture host goes through Next's resizer: WhatsApp skips a preview picture much over 600 KB, and a drama
// cover can be 1.5 MB.
const OWN_PICTURES = /^https:\/\/media\.notesapp\.name\.ng\//;
export const previewImage = (src?: string) => (src && OWN_PICTURES.test(src) ? `/_next/image?url=${encodeURIComponent(src)}&w=1200&q=75` : src);

const words = (v: unknown, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))]);

const SITE: Partial<Record<ShareKind, string>> = { drama: "NotesDrama", cube: "NotesCube", media: "ClockIt-Na" };

export async function sharePreview(kind: "drama" | "cube" | "media", id: string, ms = 4000): Promise<Preview | null> {
  try {
    return await within((async () => {
      const db = getAdminDb();
      const card = await resolveShareCard(db, { kind, id });
      if (!card) return null;
      let description = "";
      if (kind === "drama") {
        const d = (await db.doc(`dramaSeries/${id.split("~")[0]}`).get()).data();
        description = words(d?.logline) || `${card.title}, a short drama series on NotesDrama.`;
        if (id.includes("~")) description = words(`${card.title}. ${words(d?.logline)}`);
      } else if (kind === "cube") {
        const v = (await db.doc(`cubeVideos/${id}`).get()).data();
        description = words(v?.description) || `${card.title}${card.creatorName ? `, by ${card.creatorName}` : ""} on NotesCube.`;
        // A premiere or scheduled live (lib/cube/upcoming-server.ts): when it starts comes first.
        if (v?.startsAt && (v.kind === "live" ? !v.liveRoomId : Date.parse(String(v.startsAt)) > Date.now())) description = words(`${upcomingLabel({ kind: v.kind, startsAt: String(v.startsAt) }, "Africa/Lagos")}. ${description}`);
      } else {
        description = `${card.creatorUsername ? `@${card.creatorUsername}` : "A video"} on 👌 ClockIt-Na`;
      }
      return { title: card.title, description, image: previewImage(card.image), siteName: SITE[kind] ?? "NotesApp", type: kind === "drama" ? "website" : "video.other" } satisfies Preview;
    })(), ms);
  } catch {
    return null;
  }
}

// The page's metadata from a preview: title, description, og: and twitter: tags.
export function previewMetadata(p: Preview, canonical: string): Metadata {
  const images = p.image ? [p.image] : undefined;
  return {
    title: { absolute: `${p.title} · ${p.siteName}` },
    description: p.description,
    alternates: { canonical },
    openGraph: { type: p.type ?? "website", siteName: p.siteName, title: p.title, description: p.description, url: canonical, ...(images ? { images } : {}) },
    twitter: { card: images ? "summary_large_image" : "summary", title: p.title, description: p.description, ...(images ? { images } : {}) },
  };
}
