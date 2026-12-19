import type { Metadata, Viewport } from "next";
import DramaHeader from "@/components/drama/DramaHeader";
import DramaNav from "@/components/drama/DramaNav";

// NotesDrama stands alone like Notes Arcade and Notes Life (owner, 2 Dec 2026): its own address (drama.<domain>, middleware.ts), its
// own header and no #NotesApp site chrome, and it installs as its own app with the NotesDrama icon (public/drama/).
export const metadata: Metadata = {
  title: { default: "NotesDrama", template: "%s · NotesDrama" },
  description: "Short drama series made for your phone: swipe through African stories, episode by episode. Drop an idea and Nana develops the plot, the characters and the scenes with you, and draws every scene.",
  manifest: "/drama/manifest.webmanifest",
  applicationName: "NotesDrama",
  appleWebApp: { capable: true, title: "NotesDrama", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/drama/icon-32.png", sizes: "32x32", type: "image/png" }, { url: "/drama/icon-64.png", sizes: "64x64", type: "image/png" }, { url: "/drama/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/drama/apple-touch-180.png", sizes: "180x180" }],
  },
  openGraph: { siteName: "NotesDrama", images: [{ url: "/drama/lockup.webp", width: 880, height: 790 }] },
};
export const viewport: Viewport = { themeColor: "#0b0505" };

export default function DramaLayout({ children }: { children: React.ReactNode }) {
  return (
    // NotesDrama is always dark, by Day and Night alike: data-theme-off keeps the app's Night colours (white panels turned maroon, black words
    // turned ivory) out of it, as on NotesCube. Without it the gold buttons read ivory on gold at Night.
    <div className="min-h-[100dvh] overflow-x-clip bg-[#0b0505] text-white" data-theme-off>
      <DramaHeader />
      {children}
      <DramaNav />
    </div>
  );
}
