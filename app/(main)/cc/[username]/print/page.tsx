import type { Metadata } from "next";
import PrintCardSheet from "@/components/cards/PrintCardSheet";

// Print your contact card (owner, 21 Dec 2026): a business card PDF for a print shop, or an A4 sheet of 10 for home printing
// (lib/card-pdf.ts). Signed-in owner only (and staff fulfilling an NFC card order): the PDF comes from /api/cards/print, which checks.
export const metadata: Metadata = { title: "Print your contact card", robots: { index: false } };

export default function PrintCardPage({ params }: { params: { username: string } }) {
  const username = decodeURIComponent(params.username || "").toLowerCase().replace(/^@/, "").slice(0, 41);
  return <PrintCardSheet username={username} />;
}
