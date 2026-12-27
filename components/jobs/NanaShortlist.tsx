"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { jobsApi } from "./useAuthUser";
import {
  covers, FREE_MONTHLY, GROUPS, GROUP_LABEL, groupOf,
  type Bill, type Group, type RunResult, type ShortlistKind, type ShortlistPerson, type ShortlistState,
} from "@/lib/shortlist";

// Shortlist with Nana-HR (lib/shortlist.ts), above a job's applications: on Your jobs for an organisation's hiring team, and on the
// hiring board for #NotesApp's own roles. HR ticks the must-haves, Nana-HR reads each application against what the job asks for, and
// whoever shows them all is listed first, by the day they applied. Only a person presses Shortlist, which moves the applicant on as the
// status menu does. Everyone else stays in a group that says why, so nobody drops out of sight.
const btn = "rounded-full bg-crimson px-4 py-2 font-ui text-xs font-semibold text-paper hover:bg-crimson-bright disabled:opacity-50";
const ghost = "rounded-full border border-rule px-3 py-1.5 font-ui text-xs font-semibold hover:border-crimson disabled:opacity-50";
const PAGE = 20;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
const naira = (kobo: number) => `₦${Math.ceil(kobo / 100).toLocaleString("en-NG")}`;
const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "application" : "applications"}`;
const BLURB: Record<Group, string> = {
  every: "Nana-HR can be wrong, so read the application before you decide.",
  some: "Their words show some of the must-haves. What's missing may just not be written down.",
  none: "They aren't turned down: they didn't write about the must-haves. Give them a read too.",
  yours: "Nana-HR couldn't check these, so they're yours to read.",
};

// What a run will use, in a line.
function BillLine({ bill, toRead, org }: { bill: Bill; toRead: number; org: string }) {
  if (!toRead || bill.mode === "team") return null;
  const short = (bill.mode === "plan" && bill.estKobo > bill.leftKobo) || (bill.mode === "free" && toRead > bill.freeLeft); // not all of it is covered
  let text: React.ReactNode = null;
  if (bill.mode === "own") text = <>this uses {org}&apos;s own connected AI account.</>;
  else if (bill.mode === "plan") text = <>about {naira(bill.estKobo)} for {people(toRead)}. {org} has {naira(bill.leftKobo)} left until {day(bill.resets)}{bill.creditKobo > 0 ? `, and ${naira(bill.creditKobo)} of Nana credit` : ""}.</>;
  else if (bill.mode === "free") {
    const over = Math.max(0, toRead - bill.freeLeft);
    text = <>{bill.freeLeft || "none"} of this month&apos;s {FREE_MONTHLY} free applications left.{over > 0 && <> {bill.freeLeft ? "The other" : "These"} {over.toLocaleString("en-GB")} need about {naira(bill.estKobo)} of Nana credit ({org} has {naira(bill.creditKobo)}), or wait for {FREE_MONTHLY} more on {day(bill.resets)}.</>}</>;
  }
  return (
    <p className="mt-3 rounded-lg bg-field p-3 text-xs text-ink"><strong>Nana allowance:</strong> {text}{short && <> To add credit, open <Link href="/nana#credit" className="text-crimson underline">Nana credit</Link> signed in as {org}{bill.mode === "free" ? <>, or <Link href="/pricing" className="text-crimson underline">see the plans</Link></> : null}.</>}</p>
  );
}

export function NanaShortlist({ user, kind, jobId, onShortlist, onRead }: {
  user: User; kind: ShortlistKind; jobId: string;
  onShortlist: (applicationId: string) => Promise<unknown>; // moves them to Shortlisted, as the status menu does (they're told)
  onRead: (applicationId: string) => void; // brings their application into view
}) {
  const [state, setState] = useState<ShortlistState | null>(null);
  const [view, setView] = useState<"closed" | "must" | "list">("closed");
  const [must, setMust] = useState<string[]>([]);
  const [group, setGroup] = useState<Group>("every");
  const [why, setWhy] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [progress, setProgress] = useState<{ read: number; of: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const pause = useRef(false);
  const head = useRef<HTMLHeadingElement>(null);
  const url = "/api/applications/shortlist";

  const load = useCallback(async () => {
    const s = await jobsApi<ShortlistState>(user, `${url}?kind=${kind}&id=${encodeURIComponent(jobId)}`);
    setState(s);
    return s;
  }, [user, kind, jobId]);
  useEffect(() => { load().then((s) => setMust(s.must ?? s.ask)).catch((e) => setMsg(e instanceof Error ? e.message : "Couldn't load the shortlist")); }, [load]);
  useEffect(() => () => { pause.current = true; }, []); // leaving the page stops after the batch being read
  useEffect(() => { if (view !== "closed") head.current?.focus({ preventScroll: true }); }, [view]);

  async function run() {
    setBusy(true); setMsg(""); pause.current = false;
    const runId = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      await jobsApi(user, url, { action: "must", kind, id: jobId, must });
      const of = state ? covers(state.bill, state.toRead).n : 0; // what's paid for: the rest wait
      let read = 0;
      if (of) {
        setProgress({ read: 0, of });
        for (;;) {
          const r = await jobsApi<RunResult>(user, url, { action: "run", kind, id: jobId, runId });
          read += r.read;
          setProgress({ read, of: Math.max(of, read) });
          if (r.stopped) { setMsg(r.stopped); break; }
          if (!r.left || pause.current) break;
          if (!r.read) { setMsg("Nana-HR stopped before the end. Press the button to carry on: what she has read is kept."); break; }
        }
      }
    } catch (e) { setMsg(e instanceof Error ? e.message : "Nana-HR couldn't do that just now"); }
    const s = await load().catch(() => null);
    if (s?.people.some((p) => p.check)) { setGroup("every"); setShown(PAGE); setView("list"); }
    setProgress(null); setBusy(false);
  }
  async function shortlist(p: ShortlistPerson) {
    setBusy(true); setMsg("");
    try { await onShortlist(p.id); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that"); } finally { setBusy(false); }
  }

  if (!state) return msg ? <p className="text-xs text-red-700" role="alert">{msg}</p> : null;
  if (!state.people.length) return null;
  const now = covers(state.bill, state.toRead);
  const checkLabel = now.n >= state.toRead ? `Check ${people(state.toRead)}` : `Check ${now.about ? "about " : ""}${now.n.toLocaleString("en-GB")} of ${people(state.toRead)}`;
  const readable = state.people.filter((p) => !p.off).length;
  const done = state.people.filter((p) => p.check);
  const alert = msg && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-ink" role="status">{msg}</p>;

  if (progress) return (
    <section className="rounded-xl border border-crimson p-4" aria-live="polite">
      <p className="font-ui text-sm font-semibold text-ink">Nana-HR is reading: {progress.read.toLocaleString("en-GB")} of {people(progress.of)}</p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-field"><div className="h-full rounded-full bg-crimson" style={{ width: `${progress.of ? Math.round((progress.read / progress.of) * 100) : 0}%` }} /></div>
      <p className="mt-3 text-xs text-slate">Keep this page open. If you leave, she stops, and what she has read is kept.</p>
      <button type="button" className={`${ghost} mt-3`} onClick={() => { pause.current = true; setMsg("Paused. Press Check to carry on."); }}>Pause</button>
    </section>
  );

  if (view === "closed") return (
    <section className="rounded-xl border border-crimson p-4">
      <p className="font-ui text-sm font-semibold text-ink">Shortlist with Nana-HR</p>
      <p className="mt-1 text-xs text-slate">She reads each application against what the job asks for and shows you who to look at first. You decide.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {done.length > 0 && <button type="button" className={btn} onClick={() => { setMsg(""); setView("list"); }}>See the shortlist</button>}
        {(!done.length || state.toRead > 0) && <button type="button" className={done.length ? ghost : btn} onClick={() => { setMsg(""); setView("must"); }}>{done.length ? `Check ${state.toRead.toLocaleString("en-GB")} more` : "Shortlist with Nana-HR"}</button>}
      </div>
      {alert}
    </section>
  );

  if (view === "must") return (
    <section className="rounded-xl border border-crimson p-4">
      <h4 ref={head} tabIndex={-1} className="font-display text-xl text-ink outline-none">What must they show?</h4>
      {state.ask.length === 0 ? <p className="mt-2 text-sm text-ink">Add what you&apos;re looking for to the job first: Nana-HR checks applications against it.</p> : (
        <>
          <p className="mt-1 text-xs text-slate">Tick the must-haves. Nana-HR checks the rest too, and changing these later costs nothing.</p>
          <ul className="mt-3 space-y-2">
            {state.ask.map((r) => (
              <li key={r}><label className={`flex items-start gap-2 rounded-lg border p-2.5 text-sm ${must.includes(r) ? "border-crimson bg-crimson/10" : "border-rule"}`}>
                <input type="checkbox" className="mt-1 accent-crimson" checked={must.includes(r)} onChange={(e) => setMust(e.target.checked ? state.ask.filter((x) => x === r || must.includes(x)) : must.filter((x) => x !== r))} />
                <span>{r}</span>
              </label></li>
            ))}
            {state.forPeople.map((r) => (
              <li key={r} className="rounded-lg border border-rule bg-field p-2.5 text-sm text-ink">{r}<span className="mt-0.5 block text-xs text-slate">For you to check. Nana-HR never judges age, ID or anything else about who someone is.</span></li>
            ))}
          </ul>
          <p className="mt-3 rounded-lg bg-field p-3 text-xs text-ink"><strong>What she reads:</strong> what each person wrote. She isn&apos;t given their name, picture, phone or profile, and never judges on tribe, religion, gender or age.</p>
          <p className="mt-2 rounded-lg bg-field p-3 text-xs text-ink"><strong>What she can&apos;t read:</strong> CVs behind a link. Those people get their own list, so you can open them.{state.people.length > readable && <> {people(state.people.length - readable)} {state.people.length - readable === 1 ? "is" : "are"} for people only, and in that list too.</>}</p>
          <BillLine bill={state.bill} toRead={state.toRead} org={state.org} />
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {state.ask.length > 0 && <button type="button" className={btn} disabled={busy || !must.length || (!now.n && !done.length)} onClick={() => void run()}>{now.n || !done.length ? checkLabel : "Show the list"}</button>}
        <button type="button" className={ghost} disabled={busy} onClick={() => setView(done.length ? "list" : "closed")}>Cancel</button>
      </div>
      <p className="mt-2 text-xs text-slate">Nobody is messaged, moved or turned down.</p>
      {alert}
    </section>
  );

  const chosen = state.must ?? state.ask;
  // Not read yet isn't a group of its own: they're counted under the button that reads them.
  const placed = state.people.filter((p) => p.off || p.check);
  const inGroup = (g: Group) => placed.filter((p) => groupOf(p.check, chosen) === g);
  const list = inGroup(group), every = inGroup("every").length, yours = inGroup("yours").length;
  return (
    <section className="rounded-xl border border-crimson p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 ref={head} tabIndex={-1} className="font-display text-xl text-ink outline-none">{every ? `${every.toLocaleString("en-GB")} to look at first` : "Nobody shows every must-have yet"}</h4>
        <button type="button" className={ghost} onClick={() => setView("closed")}>Hide</button>
      </div>
      <p className="mt-1 text-xs text-slate">Nana-HR read {(placed.length - yours).toLocaleString("en-GB")} of {people(state.people.length)} in full.{yours > 0 && ` ${yours.toLocaleString("en-GB")} ${yours === 1 ? "is" : "are"} yours to read.`}{state.toRead > 0 && ` ${state.toRead.toLocaleString("en-GB")} still to check.`}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
        <div>
          <ul>{GROUPS.map((g) => <li key={g} className="border-b border-rule first:border-t"><button type="button" aria-pressed={group === g} onClick={() => { setGroup(g); setShown(PAGE); setWhy(null); }} className={`flex w-full justify-between py-2 text-left text-sm ${group === g ? "font-semibold text-crimson" : "text-ink"}`}><span>{GROUP_LABEL[g]}</span><span className="font-ui font-semibold">{inGroup(g).length.toLocaleString("en-GB")}</span></button></li>)}</ul>
          <p className="mt-3 text-xs text-slate"><strong className="text-ink">Must-haves:</strong> {chosen.join("; ")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={ghost} onClick={() => { setMust(chosen); setMsg(""); setView("must"); }}>Change must-haves</button>
            {state.toRead > 0 && <button type="button" className={ghost} onClick={() => { setMust(chosen); setMsg(""); setView("must"); }}>Check {state.toRead.toLocaleString("en-GB")} more</button>}
          </div>
        </div>
        <div>
          <p className="text-xs text-slate">{BLURB[group]}</p>
          {list.length === 0 && <p className="mt-3 text-sm text-slate">{group === "every" ? "Nobody's words show all of them. Try fewer must-haves, or look at who shows some." : "Nobody here."}</p>}
          <ul className="mt-2 space-y-2">
            {list.slice(0, shown).map((p) => {
              const c = p.check;
              const first = c?.items.find((i) => i.q);
              return (
                <li key={p.id} className="rounded-lg border border-rule bg-card p-3 text-sm">
                  <p className="text-ink"><strong>{p.name}</strong> <span className="text-xs text-slate">· applied {day(p.createdAt)}{p.test ? " · test" : ""}</span></p>
                  <p className="mt-1 text-xs text-ink">{p.off ? "This one is for people only." : !c || c.unread ? "Nana-HR couldn't read this one." : group === "yours" ? "Points to a CV or a link she can't open." : c.why || (first ? `“${first.q}”` : "Nothing on what the job asks for.")}</p>
                  {c?.told && <p className="mt-1 text-[11px] text-slate">It has a line written to Nana-HR. She takes no notice of those.</p>}
                  {why === p.id && c && (
                    <ul className="mt-2 divide-y divide-rule border-y border-rule text-xs">
                      {c.items.filter((i) => state.ask.includes(i.r)).map((i) => (
                        <li key={i.r} className="py-2"><p className="font-semibold text-ink">{i.r}</p><p className={i.s === "shown" ? "text-green-800" : "text-amber-800"}>{i.s === "shown" ? "Shown" : i.s === "unclear" ? "Unclear" : "Not mentioned"}</p>{i.q && <p className="text-slate">“{i.q}”</p>}</li>
                      ))}
                      {state.forPeople.map((r) => <li key={r} className="py-2"><p className="font-semibold text-ink">{r}</p><p className="text-amber-800">For you to check</p></li>)}
                    </ul>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {p.status === "shortlisted" ? <span className="rounded-full bg-green-100 px-3 py-1.5 font-ui text-xs font-semibold text-green-800">Shortlisted</span>
                      : <button type="button" className={btn} disabled={busy} aria-label={`Shortlist ${p.name}`} onClick={() => void shortlist(p)}>Shortlist</button>}
                    {c && !c.unread && <button type="button" className={ghost} aria-expanded={why === p.id} onClick={() => setWhy(why === p.id ? null : p.id)}>{why === p.id ? "Hide why" : "See why"}</button>}
                    <button type="button" className={ghost} onClick={() => onRead(p.id)}>Read the application</button>
                    {group === "yours" && p.links.map((l, i) => <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-crimson underline">{p.links.length > 1 ? `Open link ${i + 1}` : "Open their link"}</a>)}
                  </div>
                </li>
              );
            })}
          </ul>
          {list.length > shown && <button type="button" className={`${ghost} mt-3`} onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button>}
          <p className="mt-3 text-xs text-slate">Listed by the day they applied, not by merit. Pressing Shortlist tells the applicant. A person decides: Nana-HR never ranks, turns down or messages anyone.</p>
        </div>
      </div>
      {alert}
    </section>
  );
}
