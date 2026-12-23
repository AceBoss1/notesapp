"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import {
  AFRICA_MOBILE_USERS, COFOUNDERS, FIRST_ROUND, FOUNDERS, GATES, GATE_NOTE, HOLDERS, POOL, PERSON_LABEL, PERSON_SHORT, ROUND_NAMES, SCENARIOS, applyGates, fmtNgn, fmtPct, fmtUsd, fmtUsers, fullyDiluted, issuedShares, planPct, posFromUsers, roundMath, roundStats, runModel, runway, usersFromPos,
  type Business, type CapTable, type Company, type PersonKey, type Round,
} from "@/lib/vision";

type Payload = { viewer: PersonKey; real: PersonKey; canSwitch: boolean; people: PersonKey[]; cap: CapTable | null; emails?: Partial<Record<PersonKey, string>> };
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const field = "mt-1 block w-full rounded-lg border border-rule bg-card px-2 py-1.5 text-sm";
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 font-ui text-xs font-semibold ${on ? "border-crimson bg-crimson text-paper" : "border-rule hover:border-crimson"}`;
// A scenario to start from. The staff plan takes its size from the saved cap table once there is one.
const fresh = (k: "worst" | "base" | "vision", cap?: CapTable | null) => { const s = SCENARIOS.find((x) => x.key === k)!; return { company: { ...s.company, ...(cap ? { pool: Math.round(planPct(cap) * 10) / 10 } : {}), rounds: s.company.rounds.map((r) => ({ ...r })), classB: [true, false, false] as [boolean, boolean, boolean] }, business: { ...s.business } }; };
// The holder rows that belong to each person, so the page can focus on "you".
const ROW: Record<PersonKey, number> = { emmanuel: 0, emmanuela: 1, pearl: 2 };

function Slider({ label, value, min, max, step, show, onChange, disabled }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <label className="block text-xs text-slate">
      <span className="flex justify-between"><span>{label}</span><span className="font-mono text-ink">{show}</span></span>
      <input type="range" className="mt-1 w-full accent-crimson" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
const Tile = ({ label, value, note, ngn }: { label: string; value: string; note?: string; ngn?: string }) => (
  <div className="card p-3"><p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">{label}</p><p className="mt-1 font-display text-2xl text-ink">{value}</p>{ngn && <p className="font-mono text-xs text-slate">{ngn}</p>}{note && <p className="mt-1 text-xs text-slate">{note}</p>}</div>
);

// The owner's form for the real cap table: the share counts Carta shows, and the email each co-founder signs in with (which is what lets them in).
function CapTableForm({ cap, emails, save }: { cap: CapTable | null; emails: Partial<Record<PersonKey, string>>; save: (b: { cap: unknown; emails: unknown }) => Promise<void> }) {
  const n = (x?: number) => (x === undefined ? "" : x.toLocaleString("en-US"));
  const [f, setFields] = useState<Record<string, string>>({
    asOf: cap?.asOf ?? "", authorized: n(cap?.authorized), plan: n(cap?.plan),
    ...Object.fromEntries(FOUNDERS.map((p) => [p, n(cap?.shares[p])])), ...Object.fromEntries(COFOUNDERS.map((p) => [`${p}Email`, emails[p] ?? ""])),
  });
  const [state, setState] = useState<{ busy?: boolean; error?: string; ok?: boolean }>({});
  const input = (k: string, label: string, type = "text") => (
    <label className="block text-xs text-slate">{label}<input className={field} type={type} inputMode={type === "text" ? "numeric" : undefined} autoComplete="off" value={f[k]} onChange={(e) => { setFields({ ...f, [k]: e.target.value }); setState({}); }} /></label>
  );
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setState({ busy: true });
    try {
      await save({ cap: { asOf: f.asOf, authorized: f.authorized, plan: f.plan, shares: Object.fromEntries(FOUNDERS.map((p) => [p, f[p]])) }, emails: Object.fromEntries(COFOUNDERS.map((p) => [p, f[`${p}Email`]])) });
      setState({ ok: true });
    } catch (err) { setState({ error: (err as Error).message }); }
  };
  return (
    <details className="card mt-6 p-4" open={!cap}>
      <summary className="cursor-pointer font-ui text-sm font-semibold text-ink">Cap table from Carta <span className="font-normal text-slate">· only you can see and change this form</span></summary>
      <form onSubmit={submit} className="mt-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FOUNDERS.map((p) => <div key={p}>{input(p, `${PERSON_SHORT[p]}, shares`)}</div>)}
          {input("authorized", "Shares authorized")}
          {input("plan", "Staff option plan, shares reserved")}
          {input("asOf", "Carta date", "date")}
          {COFOUNDERS.map((p) => <div key={p}>{input(`${p}Email`, `${PERSON_SHORT[p]}'s sign-in email`, "email")}</div>)}
        </div>
        <p className="mt-3 text-xs text-slate">Saved privately, never in the code. A co-founder sees this page only when they have staff access and sign in with the email above. Leave it empty to keep them out.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary !px-5 !py-2" disabled={state.busy}>{state.busy ? "Saving…" : "Save cap table"}</button>
          {state.ok && <span className="text-sm text-green-700" role="status">Saved.</span>}
          {state.error && <span className="text-sm text-red-700" role="alert">{state.error}</span>}
        </div>
      </form>
    </details>
  );
}

