import type { CareerRole } from "./careers";

// The call for #NigeriaDecides2027 volunteers, a role for each kind of work (owner, 31 Dec 2026: "The volunteer calls are supposed to be classified
// according to experience or skill...producer/directors presenters, update guys, assistants etc.", then "include everything ... including viewing
// centers presenters... everyone on this project"). The roles come from the election plan's desks and the studio's crew. Each has its own page, duties,
// needs and form; they sit in groups under one call, which keeps the address and the applications it had (seed-election-volunteers).
// Left out on purpose: party representatives (the team has to be neutral) and drone pilots (a flight needs clearance and registration).
// All unpaid, 18 or over and neutral, promising nothing in return. Close the call after 6 February and its roles close with it.
export type VolunteerGroup = "experience" | "skill" | "start" | "area";
export const VOLUNTEER_GROUPS: { id: VolunteerGroup; label: string; hint: string }[] = [
  { id: "experience", label: "Experience needed", hint: "You've done this kind of work before, paid or not." },
  { id: "skill", label: "A skill you can show", hint: "Send a link to something you've made." },
  { id: "start", label: "No experience needed", hint: "We'll show you how in the training." },
  { id: "area", label: "Where you are", hint: "You're already in the right place." },
];
export const CALL_KEY = "election-volunteers", CALL_ID = `seed-${CALL_KEY}`, CALL_NAME = "#NigeriaDecides2027";

const SHOW = "#NigeriaDecides2027 is our live show for the elections of January 16 (President and National Assembly) and February 6 (governors and state assemblies).";
const APPLY_BY = "Apply by January 8 to help on January 16, or by January 22 to help on February 6. Applying doesn't mean you've been chosen. We'll tell you either way.";
const APPLY_BY_FEB = "Apply by January 22. Applying doesn't mean you've been chosen. We'll tell you either way.";
const NOT_INEC = "#NotesApp isn't INEC, and this isn't INEC recruitment. Volunteering with us doesn't make you an INEC observer or give you accreditation.";
const NEVER_SEND = "Please don't send us your NIN, your voter's card or a picture of an INEC tag, and don't tell us how you vote. We'll never ask you to pay.";
const FIRST = "Join a short training and a rehearsal before the day";
const NEUTRAL = "Stay neutral: nothing for or against a party or a candidate, on air or in the comments";
const WHO = ["Aged 18 or over", "Not a candidate, party agent or party worker"];
const BOTH_DAYS = "January 16 and February 6, 2027";

type Seed = Omit<CareerRole, "id" | "status" | "createdAt" | "updatedAt" | "createdByUid"> & { seedKey: string };
const BASE = { dept: "content" as const, reportsTo: "the editor in charge", arrangement: "volunteer" as const, showOn: "both" as const };
type Row = { key: string; group: VolunteerGroup; title: string; location: string; summary: string; first?: string; february?: boolean; does: string[]; needs: string[]; question: string };
const role = (r: Row): Seed => ({
  ...BASE, seedKey: `election-${r.key}`, partOf: CALL_ID, group: r.group, question: r.question, title: r.title, location: r.location, summary: r.summary, hours: r.february ? "February 6, 2027" : BOTH_DAYS,
  about: [SHOW, ...(r.first ? [r.first] : []), r.february ? APPLY_BY_FEB : APPLY_BY, NOT_INEC, NEVER_SEND].join("\n\n"),
  responsibilities: [FIRST, ...r.does, NEUTRAL], requirements: [...r.needs, ...WHO],
});

// The call itself: what it is, every role under it, and a form for whoever isn't sure which one fits.
const CALL: Seed = {
  ...BASE, seedKey: CALL_KEY, title: "Volunteers for #NigeriaDecides2027", hours: BOTH_DAYS, location: "From home, or in your area",
  question: "What can you do, in which state or country, on which vote, and why you?",
  summary: "Help people follow Nigeria's 2027 elections live on notesapp.name.ng. Pick the role that fits your experience or skill. It's unpaid, and for people aged 18 or over.",
  about: [SHOW, "Every role above has its own page and its own form, and you can apply for more than one. Not sure which fits you? Use the form here, tell us what you can do, and we'll suggest one.", APPLY_BY, NOT_INEC, NEVER_SEND].join("\n\n"),
  responsibilities: [FIRST, "Report only what you can see or check, and leave results to INEC", NEUTRAL, "Put safety first: stop or leave whenever you feel unsafe, with no reason needed"],
  requirements: ["A phone or laptop with good internet", "For most roles: free for at least one eight-hour shift", "Ready to learn, and to work in a team", ...WHO],
};

