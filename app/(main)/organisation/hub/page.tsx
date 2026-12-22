"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter, useSearchParams } from "next/navigation";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import PayrollTab from "./payroll-tab";
import { Compliance, People, Reviews } from "@/components/hub/HubParts";
import StaffCardsTab from "@/components/cards/StaffCardsTab";
import { DOC_KIND_LABEL, hoursText, type Attendance, type DocKind, type HubCompliance, type HubDoc, type HubProfile, type HubReview } from "@/lib/org-hub";

// The Team hub for organisations (lib/org-hub.ts): responsibilities, SOPs and policies, attendance, performance reviews, compliance and
// payroll (payroll-tab.tsx, lib/org-payroll.ts) and staff cards (components/cards/StaffCardsTab.tsx, lib/staff-cards-server.ts).
type Person = { uid: string; name: string; username: string; role: string };
type Doc = HubDoc & { mine: boolean; summary: { done: number; waiting: string[] } | null };
type Hub = {
  role: string; manage: boolean; today: string; month: string;
  org: { uid: string; name: string; tier: string }; seats: { limit: number | null; used: number };
  people: Person[]; profiles: HubProfile[]; docs: Doc[];
  attendance: { register: { uid: string; today: Attendance | null; month: { days: number; minutes: number; open: number } }[]; rows: Attendance[] };
  reviews: HubReview[]; compliance: (HubCompliance & { state: "overdue" | "soon" | "later" })[];
};
const TABS = [
  { id: "people", label: "People & duties" },
  { id: "docs", label: "SOPs & policies" },
  { id: "attendance", label: "Attendance" },
  { id: "reviews", label: "Reviews" },
  { id: "compliance", label: "Compliance" },
  { id: "payroll", label: "Payroll" },
  { id: "cards", label: "Staff cards" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const field = "mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";
const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit" }) : "");

export default function HubPage() {
  return <Suspense fallback={<p className="px-4 py-14 text-sm text-slate">Loading…</p>}><Hub /></Suspense>;
}

function Hub() {
  const router = useRouter();
  const params = useSearchParams();
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<{ uid: string; displayName: string }[]>([]);
  const [org, setOrg] = useState<string | null>(params.get("org"));
  const [hub, setHub] = useState<Hub | null>(null);
  const [tab, setTab] = useState<Tab>((TABS.find((t) => t.id === params.get("tab"))?.id ?? "people") as Tab);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (u: User, o: string | null) => {
    const res = await fetch(`/api/org/hub${o ? `?org=${o}` : ""}`, { headers: { Authorization: `Bearer ${await u.getIdToken()}` } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setHub(null); setError(j.error || "Couldn't load the Team hub."); return false; }
    setError("");
    setHub(j);
    return true;
  }, []);

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    if (!u) return router.replace("/login");
    setUser(u);
    const m = await fetch("/api/org/team?mine=1", { headers: { Authorization: `Bearer ${await u.getIdToken()}` } }).then((r) => r.json()).catch(() => ({ orgs: [] }));
    const mine: { uid: string; displayName: string }[] = m.orgs || [];
    setOrgs(mine);
    const first = params.get("org") || null;
    // Someone who is only on other organisations' teams (not an organisation account) opens the first of them.
    if (!(await load(u, first)) && !first && mine.length) { setOrg(mine[0].uid); await load(u, mine[0].uid); }
  }), [router, load, params]);

  async function act(body: Record<string, unknown>, ok: string) {
    if (!user) return false;
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await fetch("/api/org/hub", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ ...body, org: org ?? hub?.org.uid }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setError(j.error || "Couldn't save that."); return false; }
      setMsg(ok);
      await load(user, org ?? hub?.org.uid ?? null);
      return true;
    } finally { setBusy(false); }
  }

  const name = (uid: string) => hub?.people.find((p) => p.uid === uid)?.name ?? "Someone";

  return (
    <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <span className="eyebrow">Organisation</span>
      <h1 className="mt-3 font-display text-3xl text-ink">Team hub</h1>
      <p className="mt-2 text-sm text-slate">
        Everyone&apos;s duties, your SOPs and policies, attendance, performance reviews, payroll and the filings you can&apos;t miss, in one place. It comes with every plan, on
        the seats your plan has. Add people on <Link href="/organisation/team" className="text-crimson underline">Team</Link>.
      </p>
      {orgs.length > 0 && (
        <label className="mt-4 block text-xs text-slate">Organisation
          <select className={field} value={org ?? ""} onChange={(e) => { const v = e.target.value || null; setOrg(v); setHub(null); if (user) load(user, v); }}>
            <option value="">My own organisation</option>
            {orgs.map((o) => <option key={o.uid} value={o.uid}>{o.displayName}</option>)}
          </select>
        </label>
      )}
      {error && <p className="mt-4 text-sm text-crimson">{error}</p>}
      {msg && <p className="mt-4 text-sm text-ink">{msg}</p>}
      {hub && (
        <>
          <p className="mt-4 text-sm text-ink">
            {hub.org.name}: {hub.seats.used} of {hub.seats.limit ?? "your agreed"} seats in use.
          </p>
          <nav className="mt-6 flex flex-wrap gap-2 border-b border-rule pb-2">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)} className={`px-3 py-1 text-xs ${tab === t.id ? "bg-ink text-paper" : "text-ink hover:text-crimson"}`}>{t.label}</button>
            ))}
          </nav>
          {tab === "people" && <People hub={hub} busy={busy} act={act} name={name}
            note={<>What each person can open (publishing, the store, HR and Business books) is set on <Link href="/organisation/team" className="text-crimson underline">Team</Link>.</>} />}
          {tab === "docs" && <Docs hub={hub} busy={busy} act={act} name={name} />}
          {tab === "attendance" && <AttendanceTab hub={hub} busy={busy} act={act} name={name} me={user?.uid ?? ""} />}
          {tab === "reviews" && <Reviews hub={hub} busy={busy} act={act} name={name} me={user?.uid ?? ""} />}
          {tab === "compliance" && <Compliance hub={hub} busy={busy} act={act} name={name} me={user?.uid ?? ""}
            intro={<>Filings and renewals with a date: a CAC annual return, tax and pension remittances, a licence or a permit. The owner and the person looking after each one get a bell a week before and on the day it&apos;s late.</>} />}
          {tab === "payroll" && <PayrollTab user={user} org={hub.org.uid} />}
          {tab === "cards" && <StaffCardsTab user={user} org={hub.org.uid} />}
        </>
      )}
    </section>
  );
}

