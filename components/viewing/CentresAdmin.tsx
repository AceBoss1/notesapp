"use client";
// Admin → Viewing centres (docs/VIEWING_CENTRES.md): who asked, what was checked, approving, the open screens, people asking to be taken out, and
// (super admins) the settings. People decide; the page only shows what's missing.
import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { lagosTime } from "@/lib/election-observers";
import { useAdminCall } from "@/lib/useAdminCall";
import { CENTRE_FILTERS, SCREEN_LOST_MS, SCREENS_MAX, SHOWS_ON, approveProblem, countryNote, placeOf, type Centre, type CentreSettings, type CentreStatus } from "@/lib/viewing-centres";
import type { CentresPage } from "@/lib/viewing-centres-server";

export type StaffPage = CentresPage & { super: boolean };
export type StaffDo = (b: Record<string, unknown>) => Promise<boolean>;
export default function CentresAdmin({ user }: { user: User }) {
  const call = useAdminCall(user, "/api/admin/viewing");
  const [d, setD] = useState<StaffPage | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => call().then((r) => setD(r as StaffPage)).catch((e) => setErr(e.message)), [call]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <p className="mt-6 text-sm text-slate" role={err ? "alert" : "status"}>{err || "Loading…"}</p>;
  return <CentresAdminView d={d} err={err} run={async (b) => { setErr(""); try { setD((await call(b)) as StaffPage); return true; } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); return false; } }} />;
}