export const VOLUNTEER_ROLES: Seed[] = [CALL, ...([
  {
    key: "producers", group: "experience", title: "Producers and directors", location: "From home",
    summary: "Run the live show: decide what goes on air, when, and for how long.",
    does: ["Run a shift in our studio, which opens in your browser: choose the cameras, callers and reports, and put them on air", "Give presenters and crew clear cues, and keep the show to time", "Air a report only after it's been checked, with its place, time and source on screen", "Take people off air at once if they're in danger, campaign for a party, or announce a result INEC hasn't declared"],
    needs: ["Has produced or directed live shows: TV, radio, events, services or online", "Calm under pressure, and clear when giving instructions", "A laptop, with internet and power that last a whole shift", "Free for at least one eight-hour shift"],
    question: "What live shows have you produced or directed, which vote can you help on, and why you?",
  },
  {
    key: "presenters", group: "experience", title: "Presenters", location: "From home",
    summary: "Host the show live, in turns with another presenter.",
    does: ["Present live, and talk to reporters, guests and people at viewing centres", "Say what's confirmed and what isn't, and leave results to INEC", "Follow the producer's cues, also when the plan changes"],
    needs: ["Has presented on TV, on radio, at events or online", "Speaks clear English", "Calm when the plan changes on air", "A quiet, well-lit place, with a good camera, microphone and internet", "Free for at least one eight-hour shift"],
    question: "What have you presented, which vote can you help on, and why you?",
  },
  {
    key: "shift-editors", group: "experience", title: "Shift editors", location: "From home",
    summary: "Look after the sensitive reports on your shift, with the editor in charge.",
    does: ["Read every report about violence, a death, a named person or INEC before it airs", "Ask for two sources, and for the other side's answer, before it goes on", "Get a mistake corrected on air within the hour"],
    needs: ["Has worked as an editor or a senior journalist", "Fair and careful, and able to decide under pressure", "A laptop with good internet", "Free for at least one eight-hour shift"],
    question: "Where have you worked as an editor or a journalist, which vote can you help on, and why you?",
  },
  {
    key: "zone-producers", group: "experience", title: "Zone producers", location: "From home",
    summary: "Look after the reports from one or two of Nigeria's six zones.",
    does: ["Read what comes in from your zones, and choose what's worth checking", "Get the people reporting there ready to go on air", "Tell the producers what's happening, and who can speak about it"],
    needs: ["Has worked as a producer, reporter, coordinator or field supervisor", "Knows the states in at least one zone well", "Organised, with several conversations going at once", "A laptop with good internet", "Free for at least one eight-hour shift"],
    question: "Which zone do you know well, what have you coordinated or produced, which vote can you help on, and why you?",
  },
  {
    key: "commentators", group: "experience", title: "Commentators", location: "From home",
    summary: "Explain what's happening on the show, without taking sides.",
    does: ["Explain how voting, counting and collation work, and what INEC has declared", "Give the background on security, the law or a region you know well", "Never say who should win, and never predict a result"],
    needs: ["Knows elections, security, the law or a region of Nigeria well, as a lecturer, lawyer, journalist or researcher, for example", "Explains things simply on air", "A quiet, well-lit place, with a good camera, microphone and internet"],
    question: "What do you know well, where have you spoken or written about it, which vote can you help on, and why you?",
  },
  {
    key: "fact-checkers", group: "experience", title: "Fact-checkers", location: "From home",
    summary: "Check every report before it goes on air.",
    does: ["Confirm who sent a report, where and when, and that its picture is new", "Confirm the facts with a second source", "Mark each report checked, held or not used", "Pass anything about violence, a named person or a result to the editor in charge"],
    needs: ["Has worked as a journalist, researcher or fact-checker, or in a similar role", "Knows how to find where and when a photo or video was taken", "Careful, and happy to say \"we don't know yet\"", "A laptop with good internet", "Free for at least one eight-hour shift"],
    question: "What checking or reporting have you done, which vote can you help on, and why you?",
  },
  {
    key: "technicians", group: "experience", title: "Studio technicians", location: "From home",
    summary: "Keep the picture, sound and internet working all through the show.",
    does: ["Look after the sound, picture and screen graphics in our studio, which opens in your browser", "Help reporters, guests and viewing centres get connected", "Watch the show wherever it goes out, and fix or report what breaks"],
    needs: ["Has worked in live streaming, broadcast, sound or IT support", "Explains technical steps simply, by phone or chat", "A laptop, and two internet connections from different networks", "Free for at least one eight-hour shift"],
    question: "What live or technical work have you done, which vote can you help on, and why you?",
  },
  {
    key: "safety-leads", group: "experience", title: "Safety leads", location: "From home",
    summary: "Look out for the people reporting for us, all through the day.",
    does: ["Follow check-ins, and act when someone is late or says they're in danger", "Call their group, their emergency contact or the police, as the safety plan says", "Keep what people tell you about their safety private"],
    needs: ["Has worked in security, emergency response, first aid or field safety", "Stays calm, and follows a plan step by step", "A phone that's always on, and a laptop with good internet", "Free for at least one eight-hour shift"],
    question: "What safety or emergency work have you done, which vote can you help on, and why you?",
  },
  {
    key: "state-leads", group: "experience", title: "State leads", location: "Your state in Nigeria", february: true,
    summary: "Look after the people reporting from one state on February 6.",
    does: ["Check your state's people in, and answer their questions", "Put their best reports forward to the producers", "Call anyone who misses a check-in, and tell the safety lead"],
    needs: ["Has led or coordinated a team, a group or volunteers", "Lives in the state, and knows it well", "Keeps people's phone numbers and whereabouts private", "A phone or laptop with good internet"],
    question: "Which state would you look after, what have you led or coordinated, and why you?",
  },
  {
    key: "updates", group: "skill", title: "Updates team", location: "From home",
    summary: "Turn what comes in into short, clear updates for the screen and our pages.",
    does: ["Follow what our reporters send, and what INEC announces", "Write each update in a line or two, with its place, time and source", "Send it to be checked before it goes out", "Post checked updates on NotesApp and our other pages"],
    needs: ["Writes short, clear English quickly", "Gets names, places and numbers right", "Can show something you've written or posted", "A phone or laptop with good internet", "Free for at least one eight-hour shift"],
    question: "What have you written or posted, which vote can you help on, and why you?",
  },
  {
    key: "language-presenters", group: "skill", title: "Nigerian language presenters", location: "From home",
    summary: "Give short round-ups of the news in Hausa, Yoruba, Igbo or Pidgin.",
    does: ["Put the checked news into your language, and present it live in a few minutes", "Say what's confirmed and what isn't, and leave results to INEC", "Follow the producer's cues"],
    needs: ["Speaks Hausa, Yoruba, Igbo or Pidgin very well, and understands English", "Can show a short recording of yourself presenting or reading", "A quiet, well-lit place, with a good camera, microphone and internet"],
    question: "Which language would you present in, what have you presented or read before, which vote can you help on, and why you?",
  },
  {
    key: "video-editors", group: "skill", title: "Video editors", location: "From home",
    summary: "Cut short highlights from the live show, so nobody misses a moment.",
    does: ["Find the moments the team noted, and cut them to 20 to 90 seconds", "Mark every clip Recorded, with its place, day and time", "Send it to be checked before it plays or goes online"],
    needs: ["Edits video on a laptop or a phone, and works fast", "Can show two or three clips you've edited", "Internet that can send video", "Free for at least one eight-hour shift"],
    question: "What have you edited, and with which app? Which vote can you help on, and why you?",
  },
  {
    key: "camera-operators", group: "skill", title: "Camera operators", location: "With a presenter, or at a viewing centre",
    summary: "Film a presenter or a viewing centre, with a phone or a camera.",
    does: ["Set up the picture, light and sound, and connect to our studio", "Follow the producer's cues", "Film only people who agree, and never film for us at a polling unit or a collation centre"],
    needs: ["Can show something you've filmed", "A good phone or camera, and something to keep it steady", "Internet that can send live video"],
    question: "What have you filmed, where are you, which vote can you help on, and why you?",
  },
  {
    key: "assistants", group: "start", title: "Production assistants", location: "From home",
    summary: "Be the producers' extra eyes and hands. We'll show you how.",
    does: ["Watch the cameras, and note key moments with their time and place", "Help guests and reporters get ready before they go on air", "Keep the list of who's next, and pass messages between the team"],
    needs: ["Pays attention for a long time, and arrives on time", "Ready to learn", "A phone or laptop with good internet", "Free for at least one eight-hour shift"],
    question: "What are you good at, which vote can you help on, and why you?",
  },
  {
    key: "moderators", group: "start", title: "Comment moderators", location: "From home",
    summary: "Keep the comments civil, so everyone can take part. We'll show you how.",
    does: ["Remove abuse, threats, campaigning and made-up results", "Treat every side the same", "Pass good questions to the producers"],
    needs: ["Patient, fair and hard to provoke", "Reads and types quickly", "A phone or laptop with good internet", "Free for at least one eight-hour shift"],
    question: "Which languages do you read, which vote can you help on, and why you?",
  },
  {
    key: "observers", group: "area", title: "Accredited observers in the field", location: "Your area in Nigeria",
    summary: "Already an accredited observer? Send updates, photos or live video from your area.",
    first: "Your observer group must agree in writing first. If we choose you, you'll do a free ID check with our partner, Dojah.",
    does: ["Send updates, photos or live video from where your group has placed you", "Report only what you can see or check, and leave results to INEC", "Put safety first: stop or leave whenever you feel unsafe, with no reason needed"],
    needs: ["Accredited with a group on INEC's list that agrees to you taking part", "Describes what you see clearly, in a few words", "A phone with a good camera and internet"],
    question: "Which observer group are you with, in which state, on which vote, and has your group agreed?",
  },
  {
    key: "journalists", group: "area", title: "Accredited journalists in the field", location: "Your area in Nigeria",
    summary: "Already accredited by INEC with your media house? Report from your area.",
    first: "Your media house must agree in writing first. If we choose you, you'll do a free ID check with our partner, Dojah.",
    does: ["Send updates, photos or live video from where your media house has placed you", "Report only what you can see or check, and leave results to INEC", "Put safety first: stop or leave whenever you feel unsafe, with no reason needed"],
    needs: ["Accredited by INEC with a media house that agrees to you taking part", "Describes what you see clearly, in a few words", "A phone with a good camera and internet"],
    question: "Which media house are you with, in which state, on which vote, and has it agreed?",
  },
  {
    key: "viewing-hosts", group: "area", title: "Viewing centre hosts", location: "Outside Nigeria",
    summary: "Bring people together around a big screen, free and open to every side.",
    does: ["Welcome people of every side, and keep it free", "Show the live on a big screen", "Help those who want to speak on the show"],
    needs: ["A venue outside Nigeria that has said yes, with a big screen", "Good internet at the venue", "Someone to welcome people and look after the room"],
    question: "Which city and country, which venue, on which vote, and why you?",
  },
  {
    key: "viewing-presenters", group: "area", title: "Viewing centre presenters", location: "At a viewing centre outside Nigeria",
    summary: "Talk to people at a viewing centre, and bring their voices onto the show.",
    does: ["Invite people to speak, and tell them what going on air means before they agree", "Ask short, fair questions, and give every side the same chance", "Put on air only people who are 18 or over and have agreed"],
    needs: ["Friendly, and comfortable talking to people on camera", "Can be at a viewing centre outside Nigeria on the day", "A phone with a good camera and internet"],
    question: "Which city and country are you in, what have you presented or hosted, which vote can you help on, and why you?",
  },
] as Row[]).map(role)];

// A call's roles in their groups, in the order above; one added later goes last in its group. Groups with nothing open are left out.
export function inGroups<T extends { group?: VolunteerGroup; seedKey?: string }>(roles: T[]): { id: VolunteerGroup; label: string; hint: string; roles: T[] }[] {
  const at = (r: T) => { const i = VOLUNTEER_ROLES.findIndex((x) => !!r.seedKey && x.seedKey === r.seedKey); return i < 0 ? VOLUNTEER_ROLES.length : i; };
  return VOLUNTEER_GROUPS.map((g) => ({ ...g, roles: roles.filter((r) => r.group === g.id).sort((a, b) => at(a) - at(b)) })).filter((g) => g.roles.length);
}
