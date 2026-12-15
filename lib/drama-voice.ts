// NotesDrama voices and sound (owner, 14 Dec 2026: "audio in English but should be able to pronounce African words", "sound effects and
// feeling", "male voice for male lines and female voice for female lines. Young voice for youths and old voice for adults").
// The pure part, shared by the player (components/drama/dramaAudio.ts) and the tests: how to say a line so an English voice gets African
// words right, which voice reads it (sex, age, feeling), and which sounds go under a scene. Nothing here touches the browser.
//
// The voices are the phone's or computer's own (the Web Speech API, free, no account): a Nigerian English voice where the device has
// one (en-NG), else the nearest English. A paid studio voice (ElevenLabs) can replace them later, line by line, behind the same choices.
import type { DramaAge, DramaCharacter, DramaEpisode, DramaLine, DramaSaying, DramaScene, DramaVoice } from "./drama";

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
  "gele": "geh-leh", "agbada": "ah-gbah-dah", "buba": "boo-bah", "iro": "ee-raw", "fila": "fee-lah", "aso-ebi": "ah-shaw eh-bee", "aso ebi": "ah-shaw eh-bee",
  "akara": "ah-kah-rah", "amala": "ah-mah-lah", "suya": "soo-yah", "egusi": "eh-goo-see", "Iya": "ee-yah", "Eko": "eh-koh", "Ibeji": "ee-beh-jee", "Iyaloja": "ee-yah-law-jah", "ofada": "aw-fah-dah", "jollof": "jaw-lof", "Akoka": "ah-koh-kah", "Yaba": "yah-bah", "Mushin": "moo-sheen",
  "Ikorodu": "ee-koh-roh-doo", "Ilupeju": "ee-loo-peh-joo", "Surulere": "shoo-roo-leh-reh", "Tejuosho": "teh-joo-aw-shaw", "Idi-Araba": "ee-dee ah-rah-bah",
  "Ikoyi": "ee-koy-ee", "Apapa": "ah-pah-pah", "Oshodi": "aw-shaw-dee", "Ojota": "aw-jaw-tah", "Ojuelegba": "aw-joo-eh-leg-bah", "Agege": "ah-geh-geh",
  "Obalende": "aw-bah-len-deh", "Ebute-Metta": "eh-boo-teh meh-tah", "Makoko": "mah-koh-koh", "Ketu": "keh-too", "Oyingbo": "aw-yin-gbaw", "Falomo": "fah-law-maw",
  "Oniru": "aw-nee-roo", "Ijora": "ee-jaw-rah", "Idumota": "ee-doo-maw-tah", "Ajegunle": "ah-jeh-goon-leh", "Kirikiri": "kee-ree-kee-ree",
  // Universities people say as words, not letters (Adams, 15 Dec 2026: "it pronounce uni-lag as spelt instead of uniy-lag")
  "Unilag": "yoo-nee-lag", "Unilorin": "yoo-nee-loh-rin", "Uniben": "yoo-nee-ben", "Uniport": "yoo-nee-port", "Unijos": "yoo-nee-jos", "Unizik": "yoo-nee-zik",
  "Moremi": "maw-reh-mee", "Ikeja": "ee-keh-jah", "Lekki": "lek-kee", "Ibadan": "ee-bah-dahn", "Abeokuta": "ah-beh-oh-koo-tah", "Ogun": "aw-goon", "Oyo": "aw-yaw",
  // Hausa
  "Wallahi": "wal-lah-hee", "Musa": "moo-sah", "Garba": "gar-bah", "Abubakar": "ah-boo-bah-kar", "Hauwa": "how-wah", "Aisha": "ah-ee-shah", "Sannu": "san-noo",
  "Kai": "kai", "Haba": "hah-bah", "Mallam": "mah-lahm", "Alhaji": "al-hah-jee", "Hajiya": "hah-jee-yah", "Wuse": "woo-seh", "Maitama": "my-tah-mah", "Asokoro": "ah-soh-koh-roh", "Garki": "gar-kee", "Kuje": "koo-jeh",
  "Kano": "kah-noh", "Kaduna": "kah-doo-nah", "Zaria": "zah-ree-ah",
  // Pidgin and everyday Nigerian English
  "Abeg": "ah-beg", "Oya": "aw-yah", "Siddon": "sid-don", "wahala": "wah-hah-lah", "Oga": "aw-gah", "danfo": "dahn-foh", "okada": "oh-kah-dah", "naira": "nai-rah",
  "Ehn": "en", "Ehen": "eh-hen", "sef": "sef", "sha": "shah", "jare": "jah-reh", "abi": "ah-bee", "o": "oh", "dey": "deh", "una": "oo-nah", "wetin": "weh-tin",
  "Lagos": "lay-goss", "Abuja": "ah-boo-jah", "Enugu": "eh-noo-goo", "Nnewi": "n-neh-wee", "Nsukka": "n-sook-kah", "Onitsha": "oh-nee-chah", "Owerri": "oh-weh-ree", "Port Harcourt": "port har-court",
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
export function panelScript(scene: DramaScene, cast: DramaCharacter[], seriesSayings: DramaSaying[] = [], readSetting = true): Spoken[] {
  // The scene's own list first, so a word it sets wins over the series' list (a sort by length keeps that order between equals).
  const sayings = scene.sayings?.length ? [...scene.sayings, ...seriesSayings] : seriesSayings;
  const out: Spoken[] = [];
  const narrator = planLine({ who: "Narrator", text: "" }, cast);
  if (readSetting && scene.setting) out.push({ text: sayable(scene.setting, sayings), plan: { ...narrator, rate: 0.95, pauseAfterMs: 600 } });
  if (scene.action) out.push({ text: sayable(scene.action, sayings), plan: narrator });
  scene.lines.forEach((l, i) => out.push({ text: sayable(l.text, sayings), plan: planLine(l, cast), line: i, who: l.who }));
  return out.filter((s) => s.text);
}
// Roughly how long a panel takes to read (for the picture's slow movement): about 14 characters a second, plus pauses.
export const readSeconds = (parts: Spoken[]) => Math.max(5, parts.reduce((n, p) => n + p.text.length / (14 * p.plan.rate) + p.plan.pauseAfterMs / 1000, 0));
// Listen time (Adams, 15 Dec 2026: "each series and episode should display total Listen time"): every scene read at the same pace as
// Listen mode. An episode with an uploaded video plays the video, not the script, so it counts 0.
type Timed = { episodes: DramaEpisode[]; characters: DramaCharacter[]; sayings?: DramaSaying[] };
export const episodeListenSeconds = (ep: DramaEpisode, cast: DramaCharacter[], sayings: DramaSaying[] = []) =>
  ep.video ? 0 : Math.round(ep.scenes.reduce((n, sc) => n + readSeconds(panelScript(sc, cast, sayings)), 0));
