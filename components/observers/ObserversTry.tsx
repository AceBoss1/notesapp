"use client";
// The portal's real screens with made-up people (/election/observers/sample), for looking a change over and for pictures. Nothing is saved.
import { useState } from "react";
import { OBSERVER_DEFAULTS, NO_TRAINING, type Observer, type ObserverView, type StepId } from "@/lib/election-observers";
import { LESSONS } from "@/lib/election-training";
import { ObserverPortalView } from "./ObserverPortal";
import { ObserversAdminView, type StaffPage } from "./ObserversAdmin";
import type { Tester } from "./PhoneTest";

const at = "2027-01-04T09:00:00.000Z", GROUP = "MADE-UP OBSERVERS NETWORK";
const person = (uid: string, name: string, state: string, lga: string, x: Partial<Observer> = {}): Observer => ({
  uid, name, username: "", avatar: "", at, status: "enrolled", groupId: `x:${GROUP}`, groupName: GROUP, contactName: "Made-up Person", contactEmail: "desk@example.org", phone: "0800 000 0000", state, lga, votes: ["jan", "feb"],
  languages: ["English"], moving: false, night: false, onAir: "yes", ...x,
});
const good = { at, phone: "Tecno phone", camera: 720, sound: true, mbps: 3.1, power: true, sim: true };
const yes = { at, onAir: true }, all = LESSONS.map((l) => l.id);
const bisi = person("p1", "Bisi Adeyemi", "Lagos", "Mushin", { languages: ["English", "Yoruba"], equipment: good, groupYes: yes, moving: true });
const PEOPLE: Observer[] = [
  bisi,
  person("p2", "Yusuf Danladi", "Kano", "Dala", { languages: ["English", "Hausa"], equipment: { ...good, camera: 0, mbps: 0.9 }, groupYes: yes }),
  person("p3", "Ibiso George", "Rivers", "Obio/Akpor", { equipment: good }),
  person("p4", "Zainab Musa", "Kano", "Tarauni", { languages: ["English", "Hausa"], equipment: good, groupYes: yes, status: "chosen", access: "reporter", tag: "KN-001", idPassedAt: at, training: { done: all.slice(0, 2), tries: 0 } }),
  person("p5", "Chidi Eze", "Lagos", "Ikeja", { languages: ["English", "Igbo"], equipment: good, groupYes: yes, status: "chosen", access: "reporter", tag: "LA-001", moving: true, idPassedAt: at, training: { done: all, tries: 1, best: 9, passedAt: at }, practice: { at, doneAt: at }, devices: [{ letter: "A", name: "Main phone", use: "video" }], stops: [{ vote: "jan", time: "08:00", place: "Unit 012, Ikeja", what: "Opening" }, { vote: "jan", time: "14:30", place: "Unit 012, Ikeja", what: "Counting" }], joined: { at, status: "in" } }),
  person("p6", "Emeka Obi", "Enugu", "Enugu North", { equipment: good, groupYes: yes, status: "chosen", access: "updates", tag: "EN-001", idFailedAt: at }),
  person("p7", "Made-up Applicant", "Yobe", "Damaturu", { groupId: "other", groupName: "A group that isn't listed", equipment: good }),
];
const SLOTS = [["2027-01-09T09:00:00.000Z", 3], ["2027-01-09T09:20:00.000Z", 1], ["2027-01-09T09:40:00.000Z", 0]] as const;
const tester: Tester = async (_v, say) => { for (const s of ["Opening your camera…", "Say your name and your town out loud…", "Testing your sending speed…"]) { say(s); await new Promise((r) => setTimeout(r, 300)); } return { camera: 720, sound: true, mbps: 3.1 }; };

function Phone({ id, title, me, start }: { id: string; title: string; me: Observer | null; start?: StepId }) {
  const [o, setO] = useState(me);
  const v: ObserverView = { open: true, opened: true, closesAt: OBSERVER_DEFAULTS.closesAt, idCheck: true, added: [GROUP], me: o, slots: SLOTS.map(([a, left]) => ({ at: a, most: 3, left })), canJoin: true };
  return (
    <figure data-try={id}>
      <div className="rounded-[2rem] border-[6px] border-ink bg-paper p-3 shadow-xl">
        <ObserverPortalView v={v} signedIn test={tester} start={start} act={async (b) => {
          if (b.action === "enrol") setO({ ...(o ?? person("me", "Bisi Adeyemi", String(b.state), String(b.lga))), ...(b as object), status: o?.status ?? "enrolled" } as Observer);
          if (b.action === "equipment") setO({ ...o!, equipment: { ...good, ...(b as object), at } });
          if (b.action === "lesson") setO({ ...o!, training: { ...NO_TRAINING, ...o!.training, done: [...(o!.training?.done ?? []), String(b.lesson)] } });
          if (b.action === "practice") setO({ ...o!, practice: { at: String(b.at) } });
          if (b.action === "quiz") return { right: 0, of: 10, passed: false, wrong: [] };
          return {};
        }} />
      </div>
      <figcaption className="mt-2 text-center font-ui text-sm font-semibold text-ink">{title}</figcaption>
    </figure>
  );
}
export default function ObserversTry() {
  const [d, setD] = useState<StaffPage>({ people: PEOPLE, settings: { ...OBSERVER_DEFAULTS, open: true, added: [GROUP], states: { Lagos: 8, Kano: 8, Rivers: 6 } }, log: [], super: true });
  const picked = { ...bisi, status: "chosen" as const, access: "reporter" as const, tag: "LA-014" };
  const run = async (b: Record<string, unknown>) => {
    if (b.action === "settings") return true;
    setD({ ...d, people: d.people.map((o) => (o.uid !== b.uid ? o : b.do === "choose" ? { ...o, status: "chosen" as const, access: b.access as Observer["access"], tag: o.tag ?? "LA-014" } : b.do === "group" ? { ...o, groupYes: b.yes ? { at, onAir: b.onAir === true } : undefined } : o)) });
    return true;
  };
  return (
    <div className="space-y-12">
      <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        <Phone id="enrol" title="1. Enrol" me={null} />
        <Phone id="test" title="2. Test the phone" me={{ ...bisi, equipment: undefined }} />
        <Phone id="id" title="3. Identity check" me={picked} start="id" />
        <Phone id="train" title="4. Training" me={{ ...picked, idPassedAt: at, training: { done: all.slice(0, 3), tries: 0 } }} start="training" />
        <Phone id="practice" title="5. Practice call" me={{ ...picked, idPassedAt: at, training: { done: all, tries: 1, best: 9, passedAt: at } }} start="practice" />
        <Phone id="kit" title="6. Devices and stops" me={{ ...picked, votes: ["jan"], idPassedAt: at, devices: [{ letter: "A", name: "Main phone", use: "video" }, { letter: "B", name: "Spare phone", use: "sound" }], stops: [{ vote: "jan", time: "08:00", place: "Unit 019, Mushin", what: "Opening" }, { vote: "jan", time: "11:30", place: "Unit 031, Mushin", what: "Voting" }, { vote: "jan", time: "14:30", place: "Unit 019, Mushin", what: "Counting" }] }} start="devices" />
      </div>
      <section data-try="team"><h2 className="font-display text-3xl text-ink">What your team sees</h2><ObserversAdminView d={d} run={run} err="" first="p1" /></section>
    </div>
  );
}
