"use client";

import { useEffect, useRef, useState } from "react";
import ProgramFrame from "./ProgramFrame";
import ProgramDesk from "./ProgramDesk";
import SoundPanel from "./SoundPanel";
import PlatformComments from "./PlatformComments";
import TalkbackPanel from "./TalkbackPanel";
import CameraFilesPanel from "./CameraFilesPanel";
import type { CamRecSetting, CamRecView } from "@/lib/camera-recordings";
import TalkbackOverlay from "./TalkbackOverlay";
import SourceMark from "@/components/lives/SourceMark";
import { chatSourceOf } from "@/lib/live-destinations";
import ScorePanel from "./ScorePanel";
import { applyScore, cleanRundown } from "@/lib/studio-score";
import { DEFAULT_MIX, cleanMixPatch, type MixState } from "@/lib/studio-mix";
import { CameraCodeSheet } from "./PhoneCameras";
import SaverBar from "./SaverBar";
import { CallersTryPanel, MomentsTryPanel, StandbyTryPanel } from "./CallersTry";
import { updateStrap } from "@/lib/studio-crew";
import { PRO_ON_AIR_MAX, PRO_SEATS_MAX } from "@/lib/rooms";
import type { StudioLayout } from "@/lib/studio";
import StudioShell, { Backstage, Icon, LayoutBar, Sheet, SettingRow, ring, type BackstagePerson, type Control } from "./StudioShell";
import { BannersPanel, BrandPanel, EmptyNote, MediaPanel, OnAirQueue, Toggle, useDesk } from "./StudioPanels";
import { DEFAULT_STUDIO, applyStudioPatch, cleanComment, queueWith, sayLine, subsFor, type StudioState } from "@/lib/studio";

// Media Live Studio PRO to try on /studio: the real programme picture, chrome and panels, changed only on this screen (uploads are
// left out: the logo, clips and sponsor spot need a live). The same rules clean what is typed as in a real live (lib/studio.ts).
// Cam and Share screen use this device's own camera or screen as a preview; nothing is sent anywhere.
const PEOPLE: Record<string, { name: string; avatar: string; role: string }> = {
  host: { name: "Tunde Bakare", avatar: "", role: "Host" }, g1: { name: "Dr. Naledi Mokoena", avatar: "", role: "Guest" },
  g2: { name: "Zanele Dube", avatar: "", role: "Guest" }, g3: { name: "Kwame Asante", avatar: "", role: "Guest" },
  // Media Studio Pro mode (?pro=1): phones joined as cameras by QR code.
  p1: { name: "Camera 2 · Wide", avatar: "", role: "Phone camera" }, p2: { name: "Camera 3 · Audience", avatar: "", role: "Phone camera" },
  p3: { name: "Camera 4 · Stage left", avatar: "", role: "Phone camera" }, p4: { name: "Camera 5 · Roaming", avatar: "", role: "Phone camera" },
};
// Pro mode: the team's own camera labels and when each camera joined (viewers see neither).
// Sample camera files for the try-out's Camera files tab (a show that ended an hour ago).
const CR_END = new Date(Date.now() - 3600_000).toISOString();
const CR_KEEP = new Date(Date.now() - 3600_000 + 30 * 86400_000).toISOString();
const crFile = (id: string, label: string, name: string, seconds: number, size: number, status: CamRecView["status"] = "ready"): CamRecView =>
  ({ id, uid: id, label, name, type: "video/webm", startedAt: CR_END, endedAt: status === "ready" ? CR_END : undefined, seconds, size, status, keepUntil: status === "ready" ? CR_KEEP : undefined });
