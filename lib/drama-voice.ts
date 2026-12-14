// NotesDrama voices and sound (owner, 14 Dec 2026: "audio in English but should be able to pronounce African words", "sound effects and
// feeling", "male voice for male lines and female voice for female lines. Young voice for youths and old voice for adults").
// The pure part, shared by the player (components/drama/dramaAudio.ts) and the tests: how to say a line so an English voice gets African
// words right, which voice reads it (sex, age, feeling), and which sounds go under a scene. Nothing here touches the browser.
//
// The voices are the phone's or computer's own (the Web Speech API, free, no account): a Nigerian English voice where the device has
// one (en-NG), else the nearest English. A paid studio voice (ElevenLabs) can replace them later, line by line, behind the same choices.
import type { DramaAge, DramaCharacter, DramaLine, DramaSaying, DramaScene, DramaVoice } from "./drama";

// ── Saying African words ──
// English voices read tone marks and dots under letters badly (or spell them out), and guess at names. So: our own list of how to say
// common Nigerian and other African names and words, written the way an English voice reads them right, then the creator's own list
// (series.sayings), which wins. Everything else has its tone marks taken off (Ọmọ → Omo), which English voices say far better.
export const SAY_AS: Record<string, string> = {
  // Igbo
  "Ọ dị mma": "aw dee mah", "nwa m": "nwah mm", "nne": "nneh", "nna": "nnah", "Chineke": "chee-neh-keh", "Chukwu": "chook-woo", "Chiamaka": "chee-ah-mah-kah",
  "Ngozi": "n-goh-zee", "Okoro": "oh-koh-roh", "Ikechukwu": "ee-keh-chook-woo", "Chinedu": "chee-neh-doo", "Obinna": "oh-bee-nah", "Nkechi": "n-keh-chee",
  "Uche": "oo-cheh", "Ifeoma": "ee-feh-aw-mah", "Chidi": "chee-dee", "Emeka": "eh-meh-kah", "Nnamdi": "nahm-dee", "Adaeze": "ah-dah-eh-zeh", "Ezinne": "eh-zee-neh",
  "Egbe bere, ugo bere": "eg-beh beh-reh, oo-goh beh-reh", "Kedu": "keh-doo", "Daalụ": "dah-loo", "Biko": "bee-koh", "Chai": "chai",
  // Yorùbá
  "Ọmọ mi": "aw-maw mee", "ọmọ": "aw-maw", "ẹ wá": "eh wah", "E ku aaro": "eh koo ah-roh", "Ẹ kú àárọ̀": "eh koo ah-roh", "Olúwa": "oh-loo-wah", "Oluwa": "oh-loo-wah",
  "Oluwaseun": "oh-loo-wah-sheh-oon", "Adeyemi": "ah-deh-yeh-mee", "Ayodele": "ah-yaw-deh-leh", "Bisi": "bee-see", "Tola": "taw-lah", "Tunde": "toon-deh",
  "Kemi": "keh-mee", "Femi": "feh-mee", "Funmi": "foon-mee", "Yetunde": "yeh-toon-deh", "Segun": "sheh-goon", "Bola": "baw-lah", "Ade": "ah-deh",
  "gele": "geh-leh", "agbada": "ahg-bah-dah", "ofada": "aw-fah-dah", "jollof": "jaw-lof", "Akoka": "ah-koh-kah", "Yaba": "yah-bah", "Mushin": "moo-sheen",
  "Ikorodu": "ee-koh-roh-doo", "Ilupeju": "ee-loo-peh-joo", "Surulere": "shoo-roo-leh-reh", "Tejuosho": "teh-joo-aw-shaw", "Idi-Araba": "ee-dee ah-rah-bah",
  "Moremi": "maw-reh-mee", "Ikeja": "ee-keh-jah", "Lekki": "lek-kee", "Ibadan": "ee-bah-dahn", "Abeokuta": "ah-beh-oh-koo-tah", "Ogun": "aw-goon", "Oyo": "aw-yaw",
  // Hausa
  "Wallahi": "wal-lah-hee", "Musa": "moo-sah", "Garba": "gar-bah", "Abubakar": "ah-boo-bah-kar", "Hauwa": "how-wah", "Aisha": "ah-ee-shah", "Sannu": "san-noo",
  "Kai": "kai", "Haba": "hah-bah", "Mallam": "mah-lahm", "Kano": "kah-noh", "Kaduna": "kah-doo-nah", "Zaria": "zah-ree-ah",
  // Pidgin and everyday Nigerian English
  "Abeg": "ah-beg", "Oya": "aw-yah", "Siddon": "sid-don", "wahala": "wah-hah-lah", "Oga": "aw-gah", "danfo": "dahn-foh", "okada": "oh-kah-dah", "naira": "nai-rah",
  "Ehn": "en", "Ehen": "eh-hen", "sef": "sef", "sha": "shah", "jare": "jah-reh", "abi": "ah-bee", "o": "oh", "dey": "deh", "una": "oo-nah", "wetin": "weh-tin",
  "Lagos": "lay-goss", "Abuja": "ah-boo-jah", "Enugu": "eh-noo-goo", "Onitsha": "oh-nee-chah", "Owerri": "oh-weh-ree", "Port Harcourt": "port har-court",
  // Swahili
  "Asante": "ah-sahn-teh", "Habari": "hah-bah-ree", "Mzee": "m-zeh", "Nairobi": "nai-roh-bee",
};
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}+/gu, "").normalize("NFC");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let builtIn: { re: RegExp; say: string }[] | null = null;
const rules = (list: [string, string][]) => list
  .filter(([w, s]) => w && s)
  .sort((a, b) => b[0].length - a[0].length) // longest first: "Ọmọ mi" before "ọmọ"
  .map(([w, say]) => ({ re: new RegExp(`(?<![\\p{L}\\p{M}])${esc(plain(w))}(?![\\p{L}\\p{M}])`, "giu"), say }));
