"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { capi } from "@/components/community/api";
import { RoomScreen } from "@/components/community/AudioRoom";
import ProgramFrame from "@/components/studio/ProgramFrame";
import { BannersPanel, BrandPanel, useDesk } from "@/components/studio/StudioPanels";
import { PROFILE_AUDIENCE_LABEL, PROFILE_LIVE_AUDIENCES } from "@/lib/rooms";
import { LIVE_CATEGORIES } from "@/lib/live-popularity";
import { SHOW_PRODUCT, SHOW_STEPS, SHOW_SUITES, SHOW_TEAM_MAX, SHOW_TEAM_ROLES, readyCount, type ShowStep, type ShowTeamRole, type ShowView } from "@/lib/live-shows";
import type { StudioPatch } from "@/lib/studio";
import type { StreamKind } from "@/lib/stream-destinations";
import CrewManager from "@/components/studio/CrewManager";
import StreamChannels from "./StreamChannels";
import { Summary } from "./ProfileLive";

type Show = ShowView & { ready: Record<ShowStep, boolean> };

// Go live with Media Studio Pro, off air (/lives/show/[id]; lib/live-shows.ts; the owner approved the sample on 27 Dec 2026). A checklist that saves as you go: nothing is live and nobody else sees it until Go on air. What isn't ready
// simply isn't used.
export default function ShowSetup({ id }: { id: string }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [show, setShow] = useState<Show | null>(null);
  const [step, setStep] = useState<ShowStep>("basics");
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const [screenOk, setScreenOk] = useState(false); // approved for 1080p screens (lib/picture-size.ts)
  const [preview, setPreview] = useState(false);
  const [airing, setAiring] = useState(false);
  const [room, setRoom] = useState<{ id: string; note?: string } | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    if (!user) return;
    capi<{ show: Show; screenOk?: boolean }>(`/api/lives?show=${encodeURIComponent(id)}`).then((r) => { setShow(r.show); setScreenOk(r.screenOk === true); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't open this show."));
  }, [user, id]);

  const save = async (patch: Record<string, unknown>) => {
    setErr("");
    try { const r = await capi<{ show: Show }>("/api/lives", { action: "show_save", id, ...patch }); setShow(r.show); setSaved("Saved"); setTimeout(() => setSaved(""), 1500); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save."); return false; }
  };
  // The studio's own panels (components/studio/StudioPanels.tsx), pointed at the show instead of a live room.
  const desk = useDesk(async (body) => { if (body.op === "set") { if (!(await save({ studio: body.patch as StudioPatch }))) throw new Error(err || "Couldn't save."); } }, setErr);
  const goOnAir = async () => {
    setAiring(true); setErr("");
    try { const r = await capi<{ id: string; note?: string }>("/api/lives", { action: "show_air", id }); setRoom({ id: r.id, note: r.note }); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't go on air."); }
    finally { setAiring(false); }
  };

  if (user === undefined) return <p className="text-sm text-slate">Loading…</p>;
  if (user === null) return <p className="card p-6 text-sm"><Link href={`/login?next=/lives/show/${id}`} className="text-crimson underline">Sign in</Link> to set up your show.</p>;
  if (room) return <RoomScreen id={room.id} me={user.uid} title={show?.title} startNote={room.note || undefined} onDone={() => { setEnded(room.id); setRoom(null); }} />;
  if (ended) return <Summary id={ended} />;
  if (!show) return <p className="text-sm text-slate">{err || "Loading your show…"}</p>;
  if (show.status !== "draft") return <div className="card p-6 text-sm"><p className="font-bold text-ink">This show has gone on air.</p>{show.roomId && <Link href={`/live/${show.roomId}`} className="mt-2 inline-block text-crimson underline">Open the live</Link>}</div>;

  const ready = show.ready;
  const studio = { ...show.studio, on: true };
  const person = () => ({ name: user.displayName || "You", avatar: user.photoURL || "" });
  const next = SHOW_STEPS[SHOW_STEPS.findIndex((s) => s.id === step) + 1];

  return (
    <div className="mx-auto max-w-6xl" data-show-setup>
      <div className="card flex flex-wrap items-center justify-between gap-3 rounded-b-none p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="rounded-full bg-field px-2.5 py-1 font-ui text-[11px] font-extrabold text-ink" data-off-air>● OFF AIR · getting ready</span>
          <b className="min-w-0 truncate font-ui text-ink">{show.title || "Your show"}</b>
          <span className="text-xs text-slate">{SHOW_PRODUCT}{show.suite ? ` · ${SHOW_SUITES.find((s) => s.id === show.suite)?.label}` : ""}</span>
          {saved && <span className="text-xs font-semibold text-green-700" role="status">{saved}</span>}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setPreview((v) => !v)} className="btn-ghost !py-2 text-sm" aria-pressed={preview}>{preview ? "Back to setting up" : "Preview as a viewer"}</button>
          <button type="button" disabled={airing || !ready.basics} onClick={() => void goOnAir()} className="rounded-full bg-green-600 px-4 py-2 font-ui text-sm font-bold text-white disabled:opacity-50" data-go-on-air>{airing ? "Going on air…" : "Go on air ▶"}</button>
        </div>
      </div>
      {err && <p className="border-x border-rule bg-card px-4 pb-2 text-sm text-red-700" role="alert">{err}</p>}
      {preview ? (
        <div className="card rounded-t-none bg-black p-3" data-show-preview>
          <div className="mx-auto max-w-3xl"><ProgramFrame studio={studio} stage={[user.uid]} hostUid={user.uid} me="viewer" person={person} videos={{}} myCam={null} /></div>
          <p className="mt-2 text-center text-xs text-white/60">What viewers will see when you go on air (your camera shows in the picture once you&apos;re live).</p>
        </div>
      ) : (
        <div className="card grid rounded-t-none p-0 md:grid-cols-[280px_1fr]">
          <ol className="flex gap-2 overflow-x-auto border-b border-rule p-3 md:block md:space-y-2 md:overflow-visible md:border-b-0 md:border-r" aria-label="Setting up">
            {SHOW_STEPS.map((s, i) => (
              <li key={s.id} className="shrink-0 md:shrink"><button type="button" onClick={() => setStep(s.id)} aria-current={step === s.id ? "step" : undefined}
                className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl border px-3 py-2.5 text-left text-sm md:whitespace-normal ${step === s.id ? "border-crimson bg-crimson/5 font-semibold text-ink" : "border-rule bg-card text-ink"}`}>
                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-ui text-xs font-extrabold ${ready[s.id] ? "bg-green-600 text-white" : "bg-field text-slate"}`}>{ready[s.id] ? "✓" : i + 1}</span>
                <span><span className="md:hidden">{s.label.split(":")[0]}</span><span className="hidden md:inline">{s.label}</span></span>
              </button></li>
            ))}
            <li className="hidden px-1 pt-1 text-xs text-slate md:block">{readyCount(ready)} of {SHOW_STEPS.length} ready. You can go on air any time; what isn&apos;t ready simply isn&apos;t used.</li>
          </ol>
          <div className="min-w-0 p-4">
            <p className="mb-3 text-xs text-slate md:hidden">{readyCount(ready)} of {SHOW_STEPS.length} ready. You can go on air any time; what isn&apos;t ready simply isn&apos;t used.</p>
            {step === "basics" && <Basics show={show} save={save} screenOk={screenOk} />}
            {step === "suite" && <SuitePick show={show} save={save} />}
            {step === "graphics" && (
              <div>
                <h2 className="font-ui text-lg font-bold text-ink">Graphics</h2>
                <p className="mt-1 text-sm text-slate">Type, pick styles and upload: the picture shows what goes on air when you press Go on air. Only you see it now.</p>
                <div className="mt-3 overflow-hidden rounded-2xl bg-[#0b0809] text-white">
                  <div className="mx-auto max-w-xl p-2"><ProgramFrame studio={studio} stage={[user.uid]} hostUid={user.uid} me={user.uid} person={person} videos={{}} myCam={null} /></div>
                  <div className="grid gap-0 md:grid-cols-2">
                    <BannersPanel studio={studio} stage={[user.uid]} nameOf={() => user.displayName || "You"} desk={desk} />
                    <BrandPanel studio={studio} desk={desk} onError={setErr} />
                  </div>
                </div>
              </div>
            )}
            {step === "cameras" && <CameraCheck done={!!show.checked.cameras} onDone={(v) => void save({ checked: { cameras: v } })} />}
            {step === "where" && <Where show={show} save={save} />}
            {step === "team" && <Team show={show} save={save} />}
            {step === "sound" && <SoundCheck done={!!show.checked.sound} onDone={(v) => void save({ checked: { sound: v } })} />}
            {next && <div className="mt-5 flex justify-end"><button type="button" onClick={() => setStep(next.id)} className="btn-primary">Next: {next.label.split(":")[0]} →</button></div>}
          </div>
        </div>
      )}
      <p className="mt-3 text-center text-xs text-slate">Saved as you go. <DeleteShow id={id} /></p>
    </div>
  );
}