export const seriesListenSeconds = (s: Timed) => s.episodes.reduce((n, e) => n + episodeListenSeconds(e, s.characters, s.sayings ?? []), 0);
/** "under 1 min", "21 min", "1 h", "3 h 40 min" (rounded to the minute). */
export function listenTime(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 1) return "under 1 min";
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

// Picking a device voice. Names are the device's own ("Microsoft Ezinne Online (Natural) - English (Nigeria)", "Google UK English Male").
export type DeviceVoice = { name: string; lang: string; localService?: boolean };
// Who a device voice sounds like, from its name. Microsoft (Edge, Windows), Apple (Safari, iPhone), Google (desktop Chrome) and the
// Android voice codes some browsers show ("en-gb-x-rjs-local"). Adams, 14 Dec 2026: "the male voice just looks like a female voice that
// is tweaked": that's what a phone with no man's voice gets, so every man's voice the device has must be found.
const FEMALE_NAMES = /\b(?:female|woman|ezinne|asilia|imani|leah|zira|samantha|victoria|karen|moira|tessa|fiona|susan|hazel|libby|sonia|serena|kate|martha|catherine|natasha|aria|jenny|michelle|emma|olivia|amy|joanna|salli|kimberly|ivy|ruth|clara|nicky|ava|allison|zoe|nora|kendra|neerja|heera|veena|rishika|isha|emily|sara|ana|elsa|maisie|abbi|bella|hollie|mia|annette|natasha|molly|sienna)\b|siri.*(?:voice 2|voice 4)|-x-(?:iob|iog|iol|tpc|tpf|sfg|gba|gbc|gbg|aua|auc|ena|enc|ahp|cxx)\b/i;
const MALE_NAMES = /\b(?:male|man|abeo|chilemba|elimu|luke|daniel|alex|fred|rishi|thomas|ryan|guy|david|mark|george|oliver|arthur|aaron|gordon|lee|liam|james|brian|matthew|justin|joey|eric|christopher|roger|steffan|davis|tony|jason|andrew|william|prabhat|ravi|hemant|connor|mitchell|reed|rocko|eddy|grandpa|ralph|albert|junior|bruce|ethan|noah|elliot|ryan|alfie|oscar|kenji|duncan|tom|jamie|evan|nathan|tom|mike|steve|reginald|ravi)\b|-x-(?:iom|tpd|gbb|gbd|rjs|aub|aud|ene|end|iod)\b/i;
export const voiceSex = (v: DeviceVoice): DramaVoice | null => {
  const n = v.name;
  if (/\bfemale\b/i.test(n)) return "female";
  if (/\bmale\b/i.test(n)) return "male";
  return FEMALE_NAMES.test(n) ? "female" : MALE_NAMES.test(n) ? "male" : null;
};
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
// A man's voice the device has, if any: the player says so when it has none (Chrome on Android gives one voice per language, and it
// doesn't say whose, so the men's lines can only be the same voice made lower).
export const hasMaleVoice = (ranked: ReturnType<typeof rankVoices>) => ranked.male.length > 0;
/** The device voice for a plan. With no voice of the right sex: a voice of unknown sex before one known to be the other sex, its pitch
 *  moved a little (higher for women, lower for men). A big shift is what makes a woman's voice sound "tweaked", so it stays small. */