type P = { hub: Hub; busy: boolean; act: (b: Record<string, unknown>, ok: string) => Promise<boolean>; name: (uid: string) => string; me?: string };

function Docs({ hub, busy, act, name }: P) {
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const [kind, setKind] = useState<DocKind>("sop"), [title, setTitle] = useState(""), [body, setBody] = useState(""), [needsAck, setNeedsAck] = useState(true);
  const [read, setRead] = useState<string | null>(null);
  const open = (d?: Doc) => { setEdit(d?.id ?? "new"); setKind(d?.kind ?? "sop"); setTitle(d?.title ?? ""); setBody(d?.body ?? ""); setNeedsAck(d?.needsAck ?? true); };
  return (
    <div className="mt-6 space-y-3">
      {hub.manage && edit === null && <button className="btn-primary !px-4 !py-2 text-xs" onClick={() => open()}>Write an SOP or policy</button>}
      {edit !== null && (
        <form className="card grid gap-2 p-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "doc", id: edit === "new" ? undefined : edit, kind, title, body, needsAck }, needsAck ? "Saved. Everyone who hasn't read this version has been asked to." : "Saved.")) setEdit(null); }}>
          <label className="text-xs text-slate">Kind<select className={field} value={kind} onChange={(e) => setKind(e.target.value as DocKind)}><option value="sop">SOP (how we do a task)</option><option value="policy">Policy (a rule we keep)</option></select></label>
          <label className="text-xs text-slate">Title<input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Closing the shop" /></label>
          <label className="text-xs text-slate">Steps or wording<textarea className={field} rows={10} value={body} onChange={(e) => setBody(e.target.value)} /></label>
          <label className="flex items-center gap-2 text-xs text-ink"><input type="checkbox" checked={needsAck} onChange={(e) => setNeedsAck(e.target.checked)} /> Everyone on the team must read and acknowledge it</label>
          <div className="flex gap-2"><button disabled={busy} className="btn-primary !px-4 !py-2 text-xs">Save</button><button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      {!hub.docs.length && <p className="text-sm text-slate">No SOPs or policies yet.</p>}
      {hub.docs.map((d) => (
        <div key={d.id} className="card p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-ui text-sm font-bold text-ink">{d.title} <span className="font-normal text-slate">· {DOC_KIND_LABEL[d.kind]} · version {d.version}</span></p>
              <p className="text-xs text-slate">Updated by {d.updatedByName} on {d.updatedAt.slice(0, 10)}</p>
              {d.summary && d.needsAck && <p className="text-xs text-ink">{d.summary.done} acknowledged{d.summary.waiting.length ? `; waiting on ${d.summary.waiting.map(name).join(", ")}` : ""}</p>}
            </div>
            <div className="flex gap-2">
              <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => setRead(read === d.id ? null : d.id)}>{read === d.id ? "Close" : "Read"}</button>
              {hub.manage && <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => open(d)}>Edit</button>}
              {hub.manage && <button disabled={busy} className="btn-ghost !px-3 !py-1 text-xs" onClick={() => { if (confirm(`Delete "${d.title}"?`)) act({ action: "docDelete", id: d.id }, "Deleted."); }}>Delete</button>}
            </div>
          </div>
          {read === d.id && <div className="mt-3 whitespace-pre-wrap text-sm text-ink">{d.body}</div>}
          {d.needsAck && (d.mine ? <p className="mt-2 text-xs text-slate">You&apos;ve acknowledged this version.</p> : read === d.id && <button disabled={busy} className="btn-primary mt-3 !px-4 !py-2 text-xs" onClick={() => act({ action: "docAck", id: d.id }, "Thanks, noted.")}>I&apos;ve read and understood it</button>)}
        </div>
      ))}
    </div>
  );
}