/** A line as an English voice should read it: the creator's sayings, then ours, then any tone marks left taken off. */
export function sayable(text: string, sayings: DramaSaying[] = []): string {
  builtIn ??= rules(Object.entries(SAY_AS));
  let t = plain(text);
  for (const r of rules(sayings.map((x) => [x.word, x.say]))) t = t.replace(r.re, r.say);
  for (const r of builtIn) t = t.replace(r.re, r.say);
  return t.replace(/[“”]/g, "\"").replace(/\s+/g, " ").trim();
}

// ── Who reads a line ──
export type VoicePlan = { voice: DramaVoice | "narrator"; age: DramaAge; pitch: number; rate: number; volume: number; pauseAfterMs: number };
const PITCH: Record<DramaAge, number> = { child: 1.45, young: 1.18, adult: 1, old: 0.82 };
const RATE: Record<DramaAge, number> = { child: 1.05, young: 1.06, adult: 1, old: 0.9 };
// A speaker's character entry, by name or alias ("Kola" for "Kola Ade").
export function characterOf(who: string, cast: DramaCharacter[]): DramaCharacter | undefined {
  const w = who.toLowerCase();
  return cast.find((c) => c.name.toLowerCase() === w) ?? cast.find((c) => c.name.toLowerCase().split(/\s+/).includes(w) || w.split(/\s+/).includes(c.name.toLowerCase().split(/\s+/)[0]));
}
// Guesses from the speaker's name when the creator hasn't said: "Mama", "Mrs", "Aunty" are older women, "The Girl" a young one.
export function guessVoice(who: string): { voice?: DramaVoice; age?: DramaAge } {
  const w = who.toLowerCase();
  if (/\b(?:mama|mummy|mum|mother|mrs|madam|aunty|auntie|iya|alhaja|grandma|grandmother|nne)\b/.test(w)) return { voice: "female", age: "old" };
  if (/\b(?:papa|daddy|dad|father|mr|uncle|baba|alhaji|chief|grandpa|grandfather|pastor|mallam)\b/.test(w)) return { voice: "male", age: "old" };
  if (/\b(?:girl|daughter|sister)\b/.test(w)) return { voice: "female", age: "young" };
  if (/\b(?:boy|son|brother)\b/.test(w)) return { voice: "male", age: "young" };
  if (/\b(?:woman|lady|miss|ms|nurse|queen|princess)\b/.test(w)) return { voice: "female", age: "adult" };
  if (/\b(?:man|conductor|driver|photographer|guard|officer|policeman|king|prince|dean)\b/.test(w)) return { voice: "male", age: "adult" };
  if (/\b(?:child|baby|kid)\b/.test(w)) return { age: "child" };
  return {};
}
// The feeling of a line, from how the writer said it ("she whispered", "he shouted") and its punctuation.
export function feeling(line: Pick<DramaLine, "text" | "tag">): { pitch: number; rate: number; volume: number } {
  const tag = (line.tag ?? "").toLowerCase(), t = line.text;
  let pitch = 0, rate = 0, volume = 1;
  if (/whisper|murmur|breath|hiss/.test(tag)) { volume = 0.55; rate -= 0.08; }
  if (/shout|yell|scream|cried|cry|snapped|declared|announced/.test(tag) || /!{1,}\s*$/.test(t) && /[A-Z]{3,}|!.*!/.test(t)) { rate += 0.08; pitch += 0.06; }
  else if (/!\s*$/.test(t)) { rate += 0.04; pitch += 0.04; }
  if (/sigh|wet|tear|quiet|soft|slow/.test(tag)) { rate -= 0.1; pitch -= 0.04; }
  if (/laugh|teas|joke|smil/.test(tag)) { rate += 0.04; pitch += 0.05; }
  if (/\?\s*$/.test(t)) pitch += 0.03;
  return { pitch, rate, volume };
}
export function planLine(line: DramaLine, cast: DramaCharacter[]): VoicePlan {
  const f = feeling(line);
  if (!line.who || line.who === "Narrator") return { voice: "narrator", age: "adult", pitch: 0.96, rate: 0.98, volume: 0.92, pauseAfterMs: 350 };
  const c = characterOf(line.who, cast);
  const g = guessVoice(line.who);
  const voice = c?.voice ?? g.voice ?? "male";
  const age = c?.age ?? g.age ?? "adult";
  return {
    voice, age,
    pitch: clamp(PITCH[age] + f.pitch, 0.5, 1.9), rate: clamp(RATE[age] + f.rate, 0.6, 1.4), volume: f.volume,
    pauseAfterMs: /[.!?…]\s*$/.test(line.text) ? 420 : 200,
  };
}
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Math.round(n * 100) / 100));