export function pickVoice(plan: VoicePlan, ranked: ReturnType<typeof rankVoices>): { voice: DeviceVoice | null; pitchShift: number } {
  if (plan.voice === "narrator") return { voice: ranked.male[1] ?? ranked.female[1] ?? ranked.any[0] ?? null, pitchShift: 0 };
  const own = ranked[plan.voice];
  if (own.length) return { voice: own[0], pitchShift: 0 };
  const other = plan.voice === "female" ? "male" : "female";
  const unknown = ranked.any.filter((v) => voiceSex(v) === null);
  // The women's voice the scene already uses stays theirs; the men get another voice of unknown sex where there is one.
  const pick = plan.voice === "male" ? unknown.find((v) => v !== ranked.female[0]) ?? unknown[0] : unknown[0];
  return { voice: pick ?? ranked[other][0] ?? ranked.any[0] ?? null, pitchShift: plan.voice === "female" ? 0.2 : -0.12 };
}

// ── Sound under a scene ──
// A bed that plays under the whole scene (the place), and short sounds the action calls for. Made in the browser (Web Audio), no files.
// Scene themes: the sound bed under a scene, picked from its setting or by the writer (DramaScene.sound). Made in the browser
// (components/drama/dramaAudio.ts), so they cost nothing and need no files. Adams asked (14 Dec 2026) for the places both of his
// series keep going to: markets, church, the mosque, hospitals, offices and police stations, courts and the Senate, airports,
// restaurants and lounges, owambe parties, villages, Lagos traffic, storms, generator nights, boats in the creeks and kitchens.
export const BEDS = [
  "street", "crowd", "water", "rain", "night", "room", "bus",
  "market", "traffic", "party", "church", "mosque", "hospital", "office", "hall", "airport", "restaurant", "village", "storm", "generators", "boat", "kitchen",
] as const;
export type Bed = (typeof BEDS)[number];
export const CUES = [
  "horn", "engine", "bike", "driveoff", "park", "plane", "knock", "phone", "camera", "applause", "door", "gate", "bell", "lightning", "thunder", "footsteps",
  "siren", "gunshot", "glass", "generator", "rain", "wind", "fire", "crying", "crowd", "danfo", "keke", "churchbell", "prayer", "slap", "drums", "rooster",
] as const;
export type Cue = (typeof CUES)[number];
export const SOUNDS = [...BEDS, "none"] as const; // what the creator can pick by hand (DramaScene.sound)
export const BED_LABEL: Record<Bed, string> = {
  street: "Street", crowd: "Crowd", water: "Water, lagoon, beach", rain: "Rain", night: "Night, crickets", room: "Quiet room", bus: "Inside a bus or car",
  market: "Busy market", traffic: "Lagos traffic, go-slow", party: "Party, wedding, owambe", church: "Church", mosque: "Mosque courtyard",
  hospital: "Hospital", office: "Office, bank, police station", hall: "Court, Senate, big hall", airport: "Airport", restaurant: "Restaurant, bar, lounge",
  village: "Village, hometown", storm: "Storm", generators: "Generator night", boat: "Boat, creek", kitchen: "Kitchen",
};
const TIME = /\b(\d{1,2})(?::\d\d)?\s*([ap])\.?\s?m\b/;
const isNight = (t: string) => {
  if (/\b(?:midnight|night|nightfall|dusk|dark|darkness|moonlight|moonlit|crickets|late evening)\b/.test(t)) return true;
  const m = t.match(TIME); if (!m) return false;
  const h = +m[1] % 12;
  return m[2] === "p" ? h >= 9 : h < 5;
};
// The theme a scene's own words call for, or null. `setting` is the scene's heading ("Mile 12 Market, Lagos. Thursday, 7:10 p.m.").
export function bedFor(setting: string, action = ""): Bed | null {
  const sl = setting.toLowerCase(), t = `${sl} ${action.toLowerCase()}`;
  if (/\b(?:thunderstorm|storm|downpour|heavy rain|thunder|lightning|tornado|windstorm)\b(?! of)/.test(t)) return "storm";
  if (/\brain(?:ing|ed|s|y)?\b|\bdrizzl/.test(t)) return "rain";
  if (/\b(?:wedding|owambe|reception hall|engagement|traditional marriage|introduction ceremony|party|parties|birthday|dance ?floor|ballroom|event cent(?:re|er)|celebration|after-party)\b/.test(t)) return "party";
  if (/\b(?:church|cathedral|chapel|parish|sanctuary|altar|choir|vigil|crusade|camp ground|redemption camp|sunday service|vestry)\b/.test(t)) return "church";
  if (/\b(?:mosque|masjid|jumat|minaret|prayer ground|eid ground)\b/.test(t)) return "mosque";
  if (/\b(?:hospital|clinic|ward|icu|intensive care|emergency room|a&e|theatre|maternity|nurses'? station|surgery|mortuary|morgue|ambulance)\b/.test(sl) || /\b(?:hospital|clinic|icu|intensive care|emergency room|hospital bed|drip|monitor beeped)\b/.test(t)) return "hospital";
  if (/\b(?:court|courtroom|tribunal|senate|national assembly|house of assembly|house of representatives|gallery|collation cent(?:re|er)|chambers|council chamber|town hall|auditorium|conference hall|hearing|panel)\b/.test(sl)) return "hall";
  if (/\b(?:airport|terminal|departure|departures|arrivals?|tarmac|runway|check-in|boarding gate|lounge, murtala)\b/.test(sl)) return "airport";
  if (/\b(?:market|computer village|stall|alaba|balogun|mile 12|oshodi|trade fair|tejuosho|idumota|ariaria|onitsha main)\b/.test(sl) || /\b(?:market|stalls?|hawkers?|traders)\b/.test(action.toLowerCase().slice(0, 160))) return "market";
  if (/\b(?:restaurant|bar|lounge|club|nightclub|canteen|cafe|café|eatery|buka|mama put|suya spot|grill|bistro|pub|beer parlou?r|joint|hotel lobby|lobby|rooftop|gaming lounge)\b/.test(sl)) return "restaurant";
  if (/\b(?:creek|creeks|canoe|boat|jetty|speedboat|waterway|ferry)\b/.test(t)) return "boat";
  if (/\b(?:lagoon|beach|sea|ocean|river|waterfront|shore|harbou?r|waves|quayside)\b/.test(t)) return "water";
  if (/\b(?:kitchen)\b/.test(sl) || /^[^.]{0,80}\bkitchen\b/.test(action.toLowerCase())) return "kitchen";
  if (/\b(?:danfo|bus|keke|taxi|cab|uber|bolt|back seat|backseat|car|jeep|suv|okada|motorcycle|convoy)\b/.test(sl)) return "bus";
  if (/\b(?:traffic|go-?slow|gridlock|third mainland|expressway|toll gate|tollgate|carter bridge|eko bridge|bridge)\b/.test(t)) return "traffic";
  if (/\b(?:office|offices|bank|boardroom|headquarters|hq|cid|fraud unit|police division|police station|command|newsroom|studio|ministry|secretariat|agency|reception|desk|firm|chambers of|warehouse|control room|situation room|operations room|data cent(?:re|er)|branch)\b/.test(sl)) return "office";
  if (/\b(?:village|hometown|compound|farm|bush|countryside|homestead|ancestral|old city|nnewi|rooster|cockcrow)\b/.test(t)) return "village";
  if (/\bgenerators?\b|\bnepa\b|\bpower cut\b|\bblackout\b|\bno light\b/.test(t)) return "generators";
  if (/\b(?:street|road|junction|bus stop|motor park|lagos|express|close|avenue|way)\b/.test(sl) && !/\b(?:house|flat|room|parlou?r|mansion|residence|apartment|duplex|villa)\b/.test(sl)) return isNight(t) ? "night" : "street";
  if (isNight(t)) return "night";
  if (/\b(?:room|parlou?r|flat|house|bedroom|hostel|ward|shop|apartment|mansion|residence|study|guesthouse|duplex|suite|villa|cell|home|bathroom|corridor|landing|balcony)\b/.test(t)) return "room";
  return null;
}
// The theme for each scene of an episode. A heading starts a new place, and the scenes after it, which have no heading of their own,
// stay there until the next heading; a storm or rain that starts mid-scene takes over. The writer's own pick always wins.
export function sceneThemes(scenes: { setting?: string; action?: string; sound?: string }[]): (Bed | null)[] {
  let cur: Bed | null = null;
  return scenes.map((sc) => {
    if (sc.sound === "none") return null;
    if (sc.sound && (BEDS as readonly string[]).includes(sc.sound)) return (cur = sc.sound as Bed);
    if (sc.setting?.trim()) cur = bedFor(sc.setting, sc.action ?? "") ?? cur;
    else { const w = bedFor("", sc.action ?? ""); if (w === "storm" || w === "rain") cur = w; else if (!cur) cur = w; }
    return cur;
  });
}
export const CUE_LABEL: Record<Cue, string> = {
  horn: "car horn", engine: "engine", bike: "motorbike", driveoff: "car driving off", park: "car parking", plane: "plane taking off",
  knock: "knock", phone: "phone", camera: "camera", applause: "applause", door: "door", gate: "gate", bell: "bell", lightning: "lightning",
  thunder: "thunder", footsteps: "footsteps", siren: "police siren", gunshot: "gunshot", glass: "glass breaking", generator: "generator",
  rain: "rain", wind: "storm wind", fire: "fire crackling", crying: "crying", crowd: "market and crowd noise", danfo: "danfo bus",
  keke: "keke", churchbell: "church bell", prayer: "call to prayer", slap: "slap", drums: "wedding drums", rooster: "cock crow",
};
// Words near each other in one sentence: `a` then up to `n` words then `b` (either order when `both`).
const near = (a: string, b: string, n = 4, both = true) => new RegExp(`\\b(?:${a})\\b(?:\\W+\\w+){0,${n}}?\\W+(?:${b})` + (both ? `|\\b(?:${b})(?:\\W+\\w+){0,${n}}?\\W+(?:${a})\\b` : ""));
const GLASSY = "glass|glasses|bottle|bottles|mirror|window|windows|windscreen|windshield|plate|plates|tumbler|vase|jar";
const CRASH = "shattered|shatters|shattering|smashed|smashing|smashes|broke|splintered|exploded|crashed";
const RE = {
  siren: /\bsirens?\b|\bwee-?oo|\b(?:police|patrol|security|military|army)\s+(?:car|van|vans|truck|trucks|vehicle|vehicles|hilux|jeep|convoy)\b[^.!?]*\b(?:arrived|pulled|screeched|wail|raced|sped|tore|roared|came (?:round|around|down|up|in|through)|blar)/,
  gunshot: /\bgunshots?\b|\bgunfire\b|\bgun ?shots?\b|\b(?:a|the|two|three|four|several|more) shots? (?:rang|cracked|echoed|tore|exploded|split|went|were fired|was fired|followed)|\b(?:fired|let off|squeezed off|loosed) (?:a |the |one |two |three |four |several |more |into the air |)?(?:shots?|rounds?|bullets?|warning shot)|\b(?:pistol|gun|rifle|revolver|ak-?47|shotgun)s?\b[^.!?]*\b(?:fired|went off|cracked|barked|discharged|exploded|boomed|roared)\b|\bpulled the trigger\b|\bopened fire\b|\bshot (?:him|her|them|the man|the boy) (?:dead|in the|twice|once|three times)\b|\bshot into the air\b|\bshot dead\b|\bwas shot\b|\bbang!/,
  glass: new RegExp(`${near(GLASSY, CRASH, 4).source}|\\bshards? of (?:glass|the bottle|the mirror)\\b|\\b(?:glass|bottle) (?:hit|met) the (?:floor|wall|tiles)\\b`),
  generator: /\b(?:generator|gen|genny|i-?pass-?my-?neighbou?r|tiger gen)s?\b[^.!?]*\b(?:hum|hummed|humming|roar|rumbl|drone|droning|droned|chug|cough|sputter|splutter|whine|whin|growl|noise|thrum|clatter|rattl|started|start up|kicked|came on|coming on|running|ran\b|was on|were on|went off|died|choked)|\b(?:hum|drone|roar|rumble|noise|clatter|growl|thrum|whine) of (?:a |the |their |his |her |the neighbou?r'?s? |neighbou?rs'? )?(?:\w+ )?(?:generator|gen)s?\b|\bgenerators? (?:everywhere|across|all over|all along|up and down)/,
  rain: /\bdownpour\b|\brainstorm\b|\bheavy rain\b|\b(?:rain|drizzle|raindrops?)\b[^.!?]*\b(?:fell|falling|poured|pouring|beat|beating|drumm|lashed|lashing|pelted|pelting|hammer|patter|started|began|came down|coming down|tapp|splash|battered|slashed|swept|rattl|hiss)|\bit (?:was |had been )?(?:raining|pouring)\b|\bit (?:rained|poured)\b|\b(?:the sky|the heavens) (?:opened|broke)\b|\bthe rains? (?:came|had come)\b|\b(?:sound|noise|patter|drum|hiss) of (?:the )?rain\b/,
  wind: /\bwind\b[^.!?]*\b(?:howl|whistl|roar|gust|whipp|moan|rattl|tore|picked up|blew|lash|shriek|wail|batter|tossed|bent|slammed)|\bgusts? of wind\b|\bstorm (?:broke|raged|hit|came|blew|was coming|howled|roared)\b|\bharmattan wind\b|\bwindstorm\b/,
  fire: /\bcrackl(?:e|ed|ing|es)\b[^.!?]*\b(?:fire|flames?|wood|firewood|logs?|embers?|fireplace|stove|blaze)|\b(?:fire|flames?|firewood|bonfire|blaze|embers?|coals?|campfire|fireplace|kerosene stove|firewood stove)\b[^.!?]*\b(?:crackl|roar|spat|spit|hiss|leapt|leaping|licked|licking|danc|flicker|burned|burning|burnt|blazed|blazing|caught|spread|popped|raged|engulf)|\b(?:caught|catches) fire\b|\bburst into flames\b|\bwent up in flames\b|\bin flames\b|\bbonfire\b|\bcampfire\b|\bfirewood\b/,
  crying: /\bsobb(?:ed|ing)\b|\bsobs?\b(?! story)|\bwept\b|\bweeping\b|\bburst into tears\b|\bbroke down\b[^.!?]*\b(?:tears|cry|crying|sobb)|\b(?:began|started|start) (?:to cry|crying|to sob|sobbing|to weep|weeping)\b|\b(?:was|were|is|are|kept|stood|sat|lay) (?:\w+ )?crying\b|\bcrying (?:softly|quietly|loudly|openly|hard|silently|uncontrollably)\b|\b(?:she|he|they|mama|mummy|mother|baby|child) (?:cried|wailed)\b(?! out)|\bwail(?:ed|ing)\b(?! of (?:the )?siren)/,
  crowd: /\b(?:market|crowd|traders?|hawkers?|buyers|sellers|people|passengers|congregation|guests)\b[^.!?]*\b(?:noise|din|roar|bustl|shout|haggl|chatter|clamou?r|murmur|jostl|surg|swarm|cheer|jeer|grew loud|was loud|loud)|\b(?:noise|din|bustle|chatter|clamou?r|roar|hum|buzz|murmur) of (?:the |a )?(?:market|crowd|traders|hawkers|people|voices|the motor park|the park|the stall)|\bhawkers? (?:shout|call|cri|yell|sang|sing)|\bthe crowd (?:roared|murmured|gasped|cheered|erupted|shouted|jeered|surged|parted|went wild|booed)|\bmarket (?:women|men) (?:shout|call|haggl|argu)|\bbustling market\b|\bnoisy market\b/,
  danfo: /\bdanfos?\b|\bmolue\b|\bconductors? (?:shout|yell|call|bang|scream|hung|hanging|sang)|\bshouting (?:the )?(?:bus )?stops?\b|\bbus (?:conductor|driver)s? (?:shout|yell|call)/,
  keke: /\bkekes?\b|\bkeke napep\b|\bbajaj\b|\btricycles?\b/,
  churchbell: /\bchurch(?:'s)? bells?\b|\bbells? (?:of the church|tolled|tolling|pealed|pealing|rang out|chimed for)\b|\btolling\b|\bthe angelus\b|\bcathedral bells?\b/,
  prayer: /\bcall to prayers?\b|\badhan\b|\bazan\b|\bmuezzin\b|\bcall(?:ing|ed)? the faithful\b|\bthe mosque'?s? (?:loudspeaker|speaker|minaret)\b|\bfrom the minaret\b/,
  slap: /\bslap(?:ped|s|ping)?\b(?!-up| bang| dab)/,
  drums: /\btalking drums?\b|(?<!\b(?:oil|water|metal|empty|plastic|steel|rusty|old|an|petrol|diesel) )\b(?:drums|drum|drummers?|drumming|gangan|dundun|bata|shekere|sekere)\b[^.!?]*\b(?:beat|beating|pound|thunder|roll|play|throb|boom|thump|rattl|rang|struck up|started|began|stopped|filled|sounded|went)|\b(?:heard|hear|hearing) (?:the )?(?:\w+ )?drums\b|\b(?:wedding|owambe|reception|engagement|traditional marriage|introduction)\b[^.!?]*\b(?:music|band|drums|juju|fuji|highlife|apala|dj|sound system|speakers)\b|\b(?:juju|fuji|apala|highlife) (?:music|band|beat|musicians?)\b|\bowambe\b|\bthe band (?:played|struck up|started|began)\b/,
  knock: /\bknock(?:ed|ing|s)?\s+(?:\w+ )?(?:on|at|against)\s+(?:the |his |her |my |their |our |a |an )?(?:\w+ )?(?:door|gate|window|wall|glass|frame)|\b(?:a|another|the|two|three|soft|loud|sharp|firm|gentle|light|urgent|quick|heavy|single|faint|polite|second) (?:\w+ )?knocks?\b(?! (?:off|out|on effect|-off))|\bknocking\b(?! (?:over|off|down|out))|\b(?:somebody|someone|he|she|they|a man|a woman|a boy|a girl|the driver|the guard|mama|papa) knocked\b|\brapp(?:ed|ing) (?:on|at) (?:the )?(?:door|gate|window)|\bbanged on the (?:door|gate)\b|\bpounded on the (?:door|gate)\b|\bknock[,!.]? knock\b/,
  phone: /\bphones?\b(?:\W+\w+){0,4}?\W+(?:rang|rings|ring|ringing|buzz|buzzed|buzzing|vibrat|chimed|chiming|beep|beeped|went off|trilled|shrilled)\b|\bringtones?\b|\b(?:rang|buzzed|vibrated|chimed|beeped)\s+(?:in|on|inside|against) (?:his|her|my|the|their) (?:pocket|bag|hand|table|bedside|desk|palm|lap|purse|bed|thigh|dashboard)|\b(?:incoming|missed) call\b|\bthe line rang\b/,
};
// Which one-off sounds a sentence of narration calls for. Narration only: a character saying "the police" or "I'll fire you" isn't a sound.
export function cuesFor(text: string): Cue[] {
  // Words that name a sound without it happening: "no sirens", "without a knock", "a voice like a church bell", "would have slapped".
  const t = text.toLowerCase()
    .replace(/\b(?:no|without|not|never|nor)\s+(?:(?:a|an|the|any|one|single|more|other)\s+)?(?:[\w-]+\s+)?[\w-]+/g, " ")
    .replace(/\b(?:like|as) (?:a|an|the|some) (?:[\w-]+ ){0,2}[\w-]+/g, " ")
    .replace(/\b(?:would|could|might|should) (?:have )?(?:[\w-]+ )?[\w-]+/g, " ")
    .replace(/\bsirens? (?:off|silent|switched off|cutting off)\b/g, " ")
    .replace(/\bengineers?\b|\bengineering\b/g, " ");
  const out: Cue[] = [];
  const add = (c: Cue) => { if (!out.includes(c)) out.push(c); };
  const car = /\b(?:car|cab|taxi|jeep|suv|bus|danfo|vehicle|truck|lorry|motor|benz|camry|corolla)\b/.test(t);
  if (/\bhorns?\b(?! of)(?!-rimmed)|honk|\bhoot/.test(t) && !/\bhorns? of (?:a |the )?dilemma/.test(t)) add("horn");
  if (/\b(?:drove|drives?|driving|sped|zoomed|tore|pulled|roared)\s+(?:off|away|out)\b|\bdrive off\b/.test(t)) add("driveoff");
  else if (/\b(?:parked|parks|parking)\b|\bpulled (?:up|over|in)\b|\b(?:engine|car)\b[^.!?]*\b(?:died|went quiet|switched off|turned off)\b|\b(?:switched|turned) off the (?:engine|car)\b|came to a (?:stop|halt)/.test(t) && (car || /\bengine\b|\bparked\b/.test(t))) add("park");
  if (RE.danfo.test(t)) add("danfo");
  if (RE.keke.test(t)) add("keke");
  if (/\b(?:okada|motorbike|motorcycle|scooter|power bike)s?\b|\b(?:on|off|rode|riding|kicked|started) (?:the |his |her |a )?bike\b/.test(t)) add("bike");
  else if (/\bengine|revv/.test(t) && !out.some((c) => ["driveoff", "park", "danfo", "keke"].includes(c))) add("engine");
  if (/\b(?:plane|aeroplane|airplane|aircraft|jet|flight)\b[^.!?]*\b(?:took off|takes off|taking off|lifted|roared|climbed)\b|\b(?:took off|takes off|taking off)\b[^.!?]*\b(?:runway|airport)\b|\bthe (?:plane|aeroplane|airplane|aircraft)\b[^.!?]*\b(?:roar|engines?|took off|taxied|landed|touched down|rumbl)/.test(t)) add("plane");
  if (RE.knock.test(t)) add("knock");
  if (RE.phone.test(t)) add("phone");
  if (/\bcamera\b[^.!?]*\b(?:click|flash|snapp|shutter)|\bflash(?:es|ed)? (?:of (?:a |the )?cameras?|went off|bulbs?|popped)|\bshutter\b|\bsnapped (?:a |some |her |his |their )?(?:photo|picture|pic)s?|\b(?:took|taking) (?:a |some )?(?:photo|picture|selfie|pic)s?\b|\bphotographers?\b|\bpaparazzi\b/.test(t)) add("camera");
  if (/applau|clapp|\bovation\b|\bcheered\b|\bcheering\b|\bcheers (?:erupted|went up|rang)/.test(t)) add("applause");
  if (/\bgate\b[^.!?]*\b(?:open|shut|slam|close|creak|clang|swung|rattl)|\b(?:opened|shut|slammed|closed|pushed|swung)\b[^.!?]*\bgate\b/.test(t)) add("gate");
  if (/\bdoor\b[^.!?]*\b(?:open|shut|slam|close|creak|bang)|\b(?:opened|shut|slammed|closed|banged)\b[^.!?]*\bdoor\b/.test(t)) add("door");
  if (RE.churchbell.test(t)) add("churchbell");
  else if (/\b(?:door ?bell|school bell|bell rang|bell went|bell chimed|rang the bell|the bell)\b/.test(t)) add("bell");
  if (/\blightning\b|\bflash of light/.test(t)) add("lightning");
  if (/\bthunder(?!ed at|ous applause|struck)/.test(t)) add("thunder");
  if (/footsteps|footfall|heels clicked|stomped|marched|tiptoed/.test(t)) add("footsteps");
  for (const c of ["siren", "gunshot", "glass", "generator", "rain", "wind", "fire", "crowd", "prayer", "slap", "drums"] as const) if (RE[c].test(t)) add(c);
  if (RE.crying.test(t) && !/\bsirens?\b/.test(t)) add("crying");
  if (/\broosters?\b|\bcock(?:s|erel)? (?:crow|crew|crowed|crowing)\b|\bcock-?a-?doodle|\bcockcrow\b|\bcrowing\b/.test(t)) add("rooster");
  return out;
}
// Early morning in Africa: a cock crows at the start of a scene set between 4 and 6:30 a.m., or at dawn, first light or daybreak
// (Adams, 14 Dec 2026). Only the scene's heading and its opening words count, so it crows once as the scene starts.
export function isDawn(setting: string, action = ""): boolean {
  const t = `${setting} ${action.slice(0, 160)}`.toLowerCase();
  if (/\b(?:dawn|daybreak|first light|before sunrise|before the sun|sunrise|cockcrow|cock crow|early morning|early hours of the morning|crack of dawn|the sun (?:was )?(?:not yet up|coming up|rising))\b/.test(t)) return true;
  const m = t.match(/\b(\d{1,2})(?::(\d\d))?\s*a\.?\s?m\b/) ?? t.match(/\b(?:at )?(four|five|six)(?: (thirty|o'clock))?(?: in the morning)\b/);
  if (!m) return false;
  const words: Record<string, number> = { four: 4, five: 5, six: 6 };
  const h = words[m[1]] ?? +m[1], min = m[2] === "thirty" ? 30 : m[2] && /^\d+$/.test(m[2]) ? +m[2] : 0;
  return h >= 4 && (h < 6 || (h === 6 && min <= 30));
}
// The mood of a panel, for the soft music under it: a minor chord for sad or tense moments, major for the rest.
export function moodOf(text: string): "sad" | "tense" | "warm" {
  const t = text.toLowerCase();
  if (/\b(?:cry|cried|crying|tears?|wept|sob|grief|funeral|died|dead|alone|lonely|sorry|hurt|pain|broke|lost)\b/.test(t)) return "sad";
  if (/\b(?:afraid|fear|scream|blood|police|gun|knife|run|ran|danger|threat|dark|panic|shock|stopped|frozen|silence)\b/.test(t)) return "tense";
  return "warm";
}
