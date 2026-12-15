import type { Metadata } from "next";
import { Suspense } from "react";
import CubeHome from "@/components/cube/CubeHome";
import { CubeHomeFromAddress } from "@/components/cube/FromAddress";

// NotesCube Home at /cube (and cube.<domain>/; middleware.ts). Owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not
// youtube shorts yet)". The tab and category come from the address, read in the browser (components/cube/FromAddress.tsx) so the page
// is built once and served from Vercel's cache (Adams, 15 Dec 2026); anything unknown falls back to Home / All.
export const metadata: Metadata = { title: { absolute: "NotesCube" }, alternates: { canonical: "/cube" } };

export default function CubeHomePage() {
  return (
    <Suspense fallback={<CubeHome tab="home" category="" />}>
      <CubeHomeFromAddress />
    </Suspense>
  );
}
