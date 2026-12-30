"use client";
// The volunteer at a viewing centre, on their own phone (docs/VIEWING_CENTRES.md): what they have, each person's own yes, then the waiting line.
// Nobody goes on without reading the words and ticking the box themselves, and everyone gets a link to be taken out afterwards.
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import Link from "@/components/IntentLink";
import { capi, field } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { ABOUT_MAX, CENTRES_PATH, CONSENT_TEXT, CONSENT_TICK, CONSENT_VERSION, GUEST_NAME_MAX, QUIET_TEXT, TURNS, TURN_GUESTS_MAX, outPath, turnHow, type Guest, type GuestHow, type VolunteerView } from "@/lib/viewing-centres";
import { messageOf, type Act } from "./CentrePage";

export default function VolunteerPage({ code }: { code: string }) {
  const user = useSignedIn();
  const [v, setV] = useState<VolunteerView | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => capi<VolunteerView>(`/api/election/viewing?volunteer=${encodeURIComponent(code)}`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(messageOf(e))), [code]);
  useEffect(() => { if (user === undefined) return; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 20_000); return () => clearInterval(t); }, [load, user]);
  if (!v || user === undefined) return <p className="card p-6 text-sm text-slate" role="status">{err || "Opening your link…"}</p>;
  return <VolunteerPageView v={v} code={code} signedIn={!!user} act={async (b) => { const r = await capi<Record<string, unknown>>("/api/election/viewing", { ...b, code }); await load(); return r; }} go={(id) => window.location.assign(`/live/${id}?in=1&line=1`)} />;
}

