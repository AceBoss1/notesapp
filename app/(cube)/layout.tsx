import type { Metadata, Viewport } from "next";
import { MemberProvider } from "@/lib/member-client";
import CubeShell from "@/components/cube/CubeShell";
import GiftOverlay from "@/components/GiftOverlay";
import { CUBE_NAME, CUBE_TAGLINE } from "@/lib/cube/types";

// Every NotesCube page (owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not youtube shorts yet)") installs as the
// NotesCube app, like Notes Arcade does (app/(arcade)/layout.tsx): its own manifest, the maroon NotesCube icon in the browser tab and on
// the home screen, a near-black theme colour, and "… · NotesCube" titles. The frame is components/cube/CubeShell.tsx; the signed-in
// member is read once for the whole frame (lib/member-client.tsx).
const DESCRIPTION = `${CUBE_NAME}: long-form video from #NotesApp. Watch, subscribe and upload. ${CUBE_TAGLINE}.`;

export const metadata: Metadata = {
  title: { default: CUBE_NAME, template: `%s · ${CUBE_NAME}` },
  description: DESCRIPTION,
  manifest: "/cube/manifest.webmanifest",
  applicationName: CUBE_NAME,
  appleWebApp: { capable: true, title: CUBE_NAME, statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/images/brand/notescube-favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/images/brand/notescube-favicon-48.png", sizes: "48x48", type: "image/png" }, { url: "/images/brand/notescube-icon-192.png", sizes: "192x192", type: "image/png" }, { url: "/images/brand/notescube-icon-512.png", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/images/brand/notescube-apple-touch-180.png", sizes: "180x180" }],
  },
  openGraph: { siteName: CUBE_NAME, type: "website", title: CUBE_NAME, description: DESCRIPTION, images: ["/images/brand/notescube-logo.webp"] },
  twitter: { card: "summary_large_image", title: CUBE_NAME, description: DESCRIPTION, images: ["/images/brand/notescube-logo.webp"] },
};

export const viewport: Viewport = { themeColor: "#0b0b0b", colorScheme: "dark" };

export default function CubeLayout({ children }: { children: React.ReactNode }) {
  return (
    <MemberProvider>
      <CubeShell>{children}</CubeShell>
      {/* Animated gifts play full screen over NotesCube too (sent here, or on a video or channel being watched). */}
      <GiftOverlay />
    </MemberProvider>
  );
}
