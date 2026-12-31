"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ApplicationThread } from "@/components/ApplicationThread";
import { api } from "@/lib/moments-client";
import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import { jobsApi, useAuthUser } from "@/components/jobs/useAuthUser";
import { Scorecards } from "@/components/jobs/Scorecards";
import { NanaShortlist } from "@/components/jobs/NanaShortlist";
import { OfferEditor } from "@/components/jobs/OfferEditor";
import type { JobOffer } from "@/lib/job-offers";
import { OWN_ROLES } from "@/lib/careers";
import { INDUSTRIES } from "@/lib/profile-work";
import { TOPICS } from "@/lib/topics";
import { ALL_COUNTRIES, flagOf } from "@/lib/countries";
import {
  JOBS_BRAND, JOB_APP_STATUS_LABEL, JOB_TYPES, JOB_TYPE_LABEL, MAX_TOPICS, OPEN_DAYS_DEFAULT, OPEN_DAYS_MAX, PAY_PERIODS, PAY_PERIOD_LABEL, WORK_MODES,
  WORK_MODE_LABEL, payText, placeText, type Job, type JobApplication, type JobScore, type ScoreSummary,
  type NanaScore,
} from "@/lib/jobs";

// #NotesApp's own roles, for whoever reviews our hiring: loaded only for them.
const HiringBoard = dynamic(() => import("@/components/admin/HiringBoard"), { loading: () => <p className="mt-6 text-sm text-slate">Loading…</p> });

type Firm = { uid: string; name: string; username: string; verified: boolean; role: "owner" | "hr" };
type App = JobApplication & { headline: string; avatar: string; scores: JobScore[]; scoreSummary: ScoreSummary; offer?: JobOffer };
type Board = { jobs: Job[]; applications: App[]; matching: boolean; canManage: boolean };
type Candidate = { uid: string; username: string; displayName: string; avatar: string; headline: string; reasons: string[]; invited: boolean; works?: string };

const blank = { title: "", summary: "", about: "", responsibilities: "", requirements: "", type: "full_time", mode: "onsite", city: "", state: "", country: "NG", remoteFrom: "", payMin: "", payMax: "", payPeriod: "month", industry: "", topics: [] as string[], openDays: String(OPEN_DAYS_DEFAULT), applyWithNotesApp: true, applyUrl: "" };
const field = "mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

