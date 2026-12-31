"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import { jobsApi, useAuthUser } from "@/components/jobs/useAuthUser";
import { JOBS_BRAND, JOB_APP_STATUS_LABEL, WORK_MODES, reachLabel, workText, type JobApplication, type SeekReach, type WorkMode } from "@/lib/jobs";
import type { SeekerSettings } from "@/lib/jobs-server";
import { countryName, stateLabel } from "@/lib/member-place";
import type { JobOffer } from "@/lib/job-offers";
import { OfferAnswer } from "@/components/jobs/OfferAnswer";
import { APP_STATUS_LABEL, type AppStatus } from "@/lib/careers";
import { ApplicationThread } from "@/components/ApplicationThread";
import JobsSubTabs from "@/components/jobs/JobsSubTabs";

// Your job search (Notes Jobs): "I need a job", where and how you can work (remote, hybrid, on-site, and how far from your place, up to
// anywhere in the world), the "Open to work" badge, and the jobs you applied for, with where each one is.
const MODE_INFO: Record<WorkMode, { icon: string; label: string; copy: string }> = {
  remote: { icon: "🏠", label: "Remote", copy: "From anywhere. Remote jobs that hire from your country, or from anywhere in the world, can reach you." },
  hybrid: { icon: "🔁", label: "Hybrid", copy: "Some days at the office, within how far you'd go." },
  onsite: { icon: "🏢", label: "On-site", copy: "Every day at the office, within how far you'd go." },
};
export default function MyApplicationsPage() {
  const user = useAuthUser();
  const [seeker, setSeeker] = useState<SeekerSettings | null>(null);
  const [apps, setApps] = useState<(JobApplication & { offer?: JobOffer })[] | null>(null);
  const [ours, setOurs] = useState<{ id: string; roleId: string; roleTitle: string; status: string; createdAt: string; test?: boolean }[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!user) return;
    jobsApi<SeekerSettings>(user, "/api/account/job-seeker").then(setSeeker).catch(() => setSeeker({ openToWork: false, city: "", modes: [...WORK_MODES], reach: "state", showOnProfile: false, place: null }));
    jobsApi<{ applications: (JobApplication & { offer?: JobOffer })[] }>(user, "/api/jobs/apply").then((d) => setApps(d.applications)).catch(() => setApps([]));
    jobsApi<{ applications: typeof ours }>(user, "/api/careers/apply").then((d) => setOurs(d.applications)).catch(() => setOurs([]));
  }, [user]);
  async function save(b: Record<string, unknown>, done: string) {
    setMsg("");
    try { const s = await jobsApi<SeekerSettings>(user, "/api/account/job-seeker", b); setSeeker(s); setMsg(done); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save"); }
  }
  if (user === undefined) return <p className="p-8 text-sm text-slate">Loading…</p>;
  if (!user) return <p className="p-8 text-sm text-ink"><Link href="/login?next=/profile/applications" className="text-crimson underline">Sign in</Link> to see your job applications.</p>;
  return (
    <>
      <PageHero eyebrow={JOBS_BRAND} title={<>Your job search</>} compact>
        <p>Find jobs on <Link href="/explore?tab=jobs">Explore → Jobs</Link>, apply with your NotesApp account, and follow every application here.</p>
      </PageHero>
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-6"><JobsSubTabs active="applied" /></div>
        <section className="card p-6">
          <h2 className="font-display text-2xl text-ink">I need a job</h2>
          {seeker === null ? <p className="mt-2 text-sm text-slate">Loading…</p> : (
            <>
              <label className="mt-3 flex items-start gap-3 text-sm text-ink">
                <input type="checkbox" checked={seeker.openToWork} onChange={(e) => void save({ openToWork: e.target.checked }, e.target.checked ? "Switched on. We'll tell you about jobs that fit you." : "Switched off. Firms can't find you, and we won't send job bells.")} className="mt-1" />
                <span><strong>I need a job.</strong> When it&apos;s on, you get a bell (up to {3} a day) for jobs that fit you from Business and Enterprise organisations, and those organisations can see your public profile among suggested candidates and invite you to apply. They never see your email, phone or city. Turn it off any time.</span>
              </label>
              <h3 className="mt-5 font-ui text-sm font-bold text-ink">Where can you work? <span className="font-normal text-slate">Pick all that suit you</span></h3>
              <div className="mt-2 space-y-2" data-work-modes>{WORK_MODES.slice().reverse().map((m) => {
                const on = seeker.modes.includes(m), info = MODE_INFO[m];
                return (
                  <label key={m} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${on ? "border-crimson bg-crimson/5" : "border-rule"}`}>
                    <input type="checkbox" checked={on} className="mt-1" onChange={() => void save({ modes: on ? seeker.modes.filter((x) => x !== m) : [...seeker.modes, m] }, "Saved.")} />
                    <span><b className="text-ink">{info.icon} {info.label}</b><span className="block text-xs text-slate">{info.copy}</span></span>
                  </label>
                );
              })}</div>
              {(seeker.modes.includes("hybrid") || seeker.modes.includes("onsite")) && (
                <>
                  <h3 className="mt-5 font-ui text-sm font-bold text-ink">How far would you go for hybrid or on-site work?</h3>
                  {seeker.place
                    ? <p className="mt-1 text-sm text-ink">📍 <b>{[seeker.place.city, seeker.place.state && stateLabel(seeker.place.state, seeker.place.country), countryName(seeker.place.country)].filter(Boolean).join(", ")}</b> <span className="text-slate">(from <Link href="/profile/edit" className="underline">Your place</Link>)</span></p>
                    : <p className="mt-1 text-sm text-slate">Add <Link href="/profile/edit" className="text-crimson underline">your place</Link> to match hybrid and on-site jobs near you, or choose anywhere in the world.</p>}
                  <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="How far you'd go" data-work-reach>{(["city", "state", "country", "world"] as SeekReach[]).filter((r) => r === "world" || (seeker.place && (r === "country" || (r === "state" && seeker.place.state) || (r === "city" && seeker.place.city)))).map((r) => (
                    <button key={r} type="button" onClick={() => void save({ reach: r }, "Saved.")} className={`rounded-full border px-3 py-1.5 font-ui text-xs font-semibold ${seeker.reach === r ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink"}`}>
                      {r === "world" ? "🌍 Anywhere in the world" : r === "city" ? `${seeker.place?.city} only` : `Anywhere in ${reachLabel(r, seeker.place)}`}
                    </button>
                  ))}</div>
                  <p className="mt-1 text-xs text-slate">Firms never see your city.</p>
                </>
              )}
              <h3 className="mt-5 font-ui text-sm font-bold text-ink">On your profile</h3>
              <label className="mt-2 flex items-start gap-3 text-sm text-ink">
                <input type="checkbox" checked={seeker.showOnProfile} onChange={(e) => void save({ showOnProfile: e.target.checked }, e.target.checked ? "Your profile now shows Open to work." : "Open to work is off your profile.")} className="mt-1" data-show-open />
                <span><strong>Show &ldquo;Open to work&rdquo; on my profile</strong>{seeker.openToWork && seeker.modes.length ? <>: <span className="text-green-800">💼 {workText(seeker.modes, seeker.reach === "city" ? "state" : seeker.reach, seeker.place ? { country: seeker.place.country, ...(seeker.place.state ? { state: seeker.place.state } : {}) } : null)}</span></> : null}
                  <span className="block text-xs text-slate">Shows how you can work and your state at most, never your city, and only while &ldquo;I need a job&rdquo; is on. It never shows more of your place than your profile already does.</span></span>
              </label>
              <p className="mt-3 text-xs text-slate">We match jobs to how and where you can work, your <Link href="/profile/edit" className="underline">job title and industry</Link> and the <Link href="/interests" className="underline">topics you follow</Link>.</p>
            </>
          )}
          {msg && <p className="mt-3 text-sm text-ink" role="status">{msg}</p>}
        </section>
        <section className="mt-8">
          <h2 className="font-display text-2xl text-ink">Job applications</h2>
          {apps === null ? <p className="mt-2 text-sm text-slate">Loading…</p> : apps.length === 0 ? <p className="mt-2 text-sm text-slate">None yet. <Link href="/explore?tab=jobs" className="text-crimson underline">Find a job</Link></p> : (
            <ul className="mt-3 space-y-3">{apps.map((a) => (
              <li key={a.id} className="card p-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2">
                <div><Link href={`/jobs/${a.jobId}`} className="font-semibold text-crimson">{a.jobTitle}</Link><p className="text-xs text-slate">Applied {new Date(a.createdAt).toLocaleDateString("en-GB")} · {JOB_APP_STATUS_LABEL[a.status]}</p></div>
                {a.status !== "withdrawn" && a.status !== "hired" && a.status !== "declined" && <button className="text-xs text-slate underline" onClick={async () => { if (!confirm("Withdraw this application?")) return; try { await jobsApi(user, "/api/jobs/apply", { withdraw: a.id }); setApps(apps.map((x) => (x.id === a.id ? { ...x, status: "withdrawn" } : x))); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't withdraw"); } }}>Withdraw</button>}
              </div>
              {a.offer && <OfferAnswer offer={a.offer} onAnswer={async (b) => {
                try {
                  const r = await jobsApi<{ status: string; hire?: { team: string } }>(user, "/api/jobs/apply", { offer: a.id, ...b });
                  const d = await jobsApi<{ applications: (JobApplication & { offer?: JobOffer })[] }>(user, "/api/jobs/apply"); setApps(d.applications);
                  setMsg(r.status === "accepted" ? `You accepted the offer for ${a.jobTitle}. Congratulations!${r.hire?.team === "invited" ? " Your invitation to join their team on #NotesApp is on Invitations." : ""}` : "You declined the offer.");
                  return true;
                } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't send your answer"); return false; }
              }} />}
              <ApplicationThread kind="job" applicationId={a.id} /></li>))}</ul>
          )}
        </section>
        {ours.length > 0 && (
          <section className="mt-8">
            <h2 className="font-display text-2xl text-ink">Roles at #NotesApp</h2>
            <ul className="mt-3 space-y-3">{ours.map((a) => (
              <li key={a.id} className="card p-4 text-sm">
                <Link href={`/careers/${a.roleId}`} className="font-semibold text-crimson">{a.roleTitle}</Link>
                <p className="text-xs text-slate">{a.test ? "Test application, sent " : "Applied "}{new Date(a.createdAt).toLocaleDateString("en-GB")} · {APP_STATUS_LABEL[a.status as AppStatus] ?? a.status}</p>
                {a.test && <p className="mt-1 text-xs text-slate">You review hiring, so this is a test. Reply here as the applicant; answer as HR in <Link href="/admin/team/hr" className="underline">Team hub → Nana-HR &amp; hiring</Link>, and clear it there when you&apos;re done.</p>}
                <ApplicationThread kind="career" applicationId={a.id} side="applicant" />
              </li>))}</ul>
          </section>
        )}
      </div>
    </>
  );
}
