"use client";
// The host's reporters and helpers (docs/MEDIA_STUDIO_PRO.md "Callers"; rules in lib/studio-crew.ts): private links for the people they chose,
// the requests to approve, everyone in the team with their place, device and planned stops, and the NotesChat groups to call people up from.
// On /studio/team, in the Team step of setting up a show, and as a sheet inside the studio.
import { useCallback, useEffect, useState } from "react";
import { ago, capi, field, small } from "@/components/community/api";
import { NIGERIAN_STATES } from "@/lib/merch";
import { CREW_ACCESS, CREW_LINK_DAYS_MAX, CREW_LINK_PEOPLE_MAX, accessLabel, onePerson, type CrewAccess, type CrewLinkView, type CrewRow } from "@/lib/studio-crew";
import { PARTY_MAX, STANDBY_ROLES, TOPIC_MAX } from "@/lib/studio-standby";
import type { CrewView } from "@/lib/studio-crew-server";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't do that.");
const pill = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-white text-ink"}`;
const linkUrl = (site: string, code: string) => `${site}/studio/join/${code}`;
const endDay = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
export type CrewDo = (tag: string, body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

export default function CrewManager() {
  const [v, setV] = useState<CrewView | null>(null), [err, setErr] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState("");
  const load = useCallback(() => capi<CrewView>("/api/studio/crew?mine=1").then(setV).catch((e) => setErr(messageOf(e))), []);
  useEffect(() => { void load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, [load]);
  const run: CrewDo = async (tag, body) => {
    setBusy(tag); setErr(""); setNote("");
    try { const r = await capi<Record<string, unknown>>("/api/studio/crew", body); if (r.note) setNote(String(r.note)); await load(); return r; }
    catch (e) { setErr(messageOf(e)); return null; } finally { setBusy(""); }
  };
  if (!v) return <p className="text-sm text-slate">{err || "Loading your team…"}</p>;
  return <CrewManagerView v={v} run={run} busy={busy} err={err} note={note} />;
}

export function CrewManagerView({ v, run, busy, err, note }: { v: CrewView; run: CrewDo; busy: string; err: string; note: string }) {
  return (
    <div className="space-y-6 text-ink" data-crew-manager>
      {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      {note && <p className="rounded-xl bg-paper px-3 py-2 text-sm" role="status">{note}</p>}
      {v.asking.length > 0 && (
        <section aria-label="Asking to join" data-asking>
          <h3 className="font-ui text-base font-bold">Asking to join · {v.asking.length}</h3>
          <ul className="mt-2 divide-y divide-rule rounded-xl border border-rule">
            {v.asking.map((m) => (
              <li key={m.uid} className="flex flex-wrap items-center gap-2 p-3">
                <Who m={m} />
                <button type="button" disabled={busy === m.uid} onClick={() => void run(m.uid, { action: "member", uid: m.uid, do: "approve" })} className="btn-primary !px-4 !py-2 text-xs">Approve</button>
                <button type="button" disabled={busy === m.uid} onClick={() => void run(m.uid, { action: "member", uid: m.uid, do: "no" })} className={small}>Turn down</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Links v={v} run={run} busy={busy} />
      <Groups v={v} run={run} busy={busy} />
      <Team v={v} run={run} busy={busy} />
    </div>
  );
}

const Who = ({ m }: { m: CrewRow }) => (
  <span className="min-w-0 flex-1 basis-52">
    <b className="font-ui text-sm">{m.name}</b> {m.username && <a href={`/u/${m.username}`} target="_blank" rel="noreferrer" className="text-xs text-slate underline">@{m.username}</a>}
    <span className="block text-xs text-slate">{[m.standby ? STANDBY_ROLES.find((r) => r.id === m.standby!.role)!.label : accessLabel(m.access, m.leads), m.standby?.party, m.place, m.state, m.device].filter(Boolean).join(" · ")}</span>
    {m.stops && <span className="block text-xs text-slate">Stops: {m.stops}</span>}
  </span>
);

function Links({ v, run, busy }: { v: CrewView; run: CrewDo; busy: string }) {
  const [open, setOpen] = useState(!v.links.length), [access, setAccess] = useState<CrewAccess>("reporter"), [label, setLabel] = useState("");
  const [max, setMax] = useState("40"), [days, setDays] = useState("14"), [approve, setApprove] = useState(true), [cid, setCid] = useState(""), [leads, setLeads] = useState("");
  const groups = [...v.groups, ...v.canLink];
  const make = async () => {
    const r = await run("make", { action: "link_make", access, label, max: Number(max), days: Number(days), approve, ...(cid ? { cid } : {}), ...(access === "lead" ? { leads } : {}) });
    if (r) { setOpen(false); setLabel(""); setLeads(""); }
  };
  return (
    <section aria-label="Private links">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-ui text-base font-bold">Private links</h3>
        {!open && <button type="button" onClick={() => setOpen(true)} className={small}>+ New link</button>}
      </div>
      <p className="mt-0.5 text-sm text-slate">Send one to the people you chose, on WhatsApp or anywhere. It gives only the access you pick, and you can withdraw it at any time.</p>
      {open && (
        <form className="mt-3 space-y-3 rounded-xl border border-rule bg-paper p-4" onSubmit={(e) => { e.preventDefault(); void make(); }} data-new-link>
          <div>
            <p className="text-xs font-bold">What they can do</p>
            <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="What they can do">{CREW_ACCESS.map((a) => <button key={a.id} type="button" role="radio" aria-checked={access === a.id} onClick={() => setAccess(a.id)} className={pill(access === a.id)}>{a.label}</button>)}</div>
            <p className="mt-1.5 text-xs text-slate">{CREW_ACCESS.find((a) => a.id === access)!.hint}</p>
          </div>
          {access === "lead" && <StatePick value={leads} onChange={setLeads} />}
          <label className="block text-xs font-bold">Name for this link<input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="e.g. Lagos volunteers" className={`${field} mt-1 font-normal`} /></label>
          <div className="grid grid-cols-2 gap-3">
            {onePerson(access) ? <p className="self-end text-xs text-slate">For one person, and you approve them.</p>
              : <label className="block text-xs font-bold">For how many people<input type="number" min={1} max={CREW_LINK_PEOPLE_MAX} value={max} onChange={(e) => setMax(e.target.value)} className={`${field} mt-1 font-normal`} /></label>}
            <label className="block text-xs font-bold">Works for (days)<input type="number" min={1} max={CREW_LINK_DAYS_MAX} value={days} onChange={(e) => setDays(e.target.value)} className={`${field} mt-1 font-normal`} /></label>
          </div>
          {groups.length > 0 && <label className="block text-xs font-bold">Also put them in a NotesChat group<select value={cid} onChange={(e) => setCid(e.target.value)} className={`${field} mt-1 font-normal`}><option value="">No group</option>{groups.map((g) => <option key={g.cid} value={g.cid}>{g.title} ({g.members})</option>)}</select></label>}
          {!onePerson(access) && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} className="mt-0.5 h-4 w-4 accent-crimson" /><span>I approve each person before they&apos;re in</span></label>}
          <div className="flex gap-2"><button disabled={busy === "make" || (access === "lead" && !leads)} className="btn-primary !py-2 text-sm">{busy === "make" ? "Making it…" : "Make the link"}</button>{v.links.length > 0 && <button type="button" onClick={() => setOpen(false)} className="px-2 text-sm text-slate">Cancel</button>}</div>
        </form>
      )}
      {v.links.length > 0 && <ul className="mt-3 space-y-2" data-links>{v.links.filter((l) => !l.group).map((l) => <LinkRow key={l.code} l={l} site={v.site} run={run} busy={busy} />)}</ul>}
    </section>
  );
}

const StatePick = ({ value, onChange }: { value: string; onChange: (s: string) => void }) => (
  <label className="block text-xs font-bold">The state they lead<select value={value} onChange={(e) => onChange(e.target.value)} className={`${field} mt-1 font-normal`} data-leads><option value="">Choose a state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
);

function LinkRow({ l, site, run, busy }: { l: CrewLinkView; site: string; run: CrewDo; busy: string }) {
  const [copied, setCopied] = useState(false), [off, setOff] = useState(false);
  const url = linkUrl(site, l.code);
  return (
    <li className="rounded-xl border border-rule p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-52"><b className="font-ui">{l.label}</b><span className="block text-xs text-slate">{accessLabel(l.access, l.leads)} · {l.used} of {l.max} joined · {l.working ? `until ${endDay(l.endsAt)}` : l.why.split(".")[0]}</span></span>
        {l.working && <><button type="button" onClick={() => { void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} className={small}>{copied ? "Copied" : "Copy"}</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(`Join our reporting team on #NotesApp. This link is for you only, please don't share it: ${url}`)}`} target="_blank" rel="noreferrer" className={small}>WhatsApp</a></>}
        <button type="button" onClick={() => setOff((x) => !x)} aria-expanded={off} className="px-1 text-xs text-crimson underline">Withdraw</button>
      </div>
      {off && (
        <div className="mt-2 rounded-lg bg-paper p-3 text-xs">
          <p>The link stops working at once. What about the {l.used === 1 ? "person" : "people"} who already joined with it?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy === l.code} onClick={() => void run(l.code, { action: "link_off", code: l.code })} className={small}>Withdraw, keep them</button>
            <button type="button" disabled={busy === l.code} onClick={() => void run(l.code, { action: "link_off", code: l.code, out: true })} className={small}>Withdraw and take them out</button>
          </div>
        </div>
      )}
    </li>
  );
}

function Groups({ v, run, busy }: { v: CrewView; run: CrewDo; busy: string }) {
  const [cid, setCid] = useState("");
  return (
    <section aria-label="NotesChat groups">
      <h3 className="font-ui text-base font-bold">NotesChat groups</h3>
      <p className="mt-0.5 text-sm text-slate">Link a group and everyone in it gets a message asking if they&apos;ll report. Those who say yes show in the studio, ready to call up.</p>
      {v.groups.length > 0 && <ul className="mt-2 divide-y divide-rule rounded-xl border border-rule" data-crew-groups>{v.groups.map((g) => (
        <li key={g.cid} className="flex items-center justify-between gap-2 p-3 text-sm"><span><b className="font-ui">{g.title}</b> <span className="text-xs text-slate">{g.members} people</span></span><button type="button" disabled={busy === g.cid} onClick={() => void run(g.cid, { action: "group_off", cid: g.cid })} className="text-xs text-crimson underline">Unlink</button></li>
      ))}</ul>}
      {v.canLink.length > 0
        ? <div className="mt-2 flex gap-2"><select value={cid} onChange={(e) => setCid(e.target.value)} aria-label="Group to link" className={field}><option value="">Choose a group you run</option>{v.canLink.map((g) => <option key={g.cid} value={g.cid}>{g.title} ({g.members})</option>)}</select>
            <button type="button" disabled={!cid || busy === "group"} onClick={() => void run("group", { action: "group_link", cid }).then((r) => { if (r) setCid(""); })} className="btn-primary shrink-0 !py-2 text-sm">Link it</button></div>
        : !v.groups.length && <p className="mt-2 text-sm text-slate">You don&apos;t run a NotesChat group yet. Make one in <a href="/messages" className="text-crimson underline">NotesChat</a>, then link it here.</p>}
    </section>
  );
}

function Team({ v, run, busy }: { v: CrewView; run: CrewDo; busy: string }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState("");
  const words = q.trim().toLowerCase();
  const list = v.team.filter((m) => !words || `${m.name} ${m.username} ${m.place} ${m.state} ${m.device}`.toLowerCase().includes(words));
  return (
    <section aria-label="Your team">
      <h3 className="font-ui text-base font-bold">Your team · {v.team.length}</h3>
      {v.team.length > 8 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name, a place or a device" aria-label="Find someone" className={`${field} mt-2`} />}
      {v.team.length ? (
        <ul className="mt-2 divide-y divide-rule rounded-xl border border-rule" data-team>
          {list.slice(0, 300).map((m) => (
            <li key={m.uid} className="p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Who m={m} />
                <span className={`rounded-full px-2.5 py-1 font-ui text-[11px] font-bold ${m.ready ? "bg-green-100 text-green-800" : "bg-field text-slate"}`}>{m.ready ? "Ready" : m.readyAt ? `Last ready ${ago(m.readyAt)}` : "Not ready yet"}</span>
                <button type="button" onClick={() => setOpen(open === m.uid ? "" : m.uid)} aria-expanded={open === m.uid} className={small}>Change</button>
              </div>
              {open === m.uid && <Change m={m} busy={busy === m.uid} run={run} onDone={() => setOpen("")} />}
            </li>
          ))}
          {!list.length && <li className="p-3 text-sm text-slate">Nobody matches.</li>}
        </ul>
      ) : <p className="mt-1 text-sm text-slate">Nobody yet. People show here once they join with a link and you approve them.</p>}
    </section>
  );
}
function Change({ m, busy, run, onDone }: { m: CrewRow; busy: boolean; run: CrewDo; onDone: () => void }) {
  const [role, setRole] = useState<string>(m.standby?.role ?? ""), [party, setParty] = useState(m.standby?.party ?? ""), [topic, setTopic] = useState(m.standby?.topic ?? "");
  const [lead, setLead] = useState(m.access === "lead"), [leads, setLeads] = useState(m.leads ?? "");
  const [place, setPlace] = useState(m.place), [device, setDevice] = useState(m.device), [stops, setStops] = useState(m.stops);
  return (
    <div className="mt-3 space-y-2 rounded-lg bg-paper p-3">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`What ${m.name} can do`}>{CREW_ACCESS.map((a) => <button key={a.id} type="button" role="radio" aria-checked={lead ? a.id === "lead" : m.access === a.id} disabled={busy} onClick={() => { setLead(a.id === "lead"); if (a.id !== "lead") void run(m.uid, { action: "member", uid: m.uid, do: "access", access: a.id }); }} className={pill(lead ? a.id === "lead" : m.access === a.id)}>{a.label}</button>)}</div>
      {lead && <StatePick value={leads} onChange={(s) => { setLeads(s); if (s) void run(m.uid, { action: "member", uid: m.uid, do: "access", access: "lead", leads: s }); }} />}
      <label className="block text-xs font-bold">Place<input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={60} className={`${field} mt-1 font-normal`} /></label>
      <label className="block text-xs font-bold">Device tag<input value={device} onChange={(e) => setDevice(e.target.value)} maxLength={40} placeholder="e.g. LAG-014, phone and tripod" className={`${field} mt-1 font-normal`} /></label>
      <label className="block text-xs font-bold">Planned stops<input value={stops} onChange={(e) => setStops(e.target.value)} maxLength={200} placeholder="e.g. 08:30 Unit 019 Mushin, 11:00 Yaba" className={`${field} mt-1 font-normal`} /></label>
      <div className="grid gap-2 sm:grid-cols-2" data-standby-edit>
        <label className="block text-xs font-bold">On standby as<select value={role} onChange={(e) => setRole(e.target.value)} className={`${field} mt-1 font-normal`}><option value="">Not on standby</option>{STANDBY_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
        {role === "party" && <label className="block text-xs font-bold">Party<input value={party} onChange={(e) => setParty(e.target.value)} maxLength={PARTY_MAX} className={`${field} mt-1 font-normal`} /></label>}
        {role && <label className="block text-xs font-bold">What they cover, or when<input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={TOPIC_MAX} placeholder="e.g. Results and turnout, from 2 PM" className={`${field} mt-1 font-normal`} /></label>}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void run(m.uid, { action: "member", uid: m.uid, do: "details", place, device, stops }).then((r) => (r ? run(m.uid, { action: "member", uid: m.uid, do: "standby", role, party, topic }) : null)).then((r) => { if (r) onDone(); })} className="btn-primary !px-4 !py-2 text-xs">Save</button>
        <button type="button" disabled={busy} onClick={() => { if (confirm(`Take ${m.name} out of your team?`)) void run(m.uid, { action: "member", uid: m.uid, do: "out" }); }} className="text-xs text-crimson underline">Take out of the team</button>
      </div>
    </div>
  );
}
