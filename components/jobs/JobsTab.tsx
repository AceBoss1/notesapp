"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import JobCard from "./JobCard";
import JobsSubTabs from "./JobsSubTabs";
import NoticeCardView from "./NoticeCardView";
import { SharedRowCard } from "./SharedJobsList";
import { jobsApi, useAuthUser, useReviewsHiring } from "./useAuthUser";
import { OWN_ROLES, topRoles } from "@/lib/careers";
import { inGroups, type VolunteerGroup } from "@/lib/volunteer-roles";
import { JOBS_BRAND, matchesWords, type Job } from "@/lib/jobs";
import NearYouBar, { NearNote, nearSections, useMyPlace } from "@/components/NearYouBar";
import type { NoticeCard, SharedRow } from "@/lib/shared-jobs";

type CareerCard = { id: string; href: string; title: string; dept: string; summary: string; location: string; hours: string; arrangement: string; volunteer?: boolean; partOf?: string; group?: VolunteerGroup; seedKey?: string };
type Data = { jobs: Job[]; forYou: (Job & { reasons: string[] })[]; careers?: CareerCard[]; notices?: NoticeCard[] };
const ROLES_SHOWN = 2;
const SHARED_SHOWN = 12; // of the shared notices' jobs, in a search here; the rest are on the notice's own page

