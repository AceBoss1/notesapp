"use client";

import { useEffect, useState } from "react";
import { DEFAULT_ELECTION_DATES } from "@/lib/election-coverage";
import type { ElectionPageInfo } from "@/lib/election-page";
import { SAMPLE_ID, sampleNow } from "@/lib/crowd-sample";
import CrowdPage from "./CrowdPage";
import ElectionPage from "./ElectionPage";

// /watch/sample: the crowd page with made-up words; ?full=1 when it's full; ?page=before, break, between or after: the election's own page
// (/NigeriaDecides2027) at those times. For trying it, the smoke test's pictures and the help.
const AT: Record<string, string> = { before: "2027-01-05T09:00:00.000Z", break: "2027-01-17T02:00:00.000Z", between: "2027-01-25T09:00:00.000Z", after: "2027-03-01T09:00:00.000Z" };
export default function CrowdSample() {
  const [page, setPage] = useState<string | null>(null);
  useEffect(() => setPage(new URLSearchParams(window.location.search).get("page")), []);
  const s = sampleNow();
  if (!page || !AT[page]) return <CrowdPage id={SAMPLE_ID} media="" title={s.title} poster="" sample={s} />;
  const info: ElectionPageInfo = { dates: DEFAULT_ELECTION_DATES, links: { youtube: s.links.youtube, facebook: s.links.facebook }, invite: true, promos: s.promos, again: "/lives" };
  return <ElectionPage key={page} info={info} media="" at={Date.parse(AT[page])} sample={{ v: 1, at: AT[page], lives: [], last: AT[page] }} />;
}
