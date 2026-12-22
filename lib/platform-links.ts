import { clockitProfileHref } from "./clockit-profile";
import { cubeChannelHref } from "./cube/rules";
import { dramaProfileHref } from "./drama-profile";
import { isCubeHost, mainSiteUrl } from "./host";

// A member's other #NotesApp profiles, shown on each of their profiles as a row of links (Adams, 22 Dec 2026: "I LIKE HOW YOU ADDED OTHER
// PLATFORM PROFILES in notes drama profile, can you do same to other profiles including original notesapp profile and chat profile").
// The pure parts: which links a profile shows, where each goes, and what it's called. The reads are in lib/platform-links-server.ts, the
// row itself is components/profile/PlatformLinks.tsx.
//
// The rules, the same on every surface:
// - #NotesApp profile (/u/<username>): always, except on the #NotesApp profile itself;
// - ClockIt-Na profile: once they've posted a ClockIt (a video or a photo ClockIt) this viewer may see;
// - NotesCube channel: once the channel has a video;
// - NotesDrama profile: once they've published a series;
// - never a link to the surface you're on;
// - nothing at all for a suspended member or a child profile; when their profile is kept from this viewer (a teen's for someone they don't
//   follow back, or a block either way), only the #NotesApp profile link.

export type PlatformKey = "notesapp" | "clockit" | "cube" | "drama";
// Where the row is shown: one of the surfaces, or a chat's contact info (which links to every surface).
export type PlatformFrom = PlatformKey | "messages";
export type PlatformLink = { key: PlatformKey; href: string };
export type PlatformHas = { clockit: boolean; cube: boolean; drama: boolean };

export const PLATFORM_ORDER: readonly PlatformKey[] = ["notesapp", "clockit", "cube", "drama"];
export const PLATFORM_LABEL: Record<PlatformKey, string> = {
  notesapp: "#NotesApp profile", clockit: "ClockIt-Na", cube: "NotesCube channel", drama: "NotesDrama",
};

export function platformHref(key: PlatformKey, username: string): string {
  const name = username.replace(/^@/, "");
  if (key === "clockit") return clockitProfileHref(name);
  if (key === "cube") return cubeChannelHref(name);
  if (key === "drama") return dramaProfileHref(name);
  return `/u/${encodeURIComponent(name)}`;
}

// The links one profile shows. `shown`: the member has a profile at all (not suspended, not a child profile); `visible`: this viewer may
// see what they post (lib/media-rules.ts mediaPageVisible); `has`: what they've posted where.
export function pickPlatforms(o: { username: string; from: PlatformFrom; shown: boolean; visible: boolean; has: PlatformHas }): PlatformLink[] {
  if (!o.shown || !o.username) return [];
  return PLATFORM_ORDER
    .filter((k) => k !== o.from && (k === "notesapp" || (o.visible && o.has[k])))
    .map((key) => ({ key, href: platformHref(key, o.username) }));
}

// Kept to known keys and site paths only (a response read in the browser).
export function cleanPlatforms(v: unknown): PlatformLink[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is PlatformLink => !!x && PLATFORM_ORDER.includes((x as PlatformLink).key) && typeof (x as PlatformLink).href === "string" && (x as PlatformLink).href.startsWith("/") && !(x as PlatformLink).href.startsWith("//"));
}

// A link to another surface from the page being viewed. NotesDrama (drama.<domain>) and NotesCube (cube.<domain>) on their own addresses
// own their short paths (/u/<username> is the NotesDrama profile there), so the link goes to the main site of the visitor's own family
// (lib/host.ts mainSiteUrl); everywhere else it stays a site path.
export const standsAlone = (hostname: string) => hostname.toLowerCase().startsWith("drama.") || isCubeHost(hostname);
export const offSiteHref = (hostname: string, path: string) => (hostname && standsAlone(hostname) ? mainSiteUrl(hostname, path) : path);
