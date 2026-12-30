"use client";
// The callers' part of Media Studio Pro to try with sample people, nothing sent anywhere: CallersTryPanel is the Callers tab on /studio?pro=1,
// CallersTry is /studio/callers, the screens a caller, a volunteer, the call phone and the drone's frame show. The real components, drawn
// with made-up names. A phone's box holds "fixed" screens inside it because it has a transform.
import SendingSize from "./SendingSize";
import { sendingText } from "@/lib/picture-size";
import { useState, useEffect } from "react";
import { FULL_CROP, isFullCrop, type CallerWant, type Crop, type CrewRow, type LineOpen, type LineRow, type UpdateRow } from "@/lib/studio-crew";
import type { CrewView, InviteView } from "@/lib/studio-crew-server";
import { CallerSeat, WaitingCard, WantForm } from "./CallIn";
import { CallPhoneView } from "./CallPhone";
import CallersPanel, { type SeatedCaller } from "./CallersPanel";
import { DangerCard, HiddenSeatView, SafetyDock, SafetyForm } from "./Safety";
import type { SafetyRow } from "@/lib/studio-safety";
import { CrewJoinView } from "./CrewJoin";
import { CrewManagerView } from "./CrewManager";
import { ReporterBadgeCard } from "./ReporterBadge";
import { StateDeskView } from "./StateDesk";
import type { LeadView } from "@/lib/studio-lead-server";
import MomentsPanel, { type MarkCam } from "./MomentsPanel";
import StandbyPanel from "./StandbyPanel";
import type { MomentRow, StudioReel } from "@/lib/studio-moments";
import type { StandbyRow } from "@/lib/studio-standby";
import { CropBar, CropFrame } from "./InputFeeds";
import { AppFeedsView } from "./AppFeeds";
import { FeedPhoneView } from "./FeedPhone";
import type { FeedPage } from "@/lib/studio-feeds-server";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const row = (uid: string, name: string, state: string, place: string, device: string, ready: boolean, stops = "", access: CrewRow["access"] = "reporter"): CrewRow =>
  ({ uid, name, username: name.toLowerCase().split(" ")[0], avatar: "", access, status: "in", state, place, device, stops, at: ago(4000), ready, ...(ready ? { readyAt: ago(60) } : {}) });