const CR_FILES: CamRecView[] = [
  crFile("c1", "Camera 1 · Host desk", "Tunde (MC)", 11520, 4.0e9),
  crFile("c2", "Camera 2 · Altar wide", "Ada", 11400, 4.4e9),
  crFile("c3", "Camera 6 · Guest chair", "Femi", 11520, 4.2e9),
  crFile("c4", "Camera 3 · Guests", "Kwame", 7500, 2.6e9),
  crFile("c5", "Camera 4 · DJ and band", "Bisi", 0, 1.9e9, "recording"),
];
const LABELS: Record<string, string> = { host: "Camera 1 · Host desk", g1: "Camera 6 · Guest chair" };
const ADDED: Record<string, string> = { host: "16:58", g1: "17:02", g2: "17:04", g3: "17:05", p1: "17:01", p2: "17:01", p3: "17:03", p4: "17:06" };
// Pro mode: what each camera sends, in a live approved for 720p (lib/picture-size.ts). Camera 3 is on a weak network.
const SIZE: Record<string, number> = { host: 720, g1: 720, g2: 720, g3: 480, p1: 720, p2: 480, p3: 720, p4: 720 };
const SAMPLE = [
  { id: "c1", from: "v1", name: "Efua Addo", avatar: "", text: "We need to re-embrace our culture and survive economically, looking at the current state of affairs." },
  { id: "c2", from: "v2", name: "Jabari Mwangi", avatar: "", text: "The Oyo Empire had checks on the Alaafin long before Westminster. Why is this not in our syllabus?" },
  { id: "c3", from: "v3", name: "Sade Okonkwo", avatar: "", text: "Question for Dr. Mokoena: where should a parent start with a ten-year-old?" },
  { id: "c4", from: "v4", name: "Chidi Eze", avatar: "", text: "Watching from Enugu. The sound is perfect tonight!" },
  // Pro mode: comments from the creator's YouTube and Facebook lives, and from ClockIt-Na and NotesCube, in the same chat.
  { id: "c5", from: "youtube:y1", name: "Amaka Obi", avatar: "", text: "Greetings from London! Can Dr. Mokoena recommend a book on the Benin Kingdom?", src: "youtube" },
  { id: "c6", from: "facebook:f1", name: "Someone on Facebook", avatar: "", text: "My grandfather told us these stories. Thank you for this.", src: "facebook" },
  { id: "c7", from: "v7", name: "Tobi K.", avatar: "", text: "Sharing this with my whole class 🔥", src: "clockit" },
];
const START: StudioState = {
  ...DEFAULT_STUDIO, on: false,
  bug: { ...DEFAULT_STUDIO.bug, show: "The Emerging Voices", place: "Lagos · Johannesburg · London" },
  lower: { on: true, style: "headline", kicker: "Tonight's question", head: "African Mental Freedom: reclaiming the levers through history", name: "Dr. Naledi Mokoena", role: "Historian and author" },
  ticker: { on: true, tag: "NOTES LIVE", speed: "normal", lines: ["Join the conversation: comment and the moderators may put you on air", "Next week: the Oyo Empire and what it teaches about institutions", "The replay is on NotesApp straight after"] },
  rundown: { items: ["Welcome", "Tonight's question", "Our guest", "Viewer questions", "Goodbye"], at: 1 },
  subs: { ...DEFAULT_STUDIO.subs, on: true },
  comment: cleanComment(SAMPLE[0], "host"),
};
const SEATS = 5; // the host and up to four on stage in the try-out

