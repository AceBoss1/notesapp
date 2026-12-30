"use client";
// A viewing centre's own page (docs/VIEWING_CENTRES.md): sign up, test the internet, wait for our team's yes, then the big screen and the
// volunteer's private link. The samples were approved by the owner on 30 Dec 2026. One #NotesApp account works here and everywhere.
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { capi, field } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { auth } from "@/lib/firebase";
import { CENTRES_PATH, HOLDS_MAX, PROMISES, SHOWS_ON, SPEED_CHUNK, countriesFor, countryNote, placeOf, speedText, type Centre, type CentreView, type ShowsOn } from "@/lib/viewing-centres";

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't do that.");
export type Act = (b: Record<string, unknown>) => Promise<Record<string, unknown>>;

export default function CentrePage() {
  const user = useSignedIn();
  const [v, setV] = useState<CentreView | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => capi<CentreView>("/api/election/viewing").then((r) => { setV(r); setErr(""); }).catch((e) => setErr(messageOf(e))), []);
  useEffect(() => { if (user === undefined) return; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load, user]);
  if (!v || user === undefined) return <p className="card p-6 text-sm text-slate" role="status">{err || "Opening…"}</p>;
  return <CentrePageView key={v.me ? "in" : "new"} v={v} signedIn={!!user} act={async (b) => { const r = await capi<Record<string, unknown>>("/api/election/viewing", b); await load(); return r; }} />;
}

// The download the big screen needs: a small block timed after a one-byte trip, twice, and the better of the two.
export async function testDownload(): Promise<number> {
  const get = async (q: string) => {
    const u = auth.currentUser, t = performance.now();
    const r = await fetch(`/api/election/viewing/speed${q}`, { headers: u ? { Authorization: `Bearer ${await u.getIdToken()}` } : {}, cache: "no-store" });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The speed test didn't finish. Try again.");
    const got = (await r.arrayBuffer()).byteLength;
    return { got, secs: (performance.now() - t) / 1000 };
  };
  const trip = (await get("?n=1")).secs;
  let best = 0;
  for (let i = 0; i < 2; i++) { const { got, secs } = await get(""); if (got === SPEED_CHUNK) best = Math.max(best, (got * 8) / 1_000_000 / Math.max(0.05, secs - Math.min(trip, secs * 0.8))); }
  if (!best) throw new Error("The speed test didn't finish. Try again.");
  return Math.round(best * 10) / 10;
}

