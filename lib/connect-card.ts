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

// Apps that read a link to draw its preview. Many of them don't follow the referral link's redirect (WhatsApp and others read the
// /r/<username> answer itself), so /r/ hands them a page carrying the card instead of a redirect (app/r/[username]/route.ts).
export const isLinkPreviewBot = (ua: string | null | undefined) =>
  /whatsapp|facebookexternalhit|facebookcatalog|meta-externalagent|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|skypeuripreview|pinterest|redditbot|embedly|googlebot|bingbot|applebot|snapchat|viber|line\/|iframely|outbrain|vkshare|tumblr|bitlybot|google-pagerenderer|yandex|duckduckbot|petalbot|mastodon|bluesky/i.test(String(ua ?? ""));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// The small page /r/ answers a preview app with: the same tags /signup?by= carries, and a link on to it for anything that opens it.
export function connectPreviewHtml(p: ConnectPerson, origin: string, to: string): string {
  const title = connectTitle(p.name), image = `${origin}${connectImagePath(p.username)}`, url = `${origin}${to}`;
  const m = (k: string, v: string, attr = "property") => `<meta ${attr}="${k}" content="${esc(v)}">`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>${m("description", CONNECT_DESCRIPTION, "name")}`
    + m("og:type", "website") + m("og:site_name", "#NotesApp") + m("og:title", title) + m("og:description", CONNECT_DESCRIPTION) + m("og:url", url)
    + m("og:image", image) + m("og:image:width", "1200") + m("og:image:height", "630") + m("og:image:alt", `${CONNECT_HEADLINE}: ${p.name}`)
    + m("twitter:card", "summary_large_image", "name") + m("twitter:title", title, "name") + m("twitter:description", CONNECT_DESCRIPTION, "name") + m("twitter:image", image, "name")
    + `<meta http-equiv="refresh" content="0;url=${esc(url)}"></head><body><a href="${esc(url)}">${esc(title)}</a></body></html>`;
}

// The two letters in the circle when there's no photo.
export const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "N";
