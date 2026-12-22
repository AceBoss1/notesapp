"use client";

import { useState, type ReactNode } from "react";
import { RATING_LABEL, REPEAT_LABEL, type Goal, type HubCompliance, type HubProfile, type HubReview, type Repeat } from "@/lib/org-hub";

// The parts of the Team hub that organisations (/organisation/hub) and #NotesApp's own staff (/admin/team) share: People & duties,
// Reviews and Compliance. Each page loads its own data and passes `act`, which saves and says how it went.
export type HubMember = { uid: string; name: string; role: string; depts?: string };
export type HubParts = {
  manage: boolean; month: string; people: HubMember[]; profiles: HubProfile[]; reviews: HubReview[];
  compliance: (HubCompliance & { state: "overdue" | "soon" | "later" })[];
};
type PartProps<K extends keyof HubParts> = { hub: Pick<HubParts, K>; busy: boolean; act: (b: Record<string, unknown>, ok: string) => Promise<boolean>; name: (uid: string) => string; me?: string };
const field = "mt-1 w-full border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";

// People & duties. `note` is the line under the list; `tag` says what goes after a name (the role for an organisation).
export function People({ hub, busy, act, name, note, tag }: PartProps<"people" | "profiles" | "manage"> & { note: ReactNode; tag?: (p: HubMember) => string }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [title, setTitle] = useState(""), [duties, setDuties] = useState(""), [reportsTo, setReportsTo] = useState("");
  const open = (uid: string) => {
    const p = hub.profiles.find((x) => x.memberUid === uid);
    setEdit(uid); setTitle(p?.title ?? ""); setDuties((p?.duties ?? []).join("\n")); setReportsTo(p?.reportsTo ?? "");
  };
  return (
    <div className="mt-6 space-y-3">
      {hub.people.map((p) => {
        const prof = hub.profiles.find((x) => x.memberUid === p.uid);
        return (
          <div key={p.uid} className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-ui text-sm font-bold text-ink">{p.name} <span className="font-normal text-slate">· {tag ? tag(p) : p.role === "owner" ? "Owner" : p.role}</span></p>
                {prof?.title && <p className="text-sm text-ink">{prof.title}</p>}
                {prof?.reportsTo && <p className="text-xs text-slate">Reports to {name(prof.reportsTo)}</p>}
              </div>
              {hub.manage && <button className="btn-ghost shrink-0 whitespace-nowrap !px-3 !py-1 text-xs" onClick={() => open(p.uid)}>Edit duties</button>}
            </div>
            {prof?.duties?.length ? <ul className="mt-2 list-disc pl-5 text-sm text-ink">{prof.duties.map((d, i) => <li key={i}>{d}</li>)}</ul> : <p className="mt-2 text-xs text-slate">No duties written yet.</p>}
            {edit === p.uid && (
              <form className="mt-3 grid gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "profile", memberUid: p.uid, title, duties: duties.split("\n"), reportsTo }, "Duties saved.")) setEdit(null); }}>
                <label className="text-xs text-slate">Job title<input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Store supervisor" /></label>
                <label className="text-xs text-slate">Duties, one per line<textarea className={field} rows={4} value={duties} onChange={(e) => setDuties(e.target.value)} placeholder={"Open the shop by 8am\nCount the till at close"} /></label>
                <label className="text-xs text-slate">Reports to
                  <select className={field} value={reportsTo} onChange={(e) => setReportsTo(e.target.value)}>
                    <option value="">Nobody</option>
                    {hub.people.filter((x) => x.uid !== p.uid).map((x) => <option key={x.uid} value={x.uid}>{x.name}</option>)}
                  </select>
                </label>
                <div className="flex gap-2"><button disabled={busy} className="btn-primary !px-4 !py-2 text-xs">Save</button><button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => setEdit(null)}>Cancel</button></div>
              </form>
            )}
          </div>
        );
      })}
      <p className="text-xs text-slate">{note}</p>
    </div>
  );
}

