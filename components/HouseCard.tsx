"use client";
// One house card on Explore a day (owner's sample, 1 Jan 2027): the NotesJob card (components/jobs/JobFeedCard.tsx) and the Ad match card
// (components/AdMatchFeedCard.tsx) take turns by Lagos day; if today's has nothing for this member, the other one may show instead.
import { useState } from "react";
import JobFeedCard from "@/components/jobs/JobFeedCard";
import AdMatchFeedCard from "@/components/AdMatchFeedCard";
import { jobsFirst } from "@/lib/ad-match-card";

export default function HouseCard({ className = "" }: { className?: string }) {
  const [first] = useState(() => (jobsFirst() ? "jobs" : "ads"));
  const [fallback, setFallback] = useState(false);
  const show = fallback ? (first === "jobs" ? "ads" : "jobs") : first;
  const done = () => { if (!fallback) setFallback(true); };
  return show === "jobs"
    ? <JobFeedCard key="jobs" className={className} onEmpty={fallback ? undefined : done} />
    : <AdMatchFeedCard key="ads" className={className} onEmpty={fallback ? undefined : done} />;
}