// What one panel says, in order: its setting (new place), what we see, then its lines. Each with who reads it.
export type Spoken = { text: string; plan: VoicePlan; line?: number; who?: string };
export function panelScript(scene: DramaScene, cast: DramaCharacter[], sayings: DramaSaying[] = [], readSetting = true): Spoken[] {
  const out: Spoken[] = [];
  const narrator = planLine({ who: "Narrator", text: "" }, cast);
  if (readSetting && scene.setting) out.push({ text: sayable(scene.setting, sayings), plan: { ...narrator, rate: 0.95, pauseAfterMs: 600 } });
  if (scene.action) out.push({ text: sayable(scene.action, sayings), plan: narrator });
  scene.lines.forEach((l, i) => out.push({ text: sayable(l.text, sayings), plan: planLine(l, cast), line: i, who: l.who }));
  return out.filter((s) => s.text);
}
// Roughly how long a panel takes to read (for the picture's slow movement): about 14 characters a second, plus pauses.
export const readSeconds = (parts: Spoken[]) => Math.max(5, parts.reduce((n, p) => n + p.text.length / (14 * p.plan.rate) + p.plan.pauseAfterMs / 1000, 0));

// Picking a device voice. Names are the device's own ("Microsoft Ezinne Online (Natural) - English (Nigeria)", "Google UK English Male").
export type DeviceVoice = { name: string; lang: string; localService?: boolean };
const FEMALE_NAMES = /female|woman|ezinne|asilia|imani|leah|zira|samantha|victoria|karen|moira|tessa|fiona|susan|hazel|libby|sonia|serena|kate|martha|catherine|natasha|aria|jenny|michelle|emma|olivia|amy|joanna|salli|kimberly|ivy|ruth|clara|nicky|female|siri.*(?:voice 2|voice 4)/i;
const MALE_NAMES = /\bmale\b|abeo|chilemba|elimu|luke|daniel|alex|fred|rishi|thomas|ryan|guy|david|mark|george|oliver|arthur|aaron|gordon|lee|liam|james|brian|matthew|justin|joey|eric|christopher|roger|steffan/i;
export const voiceSex = (v: DeviceVoice): DramaVoice | null => (FEMALE_NAMES.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/i, "")) ? "female" : MALE_NAMES.test(v.name) ? "male" : null);
// The best device voices for a series: by sex, Nigerian English first, then other African English, then British, then any English.
export function rankVoices(voices: DeviceVoice[]): { male: DeviceVoice[]; female: DeviceVoice[]; any: DeviceVoice[] } {
  const score = (v: DeviceVoice) => {
    const l = v.lang.toLowerCase().replace("_", "-");
    return (l === "en-ng" ? 100 : /^en-(za|ke|gh|tz|ug)$/.test(l) ? 80 : l === "en-gb" ? 60 : /^en-(ie|au|in)$/.test(l) ? 45 : l.startsWith("en") ? 40 : 0)
      + (/natural|neural|online|premium|enhanced/i.test(v.name) ? 10 : 0);
  };
  const en = voices.filter((v) => score(v) > 0).sort((a, b) => score(b) - score(a));
  return { male: en.filter((v) => voiceSex(v) === "male"), female: en.filter((v) => voiceSex(v) === "female"), any: en };
}
/** The device voice for a plan. With no voice of the right sex, the nearest one with its pitch moved (higher for women, lower for men). */
export function pickVoice(plan: VoicePlan, ranked: ReturnType<typeof rankVoices>): { voice: DeviceVoice | null; pitchShift: number } {
  if (plan.voice === "narrator") return { voice: ranked.male[1] ?? ranked.female[1] ?? ranked.any[0] ?? null, pitchShift: 0 };
  const own = ranked[plan.voice];
  if (own.length) return { voice: own[0], pitchShift: 0 };
  return { voice: ranked.any[0] ?? null, pitchShift: plan.voice === "female" ? 0.3 : -0.25 };
}