// What the people on stage "say" in the try-out, so automatic subtitles can be seen: one voice, then two at once.
const SPEECH: [who: string, text: string][] = [
  ["g1", "and if we do not teach our own history"], ["g1", "someone else will teach it for us"], ["host", "but who decides what is taught?"],
  ["g1", "that is exactly the question"], ["host", "let us take a comment from Accra"],
];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function StudioDemo({ pro = false }: { pro?: boolean }) {
  // Pro mode: cameras carry no names; the people to name are saved ahead in Banners (owner, 27 Dec 2026).
  const [studio, setStudio] = useState<StudioState>(pro ? { ...START, tileNames: false, lower: { ...START.lower, on: false }, straps: [
    { id: "s1", name: "Tunde Bakare", role: "Host", cam: "host" }, { id: "s2", name: "Dr. Naledi Mokoena", role: "Historian and author", cam: "g1" },
    { id: "s3", name: "Zanele Dube", role: "Teacher, Soweto", cam: "" },
  ] } : START);
  const [stage, setStage] = useState<string[]>(pro ? ["host", "g1", "g2", "g3", "p1", "p2", "p3", "p4"] : ["host", "g1", "g2"]);
  // Media Studio Pro: who is on air (the rest of the stage waits backstage), the producer's next shot, and the phone-camera QR.
  const [onAir, setOnAir] = useState<string[]>(["host", "g1"]);
  const [shot, setShot] = useState<string[] | null>(null);
  const [shotLayout, setShotLayout] = useState<StudioLayout | null>(null);
  const [qr, setQr] = useState(false);
  const [saver, setSaver] = useState(false); // Pro mode: all viewers on 480p
  const [crSet, setCrSet] = useState<CamRecSetting>({ on: true, where: "server", at: "", by: "host" }); // Pro mode: every camera's recording
  const [tbTalk, setTbTalk] = useState<string[] | "all" | null>(null); // Pro mode: talkback, held to whom
  const [tbCues, setTbCues] = useState<{ uid: string; text: string; at: string; ack?: string }[]>([]);
  const [tryYt, setTryYt] = useState<string | undefined>("demo"); // Pro mode: the YouTube live connected
  // Pro mode's sound desk, with sample delays as the cameras would report them (a Wi-Fi phone a second behind).
  const [mix, setMix] = useState<MixState>({ ...DEFAULT_MIX, lat: { host: 110, g1: 140, g2: 160, g3: 150, p1: 190, p2: 1240, p3: 210, p4: 980 } });
  const backstage = Object.keys(PEOPLE).filter((u) => u !== "host" && !stage.includes(u) && (pro || !u.startsWith("p")));
  const stageRef = useRef(stage); stageRef.current = stage;
  const [note, setNote] = useState("");
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote((n) => (n === m ? "" : n)), 3500); };
  const [muted, setMuted] = useState(false);
  const [cam, setCam] = useState<MediaStream | null>(null);
  const [screen, setScreen] = useState(false);
  const [cc, setCc] = useState(true);
  const [settings, setSettings] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => { if (!studio.on) { setSecs(0); return; } const t = setInterval(() => setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [studio.on]);
  useEffect(() => () => cam?.getTracks().forEach((t) => t.stop()), [cam]);

  const subsOn = studio.subs.on;
  useEffect(() => {
    if (!subsOn) return;
    let i = 0;
    const speak = () => {
      const [uid, text] = SPEECH[i++ % SPEECH.length];
      if (!stageRef.current.includes(uid)) return;
      setStudio((cur) => { const out = sayLine(cur, { uid, name: PEOPLE[uid].name, text, ms: 3200 }, { stage: stageRef.current, now: new Date() }); return out.ok ? out.studio : cur; });
    };
    speak();
    const t = setInterval(speak, 3400);
    return () => clearInterval(t);
  }, [subsOn]);

  const act = async (body: Record<string, unknown>) => {
    setStudio((cur) => {
      switch (body.op) {
        case "on": return { ...cur, on: body.on === true };
        case "set": { const out = applyStudioPatch(cur, body.patch, { file: (u) => (u ? null : ""), stage }); if (!out.ok) { flash(out.error); return cur; } return out.studio; }
        case "comment": { const c = cleanComment(body.message, "host"); return { ...cur, comment: c, queue: c ? cur.queue.filter((q) => q.id !== c.id) : cur.queue }; }
        case "queue": { const c = cleanComment(body.message, "host"); return c ? { ...cur, queue: queueWith(cur.queue, c) } : cur; }
        case "unqueue": return { ...cur, queue: cur.queue.filter((q) => q.id !== body.messageId) };
        case "clip": return { ...cur, clip: null };
        case "subsfor": return subsFor(cur, String(body.uid), body.off === true);
        case "score": { const out = applyScore(cur.score ?? undefined, body.patch, new Date()); if (!out.ok) { flash(out.error); return cur; } return { ...cur, score: out.score }; }
        case "rundown": {
          const out = cleanRundown(cur.rundown, body.patch);
          if (!out.ok) { flash(out.error); return cur; }
          const seg = out.rundown.items[out.rundown.at] ?? "";
          return { ...cur, rundown: out.rundown, lower: seg && out.rundown.at !== cur.rundown.at ? { ...cur.lower, kicker: seg.toUpperCase() } : cur.lower };
        }
        default: return cur;
      }
    });
  };
  const onError = (m: string) => flash(/upload|sign in/i.test(m) ? "Uploads work in a real live: this is a try-out." : m);
  const desk = useDesk(act, onError);

  // This device's camera or screen, as the host's picture (a preview only).
  const stopVideo = () => { cam?.getTracks().forEach((t) => t.stop()); setCam(null); if (screen) { setScreen(false); setStudio((s) => ({ ...s, screen: "" })); } };
  const toggleCam = async () => {
    if (cam && !screen) { stopVideo(); return; }
    stopVideo();
    try { setCam(await navigator.mediaDevices.getUserMedia({ video: true, audio: false })); } catch { flash("Allow the camera to see yourself here. Nothing is sent: this is a try-out."); }
  };
  const toggleScreen = async () => {
    if (screen) { stopVideo(); return; }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
      cam?.getTracks().forEach((t) => t.stop());
      s.getVideoTracks()[0]?.addEventListener("ended", () => { setCam(null); setScreen(false); setStudio((x) => ({ ...x, screen: "" })); });
      setCam(s); setScreen(true); setStudio((x) => ({ ...x, screen: "host" }));
    } catch { flash("Sharing was cancelled."); }
  };
  const toStage = (u: string, on: boolean) => {
    if (on && stage.length >= SEATS) { flash("Every seat is taken. Take someone off the stage first."); return; }
    setStage((s) => (on ? [...s, u] : s.filter((x) => x !== u)));
    if (!on) setStudio((s) => ({ ...s, focus: s.focus === u ? "" : s.focus }));
  };

  // A second report beside the one on air, or in a quarter of its picture, straight on air (AudioRoom.tsx showBeside).
  const lead = (u: string) => [studio.focus, ...onAir].find((x) => !!x && x !== u && onAir.includes(x));
  const beside = (u: string, layout: "auto" | "quarter") => { const l = lead(u); if (!l) return; setOnAir([l, u]); setShot(null); setStudio((s) => ({ ...s, layout, focus: layout === "quarter" ? l : "" })); };
  const pv = (shot ?? onAir).filter((u) => stage.includes(u));
  const people: BackstagePerson[] = [
    ...stage.map((u): BackstagePerson => ({
      uid: u, name: u === "host" ? `${PEOPLE[u].name} (you)` : PEOPLE[u].name, avatar: "", stream: u === "host" ? cam : null, mirror: u === "host" && !screen,
      onStage: !pro || onAir.includes(u), badge: pro ? (onAir.includes(u) ? "On air" : pv.includes(u) ? "In preview" : "Backstage") : PEOPLE[u].role, ...(pro ? { label: LABELS[u], added: ADDED[u], size: SIZE[u] } : {}), micOff: u === "host" && muted, talking: studio.said.at(-1)?.uid === u, focus: studio.layout !== "auto" && studio.layout !== "grid" && (studio.focus || "host") === u,
      primary: u === "host" ? undefined : { label: "Remove from stage", run: () => toStage(u, false) },
      actions: [
        ...(pro ? [pv.includes(u) ? { label: "Remove from preview", run: () => setShot(pv.filter((x) => x !== u)) } : { label: "Add to preview", run: () => (pv.length < PRO_ON_AIR_MAX ? setShot([...pv, u]) : flash(`Up to ${PRO_ON_AIR_MAX} on air at once.`)) },
          onAir.includes(u) ? { label: "Take off air now", run: () => setOnAir(onAir.filter((x) => x !== u)) } : { label: "Put on air now", run: () => setOnAir([...onAir, u]) },
          ...(lead(u) ? [{ label: `Side by side with ${PEOPLE[lead(u)!].name}`, run: () => beside(u, "auto") }, { label: `Quarter inset on ${PEOPLE[lead(u)!].name}`, run: () => beside(u, "quarter") }] : [])] : []),
        ...(stage.length > 1 ? [{ label: "Put in focus", run: () => void desk.set("focus", { focus: u === "host" ? "" : u }) }] : []),
        { label: "Name in the lower third", run: () => void desk.set("lower", { lower: { name: PEOPLE[u].name, role: PEOPLE[u].role === "Host" ? "Host" : studio.lower.role, on: true } }) },
        ...(u !== "host" ? [{ label: "Remove from stage", run: () => toStage(u, false), danger: true }] : []),
      ],
    })),
    ...backstage.map((u): BackstagePerson => ({
      uid: u, name: PEOPLE[u].name, avatar: "", stream: null, onStage: false, badge: u === "g3" ? "Asked to come on stage" : "Backstage", waiting: u === "g3" ? "Hand up" : undefined,
      primary: { label: "Add to stage", run: () => toStage(u, true) }, actions: [{ label: "Add to stage", run: () => toStage(u, true) }],
    })),
  ];
  const controls: Control[] = [
    { id: "mic", label: muted ? "Unmute" : "Mic", icon: muted ? "micOff" : "mic", off: muted, pressed: muted, tip: muted ? "Turn your microphone on" : "Mute your microphone", onClick: () => setMuted((m) => !m) },
    { id: "cam", label: cam && !screen ? "Cam" : "Cam off", icon: cam && !screen ? "cam" : "camOff", off: !cam || screen, tip: cam && !screen ? "Turn your camera off" : "Turn your camera on", onClick: () => void toggleCam() },
    { id: "screen", label: screen ? "Stop share" : "Share", icon: "screen", active: screen, pressed: screen, tip: screen ? "Stop sharing your screen" : "Share your screen", onClick: () => void toggleScreen() },
    { id: "invite", label: "Invite", icon: "invite", tip: "Copy the guest link", onClick: () => flash("In a live, this copies the live's link: guests open it and ask to come on stage.") },
    ...(pro ? [{ id: "phonecam", label: "Phone", icon: "cam" as const, tip: "Add a phone camera with a QR code", onClick: () => setQr(true) }] : []),
    { id: "settings", label: "Settings", icon: "settings", expanded: settings, tip: "Studio settings", onClick: () => setSettings(true) },
    { id: "leave", label: "Leave", icon: "leave", danger: true, tip: "Leave the studio", onClick: () => flash("In a live, this leaves the studio. This is a try-out.") },
  ];
  const queued = new Set(studio.queue.map((q) => q.id));

  return (
    <StudioShell embedded title="African Mental Freedom: reclaiming the levers through history"
      destination={<>
        <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#35C27A]" />NotesApp Live · The Emerging Voices</span>
        <span className="rounded-full border border-dashed border-white/25 px-2 py-px text-white/50" title="Sending the same programme to LinkedIn Live is being built">LinkedIn Live · coming soon</span>
      </>}
      status={{ live: studio.on, time: clock(secs), viewers: studio.on ? "1,284 watching" : undefined, preview: "Preview · not live" }}
      primary={studio.on
        ? <button type="button" onClick={() => { void act({ op: "on", on: false }); flash("Broadcast ended. (A try-out: nothing was sent.)"); }} className={`rounded-lg bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold hover:bg-[#c90f28] ${ring}`}>End broadcast</button>
        : <button type="button" onClick={() => void act({ op: "on", on: true })} className={`rounded-lg bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold shadow-[0_0_0_3px_rgba(229,18,47,0.25)] hover:bg-[#c90f28] ${ring}`}>Go live</button>}
      notice={note ? <p className="rounded-lg bg-white/10 px-3 py-2 text-xs" role="status">{note}</p> : undefined}
      belowStage={pro ? <ProgramDesk studio={studio} preview={pv} onAir={onAir} backstage={stage.length - onAir.length} hostUid="host" me="host" person={(u) => PEOPLE[u]}
        videos={{}} myCam={cam} layout={shotLayout ?? studio.layout} setLayout={setShotLayout} busy={false}
        onTake={() => { setOnAir(pv); setStudio((s) => ({ ...s, layout: shotLayout ?? s.layout, ...(s.strapCam && !pv.includes(s.strapCam) ? { lower: { ...s.lower, on: false }, strapCam: "" } : {}) })); setShot(null); setShotLayout(null); }}
        onClear={() => { setShot(null); setShotLayout(null); }} /> : undefined}
      stage={<ProgramFrame studio={studio} stage={pro ? onAir : stage} hostUid="host" me="host" person={(u) => PEOPLE[u]} videos={{}} myCam={cam} talking={studio.said.length ? { [studio.said.at(-1)!.uid]: true } : {}} sub={(u) => (u === "host" ? "Host" : "")} pro={pro} hideSubs={!cc} />}
      layoutBar={<LayoutBar layout={studio.layout} busy={desk.busy === "layout"} onPick={(l) => void desk.set("layout", { layout: l })} screen={studio.screen ? PEOPLE[studio.screen]?.name : ""} />}
      backstage={<>{pro && <SaverBar saver={saver ? { at: "", why: "producer" } : undefined} busy={false} onChange={setSaver} />}<Backstage people={people} empty={pro ? PRO_SEATS_MAX + 1 - stage.length : Math.max(0, SEATS + 1 - stage.length - backstage.length)} onInvite={() => flash("In a live, this copies the live's link for a guest.")} inviteHint="Invite a guest" /></>}
      controls={controls}
      tabs={[
        {
          id: "comments", label: "Comments", icon: "comments", badge: SAMPLE.filter((m) => pro || !("src" in m)).length, body: (
            <div className="space-y-3 p-3">
              <OnAirQueue studio={studio} desk={desk} />
              <ul className="space-y-2">
                {pro && <PlatformComments connected={{ youtube: tryYt }} status={{ youtube: true, facebook: false }} onConnect={async (p, link) => { if (p === "youtube") setTryYt(link ? "demo" : undefined); }} />}
                {SAMPLE.filter((m) => pro || !("src" in m)).map((m) => {
                  const airing = studio.comment?.id === m.id;
                  return (
                    <li key={m.id} className={`rounded-lg p-3 text-sm ${airing ? "bg-[#E5122F]/15 ring-1 ring-[#E5122F]" : "bg-white/[0.05]"}`}>
                      <p className="font-ui text-xs">{pro && <SourceMark src={chatSourceOf(m)} className="mr-1.5" />}<b>{m.name}</b></p>
                      <p className="mt-0.5 text-white/85">{m.text}</p>
                      <div className="mt-2 flex gap-2 text-[11px]">
                        {airing
                          ? <button type="button" onClick={() => void act({ op: "comment", message: null })} className={`rounded bg-[#E5122F] px-2 py-1 font-extrabold ${ring}`}>On stage · take off</button>
                          : <button type="button" onClick={() => void act({ op: "comment", message: m })} className={`rounded bg-white px-2 py-1 font-extrabold text-ink ${ring}`}>Show on stage</button>}
                        {!airing && <button type="button" disabled={queued.has(m.id)} onClick={() => void act({ op: "queue", message: m })} className={`rounded bg-white/10 px-2 py-1 font-semibold hover:bg-white/20 disabled:opacity-40 ${ring}`}>{queued.has(m.id) ? "Queued" : "Queue"}</button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="text-[11px] text-white/45">In a live, the moderators who may put comments on air see these buttons beside each comment in the chat.</p>
            </div>
          ),
        },
        ...(pro ? [{ id: "callers", label: "Callers", icon: "phone" as const, badge: 27, body: <CallersTryPanel flash={flash} onShow={(u) => { const s = updateStrap(u); void desk.set("lower", { lower: { kicker: s.kicker, head: s.head, style: "headline", on: true } }); flash("On screen as provisional. Turn it off under Banners."); }} /> }] : []),
        ...(pro ? [{ id: "standby", label: "Standby", icon: "standby" as const, body: <StandbyTryPanel flash={flash} /> }, { id: "moments", label: "Moments", icon: "moment" as const, body: <MomentsTryPanel flash={flash} /> }] : []),
        { id: "banners", label: "Banners", icon: "banners", body: <BannersPanel studio={studio} stage={stage} nameOf={(u) => PEOPLE[u]?.name ?? "Guest"} labelOf={(u) => (pro ? LABELS[u] ?? "" : "")} desk={desk} tryOut /> },
        { id: "brand", label: "Brand", icon: "brand", body: <BrandPanel studio={studio} desk={desk} onError={onError} pro={pro} /> },
        ...(pro ? [{ id: "score", label: "Score", icon: "score" as const, body: <ScorePanel score={studio.score} rundown={studio.rundown} busy={false}
          onScore={(patch) => void act({ op: "score", patch })} onRundown={(patch) => void act({ op: "rundown", patch })} /> }] : []),
        ...(pro ? [{ id: "talkback", label: "Talkback", icon: "headset" as const, badge: 1, body: (
          <div>
            <TalkbackPanel voice people={stage.filter((u) => u !== "host").map((u) => ({ uid: u, name: LABELS[u] ?? PEOPLE[u].name }))}
              talkingToMe={[{ from: "p3", name: PEOPLE.p3?.name ?? "Camera 3", at: "" }]}
              cues={tbCues.map((c) => ({ ...c, name: LABELS[c.uid] ?? PEOPLE[c.uid]?.name ?? "Camera" }))}
              onPress={async (on, to) => { setTbTalk(on ? to : null); }}
              onCue={async (to, text) => {
                const at = new Date().toISOString();
                const list = (to === "all" ? stage.filter((u) => u !== "host") : to);
                setTbCues((cur) => [...list.map((uid) => ({ uid, text, at })), ...cur.filter((c) => !list.includes(c.uid))]);
                // The other cameras tap Got it after a moment; Camera 6's phone, shown below, waits for you to tap it there.
                window.setTimeout(() => setTbCues((cur) => cur.map((c) => (c.at === at && c.uid !== "g1" ? { ...c, ack: new Date().toISOString() } : c))), 2500);
              }} />
            <div className="mx-3 mb-4">
              <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">On {LABELS.g1}&apos;s phone</p>
              <div className="relative h-80 overflow-hidden rounded-2xl bg-gradient-to-b from-[#5A3A1E] to-[#21140C]" data-camera-preview>
                <TalkbackOverlay inline voice cueFrom={PEOPLE.host.name} onAnswer={async () => {}} onAck={() => setTbCues((cur) => cur.map((c) => (c.uid === "g1" ? { ...c, ack: new Date().toISOString() } : c)))}
                  talking={tbTalk && (tbTalk === "all" || tbTalk.includes("g1")) ? { name: PEOPLE.host.name, toAll: tbTalk === "all" } : null}
                  cue={(() => { const c = tbCues.find((x) => x.uid === "g1" && !x.ack); return c ? { text: c.text, by: "host", at: c.at } : null; })()} />
              </div>
            </div>
          </div>
        ) }] : []),
        ...(pro ? [{ id: "camfiles", label: "Camera files", icon: "rec" as const, body: (
          <div>
            <CameraFilesPanel live allowanceGb={25} camRec={crSet} files={CR_FILES} used={CR_FILES.reduce((n, f) => n + f.size, 0)}
              onSet={(on, where) => setCrSet({ on, where, at: new Date().toISOString(), by: "host" })}
              onDownload={() => flash("In a real show this downloads the camera's file.")} />
            {crSet.on && (
              <div className="mx-3 mb-4">
                <p className="mb-1.5 font-ui text-[11px] font-bold uppercase tracking-wide text-white/45">On {LABELS.g1}&apos;s phone</p>
                <div className="relative h-40 overflow-hidden rounded-2xl bg-gradient-to-b from-[#5A3A1E] to-[#21140C]" data-camrec-preview>
                  <div className="absolute left-3 top-3 max-w-[16rem] rounded-xl bg-black/70 px-3 py-2 font-ui text-[11px] text-white backdrop-blur" role="status">
                    <p><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-[#E5122F]" />Recording {crSet.where === "server" ? "to our server" : "on this phone"} · 1.2 GB</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) }] : []),
        ...(pro ? [{ id: "sound", label: "Sound", icon: "mic" as const, body: <SoundPanel mix={mix} people={stage.map((u) => ({ uid: u, name: PEOPLE[u].name }))} onAir={onAir} busy={false}
          onChange={(patch) => { const out = cleanMixPatch(mix, patch, stage); if (out.ok) setMix(out.mix); else flash(out.error); }} /> }] : []),
        { id: "media", label: "Media", icon: "media", body: <MediaPanel studio={studio} desk={desk} onError={onError} /> },
        {
          id: "recording", label: "Recording", icon: "rec", body: (
            <EmptyNote icon="rec" title="Recording is chosen when the live starts">
              Tick <b>Record this live</b> on Go live. Everyone who joins is told, speakers agree before their mic goes on, and the replay is yours to publish. A red <b>REC</b> shows in the top bar while it records.
            </EmptyNote>
          ),
        },
      ]}
      overlay={qr ? <CameraCodeSheet link="https://www.notesapp.name.ng/live/try-out?cam=demo-code" callLink="https://www.notesapp.name.ng/studio/device/try-out?code=demo-code" seatsLeft={PRO_SEATS_MAX + 1 - stage.length} onNew={() => flash("In a live, this makes a new code and ends the old one.")} onClose={() => setQr(false)} /> : settings && (
        <Sheet title="Studio settings" onClose={() => setSettings(false)}>
          <SettingRow label="Subtitles on my screen" hint="Only changes what you see (CC)"><Toggle on={cc} onChange={setCc} label="Subtitles on my screen" /></SettingRow>
          <SettingRow label="Editors and moderators" hint="In a live, the host names who runs the graphics and the comments"><span className="flex items-center gap-1 text-xs text-white/50"><Icon name="lock" className="h-3.5 w-3.5" />In a live</span></SettingRow>
          <SettingRow label="Stream to LinkedIn Live" hint="The same programme, at the same time"><span className="text-xs text-white/50">Coming soon</span></SettingRow>
        </Sheet>
      )}
    />
  );
}
