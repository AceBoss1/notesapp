"use client";
// The enrolment form (docs/ELECTION_OBSERVERS.md). It never asks for an ID number, the INEC tag, or which party anyone supports.
import { useMemo, useState } from "react";
import { field } from "@/components/community/api";
import { NIGERIAN_STATES } from "@/lib/merch";
import { CONFIRMS, LANGUAGES, ON_AIR, VOTES, allGroups, findGroups, type Observer, type OnAir, type VoteId } from "@/lib/election-observers";

const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-card text-ink"}`;
const flip = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);

export default function EnrolForm({ me, added, onSend }: { me: Observer | null; added: string[]; onSend: (b: Record<string, unknown>) => Promise<boolean> }) {
  const groups = useMemo(() => allGroups(added), [added]);
  const locked = me?.status === "chosen";
  const [q, setQ] = useState(""), [groupId, setGroupId] = useState(me?.groupId ?? ""), [groupName, setGroupName] = useState(me?.groupName ?? "");
  const [f, setF] = useState({ contactName: me?.contactName ?? "", contactEmail: me?.contactEmail ?? "", phone: me?.phone ?? "", state: me?.state ?? "", lga: me?.lga ?? "" });
  const [votes, setVotes] = useState<VoteId[]>(me?.votes ?? []), [languages, setLanguages] = useState<string[]>(me?.languages ?? ["English"]);
  const [moving, setMoving] = useState(me?.moving ?? false), [night, setNight] = useState(me?.night ?? false), [onAir, setOnAir] = useState<OnAir | "">(me?.onAir ?? "");
  const [confirms, setConfirms] = useState<string[]>(me ? CONFIRMS.map((c) => c.id) : []), [busy, setBusy] = useState(false);
  const hits = findGroups(q, groups), set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const other = groupId === "other";
  const box = `${field} mt-1 font-normal`, label = "block text-xs font-bold text-ink";
  return (
    <form className="space-y-4" data-enrol onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSend({ ...f, groupId, groupName, votes, languages, moving, night, onAir, confirms }); setBusy(false); }}>
      <fieldset disabled={locked} className="space-y-4 disabled:opacity-60">
        {groupId && !other ? (
          <div className={label}>Your observer group<div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-rule bg-card px-3 py-2 text-sm font-normal"><span className="min-w-0 break-words" data-group>{groupName}</span>{!locked && <button type="button" onClick={() => { setGroupId(""); setGroupName(""); setQ(""); }} className="shrink-0 font-semibold text-crimson underline">Change</button>}</div></div>
        ) : other ? (
          <div>
            <label className={label}>Your observer group<input value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={160} className={box} /></label>
            <p className="mt-1 text-xs text-slate">We can only choose people whose group is on INEC&apos;s list. We&apos;ll check this one. <button type="button" onClick={() => { setGroupId(""); setGroupName(""); }} className="font-semibold text-crimson underline">Search the list again</button></p>
          </div>
        ) : (
          <div>
            <label className={label}>Your observer group, from INEC&apos;s list<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type part of its name" autoComplete="off" className={box} /></label>
            {q.trim().length > 1 && (
              <ul className="mt-1 divide-y divide-rule overflow-hidden rounded-xl border border-rule bg-card text-sm">
                {hits.map((g) => <li key={g.id}><button type="button" onClick={() => { setGroupId(g.id); setGroupName(g.name); }} className="w-full px-3 py-2 text-left hover:bg-paper">{g.name}</button></li>)}
                <li><button type="button" onClick={() => { setGroupId("other"); setGroupName(q.trim()); }} className="w-full px-3 py-2 text-left font-semibold text-crimson">{hits.length ? "It isn't one of these" : "It isn't on the list"}</button></li>
              </ul>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Your group&apos;s contact person<input value={f.contactName} onChange={set("contactName")} maxLength={80} className={box} /></label>
          <label className={label}>Their work email<input value={f.contactEmail} onChange={set("contactEmail")} type="email" maxLength={200} className={box} /></label>
        </div>
        <p className="!mt-1 text-xs text-slate">Please tell them first that you&apos;re giving us this.</p>
        <div className={label}>Has your group agreed that you may speak on air?<div className="mt-1 flex flex-wrap gap-2">{ON_AIR.map((o) => <button key={o.id} type="button" aria-pressed={onAir === o.id} onClick={() => setOnAir(o.id)} className={chip(onAir === o.id)}>{o.label}</button>)}</div></div>
        <div className={label}>Which vote?<div className="mt-1 flex flex-wrap gap-2">{VOTES.map((v) => <button key={v.id} type="button" aria-pressed={votes.includes(v.id)} onClick={() => setVotes(flip(votes, v.id))} className={chip(votes.includes(v.id))}>{v.label} · {v.what}</button>)}</div></div>
        <label className={label}>State you&apos;re assigned to<select value={f.state} onChange={set("state")} className={box}><option value="">Choose a state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
      </fieldset>
      {locked && <p className="text-xs text-slate">The team chose you for this group, state and vote. Message us if one of them has changed.</p>}
      <label className={label}>Local government you&apos;re assigned to<input value={f.lga} onChange={set("lga")} maxLength={60} placeholder="e.g. Mushin" className={box} /></label>
      <label className={label}>Your phone number<input value={f.phone} onChange={set("phone")} type="tel" maxLength={30} className={box} /></label>
      <p className="!mt-1 text-xs text-slate">Only the team running the show sees it.</p>
      <div className={label}>You can report in<div className="mt-1 flex flex-wrap gap-2">{LANGUAGES.map((l) => <button key={l} type="button" aria-pressed={languages.includes(l)} onClick={() => setLanguages(flip(languages, l))} className={chip(languages.includes(l))}>{l}</button>)}</div></div>
      <div className={label}>On the day you&apos;ll be<div className="mt-1 flex gap-2"><button type="button" aria-pressed={!moving} onClick={() => setMoving(false)} className={chip(!moving)}>In one place</button><button type="button" aria-pressed={moving} onClick={() => setMoving(true)} className={chip(moving)}>On the move</button></div></div>
      <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={night} onChange={(e) => setNight(e.target.checked)} className="mt-1" />I could work at night from a collation centre</label>
      {!me && <div className="space-y-2 border-t border-rule pt-3"><p className="text-xs font-bold text-ink">Please confirm each one</p>{CONFIRMS.map((c) => <label key={c.id} className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={confirms.includes(c.id)} onChange={() => setConfirms(flip(confirms, c.id))} className="mt-1" />{c.label}</label>)}</div>}
      <button disabled={busy} className="btn-primary w-full disabled:opacity-50">{busy ? "Sending…" : me ? "Save my details" : "Enrol"}</button>
      <p className="text-center text-xs text-slate">Please don&apos;t send us your NIN, your voter&apos;s card or a picture of your INEC tag. We never ask you to pay.</p>
    </form>
  );
}