// Explore → Jobs (Notes Jobs): our own open roles at #NotesApp first (featured, those that show on NotesJob; whoever reviews our hiring gets Manage our roles), "Jobs for you" for a signed-in member (Business and Enterprise jobs that fit their interests, industry,
// job title and city), then the public job notices we share (one card each: lib/shared-jobs.ts), then every open job, newest first.
// The search box above Explore filters all of them, the jobs inside a notice too.
export default function JobsTab({ query }: { query: string }) {
  const user = useAuthUser();
  const reviewer = useReviewsHiring(user);
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    if (user === undefined) return;
    jobsApi<Data>(user, "/api/jobs").then(setData).catch(() => setData({ jobs: [], forYou: [], careers: [] }));
  }, [user]);
  const q = query.trim().toLowerCase();
  const notices = data?.notices ?? [];
  const [rows, setRows] = useState<SharedRow[] | null>(null); // the jobs inside the notices, fetched once someone searches
  const [allRoles, setAllRoles] = useState(false); // our own roles: the first few while a notice waits under them, so it isn't a long scroll away
  const wantRows = q.length > 1 && notices.length > 0 && rows === null;
  useEffect(() => {
    if (!wantRows) return;
    jobsApi<{ rows: SharedRow[] }>(null, "/api/jobs/shared").then((d) => setRows(d.rows)).catch(() => setRows([]));
  }, [wantRows]);
  const found = useMemo(() => (q.length > 1 && rows ? rows.filter((r) => matchesWords(q, [r.title, r.dept, r.faculty, r.cadre, r.campus, r.grade, ...notices.map((n) => n.employer)])) : []), [rows, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const hit = (j: Job) => !q || [j.title, j.orgName, j.city, j.summary, j.industry].some((x) => (x || "").toLowerCase().includes(q));
  const forYou = useMemo(() => (data?.forYou ?? []).filter(hit), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => (data?.jobs ?? []).filter(hit), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  // Near you (lib/member-place.ts): jobs by where the job is, nearest first, starting with the member's country. Remote jobs suit anyone,
  // so they stay with the place chosen; nothing is ever hidden, the rest follows further out.
  const near = useMyPlace();
  const [nearRing, setNearRing] = useState(0);
  const here = near.rings[near.rings.length - 1];
  const sections = useMemo(() => nearSections(all, (j) => (j.mode === "remote" ? here : j.state || j.city ? { country: j.country || "NG", state: j.state, city: j.city } : undefined), near.rings, nearRing), [all, near.rings, nearRing, here]);
  const careers = useMemo(() => (data?.careers ?? []).filter((r) => !q || [r.title, r.dept, r.summary, r.location, r.arrangement, "notesapp"].some((x) => (x || "").toLowerCase().includes(q))), [data, q]);
  const top = q ? careers : topRoles(careers); // the roles inside a call for volunteers are in its card, and by themselves in a search
  const roles = allRoles || q || !notices.length ? top : top.slice(0, ROLES_SHOWN);
  if (!data) return <p className="py-16 text-center text-sm text-slate">Loading…</p>;
  return (
    <div>
      <div className="mb-4"><JobsSubTabs active="all" /></div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate">{JOBS_BRAND}: jobs from verified organisations, and public notices we share.</p>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/profile/applications" className="rounded-full border border-rule px-4 py-1.5 font-ui font-semibold hover:border-crimson">I need a job</Link>
          <Link href="/profile/jobs" className="rounded-full bg-crimson px-4 py-1.5 font-ui font-semibold text-paper">Post a job</Link>
        </div>
      </div>
      {careers.length > 0 && (
        <section className="mt-6 rounded-[22px] border border-crimson/30 bg-crimson/[0.04] p-4 sm:p-5" aria-label="Work at #NotesApp">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl text-ink">Work at #NotesApp</h2>
            <span className="flex flex-wrap gap-x-4 font-ui text-sm font-semibold text-crimson">
              {reviewer && <Link href={`/profile/jobs?org=${OWN_ROLES}`} className="underline">Manage our roles</Link>}
              <Link href="/careers">Our careers page →</Link>
            </span>
          </div>
          <p className="mt-1 text-sm text-slate">{careers.some((r) => r.volunteer) ? "We're hiring, and we need volunteers. Apply with your NotesApp account." : "We're hiring. Remote across Nigeria; apply with your NotesApp account."}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {roles.map((r) => (
              <Link key={r.id} href={r.href} className={`card block p-5 hover:border-crimson ${r.volunteer ? "!border-crimson" : ""}`}>
                <p className="font-ui text-xs font-semibold uppercase tracking-wide text-crimson">#NotesApp{r.dept ? ` · ${r.dept}` : ""} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] text-paper ${r.volunteer ? "bg-moss" : "bg-crimson"}`}>{r.volunteer ? "Volunteer" : "Featured"}</span></p>
                <p className="mt-1 font-display text-xl text-ink">{r.title}</p>
                <p className="mt-1 text-sm text-slate">{[r.location, r.hours, r.arrangement].filter(Boolean).join(" · ")}</p>
                {r.summary && <p className={`mt-2 text-sm text-ink ${r.volunteer ? "" : "line-clamp-2"}`}>{r.summary}</p>}
                {!q && <CallRoles roles={careers.filter((x) => x.partOf === r.id)} />}
              </Link>
            ))}
          </div>
          {roles.length < top.length && <button type="button" onClick={() => setAllRoles(true)} className="mt-3 font-ui text-sm font-semibold text-crimson underline">See all {top.length} roles at #NotesApp</button>}
        </section>
      )}
      {forYou.length > 0 && (
        <section className="mt-6">
          <h2 className="font-display text-2xl text-ink">Jobs for you</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{forYou.map((j) => <JobCard key={j.id} job={j} reasons={j.reasons} />)}</div>
        </section>
      )}
      {notices.length > 0 && (!q || found.length > 0) && (
        <section className="mt-6">
          <h2 className="font-display text-2xl text-ink">Big recruitments</h2>
          {!q ? <div className="mt-3 grid gap-3 lg:grid-cols-2">{notices.map((n) => <NoticeCardView key={n.slug} notice={n} />)}</div> : (
            <>
              <p className="mt-1 text-sm text-slate">{found.length} job{found.length === 1 ? "" : "s"} at {notices.map((n) => n.short).join(" and ")} match{found.length === 1 ? "es" : ""}. You apply on the employer&apos;s own portal.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">{found.slice(0, SHARED_SHOWN).map((r) => <SharedRowCard key={r.id} row={r} />)}</div>
              {found.length > SHARED_SHOWN && <p className="mt-3 text-sm">{notices.map((n) => <Link key={n.slug} href={`/jobs/at/${n.slug}?q=${encodeURIComponent(q)}`} className="font-semibold text-crimson underline">See all {found.length} at {n.short}</Link>)}</p>}
            </>
          )}
        </section>
      )}
      {!(all.length === 0 && found.length > 0) && <section className="mt-6">
        <h2 className="font-display text-2xl text-ink">{near.rings.length ? "Jobs near you" : "All jobs"}</h2>
        {near.signedIn && near.allowed && <NearYouBar near={near} chosen={nearRing} onChoose={setNearRing} what="jobs" className="mt-2" />}
        {all.length === 0 ? <p className="mt-3 text-sm text-slate">{q ? "No jobs match that search." : "No jobs yet. Verified organisations can post one for free."}</p>
          : sections.map((sec, i) => (
            <div key={i}>
              {sec.note && <NearNote text={sec.note} className="mt-4 rounded-lg" />}
              {i === 0 && !sec.items.length && near.rings.length > 0 && <p className="mt-3 text-sm text-slate">No jobs in {near.rings[nearRing]?.label} yet.</p>}
              {sec.items.length > 0 && <div className="mt-3 grid gap-3 sm:grid-cols-2">{sec.items.map((j) => <JobCard key={j.id} job={j} />)}</div>}
            </div>
          ))}
      </section>}
    </div>
  );
}

// What a call for volunteers needs, a line for each group: the card opens the call, where each role has its own page.
function CallRoles({ roles }: { roles: CareerCard[] }) {
  if (!roles.length) return null;
  return (
    <>
      <ul className="mt-3 space-y-1.5 text-sm text-ink">{inGroups(roles).map((g) => <li key={g.id}><span className="font-ui font-semibold">{g.label}:</span> {g.roles.map((r) => r.title).join(", ")}</li>)}</ul>
      <p className="mt-3 font-ui text-sm font-semibold text-crimson">See all {roles.length} volunteer roles</p>
    </>
  );
}