// ── Sound under a scene ──
// A bed that plays under the whole scene (the place), and short sounds the action calls for. Made in the browser (Web Audio), no files.
export const BEDS = ["street", "crowd", "water", "rain", "night", "room", "bus"] as const;
export type Bed = (typeof BEDS)[number];
// One-off sounds the story calls for, found in the words themselves and played as that sentence is read (owner, 14 Dec 2026: "bike
// sound, car drive off or car parking, plane take off, door closing, gate closing, lightning, thunder, clapping/applause, etc, that can be
// inserted where needed automatically"). All made in the browser (components/drama/dramaAudio.ts): no files, nothing to pay for.
export const CUES = ["horn", "engine", "bike", "driveoff", "park", "plane", "knock", "phone", "camera", "applause", "door", "gate", "bell", "lightning", "thunder", "footsteps"] as const;
export type Cue = (typeof CUES)[number];
export const SOUNDS = [...BEDS, "none"] as const; // what the creator can pick by hand (DramaScene.sound)
export function bedFor(setting: string, action = ""): Bed | null {
  const t = `${setting} ${action}`.toLowerCase();
  if (/\brain|storm|downpour|drizzle/.test(t)) return "rain";
  if (/danfo|\bbus\b|keke|taxi|car\b|in traffic|okada|motorcycle/.test(setting.toLowerCase())) return "bus";
  if (/lagoon|beach|sea\b|ocean|river|waterfront|shore|harbou?r|waves/.test(t)) return "water";
  if (/auditorium|hall\b|church|mosque|stadium|ceremony|convocation|party|wedding|crowd|market|lawn|campus|gate\b/.test(t)) return "crowd";
  if (/street|road|junction|bus stop|lagos|traffic|motor park|express/.test(t)) return "street";
  if (/night|midnight|\b(?:1[0-1]|[1-9])(?::\d\d)?\s*p\.?m\.?.*(?:dark)|crickets/.test(t)) return "night";
  if (/room|parlou?r|kitchen|flat\b|house|office|bedroom|hostel|ward|clinic|shop|stall/.test(t)) return "room";
  return null;
}
export const CUE_LABEL: Record<Cue, string> = {
  horn: "car horn", engine: "engine", bike: "motorbike", driveoff: "car driving off", park: "car parking", plane: "plane taking off",
  knock: "knock", phone: "phone", camera: "camera", applause: "applause", door: "door", gate: "gate", bell: "bell", lightning: "lightning",
  thunder: "thunder", footsteps: "footsteps",
};
export function cuesFor(text: string): Cue[] {
  const t = text.toLowerCase(), out: Cue[] = [];
  const car = /\b(?:car|cab|taxi|jeep|suv|bus|danfo|vehicle|truck|lorry|motor|benz|camry|corolla)\b/.test(t);
  if (/\bhorn|honk|hoot/.test(t)) out.push("horn");
  if (/\b(?:drove|drives?|driving|sped|zoomed|tore|pulled|roared)\s+(?:off|away|out)\b|\bdrive off\b/.test(t)) out.push("driveoff");
  else if (/\b(?:parked|parks|parking)\b|\bpulled (?:up|over|in)\b|\b(?:engine|car)\b[^.!?]*\b(?:died|went quiet|switched off|turned off)\b|\b(?:switched|turned) off the (?:engine|car)\b|came to a (?:stop|halt)/.test(t) && (car || /\bengine\b|\bparked\b/.test(t))) out.push("park");
  if (/\b(?:okada|motorbike|motorcycle|bike|scooter|power bike)\b/.test(t)) out.push("bike");
  else if (/engine|revv|bajaj|keke|generator/.test(t) && !out.includes("driveoff") && !out.includes("park")) out.push("engine");
  if (/\b(?:plane|aeroplane|airplane|aircraft|jet|flight)\b[^.!?]*\b(?:took off|takes off|taking off|lifted|roared|climbed)\b|\b(?:took off|takes off|taking off)\b[^.!?]*\b(?:runway|airport)\b|\bthe (?:plane|aeroplane|airplane|aircraft)\b/.test(t)) out.push("plane");
  if (/knock/.test(t)) out.push("knock");
  if (/phone (?:rang|buzz|vibrat)|buzzed|ringtone|ringing/.test(t)) out.push("phone");
  if (/camera|flash|photograph|shutter|snap/.test(t)) out.push("camera");
  if (/applau|clapp|cheer|ovation/.test(t)) out.push("applause");
  if (/\bgate\b[^.!?]*\b(?:open|shut|slam|close|creak|clang|swung|rattl)|\b(?:opened|shut|slammed|closed|pushed|swung)\b[^.!?]*\bgate\b/.test(t)) out.push("gate");
  if (/\bdoor\b[^.!?]*\b(?:open|shut|slam|close|creak|bang)|\b(?:opened|shut|slammed|closed|banged)\b[^.!?]*\bdoor\b/.test(t)) out.push("door");
  if (/\bbell\b/.test(t)) out.push("bell");
  if (/lightning|\bflash of light/.test(t)) out.push("lightning");
  if (/thunder/.test(t)) out.push("thunder");
  if (/footsteps|footfall|heels clicked|stomped|marched|tiptoed/.test(t)) out.push("footsteps");
  return out;
}
// The mood of a panel, for the soft music under it: a minor chord for sad or tense moments, major for the rest.
export function moodOf(text: string): "sad" | "tense" | "warm" {
  const t = text.toLowerCase();
  if (/\b(?:cry|cried|crying|tears?|wept|sob|grief|funeral|died|dead|alone|lonely|sorry|hurt|pain|broke|lost)\b/.test(t)) return "sad";
  if (/\b(?:afraid|fear|scream|blood|police|gun|knife|run|ran|danger|threat|dark|panic|shock|stopped|frozen|silence)\b/.test(t)) return "tense";
  return "warm";
}
