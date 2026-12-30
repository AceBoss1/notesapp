"use client";
// Admin → Observers (docs/ELECTION_OBSERVERS.md): who enrolled, one person before choosing, where we have people, and (super admins) the
// settings. People choose; the page only sorts and shows what's missing.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  ASKS, FILTERS, LEVEL_LABEL, OBSERVERS_PATH, STEPS, VOTES, chooseProblem, coverage, deviceTag, enrolmentOpen, groupListed, inFilter, lagosTime, levelOf, markers, nextStop, nextVote, stepsDone, timeText, trained,
  type FilterId, type Observer, type ObserverAccess, type ObserverSettings, type Tone, type VoteId,
} from "@/lib/election-observers";
import { NIGERIAN_STATES } from "@/lib/merch";
import { useAdminCall } from "@/lib/useAdminCall";

export type StaffPage = { people: Observer[]; settings: ObserverSettings; log: { id: string; at: string; byEmail: string; uid?: string; what: string }[]; super: boolean };
export type StaffDo = (b: Record<string, unknown>) => Promise<boolean>;

export default function ObserversAdmin({ user }: { user: User }) {
  const call = useAdminCall(user, "/api/admin/observers");
  const [d, setD] = useState<StaffPage | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => call().then((r) => setD(r as StaffPage)).catch((e) => setErr(e.message)), [call]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <p className="mt-6 text-sm text-slate" role={err ? "alert" : "status"}>{err || "Loading…"}</p>;
  return <ObserversAdminView d={d} err={err} run={async (b) => { setErr(""); try { setD((await call(b)) as StaffPage); return true; } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); return false; } }} />;
}

const TONE: Record<Tone, string> = { good: "bg-green-100 text-green-800", wait: "bg-amber-100 text-amber-900", bad: "bg-red-700 text-white", info: "bg-sky-100 text-sky-900", plain: "bg-paper text-ink border border-rule" };
const Mark = ({ text, tone }: { text: string; tone: Tone }) => <span className={`inline-block rounded-full px-2 py-0.5 font-ui text-[11px] font-bold ${TONE[tone]}`}>{text}</span>;
const pill = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-card text-ink"}`;
const box = "min-w-0 rounded-lg border border-rule bg-card px-2 py-1.5 text-sm";

type Tab = "people" | "cover" | "settings";
export function ObserversAdminView({ d, run, err, start = "people", first }: { d: StaffPage; run: StaffDo; err: string; start?: Tab; first?: string }) {
  const [tab, setTab] = useState<Tab>(start), [who, setWho] = useState(first ?? "");
  const added = d.settings.added, one = d.people.find((p) => p.uid === who);
  const ready = d.people.filter((p) => inFilter(p, "ready", added)).length;
  const tabs: [Tab, string][] = [["people", "Who enrolled"], ["cover", "Where you have people"], ...(d.super ? [["settings", "Settings"] as [Tab, string]] : [])];
  return (
    <div className="mt-4" data-observers-admin>
      <p className="text-sm text-slate" role="status"><b className="text-ink">{d.people.length}</b> enrolled · <b className="text-ink">{ready}</b> ready to choose · enrolment is <b className="text-ink">{enrolmentOpen(d.settings) ? `open until ${lagosTime(d.settings.closesAt)}` : d.settings.open ? "closed (the date has passed)" : "closed"}</b></p>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist">{tabs.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={pill(tab === id)}>{l}</button>)}</div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      {tab === "people" && <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1fr_1fr]"><People d={d} who={who} pick={setWho} />{one ? <Person key={one.uid} o={one} added={added} run={run} close={() => setWho("")} /> : <p className="hidden rounded-xl border border-dashed border-rule p-6 text-sm text-slate lg:block">Choose someone to see their group, phone and steps.</p>}</div>}
      {tab === "cover" && <Cover d={d} pick={(uid) => { setWho(uid); setTab("people"); }} />}
      {tab === "settings" && d.super && <Settings key={JSON.stringify(d.settings)} s={d.settings} run={run} />}
      {tab === "settings" && d.log.length > 0 && <details className="mt-6 text-sm"><summary className="cursor-pointer text-slate">Decisions and changes ({d.log.length})</summary><ul className="mt-2 space-y-1">{d.log.map((l) => <li key={l.id} className="break-words text-slate">{lagosTime(l.at)} · {l.byEmail}: {l.uid ? `${d.people.find((p) => p.uid === l.uid)?.name ?? "someone who left"}: ` : ""}{l.what}</li>)}</ul></details>}
      <p className="mt-6 text-xs text-slate">Everyone&apos;s details are deleted 30 days after the last vote.</p>
    </div>
  );
}

