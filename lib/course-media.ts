// The pictures that go with our own reporting course (docs/FIELD_REPORTING.md): short silent walk-throughs with words on the screen, made by us,
// and the places where Emmanuel Adams's own recordings go. Keyed by the seeded lessons' fixed ids (lib/course-seeds-reporting.ts), so the
// lessons themselves stay ordinary text lessons. Pure and client-safe.
//
// We never make a video that looks or sounds like the teacher: until a recording is added, learners simply see the lesson without one.
export const REPORTING_KEY = "event-reporting"; // the course's seedKey: only our own seeding writes it (lib/course-seeds-server.ts)
export const REPORTING_SLUG = "live-field-reporting";
export const isReportingCourse = (c: { seedKey?: unknown } | null | undefined) => c?.seedKey === REPORTING_KEY;

// Each step is a still picture with a few words under it. `at` is when it starts, in seconds: the video file is drawn from this same list
// (scripts/course-clips.py), and the list is shown under the video for anyone who can't watch it.
export type ClipStep = { at: number; say: string };
export type Clip = { id: string; lessonId: string; title: string; seconds: number; steps: ClipStep[] };
const clip = (id: string, lessonId: string, title: string, says: [number, string][]): Clip => {
  let at = 0;
  const steps = says.map(([secs, say]) => { const s = { at, say }; at += secs; return s; });
  return { id, lessonId, title, seconds: at, steps };
};
export const CLIPS: Clip[] = [
  clip("safe", "er-01-safe", "Stay safe first", [
    [5, "You come before the picture. You can stop or leave at any time."],
    [6, "Before you go: tell someone where you'll be, and learn two ways out."],
    [6, "In a crowd, stay near the edge and keep a way out in view."],
    [7, "Leave at once if someone says stop filming, if you see weapons, or if a crowd forms around you."],
    [6, "If someone threatens you for your phone, hand it over."],
    [7, "On #NotesApp, tell the producers how it is around you. Only they see it."],
    [6, "I'm in danger takes you off air and alerts them at once. In an emergency, call 112."],
  ]),
  clip("film", "er-04-film", "What you may film", [
    [5, "At a polling unit, some pictures are fine and some never are."],
    [6, "Yes: the queue from far enough away, officials arriving, and counting in the open."],
    [6, "Yes: the result sheet once it's posted for everyone. Send it to the producers, and don't read it out."],
    [7, "Never: anyone marking a ballot, or a ballot that shows a choice."],
    [5, "Never: inside the voting cubicle."],
    [6, "Never: a child's face without a parent's or guardian's yes."],
    [6, "Filmed something by mistake? Stop, don't send it, and tell your producer."],
  ]),
  clip("report", "er-05-report", "The 45-second report", [
    [5, "Four things, in this order, and then stop."],
    [6, "1. Where you are. \"I'm in Mushin, in Lagos.\""],
    [7, "2. What you see now. \"About sixty people are in the queue, and it's calm.\""],
    [7, "3. What has changed. \"Voting began here at ten past nine.\""],
    [7, "4. How you know. \"I've been here since eight, and I counted the queue myself.\""],
    [6, "Not sure? Say \"I don't know yet. I'm asking.\" Never guess."],
  ]),
  clip("phone", "er-08-picture", "Picture, light and sound", [
    [5, "People forgive a plain picture. They leave when they can't hear."],
    [6, "Speak a hand's length from the microphone, with your back to the wind."],
    [6, "Turn the phone sideways. Hold it with both hands, elbows in."],
    [6, "Keep the sun behind you, not behind the person you're filming."],
    [6, "Hold each picture for ten seconds, then move slowly."],
    [7, "Take three: the whole place, the people, then something close up."],
  ]),
  clip("line", "er-09-line", "From the link to the live", [
    [7, "Your host sends you a private link. Open it, sign in, and say where you'll be. Then tap Ask to join."],
    [6, "When they approve you, open the link again and tap I'm ready to report."],
    [6, "While you wait, you can send an update with words or a picture."],
    [7, "Say how it is where you are. Change it whenever it changes."],
    [7, "A producer calls you up. You go backstage first: they see and hear you, and viewers don't."],
    [6, "When the label says ON AIR, everyone does. Give your 45-second report."],
  ]),
  clip("network", "er-10-network", "When the network drops", [
    [5, "It will drop. Go down this list until something works."],
    [5, "1. Live video"],
    [5, "2. Sound only, which uses the least data"],
    [5, "3. A recorded clip, sent when the signal is back"],
    [5, "4. A photo with a few words"],
    [5, "5. A message to the desk, then an ordinary phone call"],
    [7, "Try your second SIM, or move a few metres, but only where it's safe."],
  ]),
];
export const clipFor = (lessonId: string) => CLIPS.find((c) => c.lessonId === lessonId) ?? null;
export const clipSrc = (c: Pick<Clip, "id">) => `/videos/academy/live-field-reporting/${c.id}.mp4`;
export const clipPoster = (c: Pick<Clip, "id">) => `/videos/academy/live-field-reporting/${c.id}.webp`;