const TEAM: CrewRow[] = [
  row("t1", "Amina Yusuf", "Kano", "Unit 102, Dala", "KAN-007, phone and tripod", true, "11:30 Unit 104, 14:00 collation centre"),
  row("t2", "Bayo Adeleke", "Lagos", "Unit 019, Mushin", "LAG-014, phone", true),
  row("t3", "Chika Obi", "Enugu", "Ward 4, Nsukka", "ENU-003, phone", true),
  row("t4", "Dayo Peters", "Lagos", "Unit 033, Yaba", "LAG-021, drone and phone", true, "09:00 Yaba, 13:00 Surulere"),
  row("t5", "Ebiere Tamuno", "Rivers", "Unit 008, Obio", "RIV-002, phone", false),
  row("t6", "Farouk Bello", "Kaduna", "Unit 051, Zaria", "", false, "", "updates"),
  { ...row("t7", "Ada Eze", "Anambra", "Awka", "", true, "", "lead"), leads: "Anambra" },
];
const LINE: LineRow[] = [
  { uid: "t1", name: "Amina Yusuf", avatar: "", want: "both", place: "Unit 102, Dala", at: ago(6), state: "waiting", region: "Kano", safety: { around: "violence", camera: "no", sound: "whisper" }, team: true, device: "KAN-007, phone and tripod", stops: "11:30 Unit 104, 14:00 collation centre" },
  { uid: "w1", name: "Ngozi Umeh", avatar: "", want: "audio", place: "Unit 011, Onitsha", at: ago(4), state: "waiting", region: "Anambra", safety: { around: "tense", camera: "hidden", sound: "talk" }, picked: true, pick: { by: "ld", name: "Ada Eze", state: "Anambra", note: "Counting has started there", at: ago(2) } },
  { uid: "t3", name: "Chika Obi", avatar: "", want: "both", place: "Ward 4, Nsukka", at: ago(2), state: "called", calledAt: ago(0), region: "Enugu", safety: { around: "calm", camera: "open", sound: "talk" }, team: true, device: "ENU-003, phone" },
  { uid: "w2", name: "Segun Ajayi", avatar: "", want: "video", place: "Unit 027, Ibadan", at: ago(1), state: "waiting" },
];
const UPDATES: UpdateRow[] = [
  { id: "u1", uid: "t1", name: "Amina Yusuf", place: "Unit 102, Dala", text: "Voting has started. About 200 people in the line, calm.", at: ago(3), from: "line" },
  { id: "u2", uid: "t4", name: "Dayo Peters", place: "Unit 033, Yaba", text: "Materials arrived 40 minutes late. Counting tables are being set up now.", at: ago(9), from: "team" },
  { id: "u3", uid: "t5", name: "Ebiere Tamuno", place: "Unit 008, Obio", text: "Rain here. People are waiting under the school roof.", at: ago(21), from: "team", done: ago(15) },
];
const HOT: SafetyRow[] = [
  { uid: "d1", name: "Musa Bello", place: "Unit 044", state: "Kano", around: "violence", camera: "no", sound: "no", at: ago(0), hot: true, danger: new Date(Date.now() - 12_000).toISOString(), wasOn: true },
  { uid: "t1", name: "Amina Yusuf", place: "Unit 102, Dala", state: "Kano", around: "violence", camera: "no", sound: "whisper", at: ago(5), hot: true },
  { uid: "w1", name: "Ngozi Umeh", place: "Unit 011, Onitsha", state: "Anambra", around: "tense", camera: "hidden", sound: "talk", at: ago(3), hot: true },
  { uid: "h1", name: "Yusuf Danladi", place: "Unit 077, Fagge", state: "Kano", around: "tense", camera: "hidden", sound: "talk", at: ago(8), hot: true, seat: "h-1" },
];
export const DESK: LeadView = {
  title: "Nigeria Decides", state: "Lagos", open: "team", safety: true,
  line: [
    { uid: "l1", name: "Bayo Adeleke", avatar: "", want: "both", place: "Unit 019, Mushin", at: ago(7), state: "waiting", region: "Lagos", team: true, device: "LAG-014, phone", safety: { around: "calm", camera: "open", sound: "talk" }, picked: true, pick: { by: "me", name: "You", state: "Lagos", note: "Counting has started", at: ago(1) } },
    { uid: "l2", name: "Kemi Ojo", avatar: "", want: "audio", place: "Unit 044, Surulere", at: ago(3), state: "waiting", region: "Lagos", safety: { around: "tense", camera: "no", sound: "whisper" } },
  ],
  updates: [{ id: "k1", uid: "l3", name: "Dayo Peters", place: "Unit 033, Yaba", text: "Materials arrived 40 minutes late. Counting tables are being set up now.", at: ago(9), from: "team" }, { id: "k2", uid: "l1", name: "Bayo Adeleke", place: "Unit 019, Mushin", text: "About 150 people in the line, calm.", at: ago(26), from: "team", done: ago(20), shown: ago(20) }],
  people: [row("l1", "Bayo Adeleke", "Lagos", "Unit 019, Mushin", "LAG-014, phone", true), row("l3", "Dayo Peters", "Lagos", "Unit 033, Yaba", "LAG-021, drone and phone", true, "09:00 Yaba, 13:00 Surulere"), row("l4", "Tola Ige", "Lagos", "Unit 007, Epe", "", false)],
  seated: [], hot: [],
};
const GROUPS = [{ cid: "g1", title: "Lagos reporters", members: 42 }, { cid: "g2", title: "Kano reporters", members: 38 }];