// Who owns the company, fully diluted, as one bar.
const BAR = ["bg-crimson", "bg-crimson/50", "bg-amber-500", "bg-ink/20"];
function CapBar({ cap }: { cap: CapTable }) {
  const total = fullyDiluted(cap);
  const parts = [...FOUNDERS.map((p) => ({ name: PERSON_SHORT[p], n: cap.shares[p] })), { name: "Staff plan", n: cap.plan }];
  return (
    <div className="card mt-6 p-4">
      <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Who owns the company, fully diluted</p>
      <div className="mt-3 flex h-6 overflow-hidden rounded-lg" aria-hidden>{parts.map((x, i) => <span key={x.name} className={BAR[i]} style={{ width: `${(x.n / total) * 100}%` }} />)}</div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">{parts.map((x, i) => <li key={x.name} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${BAR[i]}`} aria-hidden />{x.name} <span className="font-mono">{fmtPct(x.n / total)}</span></li>)}</ul>
      <p className="mt-2 text-xs text-slate">From Carta, {new Date(`${cap.asOf}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}: {issuedShares(cap).toLocaleString("en-US")} shares issued{cap.plan > 0 ? `, plus ${cap.plan.toLocaleString("en-US")} for the staff option plan` : ""}.</p>
    </div>
  );
}

// The founders' and C-suite's slider model of the company's future. It opens focused on whoever is signed in: a founder sees their own stake, value, vote
// and cash multiple with their row highlighted. The owner can view as anyone.
export default function VisionPage() {
  const { user, loading } = useAdminAuth();
  const [as, setAs] = useState<PersonKey | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<string>("base");
  const [gates, setGates] = useState(true); // rounds stay locked until the users slider reaches their gate
  const [hold, setHold] = useState<"stake" | "valuation">("stake"); // what stays put when the raise changes
  const [{ company, business }, setM] = useState(() => fresh("base"));
  const cap = data?.cap ?? null;

  const load = useCallback(async () => {
    setError("");
    const r = await fetch(`/api/admin/vision${as ? `?as=${as}` : ""}`, { headers: { Authorization: `Bearer ${await user!.getIdToken()}` } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    setData(j);
    if (j.cap) setM((m) => ({ ...m, company: { ...m.company, pool: Math.round(planPct(j.cap) * 10) / 10 } }));
  }, [user, as]);
  useEffect(() => { if (user) load().catch((e) => setError(e.message)); }, [user, load]);

  const saveCap = async (body: { cap: unknown; emails: unknown }) => {
    const r = await fetch("/api/admin/vision", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    await load();
  };
  const setCo = (p: Partial<Company>) => { setPreset("custom"); setM((m) => ({ ...m, company: { ...m.company, ...p } })); };
  const setBiz = (p: Partial<Business>) => { setPreset("custom"); setM((m) => ({ ...m, business: { ...m.business, ...p } })); };
  const setRound = (i: number, p: Partial<Round>) => setCo({ rounds: company.rounds.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  // Raise, share sold and post-money are linked: post-money = raise / share sold. Changing the raise keeps the share sold (or the valuation, as chosen above);
  // changing the share sold recalculates the post-money; changing the post-money recalculates the share sold.
  const editRaise = (i: number, raise: number) => { const r = company.rounds[i]; setRound(i, hold === "stake" && r.raise > 0 && r.post > 0 ? { raise, post: Math.round((raise * r.post) / r.raise) } : { raise }); };
  const editStake = (i: number, pct: number) => { const r = company.rounds[i]; if (pct > 0 && r.raise > 0) setRound(i, { post: Math.round((r.raise * 100) / pct) }); };

  const me = data?.viewer;
  const gated = useMemo(() => applyGates(company, business.users, gates), [company, business.users, gates]);
  const model = useMemo(() => (cap ? runModel(cap, gated.company) : null), [cap, gated]);
  const rw = useMemo(() => runway(business), [business]);
  const rmath = useMemo(() => roundMath(gated.company), [gated]);

  if (loading) return <p className="p-8 text-slate">Loading…</p>;
  if (!user) return <p className="p-8 text-slate">Admins only.</p>;

  const fx = business.fx || 1333;
  const ngn = (usd: number) => fmtNgn(usd * fx);
  // Dollar amounts with the naira under them, in a table cell.
  const money = (usd: number) => <><div>{fmtUsd(usd)}</div><div className="text-[10px] font-normal text-slate">{ngn(usd)}</div></>;
  const mine = me ? ROW[me] : undefined;
  const lastStage = model?.last;
  const finalValue = model?.finalValue ?? 0;
  const notes: { tone: string; text: string }[] = [];
  if (model && lastStage && me) {
    const resv = lastStage.v[POOL];
    const eVote = lastStage.vote[0];
    if (eVote < 0.5) notes.push({ tone: "text-red-700", text: `Emmanuel holds ${fmtPct(eVote)} of the votes at the last stage. Under Delaware's default rules most decisions pass by a majority of the votes, so he could be outvoted. Class B stock or a voting agreement would change that.` });
    else notes.push({ tone: "text-green-700", text: `Emmanuel holds ${fmtPct(eVote)} of the votes at the last stage${company.dual !== "never" && company.classB[0] ? " with Class B stock. Delaware counsel must confirm the charter and any listing rules allow it" : ""}.` });
    if (me !== "emmanuel" && mine !== undefined) notes.push({ tone: "text-ink", text: `Your own vote is ${fmtPct(lastStage.vote[mine])} at the last stage: ${fmtPct(lastStage.v[mine])} of the shares${company.dual !== "never" && company.classB[mine] ? ` with ${company.V} votes each` : " with one vote each"}.` });
    if (resv > 0.2) notes.push({ tone: "text-amber-700", text: `The staff plan is ${fmtPct(resv)} of the company at the last stage. Investors usually accept 10 to 15% and push back above 20%.` });
    if (company.poolAt === "preA") notes.push({ tone: "text-amber-700", text: "The staff plan is set to appear just before Series A. Choose “Now” to match our documents." });
    if (!model.last.v.slice(FIRST_ROUND).some((x) => x > 0)) notes.push({ tone: "text-amber-700", text: "No outside round is switched on, so ownership only changes through the pool." });
  }
  if (cap && fullyDiluted(cap) >= cap.authorized) notes.push({ tone: "text-amber-700", text: `With the staff plan, ${fullyDiluted(cap).toLocaleString("en-US")} of ${cap.authorized.toLocaleString("en-US")} authorized shares are used. Angels or a funding round need more shares authorized first: ask counsel.` });
  const nextGate = company.rounds.find((r, i) => gated.locked[i]);
  if (nextGate) notes.push({ tone: "text-amber-700", text: `${nextGate.name} is locked: it needs ${fmtUsers(nextGate.users)} verified users and the business case has ${fmtUsers(business.users)}. Move the users slider or press a gate button to unlock it.` });
  company.rounds.forEach((r, i) => { const st = roundStats(r, business.conv, fx); if (r.on && !gated.locked[i] && st && st.multiple > 60 && Number.isFinite(st.multiple)) notes.push({ tone: "text-amber-700", text: `${r.name} at ${fmtUsd(r.post)} on ${fmtUsers(r.users)} users is ${Math.round(st.multiple)}× the net revenue those users bring at ${business.conv}% conversion (${fmtUsd(st.perUser)} a user). Investors will ask what justifies it.` }); });
  if (rw.surplus < 0) notes.push({ tone: "text-red-700", text: `Revenue does not cover the monthly burn at this conversion. Cash lasts ${Number.isFinite(rw.monthsWithRevenue) ? rw.monthsWithRevenue.toFixed(1) : "-"} months unless a round closes.` });
  else notes.push({ tone: "text-green-700", text: "Revenue covers the monthly burn at this conversion." });
  if (finalValue >= 1e9) notes.push({ tone: "text-amber-700", text: `A ${fmtUsd(finalValue)} (${ngn(finalValue)}) valuation is a vision case. Paper value ignores liquidation preferences and tax. Do not quote it to investors, staff or the public.` });

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <Link href="/admin/team" className="font-ui text-xs font-semibold text-crimson">← Team hub</Link>
      <h1 className="mt-2 font-display text-4xl text-ink">Vision model</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate">
        Move the sliders to see how funding rounds, the staff pool and a possible dual-class vote change what is owned and what it is worth on paper, and how long cash lasts. A planning tool for the founders and the C-suite. Not a
        forecast and not an offer of securities.
      </p>
      <div className="card mt-6 max-w-4xl p-4 text-sm text-slate">
        <p className="font-mono text-[10px] uppercase tracking-eyebrow">Why Africa, why now</p>
        <p className="mt-2">Youth drive Africa&apos;s booming mobile landscape, serving as the primary catalyst for a continent with over 650 million mobile users. That adoption surpasses the mobile user bases of both the United States and Europe. With nearly 60% of Africa&apos;s population under 25, the smartphone has become the all-in-one tool for survival, communication, creativity and income.</p>
        <p className="mt-2 text-xs">Founders&apos; figures. Source them (for example GSMA and the UN) before using them outside the company. Rounds open only at user gates: Seed at {fmtUsers(GATES.seed)} users, Series A at {fmtUsers(GATES.seriesA)}, Series B at {fmtUsers(GATES.seriesB)} (cross-country), Series C at {fmtUsers(GATES.seriesC)} (cross-continent). Series B is {Math.round((GATES.seriesB / AFRICA_MOBILE_USERS) * 100)}% of Africa&apos;s mobile users today. Series C is cross-continent (Africa, South America and Asia), so it is not measured against Africa alone.</p>
      </div>
      {error && <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>}
      {data && (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="font-ui text-xs font-semibold text-slate">Showing</span>
            <span className="rounded-full bg-crimson/10 px-3 py-1 font-ui text-xs font-semibold text-crimson">{PERSON_LABEL[data.viewer]}</span>
            {data.canSwitch && <>
              <span className="ml-2 font-ui text-xs text-slate">View as:</span>
              {data.people.map((p) => <button key={p} type="button" className={chip(data.viewer === p)} onClick={() => setAs(p === data.real ? null : p)}>{PERSON_SHORT[p]}</button>)}
            </>}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="font-ui text-xs font-semibold text-slate">Scenario</span>
            {SCENARIOS.map((s) => <button key={s.key} type="button" className={chip(preset === s.key)} onClick={() => { setPreset(s.key); setM(fresh(s.key, cap)); }}>{s.label}</button>)}
            <span className="text-xs text-slate">{SCENARIOS.find((s) => s.key === preset)?.note ?? "Custom settings"}</span>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {model && cap && lastStage && me && mine !== undefined && (<>
              <Tile label="You own today" value={fmtPct(model.snaps[0].v[mine])} note={`${cap.shares[me].toLocaleString("en-US")} of ${issuedShares(cap).toLocaleString("en-US")} shares`} />
              <Tile label="At the last stage" value={fmtPct(lastStage.v[mine])} note={`after ${lastStage.name}`} />
              <Tile label="Your paper value" value={fmtUsd(lastStage.v[mine] * model.finalValue)} ngn={ngn(lastStage.v[mine] * model.finalValue)} note="stake × last post-money" />
              <Tile label="Your voting power" value={fmtPct(lastStage.vote[mine])} note={me === "emmanuel" ? "the staff plan carries no votes" : `Emmanuel's is ${fmtPct(lastStage.vote[0])}`} />
            </>)}
          </div>

          {!cap && !data.canSwitch && <p className="card mt-2 p-4 text-sm text-slate">The cap table hasn&apos;t been added yet. The CEO adds it from Carta.</p>}
          {data.canSwitch && data.viewer === data.real && <CapTableForm key={cap?.asOf ?? "new"} cap={cap} emails={data.emails ?? {}} save={saveCap} />}
          {cap && <CapBar cap={cap} />}

          <div className="mt-8 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="card space-y-4 p-4">
              <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Company</p>
              <Slider label="Staff option plan, % fully diluted" value={company.pool} min={0} max={25} step={0.5} show={`${company.pool}%`} onChange={(n) => setCo({ pool: n })} />
              <label className="block text-xs text-slate">Staff plan created<select className={field} value={company.poolAt} onChange={(e) => setCo({ poolAt: e.target.value as Company["poolAt"] })}><option value="formation">Now (our documents)</option><option value="preA">Just before Series A</option><option value="none">No plan</option></select></label>
              {cap && <>
                <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Voting</p>
                <label className="block text-xs text-slate">Dual-class stock in effect<select className={field} value={company.dual} onChange={(e) => setCo({ dual: e.target.value as Company["dual"] })}><option value="never">Never</option><option value="last">Only at the last stage</option><option value="all">All stages</option></select></label>
                <Slider label="Class B votes per share" value={company.V} min={2} max={20} step={1} show={`${company.V}x`} onChange={(n) => setCo({ V: n })} />
                <div className="flex flex-wrap gap-3 text-xs">
                  {FOUNDERS.map((p) => PERSON_SHORT[p]).map((n, i) => <label key={n} className="flex items-center gap-1.5"><input type="checkbox" checked={company.classB[i]} onChange={(e) => { const b = [...company.classB] as Company["classB"]; b[i] = e.target.checked; setCo({ classB: b }); }} /> {n} holds Class B</label>)}
                </div>
              </>}
              <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Business case</p>
              <Slider label="Verified registered users" value={posFromUsers(business.users)} min={0} max={100} step={0.5} show={business.users.toLocaleString("en-US")} onChange={(n) => setBiz({ users: usersFromPos(n) })} />
              <div className="flex flex-wrap gap-1.5">
                {([["Seed", GATES.seed], ["A", GATES.seriesA], ["B", GATES.seriesB], ["C", GATES.seriesC]] as const).map(([l, u]) => <button key={l} type="button" className={chip(business.users >= u)} onClick={() => setBiz({ users: u })}>{l} · {fmtUsers(u)}</button>)}
              </div>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={gates} onChange={(e) => setGates(e.target.checked)} /> Lock rounds until their user gate is reached</label>
              <Slider label="Paying conversion" value={business.conv} min={0.1} max={3} step={0.05} show={`${business.conv.toFixed(2)}%`} onChange={(n) => setBiz({ conv: n })} />
              <Slider label="Monthly churn" value={business.churn} min={2} max={20} step={1} show={`${business.churn}%`} onChange={(n) => setBiz({ churn: n })} />
              <Slider label="New users arriving each month (% of today's users)" value={business.growth} min={0} max={30} step={0.5} show={`${business.growth}%`} onChange={(n) => setBiz({ growth: n })} />
              <p className="text-xs text-slate">{business.growth >= business.churn ? `Growth of ${business.growth}% a month is at or above churn (${business.churn}%), so net revenue holds or grows.` : `Growth of ${business.churn}% a month (equal to churn) would hold net revenue steady.`}</p>
              <label className="block text-xs text-slate">Monthly burn at 100,000 users (₦)<input className={field} inputMode="numeric" value={business.burn} onChange={(e) => setBiz({ burn: Number(e.target.value) || 0 })} /></label>
              <Slider label="Share of burn that grows with users" value={business.burnVar} min={0} max={100} step={5} show={`${business.burnVar}%`} onChange={(n) => setBiz({ burnVar: n })} />
              <Slider label="How fast it grows (0 fixed, 1 in step with users)" value={business.burnExp} min={0} max={1} step={0.05} show={business.burnExp.toFixed(2)} onChange={(n) => setBiz({ burnExp: n })} />
              <label className="block text-xs text-slate">One-time expansion spend (₦)<input className={field} inputMode="numeric" value={business.expansion} onChange={(e) => setBiz({ expansion: Number(e.target.value) || 0 })} /></label>
              <p className="text-xs text-slate">Burn at {business.users.toLocaleString("en-US")} users: <span className="font-mono text-ink">{naira(rw.burn)}</span> a month ({fmtUsd(rw.burn / fx)}). It never falls below the 100,000-user figure. One-time expansion spend is taken once from the 12-month cash, not every month.</p>
              <label className="block text-xs text-slate">Cash on hand (₦)<input className={field} inputMode="numeric" value={business.cash} onChange={(e) => setBiz({ cash: Number(e.target.value) || 0 })} /></label>
              <label className="block text-xs text-slate">₦ per US$<input className={field} inputMode="numeric" value={business.fx} onChange={(e) => setBiz({ fx: Number(e.target.value) || 0 })} /></label>
            </div>

            <div className="min-w-0 space-y-6">
              <div className="card overflow-x-auto p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Funding rounds (edit any value)</p>
                  <label className="flex items-center gap-2 text-xs text-slate">When I change a raise, keep
                    <select className="rounded border border-rule bg-card px-1.5 py-1 text-xs" value={hold} onChange={(e) => setHold(e.target.value as "stake" | "valuation")}><option value="stake">the share sold (post-money follows)</option><option value="valuation">the post-money</option></select>
                  </label>
                </div>
                <table className="mt-2 w-full text-xs">
                  <thead><tr className="text-left text-slate"><th className="py-1">Round</th><th>On</th><th>Raise (US$)</th><th>Share sold %</th><th>Post-money (US$)</th><th>Pool target after round %</th><th>Needs users</th></tr></thead>
                  <tbody>
                    {company.rounds.map((r, i) => (
                      <tr key={i} className="border-t border-rule">
                        <td className="py-1.5 pr-2">{i === 5 ? <input aria-label="Exit name" className={`${field} !mt-0 w-32`} value={r.name} onChange={(e) => setRound(i, { name: e.target.value })} /> : ROUND_NAMES[i]}{r.on && gated.locked[i] ? <div className="text-[10px] font-semibold text-amber-700">locked</div> : r.users > 0 && r.on ? <div className="text-[10px] font-semibold text-green-700">open</div> : null}</td>
                        <td><input type="checkbox" aria-label={`${ROUND_NAMES[i]} on`} checked={r.on} onChange={(e) => setRound(i, { on: e.target.checked })} /></td>
                        <td className="pr-2"><input aria-label={`${ROUND_NAMES[i]} raise`} className={`${field} !mt-0 w-28`} inputMode="numeric" value={r.raise} onChange={(e) => editRaise(i, Number(e.target.value) || 0)} /><div className="font-mono text-[10px] text-slate">{ngn(r.raise)}</div></td>
                        <td className="pr-2"><input aria-label={`${ROUND_NAMES[i]} share sold`} className={`${field} !mt-0 w-20`} type="number" step="any" min="0" disabled={!r.on} value={r.on && r.post > 0 ? Number(((r.raise / r.post) * 100).toFixed(2)) : 0} onChange={(e) => editStake(i, Number(e.target.value) || 0)} /></td>
                        <td className="pr-2"><input aria-label={`${ROUND_NAMES[i]} post-money`} className={`${field} !mt-0 w-32`} inputMode="numeric" value={r.post} onChange={(e) => setRound(i, { post: Number(e.target.value) || 0 })} /><div className="font-mono text-[10px] text-slate">{ngn(r.post)}</div></td>
                        <td><input aria-label={`${ROUND_NAMES[i]} pool target`} className={`${field} !mt-0 w-16`} inputMode="numeric" value={r.target} onChange={(e) => setRound(i, { target: Number(e.target.value) || 0 })} /><div className="font-mono text-[10px] text-slate">{r.on && rmath[i].t > 0 ? `top-up ${(rmath[i].t * 100).toFixed(2)}%` : "no top-up"}</div></td>
                        <td><input aria-label={`${ROUND_NAMES[i]} users needed`} className={`${field} !mt-0 w-28`} inputMode="numeric" value={r.users} onChange={(e) => setRound(i, { users: Number(e.target.value) || 0 })} />{(() => { const st = roundStats(r, business.conv, fx); return <div className="font-mono text-[10px] text-slate">{r.users > 0 ? `${GATE_NOTE[[GATES.seed, GATES.seriesA, GATES.seriesB, GATES.seriesC].indexOf(r.users) + 1] || "gate"}${st ? ` · $${st.perUser < 10 ? st.perUser.toFixed(2) : Math.round(st.perUser)}/user` : ""}` : "no gate"}</div>; })()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-slate">The last row is the exit or listing: for an IPO the raise is what the public buys; for a sale set the raise to 0 and the post-money to the price. Pool target: leave 0 for no top-up; set it (for example 15) and the model adds the shares needed to bring the pool back to that size after the round, taken from existing holders.</p>
              </div>

              {model && (
                <div className="card overflow-x-auto p-4">
                  <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Who owns what, stage by stage</p>
                  <table className="mt-2 w-full text-xs">
                    <thead><tr className="text-right text-slate"><th className="py-1 text-left">Holder</th>{model.snaps.map((s, i) => <th key={i} className="px-2">{s.name}</th>)}<th className="px-2">Paper value</th></tr></thead>
                    <tbody className="font-mono">
                      {HOLDERS.concat(company.rounds.map((r, i) => (i === 5 ? `${r.name} public float` : `${r.name} investor`))).map((h, k) => {
                        if (!model.snaps.some((s) => s.v[k] > 1e-9)) return null;
                        const own = mine === k;
                        return (
                          <tr key={k} className={`border-t border-rule text-right ${own ? "bg-crimson/10 font-bold text-crimson" : ""}`}>
                            <td className="whitespace-nowrap py-1.5 text-left font-ui">{own ? `${h} (you)` : h}</td>
                            {model.snaps.map((s, i) => <td key={i} className="px-2">{fmtPct(s.v[k])}</td>)}
                            <td className="px-2">{model.finalValue ? money(model.last.v[k] * model.finalValue) : "-"}</td>
                          </tr>
                        );
                      })}
                      <tr className="border-t-2 border-rule text-right"><td className="py-1.5 text-left font-ui">{me === "emmanuel" || mine === undefined ? "Emmanuel's voting power" : "Your voting power"}</td>{model.snaps.map((s, i) => <td key={i} className="px-2">{fmtPct(s.vote[mine ?? 0])}</td>)}<td /></tr>
                      <tr className="text-right"><td className="py-1.5 text-left font-ui">Three founders' voting power</td>{model.snaps.map((s, i) => <td key={i} className="px-2">{fmtPct(s.vote[0] + s.vote[1] + s.vote[2])}</td>)}<td /></tr>
                      <tr className="text-right"><td className="py-1.5 text-left font-ui">Post-money</td>{model.snaps.map((s, i) => <td key={i} className="px-2">{s.post ? money(s.post) : "-"}</td>)}<td /></tr>
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-slate">Paper value is stake × the last post-money. It ignores liquidation preferences, tax and shares not yet granted, so it is not what anyone would receive.</p>
                </div>
              )}

              <div className="card p-4">
                <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">Cash and runway</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Tile label="Users after 12 months" value={Math.round(rw.users12).toLocaleString("en-US")} note={`burn then ${naira(rw.burnMonth12)} a month`} />
                  <Tile label="Net revenue a month" value={naira(rw.mrr)} note={`about ${fmtUsd(rw.mrr / (business.fx || 1333))}`} />
                  <Tile label="Monthly burn at this size" value={naira(rw.burn)} note={`about ${fmtUsd(rw.burn / fx)}`} />
                  <Tile label="Left after burn, month 1" value={`${rw.surplus < 0 ? "-" : ""}${naira(Math.abs(rw.surplus))}`} note={`month 12 revenue ${naira(rw.revMonth12)}`} />
                  <Tile label="Break-even conversion" value={`${rw.breakEvenConv.toFixed(2)}%`} />
                  <Tile label="Net revenue, first 12 months" value={naira(rw.cum12)} note={`about ${fmtUsd(rw.cum12 / (business.fx || 1333))}`} />
                  <Tile label="Cash runs out" value={rw.cashOutMonth === null ? "not in 36 months" : rw.cashOutMonth === 0 ? "already" : `month ${rw.cashOutMonth}`} note={business.growth > 0 ? `with ${business.growth}% new users a month` : "payers lost to churn, none added"} />
                  <Tile label="Cash after 12 months" value={`${rw.cashAfter12 < 0 ? "-" : ""}${naira(Math.abs(rw.cashAfter12))}`} />
                  <Tile label="Runway on cash alone" value={Number.isFinite(rw.monthsOnCash) ? `${rw.monthsOnCash.toFixed(1)} months` : "-"} />
                </div>
                <p className="mt-3 text-xs text-slate">Planning case: ₦79.59 of net recurring revenue per user for each 1% of conversion, after gateway fees and the commission given up (100,000 users at 1% is ₦7,958,600 a month in month 1). Churn removes payers every month; new users arriving each month (the growth slider) add payers at the paying conversion. With no growth, a month 1 surplus can still end in negative cash after 12 months. Growth equal to churn holds net revenue steady. Burn follows the user count as it grows.</p>
              </div>

              <div className="card p-4">
                <p className="font-mono text-[10px] uppercase tracking-eyebrow text-slate">What to look at</p>
                <ul className="mt-2 space-y-2 text-sm">{notes.map((n, i) => <li key={i} className={n.tone}>{n.text}</li>)}</ul>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