type Save = (patch: Record<string, unknown>) => Promise<boolean>;
const chip = (on: boolean) => `rounded-full px-3.5 py-1.5 font-ui text-xs font-semibold ${on ? "bg-crimson text-white" : "border border-rule bg-white text-ink"}`;

function Basics({ show, save, screenOk }: { show: Show; save: Save; screenOk: boolean }) {
  const [title, setTitle] = useState(show.title);
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Title and who can watch</h2>
      <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== show.title && void save({ title })} maxLength={120} placeholder="e.g. Tolu & Femi's Wedding" aria-label="Title"
        className="mt-3 w-full rounded-xl border border-rule bg-card px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-crimson" />
      <p className="mt-4 text-xs font-bold text-ink">Who can watch</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Who can watch">
        {PROFILE_LIVE_AUDIENCES.filter((a) => a !== "screen" || screenOk || show.audience === a).map((a) => <button key={a} type="button" role="radio" aria-checked={show.audience === a} onClick={() => void save({ audience: a })} className={chip(show.audience === a)}>{a === "everyone" ? "🌍 " : ""}{PROFILE_AUDIENCE_LABEL[a]}</button>)}
      </div>
      {show.audience === "screen" && <p className="mt-2 text-xs text-slate" data-screen-only>Nobody online can watch it. It has no link to share, isn&apos;t listed among the lives, isn&apos;t recorded, and doesn&apos;t go to YouTube or Facebook. Your team comes in as usual. Once you&apos;re on air, choose Screens in the studio for the hall&apos;s link.</p>}
      <p className="mt-4 text-xs font-bold text-ink">What&apos;s it about?</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="What it's about">
        {LIVE_CATEGORIES.slice(0, 10).map((c) => <button key={c} type="button" aria-pressed={show.category === c} onClick={() => void save({ category: show.category === c ? "" : c })} className={chip(show.category === c)}>{c}</button>)}
      </div>
      <div className="mt-4 divide-y divide-rule rounded-xl border border-rule px-3">
        {([["notify", "🔔 Tell my followers when I go on air"], ["gifts", "🎁 Gifts"], ["record", "⏺ Record it"]] as const).map(([k, label]) => (
          <label key={k} className="flex cursor-pointer items-center justify-between py-2.5 text-sm"><span>{label}</span>
            <input type="checkbox" role="switch" checked={show[k]} onChange={(e) => void save({ [k]: e.target.checked })} className="h-4 w-4 accent-crimson" /></label>
        ))}
      </div>
    </div>
  );
}