function People({ d, who, pick }: { d: StaffPage; who: string; pick: (uid: string) => void }) {
  const [f, setF] = useState<FilterId>("all"), [state, setState] = useState(""), [lang, setLang] = useState(""), [q, setQ] = useState(""), [most, setMost] = useState(60);
  const added = d.settings.added;
  const list = useMemo(() => d.people.filter((o) => inFilter(o, f, added) && (!state || o.state === state) && (!lang || o.languages.includes(lang)) && (!q.trim() || `${o.name} ${o.groupName} ${o.lga} ${o.tag ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))), [d.people, f, state, lang, q, added]);
  const langs = useMemo(() => Array.from(new Set(d.people.flatMap((o) => o.languages))).sort(), [d.people]);
  return (
    <section aria-label="Who enrolled">
      <div className="flex flex-wrap gap-2">{FILTERS.map((x) => <button key={x.id} type="button" aria-pressed={f === x.id} onClick={() => setF(x.id)} className={pill(f === x.id)}>{x.label} {d.people.filter((o) => inFilter(o, x.id, added)).length}</button>)}</div>
      <div className="mt-2 flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, group, place or tag" aria-label="Search" className={`${box} flex-1 basis-40`} />
        <select value={state} onChange={(e) => setState(e.target.value)} aria-label="State" className={box}><option value="">Every state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select>
        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language" className={box}><option value="">Any language</option>{langs.map((l) => <option key={l}>{l}</option>)}</select>
      </div>
      <ul className="mt-3 space-y-2">
        {!list.length && <li className="rounded-xl border border-rule p-4 text-sm text-slate">{d.people.length ? "Nobody fits that." : "Nobody has enrolled yet."}</li>}
        {list.slice(0, most).map((o) => {
          const l = levelOf(o.equipment);
          return (
            <li key={o.uid}><button type="button" aria-pressed={who === o.uid} onClick={() => pick(o.uid)} className={`w-full rounded-xl border bg-card p-3 text-left ${who === o.uid ? "border-crimson" : "border-rule hover:border-crimson/50"}`}>
              <span className="flex flex-wrap items-center gap-1.5"><b className="text-sm text-ink">{o.name}</b>{markers(o, added).map((m) => <Mark key={m.text} {...m} />)}</span>
              <span className="mt-0.5 block text-xs text-slate">{[`${o.lga}, ${o.state}`, l && LEVEL_LABEL[l].toLowerCase(), o.languages.filter((x) => x !== "English").join(", "), o.moving && "on the move", o.tag].filter(Boolean).join(" · ")}</span>
            </button></li>
          );
        })}
      </ul>
      {list.length > most && <button type="button" onClick={() => setMost(most + 60)} className="mt-3 text-sm font-semibold text-crimson underline">Show more ({list.length - most})</button>}
    </section>
  );
}

function Person({ o, added, run, close }: { o: Observer; added: string[]; run: StaffDo; close: () => void }) {
  const [access, setAccess] = useState<ObserverAccess>(o.access ?? (o.groupYes?.onAir ? "reporter" : "updates")), [busy, setBusy] = useState(false), [ask, setAsk] = useState(""), [note, setNote] = useState("");
  const act = async (b: Record<string, unknown>, said = "") => { setBusy(true); setNote(""); const ok = await run({ action: "decide", uid: o.uid, ...b }); setBusy(false); if (ok) setNote(said); };
  const listed = groupListed(o, added), e = o.equipment, l = levelOf(e), done = stepsDone(o), why = chooseProblem(o, access, added), picked = o.status === "chosen";
  const Row = ({ a, b, m }: { a: string; b?: string; m: { text: string; tone: Tone } }) => <li className="flex items-start justify-between gap-3 rounded-xl border border-rule p-3"><span className="min-w-0"><b className="block text-sm text-ink">{a}</b>{b && <span className="break-words text-xs text-slate">{b}</span>}</span><Mark {...m} /></li>;
  const first = o.name.split(" ")[0];
  return (
    <section aria-label={o.name} className="rounded-xl border border-rule bg-card p-4" data-person>
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-display text-2xl text-ink">{o.name}</h2><p className="break-words text-sm text-slate">{o.groupName}</p><p className="text-sm text-slate">{o.lga}, {o.state} · {o.votes.map((v) => VOTES.find((x) => x.id === v)!.label).join(" and ")}{o.night && " · nights"}</p></div><button type="button" onClick={close} className="text-sm font-semibold text-crimson">Close</button></div>
      <ul className="mt-3 space-y-2">
        <Row a="Group is on INEC's list" m={listed ? { text: "Yes", tone: "good" } : { text: "No", tone: "bad" }} />
        <Row a="Group confirmed the name" b={o.groupYes ? `Written down ${lagosTime(o.groupYes.at)}` : "Ask the group on an address you already have for it, not only the one below"} m={o.groupYes ? { text: "Yes", tone: "good" } : { text: "Not yet", tone: "wait" }} />
        <Row a="May speak on air" b={`They said: ${o.onAir === "yes" ? "yes" : o.onAir === "notyet" ? "not yet" : "I don't know"}. Without the group's yes: updates only`} m={o.groupYes?.onAir ? { text: "Group's yes", tone: "good" } : { text: "No", tone: "plain" }} />
        <Row a="Phone" b={e ? [e.phone, `${e.mbps} Mbps`, e.power ? "power bank" : "no power bank", e.sim ? "2 SIMs" : "1 SIM"].filter(Boolean).join(" · ") : "They haven't tested it"} m={l ? { text: LEVEL_LABEL[l], tone: l === "video" ? "good" : "info" } : { text: "Not tested", tone: "wait" }} />
      </ul>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"><dt className="text-slate">Phone number</dt><dd className="text-ink">{o.phone}</dd><dt className="text-slate">Group&apos;s contact</dt><dd className="break-all text-ink">{o.contactName}, {o.contactEmail}</dd><dt className="text-slate">Languages</dt><dd className="text-ink">{o.languages.join(", ")}</dd>{o.emergency && <><dt className="text-slate">Emergency contact</dt><dd className="text-ink">{o.emergency.name}, {o.emergency.phone}</dd></>}</dl>

      {listed && !picked && o.status !== "declined" && (
        <div className="mt-4 border-t border-rule pt-3"><p className="text-xs font-bold text-ink">What their group told you</p><div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={busy} aria-pressed={o.groupYes?.onAir === true} onClick={() => { setAccess("reporter"); void act({ do: "group", yes: true, onAir: true }); }} className={pill(o.groupYes?.onAir === true)}>Yes, and they may speak on air</button>
          <button type="button" disabled={busy} aria-pressed={o.groupYes?.onAir === false} onClick={() => { setAccess("updates"); void act({ do: "group", yes: true, onAir: false }); }} className={pill(o.groupYes?.onAir === false)}>Yes, for updates only</button>
          {o.groupYes && <button type="button" disabled={busy} onClick={() => void act({ do: "group", yes: false })} className="text-sm font-semibold text-crimson underline">Take it back</button>}
        </div></div>
      )}
      {!o.joined && o.status !== "declined" && (
        <div className="mt-4 border-t border-rule pt-3"><p className="text-xs font-bold text-ink">Give access</p>
          <div className="mt-2 flex flex-wrap gap-2">{([["reporter", "Reporter"], ["updates", "Updates only"]] as const).map(([id, t]) => <button key={id} type="button" aria-pressed={access === id} onClick={() => setAccess(id)} className={pill(access === id)}>{t}</button>)}</div>
          {why && <p className="mt-2 text-sm text-ink" role="status">{why}</p>}
          {(!picked || access !== o.access) && <button type="button" disabled={busy || !!why} onClick={() => void act({ do: "choose", access }, picked ? "Access changed." : `${first} is chosen, and has been told.`)} className="btn-primary mt-3 w-full disabled:opacity-50">{picked ? "Change access" : `Choose ${first}`}</button>}
        </div>
      )}
      {picked && (
        <div className="mt-4 border-t border-rule pt-3"><p className="text-xs font-bold text-ink">Their steps{o.tag && ` · ${o.tag}`}</p>
          <ul className="mt-2 space-y-1 text-sm">{STEPS.slice(3).map((s) => <li key={s.id} className="flex justify-between gap-3"><span className="text-ink">{s.label}{s.id === "practice" && o.practice && !o.practice.doneAt && <span className="text-slate"> · {lagosTime(o.practice.at)}</span>}</span><span className={done[s.id] ? "font-semibold text-green-700" : "text-slate"}>{done[s.id] ? "Done" : s.id === "id" && o.idFailedAt ? "Not passed" : "To do"}</span></li>)}</ul>
          {trained(o.training) && !o.practice?.doneAt && <button type="button" disabled={busy} onClick={() => { if (confirm(`Did you see ${first}'s INEC tag on the practice call? Keep no picture or number of it.`)) void act({ do: "practised", tagSeen: true }); }} className="btn-ghost mt-3 w-full disabled:opacity-50">Practice call done, INEC tag seen</button>}
          {!!o.devices?.length && <p className="mt-3 text-sm text-ink">{o.devices.map((x) => `${deviceTag(o.tag!, x)} ${x.name} (${LEVEL_LABEL[x.use].toLowerCase()})`).join("; ")}</p>}
          {o.votes.map((v) => { const s = (o.stops ?? []).filter((x) => x.vote === v); return s.length ? <div key={v} className="mt-2 text-sm"><b className="text-ink">{VOTES.find((x) => x.id === v)!.label}</b><ul>{s.map((x, i) => <li key={i} className="text-slate">{timeText(x.time)} · {x.place}{x.what && ` · ${x.what}`}</li>)}</ul></div> : null; })}
        </div>
      )}
      {o.status !== "declined" && <div className="mt-4 flex flex-wrap gap-2 border-t border-rule pt-3"><select value={ask} onChange={(x) => setAsk(x.target.value)} aria-label="Ask for something missing" className={`${box} flex-1`}><option value="">Ask for something missing</option>{ASKS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select><button type="button" disabled={busy || !ask} onClick={() => void act({ do: "ask", what: ask }, `${first} has been asked, in a notification.`)} className="btn-ghost !px-4 !py-1.5 disabled:opacity-50">Ask</button></div>}
      {o.asked && <p className="mt-1 text-xs text-slate">Last asked for: {ASKS.find((a) => a.id === o.asked!.what)?.label.toLowerCase()}, {lagosTime(o.asked.at)}</p>}
      {note && <p className="mt-2 text-sm font-semibold text-green-700" role="status">{note}</p>}
      {!o.joined && <p className="mt-4 text-center text-sm">{o.status === "enrolled" ? <button type="button" disabled={busy} onClick={() => { if (confirm(`Tell ${first} they can't be taken this time?`)) void act({ do: "decline" }); }} className="font-semibold text-crimson underline">Not this time</button> : <button type="button" disabled={busy} onClick={() => { if (confirm(`Put ${first} back to choose again?`)) void act({ do: "back" }); }} className="font-semibold text-crimson underline">Put back to choose again</button>}</p>}
      {o.joined && <p className="mt-4 text-sm text-slate">{first} is on your show&apos;s team page now. Change their access or take them out there.</p>}
    </section>
  );
}

function Cover({ d, pick }: { d: StaffPage; pick: (uid: string) => void }) {
  const [vote, setVote] = useState<VoteId>(nextVote());
  const rows = coverage(d.people, d.settings, vote), wanted = rows.filter((r) => r.want > 0), full = wanted.filter((r) => r.have >= r.want).length;
  const moving = d.people.filter((o) => o.status === "chosen" && o.moving && o.votes.includes(vote)).map((o) => ({ o, s: nextStop(o.stops, vote) }));
  return (
    <div className="mt-4 grid items-start gap-6 lg:grid-cols-2" data-cover>
      <section aria-label="Coverage"><div className="flex flex-wrap items-center gap-2">{VOTES.map((v) => <button key={v.id} type="button" aria-pressed={vote === v.id} onClick={() => setVote(v.id)} className={pill(vote === v.id)}>{v.label}</button>)}<span className="text-sm text-slate">{full} of {wanted.length} have everyone you want</span></div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">{wanted.map((r) => { const p = Math.min(1, r.have / r.want); return <li key={r.state} className={`rounded-xl border p-3 ${r.have ? "border-rule bg-card" : "border-amber-400 bg-amber-50"}`}><span className="flex justify-between text-sm"><b className="text-ink">{r.state}</b><span className="text-slate">{r.have} of {r.want}</span></span><span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-rule"><span className={`block h-full ${p >= 1 ? "bg-green-600" : p >= 0.5 ? "bg-green-500" : "bg-amber-500"}`} style={{ width: `${p * 100}%` }} /></span>{!r.have && <span className="mt-1 block text-xs text-ink">Nobody yet. Ask a partner group.</span>}</li>; })}</ul></section>
      <section aria-label="On the move"><h2 className="font-ui text-base font-bold text-ink">On the move, {VOTES.find((v) => v.id === vote)!.label}</h2>
        <ul className="mt-3 space-y-2">{!moving.length && <li className="text-sm text-slate">Nobody chosen for this vote is on the move.</li>}{moving.map(({ o, s }) => <li key={o.uid}><button type="button" onClick={() => pick(o.uid)} className="flex w-full items-start justify-between gap-3 rounded-xl border border-rule bg-card p-3 text-left"><span><b className="block text-sm text-ink">{o.name}</b><span className="text-xs text-slate">{s ? `Next: ${s.place}, ${timeText(s.time)}` : "No stops yet"}</span></span>{o.tag && <span className="rounded-full bg-crimson px-2 py-0.5 font-ui text-xs font-bold text-white">{o.tag}</span>}</button></li>)}</ul>
        <p className="mt-3 text-xs text-slate">These are the stops they planned. Phones aren&apos;t tracked.</p></section>
    </div>
  );
}

