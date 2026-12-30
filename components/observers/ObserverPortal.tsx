"use client";
// The observers' portal, for the observer (docs/ELECTION_OBSERVERS.md): one page that opens the next step as each is done. The samples were
// approved by the owner on 30 Dec 2026. One #NotesApp account works here and everywhere (the one-account rule).
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { capi, field } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import {
  DEVICES_MAX, LEVEL_LABEL, OBSERVERS_PATH, QUIZ_PASS, STEPS, STOPS_EACH_MAX, TRAIN_STEPS, VOTES, deviceTag, lagosTime, levelOf, stepsDone, trained, trainedSteps, type Observer, type ObserverView, type StepId, type Stop,
} from "@/lib/election-observers";
import { CHECKS, checkView, dueText, lastText, lateText, nextChecks, type CheckPlan } from "@/lib/election-checkins";
import { courseHref } from "@/lib/courses";
import { ELECTION_BADGE, ELECTION_BADGE_NOTE } from "@/lib/election-badge";
import { LESSONS, QUIZ } from "@/lib/election-training";
import EnrolForm from "./EnrolForm";
import PhoneTest, { type Tester } from "./PhoneTest";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't do that.");
export type Act = (b: Record<string, unknown>) => Promise<Record<string, unknown>>;

export default function ObserverPortal() {
  const user = useSignedIn();
  const [v, setV] = useState<ObserverView | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => capi<ObserverView>("/api/election/observers").then((r) => { setV(r); setErr(""); }).catch((e) => setErr(messageOf(e))), []);
  useEffect(() => { if (user === undefined) return; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load, user]);
  if (!v || user === undefined) return <p className="card p-6 text-sm text-slate" role="status">{err || "Opening…"}</p>;
  return <ObserverPortalView key={v.me ? "in" : "new"} v={v} signedIn={!!user} act={async (b) => { const r = await capi<Record<string, unknown>>("/api/election/observers", b); await load(); return r; }} />;
}