function SuitePick({ show, save }: { show: Show; save: Save }) {
  const groups = [...new Set(SHOW_SUITES.map((s) => s.group))];
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Suite</h2>
      <p className="mt-1 text-sm text-slate">A suite starts your graphics in a look that suits the show. You can change everything after; it never wipes what you typed.</p>
      {groups.map((g) => (
        <div key={g} className="mt-3"><p className="text-xs font-bold text-ink">{g}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SHOW_SUITES.filter((s) => s.group === g).map((s) => (
              <button key={s.id} type="button" aria-pressed={show.suite === s.id} onClick={() => void save({ suite: s.id })}
                className={`rounded-xl border p-3 text-left text-sm ${show.suite === s.id ? "border-crimson bg-crimson/5 font-semibold" : "border-rule bg-card"}`}><span className="mr-1.5">{s.emoji}</span>{s.label}</button>
            ))}
          </div>
        </div>
      ))}
      <p className="mt-3 text-xs text-slate">Scoreboards for football, boxing, basketball and wrestling come next.</p>
    </div>
  );
}

function Where({ show, save }: { show: Show; save: Save }) {
  const w = show.where;
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Where it goes out</h2>
      <p className="mt-1 text-sm text-slate">Comments from every place come into one chat, each marked with where it came from.</p>
      <div className="mt-3 space-y-2 text-sm">
        <label className="flex items-center gap-2.5"><input type="checkbox" checked disabled className="h-4 w-4" /><b>#NotesApp</b> <span className="text-xs text-slate">always</span></label>
        <label className="flex items-start gap-2.5"><input type="checkbox" checked={w.clockit} onChange={(e) => void save({ where: { clockit: e.target.checked } })} className="mt-0.5 h-4 w-4 accent-crimson" /><span><b>ClockIt-Na</b><span className="block text-xs text-slate">Shows under Live now at the top of ClockIt-Na.</span></span></label>
        <label className="flex items-start gap-2.5"><input type="checkbox" checked={w.cube} disabled={show.audience !== "everyone"} onChange={(e) => void save({ where: { cube: e.target.checked } })} className="mt-0.5 h-4 w-4 accent-crimson" /><span><b>NotesCube</b><span className="block text-xs text-slate">Under Live now on NotesCube, and the replay saved to your NotesCube studio. For Everyone lives.</span></span></label>
      </div>
      <div className="mt-3"><StreamChannels value={w.streams} onChange={(v: StreamKind[]) => void save({ where: { streams: v } })} /></div>
    </div>
  );
}