const pill = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-card text-ink"}`;
const isOpen = (c: Centre, now: number) => !!c.seen && now - Date.parse(c.seen.at) < SCREEN_LOST_MS;
type Tab = "centres" | "out" | "settings";
export function CentresAdminView({ d, run, err, start = "centres", first = "", now = Date.now() }: { d: StaffPage; run: StaffDo; err: string; start?: Tab; first?: string; now?: number }) {
  const [tab, setTab] = useState<Tab>(start), [f, setF] = useState<CentreStatus>("asked"), [who, setWho] = useState(first), [q, setQ] = useState("");
  const list = d.centres.filter((c) => c.status === f && (!q.trim() || `${c.centre} ${placeOf(c)} ${c.runBy}`.toLowerCase().includes(q.trim().toLowerCase()))), one = d.centres.find((c) => c.uid === who);
  const todo = d.out.filter((o) => !o.done).length, up = d.centres.filter((c) => isOpen(c, now));
  const tabs: [Tab, string][] = [["centres", "Centres"], ["out", `Take me out${todo ? ` (${todo})` : ""}`], ...(d.super ? [["settings", "Settings"] as [Tab, string]] : [])];
  return (
    <div className="mt-4" data-centres-admin>
      <p className="text-sm text-slate" role="status">Sign-up is <b className="text-ink">{d.settings.open ? "open" : "closed"}</b> · <b className="text-ink">{up.filter((c) => c.seen!.size === "full").length}</b> of {d.settings.screens} full screens in use · <b className="text-ink">{up.filter((c) => c.seen!.size === "light").length}</b> on the lighter picture</p>
      <div className="mt-3 flex flex-wrap gap-2" role="tablist">{tabs.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={pill(tab === id)}>{l}</button>)}</div>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      {tab === "centres" && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
          <section aria-label="Centres">
            <div className="flex flex-wrap gap-2">{CENTRE_FILTERS.map((x) => <button key={x.id} type="button" aria-pressed={f === x.id} onClick={() => setF(x.id)} className={pill(f === x.id)}>{x.label} {d.centres.filter((c) => c.status === x.id).length}</button>)}</div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, city or country" aria-label="Search" className="mt-2 w-full rounded-lg border border-rule bg-card px-3 py-2 text-sm" />
            <ul className="mt-3 space-y-2">
              {!list.length && <li className="rounded-xl border border-rule p-4 text-sm text-slate">Nothing here.</li>}
              {list.map((c) => <li key={c.uid}><button type="button" aria-pressed={who === c.uid} onClick={() => setWho(c.uid)} className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left ${who === c.uid ? "border-crimson" : "border-rule hover:border-crimson/50"}`}><span className="min-w-0"><b className="block truncate text-sm text-ink">{c.centre}</b><span className="text-xs text-slate">{placeOf(c)} · {c.volunteer ? `volunteer: ${c.volunteer.name}` : c.status === "approved" ? "watching only" : `holds ${c.holds.toLocaleString("en-GB")}`}</span></span>{c.status === "approved" && <span className={`shrink-0 rounded-full px-2 py-0.5 font-ui text-[11px] font-bold ${c.off ? "bg-red-700 text-white" : isOpen(c, now) ? (c.seen!.size === "full" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900") : "border border-rule text-slate"}`}>{c.off ? "Off" : isOpen(c, now) ? (c.seen!.size === "full" ? "1080p" : "Lighter") : "Not open"}</span>}</button></li>)}
            </ul>
          </section>
          {one ? <One key={one.uid} c={one} s={d.settings} run={run} /> : <p className="hidden rounded-xl border border-dashed border-rule p-6 text-sm text-slate lg:block">Choose a centre to see its details and what to check.</p>}
        </div>
      )}
      {tab === "out" && (
        <ul className="mt-4 space-y-2" data-out-list>
          {!d.out.length && <li className="rounded-xl border border-rule p-4 text-sm text-slate">Nobody has asked to be taken out.</li>}
          {d.out.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-card p-3"><span className="min-w-0"><b className="block text-sm text-ink">{o.name} <span className="font-normal text-slate">({o.how === "audio" ? "voice only" : "face and voice"})</span></b><span className="block break-words text-xs text-slate">{o.place} · agreed {lagosTime(o.agreedAt)} · asked {lagosTime(o.at)}{o.note && ` · "${o.note}"`}</span></span>{o.done ? <span className="text-xs font-bold text-green-800">Taken out</span> : <span className="flex gap-2">{o.room && <a href={`/studio/recordings/${o.room}`} className="px-2 py-1.5 text-sm font-semibold text-crimson underline">Recordings</a>}<button type="button" onClick={() => void run({ action: "decide", do: "taken_out", id: o.id })} className={pill(true)}>They&apos;re out</button></span>}</li>)}
          <li className="text-xs text-slate">Cut them out of our replay, clips and saved moments, and out of the YouTube and Facebook copies, then press the button. They see it on their link.</li>
        </ul>
      )}
      {tab === "settings" && d.super && <Settings key={JSON.stringify(d.settings)} s={d.settings} run={run} />}
      {tab === "settings" && d.log.length > 0 && <details className="mt-6 text-sm"><summary className="cursor-pointer text-slate">Decisions and changes ({d.log.length})</summary><ul className="mt-2 space-y-1">{d.log.map((l) => <li key={l.id} className="break-words text-slate">{lagosTime(l.at)} · {l.byEmail}: {l.uid ? `${d.centres.find((c) => c.uid === l.uid)?.centre ?? "a centre that left"}: ` : ""}{l.what}</li>)}</ul></details>}
    </div>
  );
}

function One({ c, s, run }: { c: Centre; s: CentreSettings; run: StaffDo }) {
  const [busy, setBusy] = useState(false), [ask, setAsk] = useState("");
  const act = async (b: Record<string, unknown>) => { setBusy(true); const ok = await run({ action: "decide", uid: c.uid, ...b }); setBusy(false); return ok; };
  const why = approveProblem(c, s), k = c.checks ?? {};
  const tick = (what: "call" | "venue", t: string) => <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" disabled={busy} checked={!!k[what]} onChange={(e) => void act({ do: "check", what, yes: e.target.checked })} className="mt-1" /><span>{t}{k[what] && <span className="block text-xs text-slate">{k[what]}</span>}</span></label>;
  return (
    <section aria-label={c.centre} className="rounded-xl border border-rule bg-card p-4" data-one>
      <h2 className="break-words font-display text-2xl text-ink">{c.centre}</h2><p className="text-sm text-slate">{placeOf(c)} · holds {c.holds.toLocaleString("en-GB")} · {c.runBy}</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"><dt className="text-slate">Reach them on</dt><dd className="break-words text-ink">{c.contact}</dd><dt className="text-slate">Shown on</dt><dd className="text-ink">{SHOWS_ON.find((x) => x.id === c.screen)!.label}{c.speakers ? ", with speakers" : ", no speakers"}</dd><dt className="text-slate">Internet</dt><dd className="text-ink">{c.mbps !== undefined ? `${c.mbps} Mbps` : "Not tested yet"}</dd><dt className="text-slate">Where they are</dt><dd className="text-ink">{countryNote(c.country)}</dd></dl>
      <div className="mt-4 space-y-2 border-t border-rule pt-3"><p className="text-xs font-bold text-ink">What you checked</p>
        {tick("call", "Saw the room, the screen and the speakers on a video call")}{tick("venue", "Saw the venue's yes")}
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink">Run by a party or a campaign?<button type="button" disabled={busy} aria-pressed={k.party === "no"} onClick={() => void act({ do: "check", what: "party", yes: false })} className={pill(k.party === "no")}>No</button><button type="button" disabled={busy} aria-pressed={k.party === "yes"} onClick={() => void act({ do: "check", what: "party", yes: true })} className={pill(k.party === "yes")}>Yes</button></div></div>
      {c.status !== "approved" ? (
        <div className="mt-4 border-t border-rule pt-3">{why && <p className="mb-2 text-sm text-ink" role="status">{why}</p>}<div className="flex flex-wrap gap-2">{c.status === "asked" ? <><button type="button" disabled={busy || !!why} onClick={() => void act({ do: "approve" })} className="btn-primary disabled:opacity-50">Approve</button><button type="button" disabled={busy} onClick={() => void act({ do: "decline" })} className={pill(false)}>Turn down</button></> : <button type="button" disabled={busy} onClick={() => void act({ do: "back" })} className={pill(false)}>Look at it again</button>}</div></div>
      ) : <div className="mt-4 flex flex-wrap gap-2 border-t border-rule pt-3"><button type="button" disabled={busy} onClick={() => void act({ do: c.off ? "on" : "off" })} className={c.off ? pill(true) : "rounded-full bg-red-700 px-3 py-1.5 font-ui text-xs font-semibold text-white"}>{c.off ? "Switch its screen on" : "Switch its screen off now"}</button><button type="button" disabled={busy} onClick={() => void act({ do: "decline" })} className={pill(false)}>End it as a centre</button></div>}
      {c.status !== "declined" && <form className="mt-4 flex gap-2 border-t border-rule pt-3" onSubmit={(e) => { e.preventDefault(); void act({ do: "ask", text: ask }).then((ok) => { if (ok) setAsk(""); }); }}><input value={ask} onChange={(e) => setAsk(e.target.value)} maxLength={280} placeholder="Ask them something" aria-label="Ask them something" className="min-w-0 flex-1 rounded-lg border border-rule bg-card px-3 py-2 text-sm" /><button disabled={busy || !ask.trim()} className={`${pill(true)} disabled:opacity-40`}>Ask</button></form>}
      {c.asked && <p className="mt-2 text-xs text-slate">Asked {lagosTime(c.asked.at)}: {c.asked.text}</p>}
    </section>
  );
}

function Settings({ s, run }: { s: CentreSettings; run: StaffDo }) {
  const [screens, setScreens] = useState(String(s.screens)), [link, setLink] = useState(s.link);
  const Switch = ({ k, t, hint }: { k: "open" | "nigeria"; t: string; hint: string }) => <label className="flex items-center justify-between gap-4 border-b border-rule py-3"><span><b className="block text-sm text-ink">{t}</b><span className="text-xs text-slate">{hint}</span></span><input type="checkbox" role="switch" checked={s[k]} onChange={(e) => void run({ action: "settings", [k]: e.target.checked })} className="h-5 w-5" /></label>;
  return (
    <section className="mt-4 max-w-xl rounded-xl border border-rule bg-card px-4 pb-4" aria-label="Settings" data-settings>
      <Switch k="open" t="Sign-up is open" hint="Until then the page says it isn't open yet" />
      <Switch k="nigeria" t="Allow centres in Nigeria" hint="Off: Nigeria isn't on the form's country list. Movement is limited there on voting day" />
      <form className="py-3" onSubmit={(e) => { e.preventDefault(); void run({ action: "settings", screens, link }); }}>
        <label className="block text-sm font-bold text-ink">Full 1080p screens at once<input value={screens} onChange={(e) => setScreens(e.target.value)} type="number" min={0} max={SCREENS_MAX} className="mt-1 block w-32 rounded-lg border border-rule bg-card px-3 py-2 text-sm font-normal" /></label><p className="mt-1 text-xs text-slate">Each costs about 10 cents an hour for every 1080p camera on screen. Past this number, a centre gets the lighter picture. 0 gives everyone the lighter one.</p>
        <label className="mt-4 block text-sm font-bold text-ink">The show&apos;s Reporter link<input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste it from your show's team page" className="mt-1 block w-full rounded-lg border border-rule bg-card px-3 py-2 text-sm font-normal" /></label><p className="mt-1 text-xs text-slate">It says which show the centres get, and puts their volunteers in its team. Make one only for the centres, for enough people.</p>
        <button className="btn-primary mt-3">Save</button>
      </form>
    </section>
  );
}