// The sample times ("1 min ago", "in danger since…") are worked out when this file loads, which on the server can be minutes before the
// browser loads it, so the panels /studio?pro=1 borrows are drawn in the browser only, like CallersTry below (v0.358.1: the server's
// "1 min ago" against the browser's "just now" broke the page's hydration once the server had been up a minute).
function useHere() { const [here, setHere] = useState(false); useEffect(() => setHere(true), []); return here; }
const Opening = () => <p className="py-10 text-center text-sm text-white/50">Opening the samples…</p>;
export function CallersTryPanel(p: { onShow: (u: UpdateRow) => void; flash: (m: string) => void; start?: "line" | "updates" | "people" }) { return useHere() ? <CallersTryPanelHere {...p} /> : <Opening />; }
export function StandbyTryPanel(p: { flash: (m: string) => void }) { return useHere() ? <StandbyTryPanelHere {...p} /> : <Opening />; }
export function MomentsTryPanel(p: { flash: (m: string) => void }) { return useHere() ? <MomentsTryPanelHere {...p} /> : <Opening />; }
function CallersTryPanelHere({ onShow, flash, start }: { onShow: (u: UpdateRow) => void; flash: (m: string) => void; start?: "line" | "updates" | "people" }) {
  const [open, setOpen] = useState<LineOpen>("everyone"), [line, setLine] = useState(LINE), [updates, setUpdates] = useState(UPDATES);
  const [safety, setSafety] = useState(true), [hot, setHot] = useState(HOT);
  const [seated, setSeated] = useState<SeatedCaller[]>([{ uid: "t2", name: "Bayo Adeleke", place: "Unit 019, Mushin", onAir: false }]);
  const drop = (uid: string) => setLine((l) => l.filter((e) => e.uid !== uid));
  return <CallersPanel start={start} open={open} n={line.length + 23} line={line} updates={updates} people={TEAM} groups={GROUPS} seated={seated} seatsFree={12} mayStage mayShow host busy="" err=""
    safety={safety} hot={safety ? hot : []} onSafety={setSafety} onHiddenDown={(seat) => setHot((l) => l.filter((h) => h.seat !== seat))}
    onQuiet={async (uid, b) => { if (b.seen) setHot((l) => l.filter((h) => h.uid !== uid)); else flash(b.ask ? "In a live, the three questions open on their screen, silently." : "In a live, this shows on their screen without a sound."); return true; }}
    onOpen={setOpen} onDrop={drop} onView={() => {}} onTeam={() => flash("In a live, this opens your team: links, requests and groups. See it on the callers' page.")}
    onUp={(uid) => { const e = line.find((x) => x.uid === uid); if (e) { drop(uid); setSeated((s) => [...s, { uid, name: e.name, place: e.place, onAir: false }]); } }}
    onBack={(uid) => { const c = seated.find((x) => x.uid === uid); setSeated((s) => s.filter((x) => x.uid !== uid)); if (c) setLine((l) => [{ uid, name: c.name, avatar: "", want: "both", place: c.place, at: ago(0), state: "waiting", team: true }, ...l]); }}
    onCall={(uid) => { const m = TEAM.find((x) => x.uid === uid); if (m && !line.some((e) => e.uid === uid)) setLine((l) => [...l, { uid, name: m.name, avatar: "", want: "both", place: m.place, at: ago(0), state: "called", calledAt: ago(0), team: true, device: m.device }]); flash("In a live, their phone rings like a NotesChat call. They come backstage when they answer."); }}
    onShow={onShow} onDone={(u, done) => setUpdates((l) => l.map((x) => (x.id === u.id ? { ...x, done: done ? ago(0) : undefined } : x)))} onAsk={async () => { flash("In a live, this goes to your NotesChat groups."); return true; }} />;
}