function Team({ show, save }: { show: Show; save: Save }) {
  const [who, setWho] = useState("");
  const [role, setRole] = useState<ShowTeamRole>("editor");
  const add = async () => { const u = who.trim().replace(/^@/, "").toLowerCase(); if (!u) return; if (await save({ team: [...show.team, { username: u, role }] })) setWho(""); };
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Team</h2>
      <p className="mt-1 text-sm text-slate">The people who help you run it. They get their powers the moment you go on air, and can work from their own phones or laptops.</p>
      <ul className="mt-3 space-y-1.5 text-xs text-slate">{SHOW_TEAM_ROLES.map((r) => <li key={r.id}><b className="text-ink">{r.label}:</b> {r.hint}</li>)}</ul>
      {show.team.length > 0 && (
        <ul className="mt-3 divide-y divide-rule rounded-xl border border-rule" data-show-team>
          {show.team.map((m) => (
            <li key={m.username} className="flex items-center justify-between gap-2 p-2.5 text-sm"><span>@{m.username} · <b>{SHOW_TEAM_ROLES.find((r) => r.id === m.role)?.label}</b></span>
              <button type="button" onClick={() => void save({ team: show.team.filter((x) => x.username !== m.username) })} className="text-xs text-crimson underline">Remove</button></li>
          ))}
        </ul>
      )}
      {show.team.length < SHOW_TEAM_MAX && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username" aria-label="Their username" className="min-w-0 flex-1 rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" />
          <select value={role} onChange={(e) => setRole(e.target.value as ShowTeamRole)} aria-label="Their role" className="rounded-xl border border-rule bg-card px-3 py-2 text-sm">{SHOW_TEAM_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
          <button type="button" onClick={() => void add()} className="btn-primary !py-2">Add</button>
        </div>
      )}
      <p className="mt-2 text-xs text-slate">We check each username when you go on air.</p>
      <div className="mt-6 border-t border-rule pt-5">
        <h2 className="font-ui text-lg font-bold text-ink">Reporters and callers</h2>
        <p className="mb-4 mt-1 text-sm text-slate">People you can call up during the live, for every show you run. Producers you approve here get the studio when you go on air.</p>
        <CrewManager />
      </div>
    </div>
  );
}

