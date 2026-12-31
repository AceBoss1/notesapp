import type { Metadata } from "next";

// "Let's connect on #NotesApp" (Adams, 31 Dec 2026: "'lets connect on notesapp' should be what people should see when they share
// referral links .. the meta image and description should reflect that too"; "the link should work for both the share install too").
// A member's referral link (/r/<username>, which goes on to /signup?by=<username>) and their install link
// (app.<domain>/install?by=<username>) both show this card in WhatsApp, Facebook, X and the rest: the title, the words and a picture
// with their name and photo (app/api/og/connect/[username]). A product link (/r/<username>?to=/shop/…) keeps the product's own preview.
export const CONNECT_HEADLINE = "Let’s connect on #NotesApp";
export const CONNECT_DESCRIPTION = "Let’s connect on #NotesApp. Follow my work, message me or book a call. Joining is free.";
export const CONNECT_INSTALL_DESCRIPTION = "Let’s connect on #NotesApp. Install the app free from your browser, then follow my work, message me or book a call.";
// What the Share buttons send with the link.
export const CONNECT_SHARE_TEXT = "Let’s connect on #NotesApp 👋";
export const connectTitle = (name: string) => `Connect with ${name} on #NotesApp`;

export type ConnectPerson = { username: string; name: string; avatar?: string };

// The username in ?by=, or "" when it isn't one.
export const connectUsername = (raw: unknown) => {
  const u = String(Array.isArray(raw) ? raw[0] : raw ?? "").trim().toLowerCase();
  return /^[a-z0-9_-]{2,30}$/.test(u) ? u : "";
};

export const connectImagePath = (username: string) => `/api/og/connect/${encodeURIComponent(username)}`;

// The page's metadata when it was reached through someone's link; null for a plain visit (the page keeps its own).
export function connectMetadata(p: ConnectPerson | null, kind: "join" | "install"): Metadata | null {
  if (!p) return null;
  const title = connectTitle(p.name);
  const description = kind === "install" ? CONNECT_INSTALL_DESCRIPTION : CONNECT_DESCRIPTION;
  const images = [{ url: connectImagePath(p.username), width: 1200, height: 630, alt: `${CONNECT_HEADLINE}: ${p.name}` }];
  return {
    title: { absolute: title },
    description,
    openGraph: { title, description, type: "website", images },
    twitter: { card: "summary_large_image", title, description, images: images.map((i) => i.url) },
  };
}

// The two letters in the circle when there's no photo.
export const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "N";