const STANDBY: StandbyRow[] = [
  { uid: "s1", name: "Tunde Bakare", avatar: "", role: "presenter", topic: "Until 2 PM", state: "air", seconds: 5400 }, { uid: "s2", name: "Ruth Danjuma", avatar: "", role: "presenter", topic: "From 2 PM", state: "ready", seconds: 0 },
  { uid: "s3", name: "Dr. Ify Nwosu", avatar: "", role: "commentator", topic: "Results and turnout", state: "ready", seconds: 0 }, { uid: "s4", name: "Musa Garba", avatar: "", role: "commentator", topic: "Law, back at 4 PM", state: "away", seconds: 0 },
  { uid: "s5", name: "A. Bello", avatar: "", role: "party", party: "Party A", state: "ready", seconds: 720 }, { uid: "s6", name: "C. Eze", avatar: "", role: "party", party: "Party B", state: "ready", seconds: 720 }, { uid: "s7", name: "D. Ojo", avatar: "", role: "party", party: "Party C", state: "ready", seconds: 240 },
];
function StandbyTryPanelHere({ flash }: { flash: (m: string) => void }) {
  const [people, setPeople] = useState(STANDBY);
  return <StandbyPanel people={people} mayStage host quiet={false} busy="" err="" onTeam={() => flash("In a live, this opens your team. Set someone's part in the show there.")} onCall={(uid) => { setPeople((l) => l.map((x) => (x.uid === uid ? { ...x, state: "called" as const } : x))); flash("In a live, their phone rings. They come backstage when they answer."); }} />;
}
const moment = (id: string, h: number, tag: string, where: string, note: string, camera: string, seconds: number, shown = false): MomentRow => ({ id, url: "sample", byName: "", camera, tag, where, note, at: ago(h * 60), seconds, from: 0, to: seconds, size: 0, created: ago(h * 60), keepUntil: ago(-40_000), ...(shown ? { shownAt: ago(30) } : {}) });
const MOMENTS = [moment("m1", 1.1, "Counting", "Kano", "Agents check the first ballot papers", "Camera 4", 90), moment("m2", 2.4, "Long line", "Enugu", "Drone over the school", "Drone", 45), moment("m3", 3.2, "Interview", "Lagos", "First-time voter", "Camera 2", 62), moment("m4", 5, "Good picture", "Rivers", "Sunrise over the creek", "Camera 6", 30, true)];
const TRY_CAMS: MarkCam[] = [{ uid: "c4", label: "Camera 4 · Dala", where: "Kano", video: true }, { uid: "c2", label: "Camera 2 · Mushin", where: "Lagos", video: true }, { uid: "dr", label: "Drone", where: "Enugu", video: true }];
function MomentsTryPanelHere({ flash }: { flash: (m: string) => void }) {
  const [cam, setCam] = useState("c4"), [list, setList] = useState(MOMENTS), [quiet, setQuiet] = useState(["m3", "m2"]), [loop, setLoop] = useState(true), [reel, setReel] = useState<StudioReel | null>(null);
  return <MomentsPanel cams={TRY_CAMS} cam={cam} onCam={setCam} picture={<Scene />} held={30} recorded saving={[]} moments={list} quiet={quiet} loop={loop} reel={reel} mayPlay busy="" err=""
    onMark={(m) => { setList((l) => [{ ...moment(`n${l.length}`, 0, m.tag, m.where, m.note, TRY_CAMS.find((c) => c.uid === m.cam)!.label, 90) }, ...l]); flash("In a live, this keeps the last 30 seconds and the next minute."); }} onQuiet={(ids, on) => { setQuiet(ids); setLoop(on); }}
    onTrim={(m, from, to) => setList((l) => l.map((x) => (x.id === m.id ? { ...x, from, to } : x)))} onDelete={(m) => setList((l) => l.filter((x) => x.id !== m.id))} onDownload={() => flash("In a live, the file saves to your computer.")}
    onPlay={() => { setReel({ items: quiet.flatMap((id) => { const m = list.find((x) => x.id === id); return m ? [{ id, url: "", label: "", from: m.from, to: m.to }] : []; }), at: ago(0), loop, by: "" }); flash("In a live, everyone watching now sees these, marked Recorded earlier."); }} onStop={() => setReel(null)} />;
}