// The host's own camera, front or back, before anyone sees it. Phone cameras by QR code and backstage come in the next step.
function CameraCheck({ done, onDone }: { done: boolean; onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<MediaStream | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [err, setErr] = useState("");
  const open = async (f = facing) => {
    setErr(""); cam?.getTracks().forEach((t) => t.stop());
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: f } }, audio: false }); setCam(s); setFacing(f); }
    catch { setErr("Your camera didn't open. Allow it in your browser, then try again."); }
  };
  useEffect(() => { if (ref.current && cam) ref.current.srcObject = cam; }, [cam]);
  useEffect(() => () => cam?.getTracks().forEach((t) => t.stop()), [cam]);
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Camera check</h2>
      <p className="mt-1 text-sm text-slate">See your picture before anyone else does. On a phone, try the front and back camera.</p>
      <div className="mt-3 overflow-hidden rounded-2xl bg-black">
        {cam ? <video ref={ref} autoPlay playsInline muted className={`aspect-video w-full object-cover ${facing === "user" ? "-scale-x-100" : ""}`} />
          : <div className="grid aspect-video place-items-center text-sm text-white/60">Camera off</div>}
      </div>
      {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {!cam ? <button type="button" onClick={() => void open()} className="btn-primary">📷 Open my camera</button>
          : <button type="button" onClick={() => void open(facing === "user" ? "environment" : "user")} className="btn-ghost">🔄 {facing === "user" ? "Back camera" : "Front camera"}</button>}
        {cam && <button type="button" onClick={() => onDone(true)} className={done ? "btn-ghost" : "btn-primary"}>{done ? "✓ Looks good" : "Looks good"}</button>}
      </div>
      <p className="mt-3 rounded-xl border border-rule bg-paper p-3 text-xs text-slate">Next for {SHOW_PRODUCT}: any phone as a camera by QR code, a guest seat for one camera, up to 9 cameras on stage and 12 waiting backstage.</p>
    </div>
  );
}

// The host's microphone: a meter that moves when they speak. Talkback to camera people comes with phone cameras.
function SoundCheck({ done, onDone }: { done: boolean; onDone: (v: boolean) => void }) {
  const [level, setLevel] = useState(0);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState("");
  const stop = useRef<() => void>(() => {});
  const start = async () => {
    setErr("");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize); let raf = 0;
      const tick = () => { an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128)); setLevel(Math.min(1, peak / 64)); raf = requestAnimationFrame(tick); };
      tick(); setOn(true);
      stop.current = () => { cancelAnimationFrame(raf); s.getTracks().forEach((t) => t.stop()); void ctx.close(); setOn(false); setLevel(0); };
    } catch { setErr("Your microphone didn't open. Allow it in your browser, then try again."); }
  };
  useEffect(() => () => stop.current(), []);
  return (
    <div>
      <h2 className="font-ui text-lg font-bold text-ink">Sound check</h2>
      <p className="mt-1 text-sm text-slate">Say a few words: the bar should move. Nobody hears you yet.</p>
      <div className="mt-3 h-4 overflow-hidden rounded-full bg-field" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
        <div className="h-full rounded-full bg-green-600 transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
      </div>
      {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {!on ? <button type="button" onClick={() => void start()} className="btn-primary">🎙 Test my microphone</button> : <button type="button" onClick={() => stop.current()} className="btn-ghost">Stop</button>}
        {on && <button type="button" onClick={() => onDone(true)} className={done ? "btn-ghost" : "btn-primary"}>{done ? "✓ Sounds good" : "It moves: sounds good"}</button>}
      </div>
      <p className="mt-3 rounded-xl border border-rule bg-paper p-3 text-xs text-slate">Next: talkback to your camera people, and a sound mode for cameras in the same hall, so the phones don&apos;t feed back.</p>
    </div>
  );
}

function DeleteShow({ id }: { id: string }) {
  const [sure, setSure] = useState(false);
  const del = async () => { await capi("/api/lives", { action: "show_delete", id }).catch(() => {}); window.location.href = "/lives/start"; };
  return sure ? <span>Delete this show? <button type="button" onClick={() => void del()} className="text-crimson underline">Yes, delete</button> · <button type="button" onClick={() => setSure(false)} className="underline">Keep it</button></span>
    : <button type="button" onClick={() => setSure(true)} className="underline">Delete this show</button>;
}