function AttendanceTab({ hub, busy, act, name, me }: P) {
  const mine = hub.attendance.register.find((r) => r.uid === me)?.today;
  const [note, setNote] = useState("");
  return (
    <div className="mt-6 space-y-4">
      <div className="card p-4">
        <p className="font-ui text-sm font-bold text-ink">Today, {hub.today}</p>
        {!mine && <button disabled={busy} className="btn-primary mt-3 !px-4 !py-2 text-xs" onClick={() => act({ action: "clockIn" }, "Clocked in.")}>Clock in</button>}
        {mine && !mine.outAt && (
          <div className="mt-2 grid gap-2">
            <p className="text-sm text-ink">In at {time(mine.inAt)}.</p>
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for the day (optional)" />
            <button disabled={busy} className="btn-primary !px-4 !py-2 text-xs" onClick={() => act({ action: "clockOut", note }, "Clocked out.")}>Clock out</button>
          </div>
        )}
        {mine?.outAt && <p className="mt-2 text-sm text-ink">In at {time(mine.inAt)}, out at {time(mine.outAt)}: {hoursText(mine.minutes ?? 0)}.</p>}
      </div>
      <h2 className="font-ui text-sm font-bold text-ink">{hub.manage ? `Everyone, ${hub.month}` : `You, ${hub.month}`}</h2>
      <table className="w-full text-left text-sm">
        <thead><tr className="text-xs text-slate"><th className="py-1">Person</th><th>Today</th><th>Days</th><th>Hours</th></tr></thead>
        <tbody>
          {hub.attendance.register.map((r) => (
            <tr key={r.uid} className="border-t border-rule">
              <td className="py-1 text-ink">{name(r.uid)}</td>
              <td className="text-ink">{r.today ? `${time(r.today.inAt)}${r.today.outAt ? `–${time(r.today.outAt)}` : ", still in"}` : "Not in"}</td>
              <td className="text-ink">{r.month.days}</td>
              <td className="text-ink">{hoursText(r.month.minutes)}{r.month.open ? ` (+${r.month.open} open)` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