// The teacher's own recordings: what to film, where, for how long, and what to say in his own words. Added as YouTube links (unlisted is fine)
// in Admin → Live Field Reporting.
export type Shot = { id: string; lessonId: string; title: string; seconds: number; where: string; say: string[] };
export const SHOTS: Shot[] = [
  { id: "welcome", lessonId: "er-02-role", title: "Welcome", seconds: 60, where: "At your desk, phone sideways, window in front of you", say: [
    "Who you are, and why you made this course", "What people will be able to do by the end", "A volunteer isn't an INEC official, and only INEC announces results"] },
  { id: "safety", lessonId: "er-01-safe", title: "Why safety comes first", seconds: 60, where: "Standing outside, somewhere quiet", say: [
    "Nothing you film is worth an injury", "Leave first and explain later", "Hand over the phone if you're threatened"] },
  { id: "permission", lessonId: "er-03-yes", title: "Asking someone to speak on camera", seconds: 60, where: "With a friend, both of you in the picture", say: [
    "Say your name, the show, and that it may be live", "Ask, and wait for a yes", "Show what you do when they say no: thank them and move on"] },
  { id: "goodbad", lessonId: "er-05-report", title: "A good report and a bad one", seconds: 90, where: "In the street, with a friend filming you", say: [
    "First a bad one: guesses, big words, too long", "Then a good one in 45 seconds: where, what, what has changed, how you know", "Say what was different"] },
  { id: "rumour", lessonId: "er-06-results", title: "When a rumour reaches you", seconds: 75, where: "At your desk, phone in your hand", say: [
    "Read out a made-up forwarded message, and say that it's made up", "Ask who saw it, when and where, and who else confirms it", "Say what you'd send to the producers"] },
  { id: "opinion", lessonId: "er-07-fair", title: "When a presenter wants your opinion", seconds: 45, where: "With a friend asking you off camera", say: [
    "Your friend asks who is going to win", "You answer: \"I can only tell you what I'm seeing here.\"", "Why that protects you"] },
  { id: "light", lessonId: "er-08-picture", title: "Light, sound and holding still", seconds: 90, where: "By a window, then outdoors", say: [
    "The same picture with the window behind you, then in front of you", "With the wind behind you, and with it in the microphone", "How you hold the phone steady"] },
  { id: "events", lessonId: "er-11-events", title: "Reporting from a real event", seconds: 90, where: "At any concert, match, service or launch, with the organiser's yes", say: [
    "Where you stand, and where the exits are", "One 45-second report from there", "How this differs from a polling unit"] },
];
export const shotFor = (lessonId: string) => SHOTS.find((s) => s.lessonId === lessonId) ?? null;
export const shotById = (id: unknown) => SHOTS.find((s) => s.id === id) ?? null;
export const secondsText = (n: number) => (n % 60 === 0 && n >= 120 ? `${n / 60} minutes` : `${n} seconds`);
// The course document's `recordings`: a shot's id and the YouTube video added for it.
export type Recordings = Record<string, string>;
export function recordingsOf(v: unknown): Recordings {
  const out: Recordings = {};
  if (v && typeof v === "object") for (const [k, id] of Object.entries(v)) if (shotById(k) && typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id)) out[k] = id;
  return out;
}
