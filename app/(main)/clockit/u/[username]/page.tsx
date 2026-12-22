import type { Metadata } from "next";
import { getUserByUsername } from "@/lib/users";
import { CLOCKIT_NAME } from "@/lib/clockit";
import { isProfileTab, isProfileView } from "@/lib/clockit-profile";
import ClockitProfile from "@/components/clockit/ClockitProfile";

// 👌 A creator's ClockIt-Na profile (/clockit/u/<username>; lib/clockit-profile.ts, mockups in docs/mockups/clockit-profile). Opened from
// the picture or name on any ClockIt and from Profile on ClockIt-Na's bar; #NotesApp profile › goes on to /u/<username>.
// ?view=fans|gifts|followers|following|friends opens a list, ?tab= a tab. Everything a viewer may see is decided by /api/clockit/profile
// once they're known, so the page itself holds nothing private.
const ICONS: Metadata["icons"] = { icon: "/images/brand/clockit-favicon-48.png", apple: "/images/brand/clockit-apple-touch-180.png" };

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const p = await getUserByUsername(decodeURIComponent(params.username)).catch(() => null);
  if (!p) return { title: `Profile not found · ${CLOCKIT_NAME}`, icons: ICONS };
  const description = p.bio || `${p.displayName}'s short videos on ${CLOCKIT_NAME}, #NotesApp's full-screen feed.`;
  return {
    title: `${p.displayName} (@${p.username}) on ${CLOCKIT_NAME}`,
    description,
    icons: ICONS,
    openGraph: { title: `${p.displayName} on ${CLOCKIT_NAME}`, description, type: "profile", images: p.avatar ? [p.avatar] : [] },
    twitter: { card: "summary", title: `${p.displayName} on ${CLOCKIT_NAME}`, description, images: p.avatar ? [p.avatar] : [] },
  };
}

export default function ClockitProfilePage({ params, searchParams }: { params: { username: string }; searchParams: Record<string, string | string[] | undefined> }) {
  const one = (k: string) => { const v = searchParams[k]; return typeof v === "string" ? v : undefined; };
  const view = one("view");
  const tab = one("tab");
  return <ClockitProfile username={decodeURIComponent(params.username).replace(/^@/, "").toLowerCase()} view={isProfileView(view) ? view : null} tab={isProfileTab(tab) ? tab : "videos"} />;
}