function Phone({ title, children, dark, id }: { title: string; children: React.ReactNode; dark?: boolean; id: string }) {
  return (
    <figure className="w-full max-w-[360px]" data-try={id}>
      <div className={`relative h-[640px] overflow-hidden rounded-[2rem] border-[6px] border-ink shadow-xl ${dark ? "bg-black" : "bg-paper"}`} style={{ transform: "translateZ(0)" }}>{children}</div>
      <figcaption className="mt-2 text-center font-ui text-sm font-semibold text-ink">{title}</figcaption>
    </figure>
  );
}
const Scene = () => <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(#8fb7d6 0 38%, #b9c7a0 38% 46%, #c9a777 46%)" }}><div className="absolute bottom-[30%] left-[12%] h-[34%] w-[46%] rounded-sm" style={{ background: "#e9dcc3" }} /><div className="absolute bottom-[30%] left-[24%] h-[18%] w-[12%] bg-[#6b4a2f]" /><div className="absolute bottom-[18%] right-[12%] h-[26%] w-[14%] rounded-t-full bg-[#3a4f7a]" /></div>;
// A drone app's screen, drawn: the picture with numbers and buttons round its edges.
const DroneScreen = () => (
  <svg viewBox="0 0 640 360" className="block w-full" role="img" aria-label="A drone app's screen, with numbers and buttons round the edges">
    <rect width="640" height="360" fill="#7d9a63" /><path d="M0 210 640 120v46L0 262Z" fill="#9b9285" /><path d="M250 0h44l70 360h-52Z" fill="#a79e90" />
    {[[70, 60], [150, 40], [430, 40], [520, 70], [90, 300], [190, 290], [450, 250], [560, 270]].map(([x, y], i) => <g key={i}><rect x={x} y={y} width="62" height="40" fill={i % 2 ? "#b5543d" : "#c9c2b4"} /><path d={`M${x} ${y + 20}h62`} stroke="#0003" strokeWidth="2" /></g>)}
    {Array.from({ length: 26 }, (_, i) => <circle key={i} cx={300 + (i % 9) * 9} cy={150 + Math.floor(i / 9) * 9} r="3" fill="#222" />)}
    <g fill="#fff" fontFamily="sans-serif" fontSize="13" fontWeight="700"><rect width="640" height="26" fill="#000a" /><text x="12" y="18">GPS 14   N mode</text><text x="520" y="18">71%   12:08</text><rect y="330" width="640" height="30" fill="#000a" /><text x="12" y="350">H 48.2 m   D 112 m   3.1 m/s</text></g>
    <circle cx="612" cy="180" r="17" fill="none" stroke="#fff" strokeWidth="4" /><circle cx="612" cy="180" r="10" fill="#e5122f" /><rect x="10" y="160" width="26" height="40" rx="5" fill="#000a" />
  </svg>
);
const INVITE: InviteView = { host: { name: "The Emerging Voices", username: "emergingvoices", avatar: "" }, access: "reporter", leads: "", label: "Lagos volunteers", approve: true, why: "", me: null, live: null };
const CREW: CrewView = {
  site: "https://naapp.tech", groups: GROUPS, canLink: [{ cid: "g3", title: "Rivers reporters", members: 12 }], team: TEAM,
  asking: [{ ...row("a1", "Halima Sani", "Kano", "Unit 077, Fagge", "phone", false), status: "asked" }],
  links: [
    { code: "sample-link-aaaa", access: "reporter", label: "Lagos volunteers", max: 40, used: 17, approve: true, endsAt: new Date(Date.now() + 12 * 86_400_000).toISOString(), at: ago(3000), working: true, why: "" },
    { code: "sample-link-bbbb", access: "updates", label: "Results from wards", max: 200, used: 64, approve: false, endsAt: new Date(Date.now() + 12 * 86_400_000).toISOString(), at: ago(4000), working: true, why: "" },
    { code: "sample-link-cccc", access: "producer", label: "Night producer", max: 1, used: 1, approve: true, endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), at: ago(6000), working: false, why: "Everyone this link was for has joined." },
  ],
};

