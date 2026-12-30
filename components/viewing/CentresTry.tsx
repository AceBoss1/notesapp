"use client";
// The viewing centres' real screens with made-up centres and people (/election/viewing/sample), for looking a change over and for pictures. Nothing is saved.
import { useState } from "react";
import { DEFAULT_STUDIO } from "@/lib/studio";
import { CENTRE_DEFAULTS, PROMISES, onAirPlace, type Centre, type Guest, type VolunteerView } from "@/lib/viewing-centres";
import type { ScreenState } from "@/lib/viewing-centres-server";
import { BigScreenView, type Choice } from "./BigScreen";
import { CentrePageView } from "./CentrePage";
import { CentresAdminView, type StaffPage } from "./CentresAdmin";
import { OutPageView } from "./OutPage";
import { VolunteerPageView } from "./VolunteerPage";

const AT = "2027-01-09T10:00:00.000Z", NOW = Date.parse("2027-01-09T10:01:00.000Z");
const centre = (uid: string, name: string, country: string, city: string, x: Partial<Centre> = {}): Centre => ({ uid, name: "Tunde Bello", username: "", at: AT, status: "asked", centre: name, runBy: "Tunde Bello, for a community group", country, city, holds: 120, screen: "projector", speakers: true, contact: "hall@example.org", promises: PROMISES.map((p) => p.id), ...x });
const peckham = centre("c1", "Peckham Community Hall", "GB", "London", { mbps: 24.3, testedAt: AT, checks: { call: "ngozi@example.org" } });
const yes = { status: "approved" as const, approvedAt: AT, checks: { call: "ngozi@example.org", venue: "ngozi@example.org", party: "no" as const } };
const CENTRES = [peckham, centre("c2", "Bissonnet Hall", "US", "Houston", { ...yes, mbps: 80, volunteer: { uid: "v2", name: "Ada Eze", at: AT, status: "in" }, seen: { at: AT, size: "full" } }), centre("c3", "Jane Street Centre", "CA", "Toronto", { ...yes, mbps: 4.1, seen: { at: AT, size: "light" } }), centre("c4", "Osu Food Court", "GH", "Accra", yes)];
const guest = (id: string, name: string, how: Guest["how"]): Guest => ({ id, name, how, at: AT });
const SHOW: ScreenState = {
  why: "", centre: peckham.centre, place: "London, United Kingdom", full: true, hush: true, light: "", id: "sample",
  show: {
    live: true, mode: "relay", title: "#NigeriaDecides2027", communityName: "#NotesApp", hostName: "Amaka Obi", hostUid: "h", poster: "", pro: true, crops: {}, pulls: [], videoPulls: [],
    stage: [{ uid: "h", name: "Amaka Obi", avatar: "", sub: "Host" }, { uid: "v", name: "Ife", avatar: "", sub: `With Chidinma · ${onAirPlace(peckham)}` }],
    studio: { ...DEFAULT_STUDIO, on: true, bug: { ...DEFAULT_STUDIO.bug, live: true, place: "Lagos" }, lower: { ...DEFAULT_STUDIO.lower, on: true, kicker: "Nigerians abroad", head: "How the day looks from the viewing centres" } },
  } as unknown as ScreenState["show"],
};
const Phone = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => <figure data-try={id}><div className="rounded-[2rem] border-[6px] border-ink bg-paper p-3 shadow-xl">{children}</div><figcaption className="mt-2 text-center font-ui text-sm font-semibold text-ink">{title}</figcaption></figure>;

export default function CentresTry() {
  const [me, setMe] = useState<Centre | null>(null), [choice, setChoice] = useState<Choice>("auto"), [out, setOut] = useState("");
  const [vol, setVol] = useState<VolunteerView>({ centre: { name: peckham.centre, place: "London, United Kingdom" }, why: "", me: true, status: "in", code: "sample", live: { id: "sample", title: "#NigeriaDecides2027" }, guests: [guest("g1", "Chidinma", "both"), guest("g2", "Femi", "audio")], turn: null, quiet: true });
  const [d, setD] = useState<StaffPage>({ centres: CENTRES, settings: { ...CENTRE_DEFAULTS, open: true }, log: [], super: true, out: [{ id: "o1", name: "Sade", how: "both", place: "Viewing centre, Houston", agreedAt: AT, at: AT, note: "About 3 PM, in a yellow top" }] });
  return (
    <div className="space-y-12">
      <section data-try="screen"><h2 className="font-display text-3xl text-ink">The big screen</h2><div className="mt-3"><BigScreenView s={SHOW} size={choice === "light" ? "light" : "full"} videos={{}} lost={false} choice={choice} onChoice={setChoice} inBox /></div></section>
      <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        <Phone id="signup" title="The centre signs up"><CentrePageView key={me ? "in" : "new"} v={{ open: true, nigeria: false, me, live: null, ready: true }} signedIn test={async () => 24.3} act={async (b) => { if (b.action === "save") setMe({ ...peckham, checks: undefined, mbps: undefined, ...(b as object), holds: Number(b.holds) } as Centre); if (b.action === "speed") setMe({ ...me!, mbps: Number(b.mbps) }); if (b.action === "forget") setMe(null); return {}; }} /></Phone>
        <Phone id="approved" title="Once it's approved"><CentrePageView v={{ open: true, nigeria: false, me: { ...peckham, ...yes, code: "sample" }, live: { id: "sample", title: "#NigeriaDecides2027" }, ready: true }} signedIn test={async () => 24.3} act={async () => ({})} /></Phone>
        <Phone id="volunteer" title="The centre's volunteer"><VolunteerPageView v={vol} code="sample" signedIn go={() => {}} act={async (b) => { if (b.action !== "guest") return {}; const g = guest(`g${vol.guests.length + 1}`, String(b.name), b.how as Guest["how"]); setVol({ ...vol, guests: [g, ...vol.guests] }); return g as unknown as Record<string, unknown>; }} /></Phone>
        <Phone id="consent" title="Each person's own yes"><VolunteerPageView v={vol} code="sample" signedIn go={() => {}} act={async () => ({})} start="consent" /></Phone>
        <Phone id="out" title="Asking to be taken out"><OutPageView v={{ name: "Chidinma", place: onAirPlace(peckham), at: AT, how: "both", ...(out ? { asked: out } : {}) }} act={async () => setOut(AT)} /></Phone>
      </div>
      <section data-try="team"><h2 className="font-display text-3xl text-ink">What your team sees</h2><CentresAdminView d={d} err="" first="c1" now={NOW} run={async (b) => {
        if (b.action === "settings") { setD({ ...d, settings: { ...d.settings, ...(b as object) } }); return true; }
        if (b.do === "taken_out") { setD({ ...d, out: d.out.map((o) => (o.id === b.id ? { ...o, done: AT } : o)) }); return true; }
        setD({ ...d, centres: d.centres.map((c) => (c.uid !== b.uid ? c : b.do === "check" ? { ...c, checks: { ...c.checks, [String(b.what)]: b.what === "party" ? (b.yes ? "yes" : "no") : b.yes ? "you@example.org" : undefined } } : b.do === "approve" ? { ...c, status: "approved" } : b.do === "decline" ? { ...c, status: "declined" } : b.do === "back" ? { ...c, status: "asked" } : b.do === "off" || b.do === "on" ? { ...c, off: b.do === "off" } : c)) });
        return true;
      }} /></section>
    </div>
  );
}