export function VolunteerPageView({ v, code, signedIn, act, go, start }: { v: VolunteerView; code: string; signedIn: boolean; act: Act; go: (id: string) => void; start?: "consent" }) {
  const [kind, setKind] = useState<(typeof TURNS)[number]["id"]>("interview"), [about, setAbout] = useState(""), [picked, setPicked] = useState<string[]>([]), [signs, setSigns] = useState(false);
  const [ask, setAsk] = useState(start === "consent"), [link, setLink] = useState<Guest | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [said, setSaid] = useState("");
  const run = async (b: Record<string, unknown>) => { setBusy(true); setErr(""); setSaid(""); try { return await act(b); } catch (e) { setErr(messageOf(e)); return null; } finally { setBusy(false); } };
  const next = encodeURIComponent(`${CENTRES_PATH}/volunteer/${code}`), c = v.centre;
  const head = <><h2 className="font-display text-2xl text-ink">{c?.name}</h2><p className="text-sm text-slate">{c?.place}</p></>;
  const note = err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>;
  if (v.why && !v.me) return <div className="card p-6">{head}<p className="mt-3 text-sm text-ink" role="status">{v.why}</p></div>;
  if (!signedIn) return (
    <div className="card p-6">{head}<p className="mt-3 text-sm text-ink">You&apos;re invited to be this viewing centre&apos;s volunteer: you bring people there into our live with your phone, each with their own yes.</p>
      <Link href={`/signup?next=${next}`} className="btn-primary mt-4 block w-full text-center">Create a free account to volunteer</Link>
      <p className="mt-2 text-center text-xs text-slate">This also makes you a #NotesApp account, so one sign-in works everywhere.</p>
      <p className="mt-3 text-center text-sm">Already on #NotesApp? <Link href={`/login?next=${next}`} className="font-semibold text-crimson underline">Sign in</Link></p></div>
  );
  if (v.status === "none") return (
    <div className="card p-6" data-take-job>{head}<ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink"><li>You&apos;re 18 or over, with a phone, earphones and good signal</li><li>Only people who read the words and say yes themselves go on air</li><li>Children are never interviewed, and the camera stays off them</li><li>You&apos;re not an INEC observer, and you never ask how anyone would vote</li></ul>{v.why ? <p className="mt-3 text-sm text-ink" role="status">{v.why}</p> : <button type="button" disabled={busy} onClick={() => void run({ action: "volunteer" })} className="btn-primary mt-4 w-full disabled:opacity-50">I&apos;ll volunteer</button>}{note}</div>
  );
  if (v.status === "asked") return <div className="card p-6">{head}<p className="mt-3 font-ui text-base font-bold text-ink" role="status">Waiting for the show&apos;s team to approve you</p><p className="mt-1 text-sm text-slate">You&apos;ll get a notification. You can close this page.</p></div>;
  if (ask) return <Consent busy={busy} err={err} onNo={() => { setErr(""); setAsk(false); }} onYes={async (g) => { const r = await run({ action: "guest", version: CONSENT_VERSION, ...g }) as Guest | null; if (r?.id) { setPicked((p) => (p.length < TURN_GUESTS_MAX ? [...p, r.id] : p)); setAsk(false); setLink(r); } }} />;
  const people = v.guests.filter((g) => picked.includes(g.id)), quietly = turnHow(people) === "audio" && people.length > 0;
  return (
    <div className="space-y-4" data-volunteer>
      <section className="card p-6">
        {head}
        {v.quiet && <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-ink" data-quiet>{QUIET_TEXT}</p>}
        {!v.live && <p className="mt-3 rounded-xl border border-rule p-3 text-sm text-ink" role="status">The show isn&apos;t live right now. You can ask people for their yes already, and join the line when it starts.</p>}
        <p className="mt-4 text-xs font-bold text-ink">What do you have?</p>
        <div className="mt-1 space-y-2" role="radiogroup" aria-label="What do you have?">{TURNS.map((t) => <button key={t.id} type="button" role="radio" aria-checked={kind === t.id} onClick={() => setKind(t.id)} className={`block w-full rounded-xl border px-3.5 py-3 text-left ${kind === t.id ? "border-crimson bg-crimson/5" : "border-rule bg-card"}`}><b className="block font-ui text-sm text-ink">{t.label}</b><span className="text-xs text-slate">{t.hint}</span></button>)}</div>
        {kind === "interview" && (
          <div className="mt-4"><p className="text-xs font-bold text-ink">Who is with you?</p>
            <ul className="mt-1 space-y-2">{v.guests.map((g) => <li key={g.id} className="flex items-center gap-3 rounded-xl border border-rule px-3 py-2"><input type="checkbox" aria-label={g.name} checked={picked.includes(g.id)} disabled={!picked.includes(g.id) && picked.length >= TURN_GUESTS_MAX} onChange={() => setPicked(picked.includes(g.id) ? picked.filter((x) => x !== g.id) : [...picked, g.id])} /><span className="min-w-0 flex-1 text-sm text-ink"><b>{g.name}</b> <span className="text-slate">{g.how === "audio" ? "voice only" : "face and voice"}</span></span><button type="button" onClick={() => setLink(g)} className="shrink-0 text-sm font-semibold text-crimson underline">Their link</button></li>)}</ul>
            <button type="button" onClick={() => { setErr(""); setAsk(true); }} className="mt-2 w-full rounded-full border border-crimson px-4 py-2.5 font-ui text-sm font-bold text-crimson" data-add-person>Hand someone the phone to say yes</button>
            {quietly && <p className="mt-2 text-xs text-slate">Someone chose their voice only, so this turn is sound only.</p>}
          </div>
        )}
        {kind === "room" && <label className="mt-4 flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={signs} onChange={(e) => setSigns(e.target.checked)} className="mt-1" />The sign is up at the door, and no children or no-camera seats are in the picture</label>}
        <label className="mt-4 block text-xs font-bold text-ink">{kind === "words" ? "The comment" : "Tell the producers what it's about"}<textarea value={about} onChange={(e) => setAbout(e.target.value)} rows={2} maxLength={ABOUT_MAX} placeholder={kind === "words" ? "What someone said, with their yes to read it out" : "e.g. A nurse who moved here last year, on following the vote from abroad"} className={`${field} mt-1 font-normal`} /></label>
        {note}{said && <p className="mt-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{said}</p>}
        <button type="button" disabled={busy || !v.live} onClick={async () => { const r = await run({ action: "turn", kind, about, guests: picked, signs }); if (!r?.id) return; if (kind === "words") { setAbout(""); setSaid("Sent to the producers."); } else go(String(r.id)); }} className="btn-primary mt-4 w-full disabled:opacity-50">{busy ? "One moment…" : kind === "words" ? "Send it" : "Join the waiting line"}</button>
      </section>
      <section className="card p-6 text-sm text-ink"><h2 className="font-ui text-base font-bold">Before you go on</h2><ul className="mt-2 list-disc space-y-1 pl-5"><li>Wear earphones, and stand away from the hall&apos;s speakers</li><li>The hall&apos;s sound goes off by itself a moment after you&apos;re on air, and comes back after</li><li>A producer talks to you backstage first, and decides who goes on air</li></ul></section>
      {link && <TheirLink g={link} onClose={() => setLink(null)} />}
    </div>
  );
}

// The person reads this and chooses, on the volunteer's phone. The box starts empty, and No is as easy as Yes.
export function Consent({ busy, err, onYes, onNo }: { busy: boolean; err: string; onYes: (g: { name: string; how: GuestHow; agree: boolean }) => Promise<void>; onNo: () => void }) {
  const [name, setName] = useState(""), [how, setHow] = useState<GuestHow | "">(""), [agree, setAgree] = useState(false);
  const opt = (id: GuestHow, t: string) => <button type="button" role="radio" aria-checked={how === id} onClick={() => setHow(id)} className={`block w-full rounded-xl border px-3.5 py-3 text-left font-ui text-sm font-bold text-ink ${how === id ? "border-crimson bg-crimson/5" : "border-rule bg-card"}`}>{t}</button>;
  return (
    <section className="card p-6" data-consent>
      <h2 className="font-display text-2xl text-ink">Would you like to be on our live?</h2>
      <p className="mt-3 text-base text-ink">{CONSENT_TEXT}</p>
      <div className="mt-4 space-y-2" role="radiogroup" aria-label="What to show">{opt("both", "My face and my voice")}{opt("audio", "My voice only")}</div>
      <label className="mt-4 block text-xs font-bold text-ink">Name to show<input value={name} onChange={(e) => setName(e.target.value)} maxLength={GUEST_NAME_MAX} placeholder="A first name is enough" autoComplete="off" className={`${field} mt-1 font-normal`} /></label>
      <label className="mt-4 flex items-start gap-2 text-base text-ink"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1.5" />{CONSENT_TICK}</label>
      {err && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={onNo} className="rounded-full border border-rule px-4 py-3 font-ui text-sm font-bold text-ink">No, thanks</button><button type="button" disabled={busy || !agree || !how || !name.trim()} onClick={() => void onYes({ name, how: how as GuestHow, agree })} className="rounded-full bg-crimson px-4 py-3 font-ui text-sm font-bold text-white disabled:opacity-40">I agree</button></div>
      <p className="mt-3 text-xs text-slate">You&apos;ll get a link to ask to be taken out of the replay and clips. We keep the name you type, your choice and the time until 6 August 2027.</p>
    </section>
  );
}

export function TheirLink({ g, onClose }: { g: Guest; onClose: () => void }) {
  const [src, setSrc] = useState(""), [copied, setCopied] = useState(false), url = `${typeof window === "undefined" ? "" : window.location.origin}${outPath(g.id)}`;
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 260, color: { dark: "#1A1210", light: "#ffffff" } }).then(setSrc).catch(() => setSrc("")); }, [url]);
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={`${g.name}'s link`} onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-card p-5 text-center text-ink" onClick={(e) => e.stopPropagation()} data-their-link>
        <p className="font-ui text-lg font-bold">{g.name}&apos;s own link</p><p className="mt-1 text-sm text-slate">Let them scan it with their phone, or send it to them. It&apos;s how they ask to be taken out later.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src && <img src={src} alt={`QR code of ${g.name}'s link`} className="mx-auto mt-3 h-52 w-52 rounded-xl" />}
        <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true)).catch(() => {})} className="rounded-full border border-rule px-4 py-2.5 font-ui text-sm font-semibold">{copied ? "Copied" : "Copy"}</button><button type="button" onClick={onClose} className="rounded-full bg-crimson px-4 py-2.5 font-ui text-sm font-bold text-white">They have it</button></div>
      </div>
    </div>
  );
}