// Your jobs (Notes Jobs, for a verified organisation and its admins): post a job, see and move on applications, close or delete a job;
// on Business and Enterprise, suggested candidates (members who switched on "I need a job" and fit) and invitations to apply.
// Applicants' replies across every job collect in the firm's #Nana-HR inbox (./hr-inbox), which links back here with ?org=&app= to
// open that application. Whoever reviews hiring for #NotesApp (canReviewHiring) also finds #NotesApp in the list: the same board as in
// the Team hub (components/admin/HiringBoard.tsx), so our own roles are run from here too (owner, 26 Dec 2026).
export default function FirmJobsPage() {
  const user = useAuthUser();
  const [firms, setFirms] = useState<Firm[] | null>(null);
  const [org, setOrg] = useState("");
  const [ownRoles, setOwnRoles] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [form, setForm] = useState<typeof blank & { id?: string } | null>(null);
  const [openJob, setOpenJob] = useState<string | null>(null);
  const [cands, setCands] = useState<Record<string, Candidate[]>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [focusApp, setFocusApp] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    // ?org= picks the firm (the account menu and the #Nana-HR inbox link here with it); ?app= opens that application.
    const p = new URLSearchParams(window.location.search);
    jobsApi<{ firms: Firm[]; ownRoles?: boolean }>(user, "/api/jobs/manage").then((d) => {
      setFirms(d.firms); setOwnRoles(d.ownRoles === true);
      const own = d.ownRoles === true && (p.get("org") === OWN_ROLES || !d.firms.length);
      const pick = own ? { uid: OWN_ROLES } : d.firms.find((f) => f.uid === p.get("org")) ?? d.firms[0];
      if (pick) setOrg(pick.uid);
      setFocusApp(p.get("app"));
    }).catch(() => setFirms([]));
  }, [user]);
  useEffect(() => {
    const a = focusApp && board?.applications.find((x) => x.id === focusApp);
    if (!a) return;
    setOpenJob(a.jobId); setFocusApp(null);
    setTimeout(() => document.getElementById(`app-${a.id}`)?.scrollIntoView({ block: "start" }), 50);
  }, [focusApp, board]);
  const load = useCallback(async () => {
    if (!user || !org) return;
    const f = firms?.find((x) => x.uid === org);
    if (!f?.verified) { setBoard(null); return; }
    try { setBoard(await jobsApi<Board>(user, `/api/jobs/manage?org=${org}`)); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't load your jobs"); }
  }, [user, org, firms]);
  useEffect(() => { void load(); }, [load]);

  async function act(body: Record<string, unknown>, done: string) {
    setBusy(true); setMsg("");
    try { await jobsApi(user, "/api/jobs/manage", body); setMsg(done); await load(); return true; }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that"); return false; }
    finally { setBusy(false); }
  }
  // Moving an application on; marking someone Hired also invites them to the organisation's team as staff, and says how that went.
  async function setStatus(id: string, status: string) {
    setBusy(true); setMsg("");
    try {
      const r = await jobsApi<{ hire?: { team: string; message: string } }>(user, "/api/jobs/manage", { action: "appStatus", id, status });
      setMsg(r.hire?.message ?? "Application updated.");
      await load();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that"); }
    finally { setBusy(false); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const job = { ...form, responsibilities: form.responsibilities.split("\n"), requirements: form.requirements.split("\n"), openDays: Number(form.openDays) };
    if (await act(form.id ? { action: "update", id: form.id, job } : { action: "post", org, job }, form.id ? "Job updated." : "Job posted. It's live on Explore → Jobs.")) setForm(null);
  }

  if (user === undefined) return <p className="p-8 text-sm text-slate">Loading…</p>;
  if (!user) return <p className="p-8 text-sm text-ink"><Link href="/login?next=/profile/jobs" className="text-crimson underline">Sign in</Link> to post jobs.</p>;
  const firm = firms?.find((x) => x.uid === org);
  return (
    <>
      <PageHero eyebrow={JOBS_BRAND} title={<>Your jobs</>} compact>
        <p>Post jobs for free and hire with NotesApp. Only CAC-verified organisations can post, so members can trust what they see.</p>
      </PageHero>
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        {firms === null ? <p className="text-sm text-slate">Loading…</p> : firms.length === 0 && !ownRoles ? (
          <p className="text-sm text-ink">Jobs are posted by organisation accounts and their admins. <Link href="/organisation" className="text-crimson underline">Turn an account into an organisation</Link>, verify it with its CAC number, then come back here.</p>
        ) : (
          <>
            {(firms.length > 1 || ownRoles) && <label className="text-sm">Organisation<select value={org} onChange={(e) => setOrg(e.target.value)} className={`${field} max-w-sm`}>{firms.map((f) => <option key={f.uid} value={f.uid}>{f.name}</option>)}{ownRoles && <option value={OWN_ROLES}>#NotesApp (our own roles)</option>}</select></label>}
            {ownRoles && org === OWN_ROLES && (
              <>
                <p className="mt-4 text-sm"><Link href={`/profile/jobs/hr-inbox?org=${OWN_ROLES}`} className="rounded-full border border-rule px-4 py-1.5 font-ui font-semibold text-ink hover:border-crimson">#Nana-HR inbox</Link></p>
                <HiringBoard user={user} place="jobs" />
              </>
            )}
            {firm && !firm.verified && <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-ink">{firm.name} isn&apos;t CAC-verified yet. Only verified organisations can post on {JOBS_BRAND}: verify it under Account → Organisation.</p>}
            {msg && <p className="mt-4 text-sm text-ink" role="status">{msg}</p>}
            {firm && <p className="mt-4 text-sm"><Link href={`/profile/jobs/hr-inbox?org=${encodeURIComponent(firm.uid)}`} className="rounded-full border border-rule px-4 py-1.5 font-ui font-semibold text-ink hover:border-crimson">#Nana-HR inbox</Link> <span className="ml-2 text-xs text-slate">every applicant&apos;s replies in one place, unread first to see</span></p>}
            {firm?.verified && board && (
              <>
                {!board.matching && <p className="mt-4 text-xs text-slate">On the Business and Enterprise plans your jobs are also matched to members: shown first to those they fit, a bell to members who need a job, and suggested candidates you can invite. <Link href="/pricing" className="underline">Plans</Link></p>}
                {!board.canManage && <p className="mt-4 text-sm text-ink">{firm.name} isn&apos;t CAC-verified yet, so it can&apos;t post jobs. You can still read applications to jobs already posted and reply.</p>}
                {board.canManage && !form && <button onClick={() => setForm({ ...blank })} className="mt-5 rounded-full bg-crimson px-5 py-2 font-ui text-sm font-semibold text-paper">Post a job</button>}
                {form && (
                  <form onSubmit={save} className="card mt-5 grid gap-3 p-6 text-sm sm:grid-cols-2">
                    <h2 className="font-display text-2xl text-ink sm:col-span-2">{form.id ? "Edit job" : "Post a job"}</h2>
                    <label className="sm:col-span-2">Job title<input required maxLength={100} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} /></label>
                    <label className="sm:col-span-2">One-line summary<input required maxLength={200} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} className={field} /></label>
                    <label>Type<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={field}>{JOB_TYPES.map((t) => <option key={t} value={t}>{JOB_TYPE_LABEL[t]}</option>)}</select></label>
                    <label>Where<select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className={field}>{WORK_MODES.map((m) => <option key={m} value={m}>{WORK_MODE_LABEL[m]}</option>)}</select></label>
                    <label>Country<select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className={field}>{ALL_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} {c.name}</option>)}</select></label>
                    {form.mode === "remote" && <label className="sm:col-span-2">Hires from<select value={form.remoteFrom} onChange={(e) => setForm({ ...form, remoteFrom: e.target.value })} className={field} data-remote-from><option value="">🌍 Anywhere in the world</option>{ALL_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} Only people in {c.name}</option>)}</select></label>}
                    <label>City{form.mode === "remote" ? " (optional)" : ""}<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={field} placeholder="Lagos" /></label>
                    <label>{form.country === "NG" ? "State" : "State or region"} (optional)<input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className={field} /></label>
                    <label>Pay from, ₦ (optional)<input inputMode="numeric" value={form.payMin} onChange={(e) => setForm({ ...form, payMin: e.target.value })} className={field} /></label>
                    <label>Pay up to, ₦ (optional)<input inputMode="numeric" value={form.payMax} onChange={(e) => setForm({ ...form, payMax: e.target.value })} className={field} /></label>
                    <label>Pay is<select value={form.payPeriod} onChange={(e) => setForm({ ...form, payPeriod: e.target.value })} className={field}>{PAY_PERIODS.map((p) => <option key={p} value={p}>{PAY_PERIOD_LABEL[p]}</option>)}</select></label>
                    <label>Open for (days)<input type="number" min={7} max={OPEN_DAYS_MAX} value={form.openDays} onChange={(e) => setForm({ ...form, openDays: e.target.value })} className={field} /></label>
                    <label className="flex items-start gap-2 sm:col-span-2"><input type="checkbox" checked={form.applyWithNotesApp} onChange={(e) => setForm({ ...form, applyWithNotesApp: e.target.checked })} className="mt-1" /> <span><b>Apply with NotesApp</b>: people apply with their NotesApp account, and you reply to them here as HR, as {firm?.name ?? "the organisation"} or with a Nana-HR draft. Switch it off to send applicants to your own page instead.</span></label>
                    {!form.applyWithNotesApp && <label className="sm:col-span-2">Where people apply (https://…)<input value={form.applyUrl} onChange={(e) => setForm({ ...form, applyUrl: e.target.value })} className={field} placeholder="https://yourcompany.com/careers/…" /></label>}
                    <label>Industry<select value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className={field}><option value="">Choose</option>{INDUSTRIES.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}</select></label>
                    <label>Topics (up to {MAX_TOPICS}; they help us match people)<select multiple value={form.topics} onChange={(e) => setForm({ ...form, topics: Array.from(e.target.selectedOptions).map((o) => o.value).slice(0, MAX_TOPICS) })} className={`${field} h-28`}>{TOPICS.map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}</select></label>
                    <label className="sm:col-span-2">About the job<textarea rows={5} maxLength={4000} value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} className={field} /></label>
                    <label>What they&apos;ll do (one per line)<textarea rows={5} value={form.responsibilities} onChange={(e) => setForm({ ...form, responsibilities: e.target.value })} className={field} /></label>
                    <label>What you&apos;re looking for (one per line)<textarea required rows={5} value={form.requirements} onChange={(e) => setForm({ ...form, requirements: e.target.value })} className={field} /></label>
                    <p className="text-xs text-slate sm:col-span-2">Never ask applicants for money. Jobs that do are taken down and the organisation may be suspended.</p>
                    <div className="flex gap-2 sm:col-span-2"><button disabled={busy} className="rounded-full bg-crimson px-5 py-2 font-ui font-semibold text-paper disabled:opacity-50">{form.id ? "Save" : "Post the job"}</button><button type="button" onClick={() => setForm(null)} className="rounded-full border border-rule px-5 py-2 font-ui font-semibold">Cancel</button></div>
                  </form>
                )}
                <ul className="mt-6 space-y-4">
                  {board.jobs.length === 0 && <li className="text-sm text-slate">No jobs yet.</li>}
                  {board.jobs.map((j) => {
                    const apps = board.applications.filter((a) => a.jobId === j.id);
                    const live = j.status === "open" && j.closesAt > new Date().toISOString();
                    return (
                      <li key={j.id} className="card p-5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-display text-xl text-ink">{j.title}</p>
                            <p className="text-xs text-slate">{placeText(j)} · {JOB_TYPE_LABEL[j.type]}{payText(j) ? ` · ${payText(j)}` : ""} · {j.status === "removed" ? "taken down after a report" : live ? `open until ${new Date(j.closesAt).toLocaleDateString("en-GB")}` : "closed"} · {apps.length} application{apps.length === 1 ? "" : "s"}</p>
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs">
                            {live && <Link href={`/jobs/${j.id}`} className="rounded-full border border-rule px-3 py-1.5 font-semibold">View</Link>}
                            {board.canManage && j.status !== "removed" && <button className="rounded-full border border-rule px-3 py-1.5 font-semibold" onClick={() => setForm({ id: j.id, title: j.title, summary: j.summary, about: j.about, responsibilities: j.responsibilities.join("\n"), requirements: j.requirements.join("\n"), type: j.type, mode: j.mode, city: j.city, state: j.state, country: j.country ?? "NG", remoteFrom: j.remoteFrom ?? "", payMin: j.payMinKobo ? String(j.payMinKobo / 100) : "", payMax: j.payMaxKobo ? String(j.payMaxKobo / 100) : "", payPeriod: j.payPeriod ?? "month", industry: j.industry, topics: j.topics, openDays: String(Math.max(7, Math.round((Date.parse(j.closesAt) - Date.parse(j.createdAt)) / 86_400_000))), applyWithNotesApp: j.applyWithNotesApp !== false, applyUrl: j.applyUrl ?? "" })}>Edit</button>}
                            <button className="rounded-full border border-rule px-3 py-1.5 font-semibold" onClick={() => setOpenJob(openJob === j.id ? null : j.id)}>{openJob === j.id ? "Hide" : "Applications"}</button>
                            {board.canManage && board.matching && live && <button className="rounded-full border border-rule px-3 py-1.5 font-semibold" onClick={async () => { try { const d = await jobsApi<{ candidates: Candidate[] }>(user, "/api/jobs/manage", { action: "suggested", id: j.id }); setCands({ ...cands, [j.id]: d.candidates }); setOpenJob(j.id); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't load candidates"); } }}>Suggested candidates</button>}
                            {board.canManage && live && <button disabled={busy} className="rounded-full border border-rule px-3 py-1.5 font-semibold" onClick={() => { if (confirm(`Close ${j.title}? It stops taking applications.`)) void act({ action: "close", id: j.id }, "Job closed."); }}>Close</button>}
                            {board.canManage && <button disabled={busy} className="rounded-full border border-rule px-3 py-1.5 font-semibold text-red-700" onClick={() => { if (confirm(`Delete ${j.title} for good? Its applications go with it, and applicants still in the running are told it was withdrawn.`)) void act({ action: "delete", id: j.id }, "Job deleted."); }}>Delete</button>}
                          </div>
                        </div>
                        {openJob === j.id && (
                          <div className="mt-4 space-y-4">
                            {cands[j.id] && (
                              <div>
                                <p className="font-ui text-sm font-semibold text-ink">Suggested candidates (members who need a job and fit)</p>
                                {cands[j.id].length === 0 ? <p className="text-sm text-slate">No strong matches yet.</p> : (
                                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">{cands[j.id].map((c) => (
                                    <li key={c.uid} className="rounded-lg border border-rule p-3 text-sm">
                                      <Link href={`/u/${c.username}`} className="font-semibold text-crimson">{c.displayName}</Link> <span className="text-slate">@{c.username}</span>
                                      {c.headline && <p className="text-xs text-ink">{c.headline}</p>}
                                      {c.works && <p className="text-xs text-slate" data-cand-works>Works: {c.works}</p>}
                                      <p className="text-xs text-green-800">{c.reasons.join(" · ")}</p>
                                      <button disabled={busy || c.invited} className="mt-2 rounded-full bg-crimson px-3 py-1 text-xs font-semibold text-paper disabled:opacity-50" onClick={async () => { if (await act({ action: "invite", id: j.id, uid: c.uid }, `Invited ${c.displayName} to apply.`)) setCands({ ...cands, [j.id]: cands[j.id].map((x) => (x.uid === c.uid ? { ...x, invited: true } : x)) }); }}>{c.invited ? "Invited" : "Invite to apply"}</button>
                                    </li>))}</ul>
                                )}
                              </div>
                            )}
                            {user && board.canManage && apps.length > 0 && <NanaShortlist user={user} kind="job" jobId={j.id} onShortlist={(id) => setStatus(id, "shortlisted")} onRead={(id) => document.getElementById(`app-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} />}
                            {apps.length === 0 ? <p className="text-sm text-slate">No applications yet.</p> : (
                              <ul className="space-y-3">{apps.map((a) => (
                                <li key={a.id} id={`app-${a.id}`} className="scroll-mt-24 rounded-lg border border-rule p-4 text-sm">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div><Link href={`/u/${a.username}`} className="font-semibold text-crimson">{a.name}</Link> <span className="text-slate">@{a.username}</span>{a.headline && <p className="text-xs text-ink">{a.headline}</p>}<p className="text-xs text-slate">{[a.city, a.phone].filter(Boolean).join(" · ")} · applied {new Date(a.createdAt).toLocaleDateString("en-GB")}</p></div>
                                    <select value={a.status} disabled={busy || a.status === "withdrawn" || !board.canManage} onChange={(e) => { if (e.target.value === "hired" && !confirm(`Mark ${a.name} as Hired? They're told, and invited to join your team as staff.`)) return; void setStatus(a.id, e.target.value); }} className="rounded-lg border border-rule bg-card px-2 py-1 text-xs">{Object.entries(JOB_APP_STATUS_LABEL).filter(([k]) => k !== "withdrawn").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                                  </div>
                                  <p className="mt-2 whitespace-pre-wrap text-ink">{a.coverNote}</p>
                                  {a.links.length > 0 && <p className="mt-2 text-xs">{a.links.map((l) => <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="mr-3 text-crimson underline">{l.replace(/^https:\/\//, "").slice(0, 40)}</a>)}</p>}
                                  <p className="mt-2 text-xs text-slate">Reply below as HR, as {firm.name} or with a Nana-HR draft (the applicant never sees which of you sent it); moving it to Shortlisted, Interview, Offer, Hired or Not taken forward tells them too, and Hired invites them to your team. Their profile: <Link href={`/u/${a.username}`} className="underline">@{a.username}</Link></p>
                                  {a.noNana ? <p className="mt-3 text-xs text-slate">This application is read by people only, so Nana-HR doesn&apos;t check it.</p> : a.summary ? (
                                    <div className="mt-3 rounded bg-paper p-3"><p className="eyebrow">Nana-HR summary · {new Date(a.summary.at).toLocaleDateString("en-GB")}</p><p className="mt-1 whitespace-pre-wrap text-xs text-ink">{a.summary.text}</p><p className="mt-1 text-[11px] text-slate">Checked against your stated requirements only. A person decides: Nana-HR never recommends hiring or rejecting anyone.</p></div>
                                  ) : (
                                    <button disabled={busy} className="mt-3 rounded-full border border-rule px-3 py-1.5 text-xs font-semibold" onClick={async () => { setBusy(true); try { const r = await api<{ summary: { text: string; at: string } }>("/api/applications/replies", { body: { action: "summarise", id: a.id } }); setBoard((b) => (b ? { ...b, applications: b.applications.map((x) => (x.id === a.id ? { ...x, summary: r.summary } : x)) } : b)); } catch (e) { setMsg(e instanceof Error ? e.message : "Nana-HR couldn't summarise that."); } finally { setBusy(false); } }}>Nana-HR: check against the requirements</button>
                                  )}
                                  {user && <Scorecards key={`${a.id}-${a.scores.length}`} requirements={j.requirements} scores={a.scores} summary={a.scoreSummary} myUid={user.uid} onSave={(score) => act({ action: "score", id: a.id, score }, "Scores saved.")}
                                    nanaScore={a.nanaScore} onNanaScore={a.noNana ? undefined : async () => { try { const r = await api<{ nanaScore: NanaScore }>("/api/applications/replies", { body: { action: "nanaScore", id: a.id } }); setBoard((b) => (b ? { ...b, applications: b.applications.map((x) => (x.id === a.id ? { ...x, nanaScore: r.nanaScore } : x)) } : b)); } catch (e) { setMsg(e instanceof Error ? e.message : "Nana-HR couldn't score that."); } }} />}
                                  {board.canManage && ["new", "reviewing", "shortlisted", "interview", "offer", "hired"].includes(a.status) && (a.status !== "hired" || a.offer) && (
                                    <OfferEditor key={`${a.id}-${a.offer?.status ?? "none"}-${a.offer?.updatedAt ?? ""}`} job={j} candidateName={a.name || a.username} offer={a.offer} orgName={j.orgName}
                                      call={(action, extra) => act({ action, id: a.id, ...extra }, action === "offerSend" ? `Offer sent to ${a.name || a.username}.` : action === "offerWithdraw" ? "Offer withdrawn." : "Offer saved as a draft. Read it, then send it.")} />
                                  )}
                                  <ApplicationThread kind="job" applicationId={a.id} />
                                </li>))}</ul>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
