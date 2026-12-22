import { THEME_SCRIPT } from "@/lib/theme";
import { SEASON_SCRIPT } from "@/lib/seasonal-looks";
import ThemeWatcher from "@/components/theme/ThemeWatcher";
import ErrorReporter from "@/components/ErrorReporter";
import WebVitals from "@/components/WebVitals";
import GrowthBeat from "@/components/GrowthBeat";
import type { Metadata, Viewport } from "next";
import { SITE, WHAT_IS_NOTESAPP } from "@/lib/site";
import "./globals.css";
import { unstable_cache } from "next/cache";
import PricingHydrator from "@/components/PricingHydrator";
import { getAdminDb } from "@/lib/firebase-admin";
import { applyPricing, cleanPricing, type PricingConfig } from "@/lib/pricing";

// The prices an admin set on /admin/pricing, read at most once a minute (and refreshed when they save). Without any (or if the read fails)
// the built-in defaults apply, so a Firestore hiccup can never take a page down.
const savedPricing = unstable_cache(
  async (): Promise<PricingConfig | null> => {
    try {
      const saved = (await getAdminDb().doc("platformSettings/pricing").get()).data()?.config;
      return saved ? cleanPricing(saved) : null;
    } catch {
      return null;
    }
  },
  ["platform-pricing"],
  { revalidate: 3600, tags: ["pricing"] } /* Admin → Pricing clears it on save, so an hour is safe (14 Dec 2026) */,
);

const DEFAULT_TITLE = "#NotesApp — Publish. Book. Get Paid. One Workspace.";
const DEFAULT_DESCRIPTION = WHAT_IS_NOTESAPP;

export const viewport: Viewport = { themeColor: "#7A0328" };

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: DEFAULT_TITLE,
    template: "%s — #NotesApp",
  },
  description: DEFAULT_DESCRIPTION,
  icons: { icon: "/images/brand/notesapp-icon.webp", apple: "/images/brand/apple-touch-icon.png" },
  manifest: "/manifest.webmanifest", // app/manifest.webmanifest/route.ts; Notes Arcade links its own
  appleWebApp: { capable: true, title: "NotesApp", statusBarStyle: "default" },
  // The standard name for apple-mobile-web-app-capable (Chrome warns that the Apple-only tag alone is deprecated).
  other: { "mobile-web-app-capable": "yes" },
  openGraph: {
    siteName: "#NotesApp",
    type: "website",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/images/brand/og-default.jpg"],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: ["/images/brand/og-default.jpg"],
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pricing = await savedPricing();
  if (pricing) applyPricing(pricing); // this server render's own copy (the client copy is set by PricingHydrator)
  return (
    // The <head> script sets Day or Night (lib/theme.ts) before the first paint, so React finds attributes it didn't write.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SEASON_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,500&family=Manrope:wght@500;600;700;800&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Mrs+Saint+Delafield&display=swap"
          rel="stylesheet"
        />
        {/* The emoji packs' fonts (lib/emoji-packs.ts). "block": a pack emoji waits for its font rather than showing in another colour first. */}
        <link href="https://fonts.googleapis.com/css2?family=Noto+Emoji:wght@500&family=Noto+Color+Emoji&display=block" rel="stylesheet" />
      </head>
      <body>
        <ThemeWatcher />
        <ErrorReporter />
        <WebVitals />
        <GrowthBeat />
        <PricingHydrator config={pricing}>{children}</PricingHydrator>
      </body>
    </html>
  );
}