// Performance reviews: managers write and share them; the person reviewed reads theirs and acknowledges it.
export function Reviews({ hub, busy, act, name, me }: PartProps<"people" | "reviews" | "manage" | "month">) {
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const [member, setMember] = useState(""), [period, setPeriod] = useState(hub.month), [goals, setGoals] = useState<Goal[]>([{ text: "", rating: 3 }]), [summary, setSummary] = useState("");
  const [reply, setReply] = useState("");
  const open = (r?: HubReview) => { setEdit(r?.id ?? "new"); setMember(r?.memberUid ?? ""); setPeriod(r?.period ?? hub.month); setGoals(r?.goals ?? [{ text: "", rating: 3 }]); setSummary(r?.summary ?? ""); };
  return (
    <div className="mt-6 space-y-3">
      {hub.manage && edit === null && <button className="btn-primary !px-4 !py-2 text-xs" onClick={() => open()}>Write a review</button>}
      {edit !== null && (
        <form className="card grid gap-2 p-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "review", id: edit === "new" ? undefined : edit, memberUid: member, period, goals, summary }, "Saved as a draft. Share it when it's ready.")) setEdit(null); }}>
          <label className="text-xs text-slate">Person<select className={field} value={member} onChange={(e) => setMember(e.target.value)} disabled={edit !== "new"}><option value="">Pick someone</option>{hub.people.filter((p) => p.uid !== me).map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</select></label>
          <label className="text-xs text-slate">Period (2026-12, 2026-Q4, 2026-H2 or 2026)<input className={field} value={period} onChange={(e) => setPeriod(e.target.value)} /></label>
          {goals.map((g, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
              <input className={field} value={g.text} placeholder="Goal, for example Deliveries on time" onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              <select className={field} value={g.rating} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? { ...x, rating: Number(e.target.value) } : x)))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}: {RATING_LABEL[n]}</option>)}</select>
            </div>
          ))}
          {goals.length < 8 && <button type="button" className="btn-ghost w-fit !px-3 !py-1 text-xs" onClick={() => setGoals([...goals, { text: "", rating: 3 }])}>Add a goal</button>}
          <label className="text-xs text-slate">Summary<textarea className={field} rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
          <div className="flex gap-2"><button disabled={busy || !member} className="btn-primary !px-4 !py-2 text-xs">Save draft</button><button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      {!hub.reviews.length && <p className="text-sm text-slate">{hub.manage ? "No reviews yet." : "No reviews shared with you yet."}</p>}
      {hub.reviews.map((r) => (
        <div key={r.id} className="card p-4">
          <p className="font-ui text-sm font-bold text-ink">{name(r.memberUid)} · {r.period} <span className="font-normal text-slate">· {r.overall} of 5 · {r.status === "draft" ? "Draft" : r.status === "shared" ? "Shared, not yet acknowledged" : "Acknowledged"}</span></p>
          <p className="text-xs text-slate">By {r.byName}</p>
          <ul className="mt-2 text-sm text-ink">{r.goals.map((g, i) => <li key={i}>{g.text}: {g.rating} ({RATING_LABEL[g.rating]})</li>)}</ul>
          {r.summary && <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{r.summary}</p>}
          {r.reply && <p className="mt-2 text-sm text-slate">Reply: {r.reply}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {hub.manage && r.status === "draft" && <>
              <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => open(r)}>Edit</button>
              <button disabled={busy} className="btn-primary !px-3 !py-1 text-xs" onClick={() => act({ action: "reviewShare", id: r.id }, `Shared with ${name(r.memberUid)}.`)}>Share with {name(r.memberUid)}</button>
              <button disabled={busy} className="btn-ghost !px-3 !py-1 text-xs" onClick={() => { if (confirm("Delete this draft?")) act({ action: "reviewDelete", id: r.id }, "Draft deleted."); }}>Delete</button>
            </>}
            {r.memberUid === me && r.status === "shared" && (
              <div className="grid w-full gap-2">
                <textarea className={field} rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Your reply (optional)" />
                <button disabled={busy} className="btn-primary w-fit !px-4 !py-2 text-xs" onClick={() => act({ action: "reviewAck", id: r.id, reply }, "Acknowledged.")}>Acknowledge</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// Filings and renewals. `intro` opens the list and `nobody` is what an item with nobody named shows (the owner, for an organisation).
export function Compliance({ hub, busy, act, name, me, intro, nobody = "The owner", empty = "Nothing on the list yet." }: PartProps<"people" | "compliance" | "manage"> & { intro: ReactNode; nobody?: string; empty?: string }) {
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const [title, setTitle] = useState(""), [dueOn, setDueOn] = useState(""), [repeat, setRepeat] = useState<Repeat>("none"), [ownerUid, setOwnerUid] = useState(""), [note, setNote] = useState("");
  const open = (c?: HubCompliance) => { setEdit(c?.id ?? "new"); setTitle(c?.title ?? ""); setDueOn(c?.dueOn ?? ""); setRepeat(c?.repeat ?? "none"); setOwnerUid(c?.ownerUid ?? ""); setNote(c?.note ?? ""); };
  const tone = { overdue: "text-crimson", soon: "text-amber-700", later: "text-slate" } as const;
  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm text-slate">{intro}</p>
      {hub.manage && edit === null && <button className="btn-primary !px-4 !py-2 text-xs" onClick={() => open()}>Add an item</button>}
      {edit !== null && (
        <form className="card grid gap-2 p-4" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "compliance", id: edit === "new" ? undefined : edit, title, dueOn, repeat, ownerUid, note }, "Saved.")) setEdit(null); }}>
          <label className="text-xs text-slate">What has to be done<input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="CAC annual return" /></label>
          <label className="text-xs text-slate">Due on<input type="date" className={field} value={dueOn} onChange={(e) => setDueOn(e.target.value)} /></label>
          <label className="text-xs text-slate">Repeats<select className={field} value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>{(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => <option key={r} value={r}>{REPEAT_LABEL[r]}</option>)}</select></label>
          <label className="text-xs text-slate">Looked after by<select className={field} value={ownerUid} onChange={(e) => setOwnerUid(e.target.value)}><option value="">{nobody}</option>{hub.people.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</select></label>
          <label className="text-xs text-slate">Note<input className={field} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="flex gap-2"><button disabled={busy} className="btn-primary !px-4 !py-2 text-xs">Save</button><button type="button" className="btn-ghost !px-4 !py-2 text-xs" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      {!hub.compliance.length && <p className="text-sm text-slate">{empty}</p>}
      {hub.compliance.map((c) => (
        <div key={c.id} className="card flex flex-wrap items-start justify-between gap-x-3 gap-y-2 p-4">
          <div className="min-w-[12rem] flex-1">
            <p className="font-ui text-sm font-bold text-ink">{c.title}</p>
            <p className={`text-xs ${tone[c.state]}`}>Due {c.dueOn}{c.state === "overdue" ? " (late)" : ""} · {REPEAT_LABEL[c.repeat]} · {c.ownerUid ? name(c.ownerUid) : nobody}</p>
            {c.lastDoneOn && <p className="text-xs text-slate">Last done {c.lastDoneOn}</p>}
            {c.note && <p className="text-xs text-slate">{c.note}</p>}
          </div>
          <div className="flex gap-2">
            {(hub.manage || c.ownerUid === me) && <button disabled={busy} className="btn-primary !px-3 !py-1 text-xs" onClick={() => act({ action: "complianceDone", id: c.id }, c.repeat === "none" ? "Done and cleared." : "Done. Moved to the next date.")}>Mark done</button>}
            {hub.manage && <button className="btn-ghost !px-3 !py-1 text-xs" onClick={() => open(c)}>Edit</button>}
            {hub.manage && <button disabled={busy} className="btn-ghost !px-3 !py-1 text-xs" onClick={() => { if (confirm(`Delete "${c.title}"?`)) act({ action: "complianceDelete", id: c.id }, "Deleted."); }}>Delete</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
