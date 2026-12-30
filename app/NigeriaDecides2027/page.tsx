import type { Metadata } from "next";
import ElectionPage from "@/components/crowd/ElectionPage";
import { electionPageInfo, mediaBase } from "@/lib/crowd-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { DEFAULT_ELECTION_DATES, ELECTION_TAG } from "@/lib/election-coverage";
import { ELECTION_TITLE, type ElectionPageInfo } from "@/lib/election-page";

// The one address for both 2027 elections (lib/election-page.ts). One copy a minute for everyone; what's on, the page reads for itself.
export const revalidate = 60;
const description = "Watch both of Nigeria's 2027 elections live on #NotesApp, for every day of the count. No account needed.";
export const metadata: Metadata = {
  title: `${ELECTION_TITLE}: watch live`, description,
  openGraph: { title: `${ELECTION_TITLE}: watch live on NotesApp`, description: `${description} ${ELECTION_TAG}`, images: ["/images/brand/og-default.jpg"], type: "website" },
  twitter: { card: "summary_large_image", title: `${ELECTION_TITLE}: watch live on NotesApp`, description, images: ["/images/brand/og-default.jpg"] },
};
const plain: ElectionPageInfo = { dates: DEFAULT_ELECTION_DATES, links: {}, invite: true, promos: [], again: "" };
export default async function Page() {
  const info = await (async () => electionPageInfo(getAdminDb()))().catch(() => plain); // never an error page at this address
  return <ElectionPage info={info} media={mediaBase()} at={Date.now()} />;
}
