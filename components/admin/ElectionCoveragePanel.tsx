"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  ELECTION_DATES_MAX, ELECTION_DAYS_MAX, ELECTION_GROUP_MEMBERS_MAX, ELECTION_KIND_LABEL, ELECTION_MODS_MAX, electionActive, electionStatus,
  type ElectionCoverage, type ElectionEntry,
} from "@/lib/election-coverage";
import { GROUP_MEMBERS_MAX } from "@/lib/messages-rules";
import { PRO_BACKSTAGE_MAX, PRO_ON_AIR_MAX, ROOM_LISTENERS_CEILING, ROOM_MODS_MAX, type RoomSettings } from "@/lib/rooms";
import { LINE_MAX } from "@/lib/studio-crew";
import { CHANNEL_NAME, CROWD_CHANNELS, CROWD_MAX, type CrowdLinks } from "@/lib/crowd";
import { DEFAULT_PROMOS, OWN_PROMOS_MAX, PROMO, PROMO_IDS, type CrowdPromos } from "@/lib/crowd-promos";
import { ELECTION_SAVE_HOURS } from "@/lib/live-recording";
import { youtubeVideoId } from "@/lib/platform-comments";
import { ELECTION_PATH } from "@/lib/election-page";
import type { CrowdReady } from "@/lib/crowd-server";
import TubePlayer from "@/components/crowd/TubePlayer";

type LogRow = { id: string; at: string; byEmail: string; what: string };
type Res = { coverage: ElectionCoverage; log: LogRow[]; usual?: Pick<RoomSettings, "videoBudgetMinutes" | "relayListeners" | "hostAwayMinutes">; recordingHours?: number; standby?: string; ready?: CrowdReady; tubeSays?: string };
type Row = { name: string; from: string; until: string }; // from and until as <input type="datetime-local"> has them, in Lagos time

// Dates are typed and shown in Lagos time (UTC+1, no summer time), wherever the admin is.
const LAGOS_MS = 3_600_000;
const toInput = (iso: string) => new Date(Date.parse(iso) + LAGOS_MS).toISOString().slice(0, 16);
const fromInput = (v: string) => { const t = Date.parse(`${v}:00.000Z`); return Number.isFinite(t) ? new Date(t - LAGOS_MS).toISOString() : ""; };
const n = (x: number) => x.toLocaleString("en-GB");