export const FEED: FeedPage = { key: "yourcodeisputhere2027", url: "https://notesapp.name.ng/api/studio/whip", label: "Drone, Lagos Island", title: "Nigeria Decides", host: "The Emerging Voices", kind: "phone", state: "waiting", onAir: false, kbps: 1200, fps: 24, height: 720 };
export const DJI_FEED: FeedPage = { ...FEED, kind: "dji", key: "yourcode2027", label: "DJI Mini 4 Pro, Kano", address: "rtmp://203.0.113.9/live/yourcode2027" };
export const APP_ROWS = (["on", "waiting"] as const).map((state, i) => ({ seat: `s${i}`, state, f: { owner: "h", kind: "phone" as const, label: i ? "Drone, Kano" : "Drone, Lagos Island", at: "", ...(i ? {} : { crop: { x: 0.08, y: 0.1, w: 0.82, h: 0.8 } }) } }));

// The sample's "9 min ago" is worked out when this file loads, so it's drawn in the browser only: the server's figure would be older.
export default function CallersTry() {
  const [here, setHere] = useState(false);
  useEffect(() => setHere(true), []);
  return here ? <TryAll /> : <p className="py-20 text-center text-slate">Opening the samples…</p>;
}
function TryAll() {
  const [feed, setFeed] = useState<FeedPage>(FEED);
  const [inv, setInv] = useState<InviteView>(INVITE), [want, setWant] = useState<CallerWant | null>(null), [seatWant, setSeatWant] = useState<CallerWant>("audio"), [muted, setMuted] = useState(false), [air, setAir] = useState(false);
  const [on, setOn] = useState(true), [label, setLabel] = useState("Phone line"), [vol, setVol] = useState(0.8), [crop, setCrop] = useState<Crop>({ x: 0.08, y: 0.1, w: 0.82, h: 0.8 }), [note, setNote] = useState("");
  const [danger, setDanger] = useState(false);
  const [desk, setDesk] = useState(DESK), [deskNote, setDeskNote] = useState("");
  const deskAct = async (_: string, b: Record<string, unknown>, say = "") => {
    const pick = b.on === false ? undefined : { by: "me", name: "You", state: "Lagos", note: String(b.note ?? ""), at: ago(0) };
    if (b.action === "lead_pick") setDesk((d) => ({ ...d, line: d.line.map((e) => (e.uid === b.uid ? { ...e, pick } : e)) }));
    if (b.action === "lead_update") setDesk((d) => ({ ...d, updates: d.updates.map((u) => (u.id === b.updateId ? { ...u, pick } : u)) }));
    setDeskNote(say ? `In a live: ${say}` : ""); return true;
  };
  const [soft, setSoft] = useState(false), [held, setHeld] = useState(false), sends = soft || held ? 480 : 720; // a reporter's phone, in a live approved for 720p
  const said = () => setNote("This is a try-out: nothing is changed or sent.");
  return (
    <div className="space-y-14">
      <section><h2 className="font-display text-2xl text-ink">On a volunteer&apos;s or a caller&apos;s phone</h2>
        <div className="mt-5 grid justify-items-center gap-8 sm:grid-cols-2">
          <Phone id="join" title="The private link you send them"><div className="h-full overflow-y-auto p-3"><CrewJoinView key={inv.me?.status ?? "new"} v={inv} code="sample" signedIn err="" act={async (b) => setInv((v) => (b.action === "ready" ? { ...v, me: { ...v.me!, ready: b.on === true } } : { ...v, me: { status: "in", access: "reporter", state: String(b.state ?? ""), place: String(b.place ?? ""), device: String(b.device ?? ""), stops: String(b.stops ?? ""), ready: false } }))} /></div></Phone>
          <Phone id="callin" title={want ? "Waiting to come on" : "Calling in from the live"} dark><Scene />{want ? <WaitingCard ahead={2} want={want} onUpdate={said} onChange={() => setWant(null)} onLeave={() => setWant(null)} /> : <div className="absolute inset-x-2 bottom-2 rounded-2xl bg-white p-4 text-ink"><WantForm title="Nigeria Decides" called={false} place="" busy={false} err="" onJoin={(w) => setWant(w)} onClose={said} /></div>}</Phone>
          <Phone id="seat" title={air ? "On air by sound" : "Backstage by sound"} dark><CallerSeat title="Nigeria Decides" onAir={air} want={seatWant} stream={null} mirror={false} muted={muted} silenced={false} busy={false} canFlip={false} onWant={setSeatWant} onMute={() => setMuted((m) => !m)} onFlip={() => {}} onUpdate={async () => {}} onLeave={() => setAir((a) => !a)} /></Phone>
          <div className="w-full max-w-[360px]" data-try="sending"><Phone id="camseat" title="Backstage by video, in a 720p live" dark><Scene /><SendingSize s={{ size: sends, held, text: sendingText(sends, held), onHold: setHeld }} className="absolute inset-x-3 top-14" /></Phone>
            <button type="button" onClick={() => setSoft((v) => !v)} aria-pressed={soft} className="mx-auto mt-3 block rounded-full bg-field px-4 py-2 font-ui text-sm font-semibold text-ink">{soft ? "Back to a good signal" : "Try a weak signal"}</button></div>
        </div>
        {note && <p className="mt-3 text-center text-sm text-slate" role="status">{note}</p>}
      </section>
      <section><h2 className="font-display text-2xl text-ink">Safety first</h2>
        <p className="mt-1 text-slate">Three taps say how it is where they are. Only the producers and the state&apos;s lead see it, and nothing on the reporter&apos;s phone ever makes a sound.</p>
        <div className="mt-5 grid justify-items-center gap-8 sm:grid-cols-2 lg:grid-cols-3">
          <Phone id="safety" title={danger ? "After “I'm in danger”" : "Waiting or backstage"}><div className="h-full overflow-y-auto bg-white p-4 text-ink">{danger ? <DangerCard sent seen msg={{ text: "We see you. Stay out of sight.", at: ago(0) }} onSafe={() => setDanger(false)} /> : <SafetyForm mine={{ around: "tense", camera: "hidden", sound: "talk" }} state="Kano" busy={false} err="" recorded onSave={said} onDanger={() => setDanger(true)} />}</div></Phone>
          <Phone id="hidden" title="On air, hidden" dark><HiddenSeatView label="Reporter in Kano" onAir cam={false} mic muted={muted} hears={false} stream={null} onMute={() => setMuted((m) => !m)} onHear={said} onLeave={said}
            dock={<SafetyDock mine={{ around: "tense", camera: "hidden", sound: "talk" }} msg={{ text: "Go on. We hear you well.", at: ago(1) }} onForm={said} onDanger={said} />} /></Phone>
          <Phone id="badge" title="The election reporter's badge"><div className="h-full overflow-y-auto p-3"><div className="card p-4"><ReporterBadgeCard b={{ offered: true, id: "passed", approved: true, badge: true, tookPart: true, mayShow: false, show: false }} host="The Emerging Voices" busy={false} onCheck={said} onShow={said} /></div></div></Phone>
        </div>
      </section>
      <section className="grid items-start gap-8 lg:grid-cols-2" data-try="desk">
        <div><h2 className="font-display text-2xl text-ink">A lead for each state</h2>
          <p className="mt-1 text-slate">One person you trust looks after one state from their phone. They see only that state&apos;s reporters, ring them into the waiting line, and put the best ones forward with a few words. Your producers see those at the top, and still decide who goes on air.</p>
          <p className="mt-3 text-slate">Make their link in your team: <b>New link</b>, <b>State lead</b>, then the state.</p></div>
        <div className="flex justify-center"><Phone id="statedesk" title="The state lead's phone"><div className="h-full overflow-y-auto p-3"><StateDeskView v={desk} id="sample" act={deskAct} busy="" err="" note={deskNote} /></div></Phone></div>
      </section>
      <section className="grid items-start gap-10 lg:grid-cols-2">
        <div data-try="crop"><h2 className="font-display text-2xl text-ink">A drone&apos;s picture, without its marks</h2>
          <p className="mb-4 mt-1 text-slate">Show the flying phone on your computer, share that window, and drag the frame inside the numbers and buttons. Only what&apos;s inside goes out.</p>
          <CropFrame picture={<DroneScreen />} crop={crop} onCrop={setCrop} /><CropBar onCrop={setCrop} />
          <p className="mt-2 text-sm text-slate">{isFullCrop(crop) ? "The whole picture goes out, marks included." : `${Math.round(crop.w * crop.h * 100)}% of the picture goes out.`} <button type="button" onClick={() => setCrop(FULL_CROP)} className="text-crimson underline">Start again</button></p></div>
        <div data-try="callphone"><h2 className="font-display text-2xl text-ink">A phone that carries your calls</h2>
          <p className="mb-4 mt-1 text-slate">A spare phone beside the one that takes the call, on loudspeaker. No rented number: people ring the line you already have.</p>
          <CallPhoneView on={on} onAir={false} silenced={false} label={label} setLabel={setLabel} level={0.45} muted={muted} vol={vol} setVol={setVol} busy={false} err="" onStart={() => setOn(true)} onMute={() => setMuted((m) => !m)} onStop={() => setOn(false)} /></div>
      </section>
      <section className="grid items-start gap-8 lg:grid-cols-2" data-try="nolaptop">
        <div><h2 className="font-display text-2xl text-ink">A drone with no laptop beside it</h2>
          <p className="mt-1 text-slate">Your producer shows a QR code. The phone that flies the drone scans it, sets up a free screen-sharing app in one tap, and its picture arrives backstage. The producer trims the marks off, then takes it on air.</p>
          <div className="mt-4 rounded-2xl bg-ink p-3 text-white"><AppFeedsView rows={APP_ROWS} onCode={said} onFrame={said} onRemove={said} /></div>
          <div className="mt-4 flex flex-wrap gap-2 font-ui text-sm" role="group" aria-label="What the phone shows">{([["Waiting", "waiting", false], ["Arriving", "on", false], ["On air", "on", true], ["Stopped", "lost", false]] as const).map(([t, state, onAir]) => <button key={t} type="button" aria-pressed={feed.kind === "phone" && feed.state === state && feed.onAir === onAir} onClick={() => setFeed({ ...FEED, state, onAir })} className={`rounded-full px-3.5 py-2 font-semibold ${feed.kind === "phone" && feed.state === state && feed.onAir === onAir ? "bg-ink text-white" : "bg-ink/10 text-ink"}`}>{t}</button>)}<button type="button" aria-pressed={feed.kind === "dji"} onClick={() => setFeed(DJI_FEED)} className={`rounded-full px-3.5 py-2 font-semibold ${feed.kind === "dji" ? "bg-ink text-white" : "bg-ink/10 text-ink"}`}>A DJI drone</button></div></div>
        <div className="flex justify-center"><Phone id="feedphone" title="The phone that flies the drone"><div className="h-full overflow-y-auto p-3"><FeedPhoneView v={feed} ios={false} err="" /></div></Phone></div>
      </section>
      <section data-try="crew"><h2 className="font-display text-2xl text-ink">Your team, links and groups</h2><p className="mb-5 mt-1 text-slate">Sample people. Yours is at <a href="/studio/team" className="font-semibold text-crimson underline">your show&apos;s team</a>.</p>
        <div className="card p-5"><CrewManagerView v={CREW} busy="" err="" note={note} run={async () => { said(); return null; }} /></div></section>
    </div>
  );
}