export function CentrePageView({ v, signedIn, act, test = testDownload }: { v: CentreView; signedIn: boolean; act: Act; test?: () => Promise<number> }) {
  const me = v.me, next = encodeURIComponent(CENTRES_PATH);
  const [edit, setEdit] = useState(false), [err, setErr] = useState(""), [said, setSaid] = useState(""), [busy, setBusy] = useState("");
  const run = async (b: Record<string, unknown>, then = "") => {
    setErr(""); setSaid(""); setBusy(String(b.action));
    try { await act(b); setSaid(then); setEdit(false); return true; } catch (e) { setErr(messageOf(e)); return false; } finally { setBusy(""); }
  };
  if (!me && !v.open) return <div className="card p-6" data-closed><p className="font-ui text-lg font-bold text-ink">Sign-up isn&apos;t open yet</p><p className="mt-2 text-sm text-slate">This is where halls, churches, restaurants and community groups abroad will sign up to show the 2027 elections on a big screen. Please check back soon.</p></div>;
  if (!signedIn) return (
    <div className="card p-6">
      <p className="font-ui text-lg font-bold text-ink">What you&apos;ll need</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink"><li>A place that says yes, and whatever permit your city or country asks for</li><li>A projector, large TV or LED wall, with a computer joined to it and speakers</li><li>Internet of 10 Mbps or more for the full 1080p screen</li></ul>
      <Link href={`/signup?next=${next}`} className="btn-primary mt-4 flex w-full text-center">Create a free account to sign up</Link>
      <p className="mt-2 text-center text-xs text-slate">This also makes you a #NotesApp account, so one sign-in works everywhere.</p>
      <p className="mt-3 text-center text-sm">Already on #NotesApp? <Link href={`/login?next=${next}`} className="font-semibold text-crimson underline">Sign in</Link></p>
    </div>
  );
  const notes = <>{err && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}{said && <p className="mb-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{said}</p>}</>;
  if (!me || edit) return <div className="card p-6">{notes}<CentreForm me={me} nigeria={v.nigeria} busy={!!busy} onSend={(b) => run({ action: "save", ...b }, "Sent. Now test your internet below.")} />{edit && <button type="button" onClick={() => setEdit(false)} className="mt-3 w-full text-sm text-slate underline">Never mind</button>}</div>;
  if (me.status === "declined") return <div className="card p-6">{notes}<p className="font-ui text-lg font-bold text-ink">Thank you for offering</p><p className="mt-2 text-sm text-slate">We can&apos;t take this centre this time. Your details are deleted 30 days after the last vote, or now if you&apos;d rather.</p><Forget run={run} /></div>;
  const yes = me.status === "approved";
  return (
    <div className="space-y-4" data-centre>
      {notes}
      <section className="card p-6">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-display text-2xl text-ink">{me.centre}</h2><p className="text-sm text-slate">{placeOf(me)} · holds {me.holds.toLocaleString("en-GB")}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 font-ui text-xs font-bold ${yes ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>{yes ? (me.off ? "Switched off" : "Approved") : "Waiting for our team"}</span></div>
        {me.asked && <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-ink"><b>Our team asks:</b> {me.asked.text}</p>}
        {!yes && <p className="mt-3 text-sm text-slate">Someone from our team will reach you on {me.contact} for a short video call to see the room, the screen and the venue&apos;s yes. Please don&apos;t announce the centre until it&apos;s approved.</p>}
        <p className="mt-3 rounded-xl bg-paper p-3 text-sm text-ink">{countryNote(me.country)}</p>
        <button type="button" onClick={() => setEdit(true)} className="mt-3 text-sm font-semibold text-crimson underline">Change my details</button>
        {yes && <p className="mt-1 text-xs text-slate">A new name, place or person in charge is looked at again before the screen opens.</p>}
      </section>
      <Speed me={me} test={test} onSave={(mbps) => run({ action: "speed", mbps }, "Your result is saved.")} />
      {yes && (
        <section className="card p-6">
          <h2 className="font-ui text-base font-bold text-ink">The big screen</h2>
          <p className="mt-1 text-sm text-slate">Open it on the computer that&apos;s joined to your screen, signed in with this account, then press Start. Try it a day early.</p>
          {me.off ? <p className="mt-3 text-sm text-ink" role="status">Our team has switched this centre&apos;s screen off. Message us if that&apos;s a surprise.</p> : <a href={`${CENTRES_PATH}/screen`} target="_blank" rel="noreferrer" className="btn-primary mt-3 block w-full text-center" data-open-screen>Open the big screen</a>}
          <p className="mt-2 text-center text-xs text-slate">{v.live ? `On now: ${v.live.title}` : "It says the live starts here, and begins by itself."}</p>
        </section>
      )}
      {yes && <VolunteerCard me={me} ready={v.ready} busy={busy === "link"} onLink={() => run({ action: "link" })} />}
      <Forget run={run} />
    </div>
  );
}

function CentreForm({ me, nigeria, busy, onSend }: { me: Centre | null; nigeria: boolean; busy: boolean; onSend: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [f, setF] = useState({ centre: me?.centre ?? "", runBy: me?.runBy ?? "", country: me?.country ?? "", city: me?.city ?? "", holds: me ? String(me.holds) : "", contact: me?.contact ?? "" });
  const [screen, setScreen] = useState<ShowsOn | "">(me?.screen ?? ""), [speakers, setSpeakers] = useState(me?.speakers ?? false), [promises, setPromises] = useState<string[]>(me?.promises ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const box = `${field} mt-1 font-normal`, label = "block text-xs font-bold text-ink";
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-card text-ink"}`;
  return (
    <form className="space-y-4" data-centre-form onSubmit={(e) => { e.preventDefault(); void onSend({ ...f, screen, speakers, promises }); }}>
      <label className={label}>Name of the centre<input value={f.centre} onChange={set("centre")} maxLength={60} placeholder="e.g. Peckham Community Hall" className={box} /></label>
      <label className={label}>Who runs it<input value={f.runBy} onChange={set("runBy")} maxLength={80} placeholder="Your name, and your group's" className={box} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Country<select value={f.country} onChange={set("country")} className={box}><option value="">Choose a country</option>{countriesFor(nigeria || me?.country === "NG").map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <label className={label}>City or town<input value={f.city} onChange={set("city")} maxLength={40} className={box} /></label>
      </div>
      {f.country && <p className="!mt-2 rounded-xl bg-paper p-3 text-sm text-ink" data-country-note>{countryNote(f.country)}</p>}
      <label className={label}>How many people it holds<input value={f.holds} onChange={set("holds")} type="number" inputMode="numeric" min={2} max={HOLDS_MAX} className={box} /></label>
      <div className={label}>What the picture is shown on<div className="mt-1 flex flex-wrap gap-2">{SHOWS_ON.map((s) => <button key={s.id} type="button" aria-pressed={screen === s.id} onClick={() => setScreen(s.id)} className={chip(screen === s.id)}>{s.label}</button>)}<button type="button" aria-pressed={speakers} onClick={() => setSpeakers(!speakers)} className={chip(speakers)}>With speakers</button></div></div>
      <label className={label}>Phone, WhatsApp or email<input value={f.contact} onChange={set("contact")} maxLength={80} className={box} /></label>
      <p className="!mt-1 text-xs text-slate">Only our team sees it.</p>
      <div className="space-y-2 border-t border-rule pt-3">{PROMISES.map((p) => <label key={p.id} className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={promises.includes(p.id)} onChange={() => setPromises(promises.includes(p.id) ? promises.filter((x) => x !== p.id) : [...promises, p.id])} className="mt-1" />{p.text}</label>)}</div>
      <button disabled={busy} className="btn-primary w-full disabled:opacity-50">{busy ? "Sending…" : me ? "Save" : "Ask to be a viewing centre"}</button>
      <p className="text-center text-xs text-slate">People online see your city, never your address. A viewing centre isn&apos;t a polling place or part of INEC.</p>
    </form>
  );
}

function Speed({ me, test, onSave }: { me: Centre; test: () => Promise<number>; onSave: (mbps: number) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <section className="card p-6" data-speed>
      <h2 className="font-ui text-base font-bold text-ink">Your internet</h2>
      {me.mbps !== undefined ? <p className="mt-1 text-sm text-ink"><b>{me.mbps} Mbps.</b> {speedText(me.mbps)}.</p> : <p className="mt-1 text-sm text-slate">Test it at the centre, on the computer you&apos;ll use. It takes a few seconds and about 4 MB.</p>}
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await onSave(await test()); } catch (e) { setErr(messageOf(e)); } finally { setBusy(false); } }} className="mt-3 rounded-full border border-rule px-4 py-2 font-ui text-sm font-semibold text-ink disabled:opacity-50">{busy ? "Testing…" : me.mbps !== undefined ? "Test again" : "Test my internet"}</button>
    </section>
  );
}

function VolunteerCard({ me, ready, busy, onLink }: { me: Centre; ready: boolean; busy: boolean; onLink: () => Promise<boolean> }) {
  const [copied, setCopied] = useState(false), [sure, setSure] = useState(false);
  const path = `${CENTRES_PATH}/volunteer/${me.code}`;
  return (
    <section className="card p-6" data-volunteer-card>
      <h2 className="font-ui text-base font-bold text-ink">Your volunteer</h2>
      <p className="mt-1 text-sm text-slate">One person, aged 18 or over, who brings people at your centre into the live with their phone. It can be you. A centre without one just watches.</p>
      {!ready ? <p className="mt-3 text-sm text-ink" role="status">The show isn&apos;t ready for volunteers yet. Look here again soon.</p>
        : !me.code ? <button type="button" disabled={busy} onClick={() => void onLink()} className="btn-primary mt-3 w-full disabled:opacity-50">Make the volunteer&apos;s link</button>
        : (
          <>
            {me.volunteer && <p className="mt-3 text-sm text-ink"><b>{me.volunteer.name}</b> {me.volunteer.status === "in" ? "is your volunteer." : "asked to volunteer. The show's team will approve them."}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {!me.volunteer && <button type="button" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}${path}`).then(() => setCopied(true)).catch(() => {})} className="rounded-full bg-crimson px-4 py-2 font-ui text-sm font-semibold text-white">{copied ? "Copied" : "Copy the link to send"}</button>}
              {!me.volunteer && <Link href={path} className="rounded-full border border-rule px-4 py-2 font-ui text-sm font-semibold text-ink">I&apos;ll do it myself</Link>}
              {!sure ? <button type="button" onClick={() => setSure(true)} className="px-2 py-2 text-sm text-crimson underline">Make a new link</button>
                : <button type="button" disabled={busy} onClick={() => { setCopied(false); setSure(false); void onLink(); }} className="rounded-full bg-red-700 px-4 py-2 font-ui text-sm font-semibold text-white">Yes: stop the old link{me.volunteer ? `, and ${me.volunteer.name} stops volunteering` : ""}</button>}
            </div>
          </>
        )}
    </section>
  );
}

function Forget({ run }: { run: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [sure, setSure] = useState(false);
  return <p className="text-center text-xs text-slate">{sure ? <><button type="button" onClick={() => void run({ action: "forget" })} className="font-semibold text-red-700 underline">Yes, delete my centre now</button> · <button type="button" onClick={() => setSure(false)} className="underline">Keep it</button></> : <button type="button" onClick={() => setSure(true)} className="mt-3 underline">Take my centre back and delete its details</button>}</p>;
}