// Admin → Election coverage (lib/election-coverage.ts): the switch, the dates, the list and what the list changes. The sample was approved
// by the owner on 30 Dec 2026.
export default function ElectionCoveragePanel({ user }: { user: User }) {
  const [res, setRes] = useState<Res | null>(null);
  const [dates, setDates] = useState<Row[]>([]);
  const [what, setWhat] = useState("");
  const [links, setLinks] = useState<CrowdLinks>({});
  const [linkMsg, setLinkMsg] = useState("");
  const [promos, setPromos] = useState<CrowdPromos>(DEFAULT_PROMOS);
  const [promoMsg, setPromoMsg] = useState("");
  const [tube, setTube] = useState("");
  const [tubeMsg, setTubeMsg] = useState("");
  const [savesMsg, setSavesMsg] = useState("");
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (body?: Record<string, unknown>) => {
    const r = await fetch("/api/admin/election", {
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}), headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" },
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    setRes((old) => ({ ...old, ...(j as Res) }) as Res);
    if (!body || body.action === "tube") { const id = (j as Res).coverage.tube?.id; setTube(id ? `https://youtu.be/${id}` : ""); }
    if (!body || body.action === "links") setLinks((j as Res).coverage.links ?? {});
    if (!body || body.action === "promos") setPromos((j as Res).coverage.promos ?? DEFAULT_PROMOS);
    if (!body || body.action === "save") setDates((j as Res).coverage.dates.map((d) => ({ name: d.name, from: toInput(d.from), until: toInput(d.until) })));
    return j as Res;
  }, [user]);
  useEffect(() => { call().catch((e) => { setBad(true); setMsg(e.message); }); }, [call]);

  const act = (body: Record<string, unknown>, done: string, then?: () => void) => {
    setBusy(true); setMsg(""); setBad(false);
    call(body).then(() => { setMsg(done); then?.(); }).catch((e) => { setBad(true); setMsg(e.message); }).finally(() => setBusy(false));
  };
  const forCrowd = (body: Record<string, unknown>, done: string, say = setLinkMsg) => {
    setBusy(true); say("");
    call(body).then(() => say(done)).catch((e) => say(e.message)).finally(() => setBusy(false));
  };
  const saveTube = (on: boolean) => {
    setBusy(true); setTubeMsg("");
    call({ action: "tube", on, link: tube }).then((j) => setTubeMsg(on ? j.tubeSays || "The crowd is on YouTube's player." : "The crowd is on our own player.")).catch((e) => setTubeMsg(e.message)).finally(() => setBusy(false));
  };
  const saveSaves = (on: boolean) => {
    setBusy(true); setSavesMsg("");
    call({ action: "saves", on }).catch((e) => setSavesMsg(e.message)).finally(() => setBusy(false));
  };
  const save = (on?: boolean) => act({ action: "save", ...(on === undefined ? {} : { on }), dates: dates.map((d) => ({ name: d.name, from: fromInput(d.from), until: fromInput(d.until) })) },
    on === undefined ? "Dates saved." : on ? "Election coverage is on." : "Election coverage is off.");
  const setDate = (i: number, patch: Partial<Row>) => setDates(dates.map((d, k) => (k === i ? { ...d, ...patch } : d)));

  if (!res) return <p className="mt-6 text-sm text-slate" role={bad ? "alert" : "status"}>{msg || "Loading…"}</p>;
  const c = res.coverage, usual = res.usual;
  const gets: [string, string, string][] = [
    ["Video minutes in a live", usual ? n(usual.videoBudgetMinutes) : "", "No limit"],
    ["How long one live can run", usual ? `Recording stops at ${res.recordingHours} hours` : "", "Until the dates end"],
    ["While its host is away", usual ? `Ends after ${n(usual.hostAwayMinutes)} minutes` : "", "Carries on"],
    ["People in the waiting line", n(LINE_MAX), "No limit"],
    ["In the live itself at once", usual ? n(usual.relayListeners) : "", n(ROOM_LISTENERS_CEILING)],
    ["On the page anyone can watch", "", n(CROWD_MAX)],
    ["Producers and moderators in a live", n(ROOM_MODS_MAX), n(ELECTION_MODS_MAX)],
    ["People in a group", n(GROUP_MEMBERS_MAX), n(ELECTION_GROUP_MEMBERS_MAX)],
    ["On screen at once", `${PRO_ON_AIR_MAX}, and ${PRO_BACKSTAGE_MAX} backstage`, `${PRO_ON_AIR_MAX}, and ${PRO_BACKSTAGE_MAX} backstage`],
  ];
  const field = "min-w-0 rounded border border-rule bg-card px-2 py-1.5 text-sm";
  return (
    <div className="mt-6 space-y-8">
      <section className="rounded-lg border border-rule bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4">
          <p className="font-semibold text-ink" id="election-switch">Election coverage is {c.on ? "on" : "off"}</p>
          <button type="button" role="switch" aria-checked={c.on} aria-labelledby="election-switch" disabled={busy} onClick={() => save(!c.on)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${c.on ? "bg-crimson" : "bg-rule"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${c.on ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <p className={`mt-1 text-sm ${electionActive(c) ? "font-semibold text-crimson" : "text-slate"}`} role="status">{electionStatus(c)}</p>
        <ul className="mt-4 space-y-3">
          {dates.map((d, i) => (
            <li key={i} className="grid gap-2 border-t border-rule pt-3 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-center">
              <input value={d.name} onChange={(e) => setDate(i, { name: e.target.value })} aria-label={`Name of dates ${i + 1}`} className={field} />
              <input type="datetime-local" value={d.from} onChange={(e) => setDate(i, { from: e.target.value })} aria-label={`${d.name || "Dates"} start`} className={field} />
              <span className="text-sm text-slate">to</span>
              <input type="datetime-local" value={d.until} onChange={(e) => setDate(i, { until: e.target.value })} aria-label={`${d.name || "Dates"} end`} className={field} />
              <button type="button" disabled={dates.length === 1} onClick={() => setDates(dates.filter((_, k) => k !== i))} className="justify-self-start text-sm font-semibold text-crimson disabled:opacity-40">Remove</button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary disabled:opacity-50" disabled={busy} onClick={() => save()}>Save dates</button>
          {dates.length < ELECTION_DATES_MAX && <button type="button" className="btn-ghost" onClick={() => setDates([...dates, { name: "", from: "", until: "" }])}>Add dates</button>}
          <span className="text-xs text-slate">Lagos time. Each can run for at most {ELECTION_DAYS_MAX} days.</span>
        </div>
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">Who&apos;s on the list</h2>
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {!c.entries.length && <li className="py-3 text-sm text-slate">Nobody yet.</li>}
          {c.entries.map((e: ElectionEntry) => (
            <li key={`${e.kind}:${e.id}`} className="flex items-center gap-3 py-3 text-sm">
              <span className="w-16 shrink-0 rounded-full bg-paper px-2 py-0.5 text-center font-ui text-xs font-bold text-ink">{ELECTION_KIND_LABEL[e.kind]}</span>
              <span className="min-w-0 flex-1 break-words text-ink">{e.label}{e.kind === "host" && <span className="text-slate"> every live they start</span>}</span>
              <button type="button" disabled={busy} onClick={() => { if (confirm(`Take ${e.label} off the list? The usual limits come back within a minute.`)) act({ action: "remove", kind: e.kind, id: e.id }, `${e.label} is off the list.`); }} className="shrink-0 font-semibold text-crimson disabled:opacity-50">Remove</button>
            </li>
          ))}
        </ul>
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (what.trim()) act({ action: "add", what }, "Added.", () => setWhat("")); }}>
          <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="A @username, or a live's or a group's link" aria-label="Add a host, a live or a group" className={`${field} flex-1 basis-64`} />
          <button className="btn-primary disabled:opacity-50" disabled={busy || !what.trim()}>Add</button>
        </form>
        {msg && <p className={`mt-2 text-sm ${bad ? "text-crimson" : "text-slate"}`} role={bad ? "alert" : "status"}>{msg}</p>}
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">What the crowd watches</h2>
        <p className="mt-1 text-sm text-slate">On the election&apos;s page. A change reaches everyone watching in under a minute.</p>
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (c.tube?.on) saveTube(true); }}>
          <div role="radiogroup" aria-label="What the crowd watches" className="divide-y divide-rule border-y border-rule">
            {([[true, "YouTube's player", "Any number of people, and YouTube counts everyone who taps play. NotesApp keeps its own count too."], [false, "Our own player", `Up to ${n(CROWD_MAX)} people. Use this if YouTube stops.`]] as const).map(([v, t, about]) => (
              <button key={t} type="button" role="radio" aria-checked={!!c.tube?.on === v} disabled={busy} onClick={() => { if (!!c.tube?.on !== v) saveTube(v); }} className="flex w-full gap-3 py-3 text-left text-sm disabled:opacity-60">
                <span aria-hidden className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${!!c.tube?.on === v ? "border-crimson" : "border-slate"}`}>{!!c.tube?.on === v && <span className="h-2 w-2 rounded-full bg-crimson" />}</span>
                <span><b className="text-ink">{t}</b><span className="block text-slate">{about}</span></span>
              </button>
            ))}
          </div>
          <label htmlFor="tube-link" className="mt-3 block text-sm font-semibold text-ink">Our YouTube live</label>
          <div className="mt-1 flex flex-wrap gap-2">
            <input id="tube-link" value={tube} onChange={(e) => setTube(e.target.value)} placeholder="https://youtube.com/live/…" inputMode="url" className={`${field} flex-1 basis-64`} />
            {c.tube?.on && <button className="btn-primary disabled:opacity-50" disabled={busy || !tube.trim()}>Move everyone to this live</button>}
          </div>
          <p className="mt-1 text-sm text-slate">Open the live on YouTube, tap Share and paste that link. Each new YouTube live has a new one. Keep each under 12 hours, so YouTube keeps its replay.</p>
        </form>
        {tubeMsg && <p className="mt-2 text-sm text-ink" role="status">{tubeMsg}</p>}
        {youtubeVideoId(tube) && <div className="mt-3 max-w-md"><p className="mb-1 text-sm text-slate">Try it here, as viewers get it:</p><TubePlayer key={youtubeVideoId(tube)} id={youtubeVideoId(tube)!} title="Our YouTube live" onRefused={() => setTubeMsg("YouTube won't play this one on other sites. In YouTube Studio open the live, choose Edit, tick Allow embedding and save.")} /></div>}
      </section>

      <section>
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl text-ink" id="saves-switch">Saved every {ELECTION_SAVE_HOURS} hours</h2>
          <button type="button" role="switch" aria-checked={c.saves !== false} aria-labelledby="saves-switch" disabled={busy} onClick={() => saveSaves(c.saves === false)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${c.saves !== false ? "bg-crimson" : "bg-rule"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${c.saves !== false ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <p className="mt-1 text-sm text-slate">While a live on the list goes on, its last {ELECTION_SAVE_HOURS} hours go to its host&apos;s NotesCube as a public video, with a highlight on ClockIt-Na and their journal when ClockIt-Na is ticked. The live never stops for it. The host can take any of them down in NotesCube&apos;s studio. A change counts from the next recording.</p>
        {savesMsg && <p className="mt-2 text-sm text-crimson" role="alert">{savesMsg}</p>}
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">Where else it&apos;s live</h2>
        <p className="mt-1 text-sm text-slate">People see these buttons while they watch, and when NotesApp is full. Use the link that always opens what&apos;s live now, like youtube.com/@yourchannel/live. Leave one empty and its button is hidden.</p>
        <form className="mt-3 grid gap-2 sm:grid-cols-[6rem_1fr] sm:items-center" onSubmit={(e) => { e.preventDefault(); forCrowd({ action: "links", links }, "Links saved."); }}>
          {CROWD_CHANNELS.map((k) => [
            <label key={k} htmlFor={`link-${k}`} className="text-sm font-semibold text-ink">{CHANNEL_NAME[k]}</label>,
            <input key={`${k}-in`} id={`link-${k}`} value={links[k] ?? ""} onChange={(e) => setLinks({ ...links, [k]: e.target.value })} inputMode="url" className={field} />,
          ])}
          <div className="flex flex-wrap items-center gap-3 sm:col-start-2">
            <button className="btn-primary disabled:opacity-50" disabled={busy}>Save links</button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => forCrowd({ action: "check" }, "")}>Check it&apos;s ready for a crowd</button>
          </div>
        </form>
        <p className="mt-3 text-sm text-slate">The one address to share for both elections: <a href={ELECTION_PATH} target="_blank" rel="noreferrer" className="break-words font-semibold text-crimson underline">notesapp.name.ng{ELECTION_PATH}</a>. Every live on this list opens there.</p>
        {linkMsg && <p className="mt-2 text-sm text-slate" role="status">{linkMsg}</p>}
        {res.ready && (
          <ul className="mt-3 space-y-1 text-sm" role="status">
            {res.ready.why ? <li className="text-crimson">{res.ready.why}</li> : ([["Cloudflare keeps a copy for the crowd", res.ready.cached], ["New pictures reach people quickly", res.ready.fresh], ["The page can read the video", res.ready.readable]] as const).map(([t, ok]) => (
              <li key={t} className={ok ? "text-ink" : "font-semibold text-crimson"}>{ok ? "Ready: " : "Not yet: "}{t}</li>
            ))}
          </ul>
        )}
        {res.standby && <p className="mt-3 break-words text-sm text-slate">Backup page, if NotesApp is slow or down: <a href={res.standby} target="_blank" rel="noreferrer" className="text-crimson underline">{res.standby}</a>. Put it in the YouTube and Facebook descriptions. It appears once you save the links.</p>}
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">What viewers see</h2>
        <p className="mt-1 text-sm text-slate">Under the picture, never over it.</p>
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); forCrowd({ action: "promos", promos }, "Saved. Viewers see it within a minute.", setPromoMsg); }}>
          <label className="flex gap-3 border-t border-rule py-3 text-sm"><input type="checkbox" checked={promos.invite} onChange={(e) => setPromos({ ...promos, invite: e.target.checked })} className="mt-0.5 h-4 w-4 accent-crimson" /><span><b className="text-ink">Invite visitors to join</b><span className="block text-slate">Only people without an account see it, after two minutes</span></span></label>
          <h3 className="mt-3 font-ui text-sm font-bold text-ink">Our programmes</h3>
          <p className="mt-1 text-sm text-slate">They take turns during a live. Between lives, each has its own box on the election page.</p>
          {PROMO_IDS.map((k) => (
            <label key={k} className="flex gap-3 border-b border-rule py-3 text-sm"><input type="checkbox" checked={promos.show.includes(k)} onChange={(e) => setPromos({ ...promos, show: PROMO_IDS.filter((x) => (x === k ? e.target.checked : promos.show.includes(x))) })} className="mt-0.5 h-4 w-4 accent-crimson" /><span><b className="text-ink">{PROMO[k].name}</b><span className="block text-slate">{k === "challenge" || k === "valentine" ? "Says whether it's on now or coming soon by itself" : PROMO[k].line}</span></span></label>
          ))}
          <h3 className="mt-4 font-ui text-sm font-bold text-ink">Your own</h3>
          {promos.own.map((o, i) => {
            const set = (p: Partial<typeof o>) => setPromos({ ...promos, own: promos.own.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1.4fr_1fr_auto]">
                <input value={o.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="Name" aria-label={`Name of your programme ${i + 1}`} className={field} />
                <input value={o.line} onChange={(e) => set({ line: e.target.value })} maxLength={100} placeholder="One line about it" aria-label={`Line about your programme ${i + 1}`} className={field} />
                <input value={o.href} onChange={(e) => set({ href: e.target.value })} placeholder="Link on NotesApp" aria-label={`Link of your programme ${i + 1}`} className={field} />
                <button type="button" onClick={() => setPromos({ ...promos, own: promos.own.filter((_, j) => j !== i) })} className="justify-self-start text-sm font-semibold text-crimson">Remove</button>
              </div>
            );
          })}
          <p className="mt-2 text-xs text-slate">Our own programmes only. No party&apos;s or candidate&apos;s message goes here.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button className="btn-primary disabled:opacity-50" disabled={busy}>Save</button>
            {promos.own.length < OWN_PROMOS_MAX && <button type="button" className="btn-ghost" onClick={() => setPromos({ ...promos, own: [...promos.own, { name: "", line: "", href: "" }] })}>Add your own</button>}
            {promoMsg && <span className="text-sm text-slate" role="status">{promoMsg}</span>}
          </div>
        </form>
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">What they get</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead><tr className="border-b border-rule"><th className="py-2 pr-4"><span className="sr-only">Limit</span></th><th className="px-2 py-2 font-semibold">Everyone else</th><th className="px-2 py-2 font-semibold">On this list</th></tr></thead>
            <tbody>{gets.map(([a, b, d]) => <tr key={a} className="border-b border-rule"><td className="py-2 pr-4 text-ink">{a}</td><td className="px-2 py-2 text-slate">{b}</td><td className="px-2 py-2 font-semibold text-ink">{d}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-slate">A long live is recorded in parts of 11 hours. The next part starts by itself, and what goes out to YouTube and Facebook goes on with it. Teen rules, bans, consent to be recorded and moderation still apply to everyone.</p>
      </section>

      {res.log.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate">Changes ({res.log.length})</summary>
          <ul className="mt-2 space-y-1">{res.log.map((l) => <li key={l.id} className="break-words text-slate">{new Date(l.at).toLocaleString("en-GB")} · {l.byEmail}: {l.what}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
