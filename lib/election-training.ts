// The observers' training (docs/ELECTION_OBSERVERS.md): five short lessons and ten questions. Client-safe, so the right answers are NOT here:
// they're in lib/election-observers-server.ts. The words follow the election plan (30 Dec 2026). Filming discreetly is left out on purpose until
// a lawyer has answered.
export type Lesson = { id: string; title: string; hint: string; minutes: number; points: string[] };
export const LESSONS: Lesson[] = [
  { id: "film", title: "What you may film", hint: "Never a voter marking a ballot", minutes: 4, points: [
    "Your first job is observing for your group. Report for the show only in the way your group agreed.",
    "Wear your INEC tag in plain view and say who you are when asked. Never hide it, and never say you work for INEC or a TV station.",
    "You can film queues, materials arriving, opening and closing, and officials counting in the open.",
    "Never film someone marking a ballot, or a ballot that shows a choice. Keep your phone out of the voting cubicle.",
    "Keep voters' faces out unless they say yes. Never film a child's face.",
    "Never ask anyone how they voted.",
    "Wear plain clothes, and keep party colours, songs and slogans out of your picture and your words.",
  ] },
  { id: "words", title: "Words for results", hint: "Say who declared it, and where", minutes: 5, points: [
    "A good report takes 45 seconds: where you are, what you see now, what has changed, and how you know.",
    "Say what you saw yourself. If someone told you, say so: \"An official here says…\"",
    "Only INEC declares results. Don't add up figures, name a winner or say who is leading.",
    "If you hear a figure read out, send it to the producers with the unit, the time and who read it. Don't say it on air unless a producer asks you to.",
    "Stay neutral. No opinions about a party or a candidate, on air or in your messages to us.",
    "Made a mistake? Tell the producer at once. We correct it on air.",
  ] },
  { id: "safe", title: "Staying safe", hint: "When to stop filming and leave", minutes: 5, points: [
    "You come before the picture. You can stop, leave or refuse a stop at any time, and nobody will ask why.",
    "Leave at once if someone tells you to stop filming, if you see weapons or hear shots, if a crowd forms around you, or if security officers order you away.",
    "Hand over your phone if you're threatened. Nothing on it is worth an injury.",
    "Send important clips as you go. Lock the phone with a code, not a fingerprint.",
    "Tell the producers how it is around you when you arrive and whenever it changes. Viewers never see that.",
    "Check in when you arrive, every two hours, when you leave and when you're home.",
    "Never say on air where you're going next.",
  ] },
  { id: "phone", title: "Holding the phone, light and sound", hint: "Steady, sideways, close to your mouth", minutes: 5, points: [
    "Wipe the lens. Turn the phone sideways and hold it with both hands, elbows against your body.",
    "Keep the light behind you, not behind what you're filming.",
    "Hold a picture still for ten seconds before you move. Move slowly.",
    "Speak close to the microphone, across it, not into it. Turn your back to the wind.",
    "Charge to full the night before, and bring a charged power bank and its cable.",
    "Turn on Do not disturb, close other apps, and turn off automatic updates.",
  ] },
  { id: "network", title: "When the network drops", hint: "What to try next, in order", minutes: 3, points: [
    "Don't wait to be told. Go down this list until something works: live video, sound only, a recorded clip sent later, a photo with words on NotesChat, a WhatsApp message, then a phone call to the desk.",
    "Switch to your second SIM before you give up on video.",
    "Move a few metres, away from walls and big crowds. Go only where it's safe.",
    "A short clip with the place and time is worth more than a long one that never arrives.",
    "If you're cut off on air, stay where you are for a minute. A producer will call you back.",
  ] },
];
export type Question = { id: string; q: string; options: string[] };
export const QUIZ: Question[] = [
  { id: "q1", q: "A voter is marking a ballot and the light is perfect. What do you do?", options: ["Film from behind them", "Don't film it", "Ask them quickly, then film"] },
  { id: "q2", q: "Where should your INEC tag be while you report?", options: ["In your pocket, so people act naturally", "In plain view", "Left at home"] },
  { id: "q3", q: "Someone in the queue tells you ballot papers ran out. How do you report it?", options: ["\"Ballot papers have run out here\"", "\"A voter here tells me ballot papers ran out. I haven't seen that myself\"", "You wait until you're asked"] },
  { id: "q4", q: "You add up results from four units near you. What do you say on air?", options: ["The total, marked as provisional", "Who is leading, without figures", "Nothing. Only INEC declares results"] },
  { id: "q5", q: "A man tells you to stop filming. What comes first?", options: ["Explain your rights to him", "Stop and leave", "Keep filming with the phone lowered"] },
  { id: "q6", q: "Someone threatens you for your phone. What do you do?", options: ["Hand it over", "Run with it", "Go live so people can see"] },
  { id: "q7", q: "Your live video keeps freezing. What do you try next?", options: ["Restart the phone and wait", "Sound only", "Go home"] },
  { id: "q8", q: "How often do you check in on the day?", options: ["When you arrive, every two hours, when you leave and when you're home", "Only if something goes wrong", "Once, in the evening"] },
  { id: "q9", q: "A presenter asks where you're going next. What do you say?", options: ["The name of the unit", "Only the local government", "Nothing on air. The producers have your route"] },
  { id: "q10", q: "The sun is bright. Where should it be when you film someone?", options: ["Behind them", "Behind you", "It doesn't matter"] },
];