export function ObserverPortalView({ v, signedIn, act, test, start, clockAt }: { v: ObserverView; signedIn: boolean; act: Act; test?: Tester; start?: StepId; clockAt?: number }) {
  const me = v.me, done = stepsDone(me), next = encodeURIComponent(OBSERVERS_PATH);
  const now = STEPS.find((s) => !done[s.id])?.id ?? "join";
  const [open, setOpen] = useState<StepId | null>(start ?? null), [err, setErr] = useState(""), [said, setSaid] = useState("");
  const showing = open ?? now;
  const run = async (b: Record<string, unknown>, then = "") => {
    setErr(""); setSaid("");
    try { await act(b); setSaid(then); setOpen(null); return true; } catch (e) { setErr(messageOf(e)); return false; }
  };
  if (!me && !v.open) return (
    <div className="card p-6" data-closed><p className="font-ui text-lg font-bold text-ink">{v.opened ? "Enrolment has closed" : "Enrolment isn't open yet"}</p><p className="mt-2 text-sm text-slate">{v.opened ? "Thank you to everyone who enrolled. If you did, sign in to see your steps." : "This is where accredited observers will enrol to report the 2027 elections with #NotesApp. Please check back soon."}</p>
      {!signedIn && v.opened && <Link href={`/login?next=${next}`} className="btn-primary mt-4">Sign in</Link>}</div>
  );
  if (!signedIn) return (
    <div className="card p-6">
      <p className="font-ui text-lg font-bold text-ink">What you&apos;ll need</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink"><li>An observer group on INEC&apos;s accredited list that agrees to you taking part</li><li>A phone with a good camera, and a power bank</li><li>No party role, and to be 18 or over</li></ul>
      <Link href={`/signup?next=${next}`} className="btn-primary mt-4 flex w-full text-center">Create a free account to enrol</Link>
      <p className="mt-2 text-center text-xs text-slate">This also makes you a #NotesApp account, so one sign-in works everywhere.</p>
      <p className="mt-3 text-center text-sm">Already on #NotesApp? <Link href={`/login?next=${next}`} className="font-semibold text-crimson underline">Sign in</Link></p>
      <p className="mt-3 text-center text-xs text-slate">Enrolment closes {lagosTime(v.closesAt)}, Lagos time.</p>
    </div>
  );
  if (me?.status === "declined") return <div className="card p-6"><p className="font-ui text-lg font-bold text-ink">Thank you for enrolling</p><p className="mt-2 text-sm text-slate">We can&apos;t take you this time. Your details are deleted 30 days after the last vote, or now if you&apos;d rather.</p><Forget act={run} /></div>;

  const may = (s: StepId) => s === "enrol" || (!!me && (s === "equipment" || s === "chosen" || me.status === "chosen"));
  const note: Partial<Record<StepId, string>> = {
    ...(me?.equipment ? { equipment: LEVEL_LABEL[levelOf(me.equipment)!] } : {}), ...(me?.tag ? { chosen: `Your tag is ${me.tag}` } : {}),
    ...(me?.status === "chosen" ? { training: v.course ? (trained(me.training) ? "Course finished" : v.course.title) : `${trainedSteps(me.training)} of ${TRAIN_STEPS} done` } : {}), ...(me?.practice && !me.practice.doneAt ? { practice: lagosTime(me.practice.at) } : {}),
    ...(me?.joined ? { join: me.joined.status === "in" ? "You're in" : "Waiting for a yes" } : {}),
  };
  const body = (s: StepId) => {
    switch (s) {
      case "enrol": return <EnrolForm me={me} added={v.added} onSend={(b) => run({ action: "enrol", ...b }, me ? "Your details are saved." : "You're enrolled. Now test your phone.")} />;
      case "equipment": return <PhoneTest saved={me?.equipment} test={test} onSave={(b) => run({ action: "equipment", ...b }, "Your result is saved.")} />;
      case "chosen": return me?.status === "chosen"
        ? <div className="space-y-2 text-sm text-ink"><p>You&apos;ve been chosen for <b>{me.lga}, {me.state}</b>, as <b>{me.access === "reporter" ? "a reporter" : "someone who sends updates"}</b>.</p><p className="text-slate">{me.access === "reporter" ? "Producers can call you up to speak on air." : "You send text, photos and clips, and you don't go on air."} Your device tags start with <b>{me.tag}</b>.</p></div>
        : <p className="text-sm text-slate">We check your group with INEC&apos;s list and ask your contact person to confirm you. Then the team chooses people by state, equipment and language. You&apos;ll get a notification either way.</p>;
      case "id": return <IdStep me={me!} v={v} act={act} fail={setErr} />;
      case "training": return v.course && !(trained(me!.training) && !me!.training?.course) ? <CourseStep v={v} done={trained(me!.training)} /> : <TrainingStep me={me!} act={act} fail={setErr} />;
      case "practice": return <PracticeStep me={me!} v={v} act={run} />;
      case "devices": return <KitStep me={me!} act={run} />;
      case "join": return <JoinStep me={me!} v={v} act={run} />;
    }
  };
  return (
    <div data-observer>
      {me && <CheckIn me={me} plan={v.plan} act={run} clockAt={clockAt} />}
      {err && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      {said && <p className="mb-3 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{said}</p>}
      <ol className="space-y-2">
        {STEPS.map((s, i) => {
          const on = showing === s.id, can = may(s.id);
          return (
            <li key={s.id} className={`card overflow-hidden ${on ? "border-crimson" : ""}`} data-step={s.id}>
              <button type="button" disabled={!can} aria-expanded={on} onClick={() => { setErr(""); setSaid(""); setOpen(s.id); }} className="flex w-full items-center gap-3 px-4 py-3 text-left disabled:cursor-default">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-ui text-xs font-bold ${done[s.id] ? "bg-green-700 text-white" : on ? "bg-crimson text-white" : "border border-rule text-slate"}`}>{done[s.id] ? "✓" : i + 1}</span>
                <span className={`min-w-0 flex-1 font-ui text-sm font-bold ${can ? "text-ink" : "text-slate"}`}>{s.label}{note[s.id] && <span className="block text-xs font-normal text-slate">{note[s.id]}</span>}</span>
                {done[s.id] && <span className="sr-only">Done</span>}
              </button>
              {on && can && <div className="border-t border-rule p-4">{body(s.id)}</div>}
            </li>
          );
        })}
      </ol>
      {me && <Forget act={run} />}
    </div>
  );
}

// On the day, above the steps: when we should next hear from them, and one press to say how it is (lib/election-checkins.ts).
function CheckIn({ me, plan, act, clockAt }: { me: Observer; plan: CheckPlan; act: (b: Record<string, unknown>, then?: string) => Promise<boolean>; clockAt?: number }) {
  const [now, setNow] = useState<number | null>(clockAt ?? null), [busy, setBusy] = useState("");
  useEffect(() => { if (clockAt) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, [clockAt, me]);
  const c = now === null ? null : checkView(me, plan, now);
  if (!c) return null;
  const late = c.level >= 2, stops = c.last?.kind === "arrived" || c.last?.kind === "ok" || c.last?.kind === "spoke";
  return (
    <section aria-label="Checking in today" data-checkin={c.state} className={`card mb-4 p-4 ${late ? "border-red-700" : "border-crimson"}`}>
      <p className="font-ui text-xs font-bold text-crimson">Checking in today</p>
      <p className="mt-1 font-ui text-lg font-bold text-ink" role="status">{c.state === "done" ? "You're finished for today. Thank you." : dueText(c)}</p>
      {c.lateBy > 0 && c.state !== "done" && <p className={`mt-1 text-sm font-semibold ${late ? "text-red-700" : "text-ink"}`}>{late ? `You're ${lateText(c.lateBy)}. Tell us you're fine, or your team will call you.` : "It's time to tell us how you are."}</p>}
      <p className="mt-1 text-sm text-slate">{lastText(c)}</p>
      <div className="mt-3 grid gap-2">{nextChecks(c).map((k, i) => <button key={k} type="button" disabled={!!busy} onClick={async () => { setBusy(k); await act({ action: "check", kind: k }, "Thank you. We know you're fine."); setBusy(""); }} className={`${i ? "btn-ghost" : "btn-primary"} w-full disabled:opacity-50`}>{busy === k ? "Sending…" : k === "arrived" && c.last ? (c.state === "done" ? "I'm back at work" : stops || c.last.kind === "left" ? "I've reached my next stop" : "I've arrived") : CHECKS.find((x) => x.id === k)!.label}</button>)}</div>
      <p className="mt-3 text-xs text-slate">Check in when you arrive, every two hours, when you leave and when you&apos;re home. We don&apos;t track your phone. If this page won&apos;t open, call your producer. If you&apos;re in danger, leave first.</p>
    </section>
  );
}

// The training when the team has set a Notes Academy course for it. It has its own lessons, videos and quiz, and this step ticks itself.
function CourseStep({ v, done }: { v: ObserverView; done: boolean }) {
  const c = v.course!;
  return (
    <div className="space-y-3 text-sm" data-course>
      {done && <p className="font-semibold text-green-700">You&apos;ve finished the training.</p>}
      <div className="rounded-xl border border-rule p-3"><b className="block text-ink">{c.title}</b><span className="text-xs text-slate">A free course on Notes Academy, with the same account</span></div>
      <Link href={courseHref(c.slug)} className={`${done ? "btn-ghost" : "btn-primary"} flex w-full`}>{done ? "Look at the course again" : "Open the course"}</Link>
      {!done && <p className="text-slate">Finish every lesson and pass the quiz, then come back here. This step ticks itself. If you&apos;ve already finished it, you don&apos;t need to do it again.</p>}
    </div>
  );
}

function Forget({ act }: { act: (b: Record<string, unknown>) => Promise<boolean> }) {
  return <p className="mt-6 text-center text-xs text-slate">Changed your mind? <button type="button" onClick={() => { if (confirm("Delete your enrolment? Your details, stops and training record go at once, and you'd have to enrol again.")) void act({ action: "forget" }); }} className="font-semibold text-crimson underline">Delete my enrolment</button></p>;
}

function IdStep({ me, v, act, fail }: { me: Observer; v: ObserverView; act: Act; fail: (s: string) => void }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); fail("");
    try { const r = await act({ action: "id" }); if (typeof r.url === "string") window.location.assign(r.url); } catch (e) { fail(messageOf(e)); } finally { setBusy(false); }
  };
  const row = (a: string, b: string) => <div className="rounded-xl border border-rule p-3"><b className="block text-sm text-ink">{a}</b><span className="text-xs text-slate">{b}</span></div>;
  // Someone who only sends updates never goes on air, so there is no badge to wear (lib/election-badge-server.ts).
  const badge = me.access !== "reporter" ? null : <div className="rounded-xl border border-rule p-3"><p className="text-xs font-bold text-ink">{me.idPassedAt ? "Your badge" : "When you pass, you get this badge"}</p><p className="mt-2 font-ui text-base font-bold text-ink">{me.name}</p><span className="mt-1 inline-block rounded-full bg-crimson px-3 py-1 font-ui text-[11px] font-bold uppercase text-white">{ELECTION_BADGE}</span><p className="mt-2 text-xs text-slate">{ELECTION_BADGE_NOTE} Viewers see it beside your name while you&apos;re on air.</p></div>;
  if (me.idPassedAt) return <div className="space-y-3"><p className="text-sm font-semibold text-green-700">You passed the identity check.</p>{badge}</div>;
  return (
    <div className="space-y-3">
      {me.idFailedAt && <p className="rounded-xl bg-amber-50 p-3 text-sm text-ink" role="status">The last check didn&apos;t pass. Try again in good light, with your face uncovered and your NIN to hand.</p>}
      {row("What you do", "Your NIN and a quick face check, on our partner Dojah's own page. It's free for you.")}
      {row("What Dojah tells us", "Passed or not passed.")}
      {row("What we never see", "Your NIN, your face scan or your ID.")}
      {v.idCheck ? <button type="button" disabled={busy} onClick={() => void go()} className="btn-primary w-full disabled:opacity-50">{busy ? "Opening…" : me.idFailedAt ? "Try again" : "Start the check"}</button> : <p className="rounded-xl bg-paper p-3 text-sm text-ink" role="status">Identity checks haven&apos;t started yet. You can do your training now.</p>}
      {badge}
    </div>
  );
}

function TrainingStep({ me, act, fail }: { me: Observer; act: Act; fail: (s: string) => void }) {
  const t = me.training, n = trainedSteps(t), all = LESSONS.every((l) => t?.done.includes(l.id));
  const [open, setOpen] = useState(""), [busy, setBusy] = useState(false), [a, setA] = useState<Record<string, number>>({}), [res, setRes] = useState<{ right: number; of: number; passed: boolean; wrong: string[] } | null>(null);
  const send = async (b: Record<string, unknown>) => { setBusy(true); fail(""); try { return await act(b); } catch (e) { fail(messageOf(e)); return null; } finally { setBusy(false); } };
  return (
    <div className="space-y-2" data-training>
      <div className="h-2 overflow-hidden rounded-full bg-rule" role="progressbar" aria-valuemin={0} aria-valuemax={TRAIN_STEPS} aria-valuenow={n} aria-label="Training done"><div className="h-full bg-crimson" style={{ width: `${(n / TRAIN_STEPS) * 100}%` }} /></div>
      {LESSONS.map((l) => {
        const ok = !!t?.done.includes(l.id), on = open === l.id;
        return (
          <div key={l.id} className="rounded-xl border border-rule">
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? "" : l.id)} className="flex w-full items-start justify-between gap-3 p-3 text-left"><span><b className="block text-sm text-ink">{l.title}</b><span className="text-xs text-slate">{l.hint} · {l.minutes} minutes</span></span>{ok && <span className="font-ui text-sm font-bold text-green-700">Done</span>}</button>
            {on && <div className="border-t border-rule p-3"><ul className="list-disc space-y-2 pl-5 text-sm text-ink">{l.points.map((p) => <li key={p}>{p}</li>)}</ul>{!ok && <button type="button" disabled={busy} onClick={async () => { if (await send({ action: "lesson", lesson: l.id })) setOpen(LESSONS[LESSONS.indexOf(l) + 1]?.id ?? "quiz"); }} className="btn-primary mt-4 w-full disabled:opacity-50">I&apos;ve read this</button>}</div>}
          </div>
        );
      })}
      <div className="rounded-xl border border-rule">
        <button type="button" disabled={!all} aria-expanded={open === "quiz"} onClick={() => setOpen(open === "quiz" ? "" : "quiz")} className="flex w-full items-start justify-between gap-3 p-3 text-left"><span><b className={`block text-sm ${all ? "text-ink" : "text-slate"}`}>Quiz</b><span className="text-xs text-slate">{QUIZ.length} questions, {QUIZ_PASS} to pass. Try as often as you need</span></span>{t?.passedAt && <span className="font-ui text-sm font-bold text-green-700">Passed</span>}</button>
        {open === "quiz" && all && !t?.passedAt && (
          <form className="space-y-4 border-t border-rule p-3" onSubmit={async (e) => { e.preventDefault(); const r = await send({ action: "quiz", answers: a }); if (r) setRes(r as never); }}>
            {QUIZ.map((q, i) => (
              <fieldset key={q.id}><legend className="text-sm font-semibold text-ink">{i + 1}. {q.q}</legend>
                {q.options.map((o, k) => <label key={o} className="mt-1 flex items-start gap-2 text-sm text-ink"><input type="radio" name={q.id} checked={a[q.id] === k} onChange={() => { setA({ ...a, [q.id]: k }); setRes(null); }} className="mt-1" />{o}</label>)}
                {res?.wrong.includes(q.id) && <p className="mt-1 text-xs font-semibold text-red-700">Not quite. Look at this one again.</p>}
              </fieldset>
            ))}
            {res && !res.passed && <p className="text-sm font-semibold text-ink" role="status">{res.right} of {res.of}. You need {QUIZ_PASS}. Change the marked answers and send it again.</p>}
            <button disabled={busy || Object.keys(a).length < QUIZ.length} className="btn-primary w-full disabled:opacity-50">Check my answers</button>
          </form>
        )}
      </div>
    </div>
  );
}

function PracticeStep({ me, v, act }: { me: Observer; v: ObserverView; act: (b: Record<string, unknown>, then?: string) => Promise<boolean> }) {
  const [pick, setPick] = useState(false);
  if (me.practice?.doneAt) return <p className="text-sm font-semibold text-green-700">Your practice call is done.</p>;
  if (trainedSteps(me.training) < TRAIN_STEPS) return <p className="text-sm text-slate">Finish your training first, then choose a time here.</p>;
  const choose = !me.practice || pick;
  return (
    <div className="space-y-3 text-sm">
      {me.practice && <div className="rounded-xl bg-crimson/5 p-3"><b className="block text-ink">Practice call with a producer</b><span className="text-slate">{lagosTime(me.practice.at, true)}, Lagos time</span>{!pick && v.slots.length > 0 && <button type="button" onClick={() => setPick(true)} className="mt-2 block font-semibold text-crimson underline">Change the time</button>}</div>}
      <p className="text-slate">A producer calls you on NotesChat for about ten minutes. Be where the network is like the day itself, and have your INEC tag with you: they look at it on the call and keep no picture.</p>
      {choose && (v.slots.length ? <div className="grid gap-2 sm:grid-cols-2">{v.slots.map((s) => <button key={s.at} type="button" disabled={!s.left || s.at === me.practice?.at} onClick={async () => { if (await act({ action: "practice", at: s.at }, "Your practice call is booked.")) setPick(false); }} className="rounded-xl border border-rule bg-card px-3 py-2 text-left font-semibold text-ink hover:border-crimson disabled:opacity-40">{lagosTime(s.at)}<span className="block text-xs font-normal text-slate">{s.left ? `${s.left} ${s.left === 1 ? "place" : "places"} left` : "Full"}</span></button>)}</div>
        : <p className="rounded-xl bg-paper p-3 text-ink" role="status">Times aren&apos;t up yet. Look here again in a day or two.</p>)}
    </div>
  );
}

function KitStep({ me, act }: { me: Observer; act: (b: Record<string, unknown>, then?: string) => Promise<boolean> }) {
  const [devices, setDevices] = useState(me.devices?.length ? me.devices.map((d) => ({ name: d.name, use: d.use })) : [{ name: me.equipment?.phone || "Main phone", use: levelOf(me.equipment) ?? "video" as const }]);
  const blank = (): Stop => ({ vote: me.votes[0], time: "", place: "", what: "" });
  const [stops, setStops] = useState<Stop[]>(me.stops?.length ? me.stops : me.moving ? [blank()] : []);
  const [e, setE] = useState(me.emergency ?? { name: "", phone: "" }), [busy, setBusy] = useState(false);
  const small = "rounded-lg border border-rule bg-card px-2 py-1.5 text-sm";
  return (
    <form className="space-y-4" data-kit onSubmit={async (x) => { x.preventDefault(); setBusy(true); await act({ action: "kit", devices, stops, emergency: e }, "Saved."); setBusy(false); }}>
      <div><p className="text-xs font-bold text-ink">Your devices</p>
        <ul className="mt-1 space-y-2">{devices.map((d, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-crimson p-3">
            <input value={d.name} onChange={(x) => setDevices(devices.map((y, k) => (k === i ? { ...y, name: x.target.value } : y)))} maxLength={40} aria-label={`Device ${i + 1}`} className={`${small} min-w-0 flex-1`} />
            <span className="rounded-full bg-crimson px-2.5 py-1 font-ui text-xs font-bold text-white">{deviceTag(me.tag ?? "", { letter: "ABC"[i] })}</span>
            <select value={d.use} aria-label={`What device ${i + 1} is for`} onChange={(x) => setDevices(devices.map((y, k) => (k === i ? { ...y, use: x.target.value as typeof d.use } : y)))} className={small}>{Object.entries(LEVEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {devices.length > 1 && <button type="button" onClick={() => setDevices(devices.filter((_, k) => k !== i))} className="text-sm font-semibold text-crimson">Remove</button>}
          </li>
        ))}</ul>
        {devices.length < DEVICES_MAX && <button type="button" onClick={() => setDevices([...devices, { name: "Spare phone", use: "sound" }])} className="mt-2 text-sm font-semibold text-crimson underline">Add another device</button>}
        <p className="mt-1 text-xs text-slate">Write the tag on a sticker on each phone, so you both know which is which.</p>
      </div>
      <div><p className="text-xs font-bold text-ink">Your planned stops{!me.moving && " (only if you'll move)"}</p>
        <ul className="mt-1 space-y-2">{stops.map((s, i) => {
          const edit = (p: Partial<Stop>) => setStops(stops.map((y, k) => (k === i ? { ...y, ...p } : y)));
          return (
            <li key={i} className="flex flex-wrap gap-2 border-l-4 border-crimson pl-3">
              {me.votes.length > 1 && <select value={s.vote} aria-label={`Vote for stop ${i + 1}`} onChange={(x) => edit({ vote: x.target.value as Stop["vote"] })} className={small}>{VOTES.filter((o) => me.votes.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>}
              <input type="time" value={s.time} aria-label={`Time of stop ${i + 1}`} onChange={(x) => edit({ time: x.target.value })} className={small} />
              <input value={s.place} maxLength={60} placeholder="e.g. Unit 019, Mushin" aria-label={`Place of stop ${i + 1}`} onChange={(x) => edit({ place: x.target.value })} className={`${small} min-w-0 flex-1 basis-40`} />
              <input value={s.what} maxLength={40} placeholder="e.g. Opening" aria-label={`What stop ${i + 1} is for`} onChange={(x) => edit({ what: x.target.value })} className={`${small} min-w-0 basis-28`} />
              <button type="button" onClick={() => setStops(stops.filter((_, k) => k !== i))} className="text-sm font-semibold text-crimson">Drop</button>
            </li>
          );
        })}</ul>
        {stops.length < STOPS_EACH_MAX * me.votes.length && <button type="button" onClick={() => setStops([...stops, blank()])} className="mt-2 text-sm font-semibold text-crimson underline">Add a stop</button>}
        <p className="mt-1 text-xs text-slate">Only the team sees this. Your phone isn&apos;t tracked. Change or drop a stop at any time.</p>
      </div>
      <div><p className="text-xs font-bold text-ink">Someone to call if we can&apos;t reach you (optional)</p>
        <div className="mt-1 grid gap-2 sm:grid-cols-2"><input value={e.name} onChange={(x) => setE({ ...e, name: x.target.value })} maxLength={80} placeholder="Name" aria-label="Emergency contact's name" className={field} /><input value={e.phone} onChange={(x) => setE({ ...e, phone: x.target.value })} type="tel" maxLength={30} placeholder="Phone number" aria-label="Emergency contact's phone number" className={field} /></div>
        <p className="mt-1 text-xs text-slate">Ask them first.</p></div>
      <button disabled={busy} className="btn-primary w-full disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
    </form>
  );
}

function JoinStep({ me, v, act }: { me: Observer; v: ObserverView; act: (b: Record<string, unknown>, then?: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false), d = stepsDone(me);
  if (me.joined) return (
    <div className="space-y-3 text-sm"><p className="font-semibold text-ink">{me.joined.status === "in" ? "You're in the show's team." : "You've asked to join. A producer will say yes shortly."}</p>
      {v.crewCode && <Link href={`/studio/join/${v.crewCode}`} className="btn-primary flex w-full">Open your reporter page</Link>}
      <p className="text-slate">On the day, open that page and tap <b>I&apos;m ready to report</b>. Allow notifications so your phone rings when a producer calls you up. Check in on this page through the day, so we know you&apos;re fine.</p></div>
  );
  const left = STEPS.filter((s) => s.id !== "join" && !d[s.id]);
  if (left.length) return <p className="text-sm text-slate">Still to do: {left.map((s) => s.label.toLowerCase()).join(", ")}.</p>;
  if (!v.canJoin) return <p className="text-sm text-ink" role="status">You&apos;ve done every step. The team&apos;s link isn&apos;t up yet, so look here again soon.</p>;
  return <div className="space-y-3 text-sm"><p className="text-slate">This puts you in the show&apos;s team with your place, your device tags and your planned stops.</p><button type="button" disabled={busy} onClick={async () => { setBusy(true); await act({ action: "join" }, "Done."); setBusy(false); }} className="btn-primary w-full disabled:opacity-50">Join the team</button></div>;
}