const LAGOS_MS = 3_600_000;
const toInput = (iso: string) => new Date(Date.parse(iso) + LAGOS_MS).toISOString().slice(0, 16);
const fromInput = (v: string) => { const t = Date.parse(`${v}:00.000Z`); return Number.isFinite(t) ? new Date(t - LAGOS_MS).toISOString() : ""; };
function Settings({ s, run }: { s: ObserverSettings; run: StaffDo }) {
  const [closes, setCloses] = useState(toInput(s.closesAt)), [per, setPer] = useState(String(s.perState)), [states, setStates] = useState<[string, string][]>(Object.entries(s.states).map(([k, v]) => [k, String(v)]));
  const [slots, setSlots] = useState(s.slots.map((x) => ({ at: toInput(x.at), most: String(x.most) }))), [added, setAdded] = useState(s.added.join("\n")), [links, setLinks] = useState({ reporter: s.links.reporter ?? "", updates: s.links.updates ?? "" });
  const [busy, setBusy] = useState(false);
  const save = async (b: Record<string, unknown>) => { setBusy(true); await run({ action: "settings", ...b }); setBusy(false); };
  const Switch = ({ on, label, hint, flip }: { on: boolean; label: string; hint: string; flip: () => void }) => <div className="flex items-start justify-between gap-4"><span><b className="block text-sm text-ink">{label}</b><span className="text-xs text-slate">{hint}</span></span><button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={flip} className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-crimson" : "bg-rule"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-6" : "left-1"}`} /></button></div>;
  const h = "font-ui text-base font-bold text-ink", card = "rounded-xl border border-rule bg-card p-4";
  return (
    <div className="mt-4 space-y-4" data-observer-settings>
      <section className={`${card} space-y-4`}>
        <Switch on={s.open} label="Enrolment is open" hint={`Opens ${OBSERVERS_PATH} to the public. Off, the page says it isn't open yet.`} flip={() => { if (s.open || confirm("Open enrolment to the public now?")) void save({ open: !s.open }); }} />
        <Switch on={s.idCheck} label="Identity checks are on" hint="Dojah charges for each check, and only people you've chosen can start one." flip={() => { if (s.idCheck || confirm("Turn on identity checks? Dojah charges #NotesApp for each one.")) void save({ idCheck: !s.idCheck }); }} />
        <label className="flex flex-wrap items-center gap-2 text-sm text-ink">Enrolment closes<input type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} className={box} /><span className="text-xs text-slate">Lagos time</span></label>
      </section>
      <section className={card}><h2 className={h}>The show&apos;s team links</h2><p className="mt-1 text-xs text-slate">Make one link for each on <a href="/studio/team" className="font-semibold text-crimson underline">your show&apos;s team</a>, for as many people as you&apos;ll choose, and paste it here. Someone who has done every step joins with it.</p>
        {(["reporter", "updates"] as const).map((a) => <label key={a} className="mt-2 block text-xs font-bold text-ink">{a === "reporter" ? "Reporter link" : "Updates only link"}<input value={links[a]} onChange={(e) => setLinks({ ...links, [a]: e.target.value })} className={`${box} mt-1 w-full font-normal`} /></label>)}</section>
      <section className={card}><h2 className={h}>Practice call times</h2><p className="mt-1 text-xs text-slate">Observers choose one after their training. Lagos time.</p>
        <ul className="mt-2 space-y-2">{slots.map((x, i) => <li key={i} className="flex flex-wrap items-center gap-2 text-sm"><input type="datetime-local" value={x.at} aria-label={`Practice call ${i + 1}`} onChange={(e) => setSlots(slots.map((y, k) => (k === i ? { ...y, at: e.target.value } : y)))} className={box} /><input type="number" min={1} max={30} value={x.most} aria-label={`People in practice call ${i + 1}`} onChange={(e) => setSlots(slots.map((y, k) => (k === i ? { ...y, most: e.target.value } : y)))} className={`${box} w-16`} />people<button type="button" onClick={() => setSlots(slots.filter((_, k) => k !== i))} className="font-semibold text-crimson">Remove</button></li>)}</ul>
        <button type="button" onClick={() => { const last = slots[slots.length - 1]; setSlots([...slots, { at: last?.at ? new Date(Date.parse(`${last.at}:00.000Z`) + 20 * 60_000).toISOString().slice(0, 16) : "", most: last?.most ?? "3" }]); }} className="mt-2 text-sm font-semibold text-crimson underline">Add a time</button></section>
      <section className={card}><h2 className={h}>How many people you want</h2><label className="mt-2 flex items-center gap-2 text-sm text-ink">In each state and the capital<input type="number" min={0} max={200} value={per} onChange={(e) => setPer(e.target.value)} className={`${box} w-20`} /></label>
        <ul className="mt-2 space-y-2">{states.map(([k, v], i) => <li key={i} className="flex items-center gap-2 text-sm"><select value={k} aria-label={`State ${i + 1}`} onChange={(e) => setStates(states.map((y, n) => (n === i ? [e.target.value, y[1]] : y)))} className={box}>{NIGERIAN_STATES.map((n) => <option key={n}>{n}</option>)}</select><input type="number" min={0} max={200} value={v} aria-label={`People in ${k}`} onChange={(e) => setStates(states.map((y, n) => (n === i ? [y[0], e.target.value] : y)))} className={`${box} w-20`} /><button type="button" onClick={() => setStates(states.filter((_, n) => n !== i))} className="font-semibold text-crimson">Remove</button></li>)}</ul>
        <button type="button" onClick={() => setStates([...states, [NIGERIAN_STATES.find((n) => !states.some(([k]) => k === n)) ?? "Lagos", per]])} className="mt-2 text-sm font-semibold text-crimson underline">A different number for one state</button></section>
      <section className={card}><h2 className={h}>Groups INEC added later</h2><p className="mt-1 text-xs text-slate">INEC&apos;s December list of 311 is already in. Add one only after you&apos;ve seen it on INEC&apos;s own page. One to a line.</p><textarea value={added} onChange={(e) => setAdded(e.target.value)} rows={3} aria-label="Groups INEC added later" className={`${box} mt-2 w-full`} /></section>
      <button type="button" disabled={busy} onClick={() => void save({ closesAt: fromInput(closes), perState: Number(per), states: Object.fromEntries(states.map(([k, v]) => [k, Number(v)])), slots: slots.filter((x) => x.at).map((x) => ({ at: fromInput(x.at), most: Number(x.most) })), added: added.split("\n"), links })} className="btn-primary w-full disabled:opacity-50">{busy ? "Saving…" : "Save settings"}</button>
    </div>
  );
}
