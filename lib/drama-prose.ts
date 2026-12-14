// NotesDrama: a finished story written as prose (a novel's chapter, with "quoted" speech), laid out word for word as scenes and lines.
// Owner, 14 Dec 2026: Episode 1 of a pasted story "only took 4 scenes and trashed the rest". Nothing here drops a word of the writer's
// story: every paragraph becomes a panel's action, every quote a line, and the narration between quotes a narration beat (a line with
// no speaker). Only short speech tags ("his mother said") are kept off the screen, on the line itself (`tag`), so Nana or the editor
// can check who is speaking and the voices know how it was said.
//
// Who speaks is guessed from the text (names before "said", the subject of the narration beside a quote, "she"/"he" for the last woman
// or man named, and turn-taking in a two-person exchange). It is a guess: the editor shows it, and Nana can check it (castPrompt).
// Pure: no Firestore, no AI. Tests: tests/drama/drama.test.ts.

export type ProseLine = { who: string; text: string; tag?: string };
export type ProseScene = { setting: string; action: string; lines: ProseLine[] };
export type ProseEpisode = { title: string; hook: string; scenes: ProseScene[] };
export type Gender = "male" | "female" | "";
export type Age = "child" | "young" | "adult" | "old" | "";
export type ProseCharacter = { name: string; gender: Gender; age: Age; aliases: string[] };

// How big one panel (one swipe) gets before the next begins: about what fits on a phone over a picture.
export const PANEL_ACTION = 480;
export const PANEL_LINES = 8;
export const PANEL_TEXT = 620;
export const LINE_MAX = 700;

const SPEECH = "said|says|asked|asks|replied|shouted|shouts|whispered|whispers|called|cried|added|answered|declared|corrected|told|muttered|laughed|snapped|murmured|began|continued|insisted|repeated|yelled|screamed|sighed|demanded|announced|teased|hissed|breathed|agreed|warned|begged|pleaded|joked|exclaimed";
const SPEECH_RE = new RegExp(`\\b(?:${SPEECH})\\b`, "i");
// Words that start sentences but are never names.
const STOP = new Set(("The A An He She It They We I You His Her Its Their Our My Your Then When While Once Now Two One Three Four Five Six Seven Eight Nine Ten " +
  "That This These Those There Here Every Each For But And So Or Not No Yes If As At In On Of To From By With Within Without After Before Outside Inside " +
  "Up Down Somewhere Somebody Someone Nobody Everybody Everyone Families Photographers Only Even Still Just Also Then Of Out Over Under Behind Above " +
  "What Who Why How Where Which Whose Something Nothing Anything Everything Most Some Many Few All Both Half Same Other Another Again Later Soon " +
  "Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December " +
  "Mummy Mama Daddy Papa Ma Sir Madam Brother Sister Aunty Uncle God Lord Okay Oya Abeg Ehn Hm Ah Oh Wallahi Chief Mrs Mr Miss Dr Baba Iya Alhaji " +
  // Owner, 14 Dec 2026, two full series: "Whatever Tola had said", "Because Musa…", "Afterwards Kene…" made speakers out of these.
  "Whatever Whoever Whenever Wherever However Because Instead Afterwards Beside Below Let Tell Talk Perhaps Whether Never Tonight Today Tomorrow " +
  "Yesterday Don't I'm I'll I'd I've It's It'll Eleven Twelve Thirteen Fifteen Eighteen Twenty Thirty Forty Fifty Sixty Hundred Thousand").split(" "));
const isStop = (t: string) => STOP.has(t) || (t.length > 1 && t === t.toUpperCase() && STOP.has(t[0] + t.slice(1).toLowerCase()));
const TITLES = /^(?:Mama|Mummy|Mrs|Mr|Miss|Ms|Chief|Aunty|Auntie|Uncle|Dr|Baba|Iya|Alhaji|Alhaja|Madam|Pastor|Prof|Professor|Grandma|Grandpa|Mallam)$/;
const FEMALE_TITLES = /^(?:Mama|Mummy|Mrs|Miss|Ms|Aunty|Auntie|Iya|Alhaja|Madam|Grandma)$/;
const MALE_TITLES = /^(?:Mr|Uncle|Baba|Alhaji|Chief|Grandpa|Mallam)$/;
const OLD_TITLES = /^(?:Mama|Mummy|Mrs|Chief|Baba|Iya|Alhaji|Alhaja|Grandma|Grandpa)$/;
const ROLE_NOUNS = "conductor|photographer|woman|man|girl|boy|driver|nurse|dean|landlord|voice|stranger|guard|officer|policeman|teacher|pastor|doctor|cashier|trader|seller|lady|child|old woman|old man|market woman|bus driver";
const FEMALE_NOUN = /\b(?:woman|girl|lady|mother|mum|mummy|sister|aunt|aunty|grandmother|wife|daughter|nurse)\b/i;
const MALE_NOUN = /\b(?:man|boy|father|dad|brother|uncle|grandfather|husband|son|policeman)\b/i;
// One capitalised word (letters with marks, like Ọmọ, allowed), double-barrelled ones whole ("Bankole-Davies").
const NAME = "(?:[A-Z][\\p{Ll}\\p{M}'’]+(?:-\\p{L}[\\p{Ll}\\p{M}'’]*)*|[A-Z]{2,})";
// Up to three of them, on one line: an episode title ("Episode 4: Damage Control") never runs into the name that starts the next paragraph.
const NAME_SEQ = `${NAME}(?:[ \\t]+${NAME}){0,2}`;

// Curly quotes become plain ones; an apostrophe inside a word stays an apostrophe.
const norm = (s: string) => s.replace(/[“”„‟«»]/g, "\"").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean);

// A place-and-time line on its own: "Mushin, Lagos. Thursday, 5:50 a.m." or "A danfo on Ikorodu Road. Thursday, 6:40 a.m."
const TIMEY = /(\b\d{1,2}[:.]\d{2}\s*(?:a\.?\s?m\.?|p\.?\s?m\.?)?|\b\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|midnight|dawn|dusk|noon|the next day|next day|later that|that night)\b)/i;
export function isPlaceTime(row: string): boolean {
  const r = norm(row);
  if (r.length > 100 || r.includes("\"") || words(r).length > 14) return false;
  if (/\b(?:he|she|they|we|i|was|were|had|is|are|his|her)\b/i.test(r)) return false;
  return TIMEY.test(r) && /^[A-Z]/.test(r);
}

// Splits a paragraph into what is said (inside quotes) and what is told (outside). An unclosed quote runs to the end of the paragraph.
export function segments(p: string): { say: boolean; text: string }[] {
  const parts = norm(p).split("\"");
  const out: { say: boolean; text: string }[] = [];
  parts.forEach((t, i) => { const text = t.trim(); if (text) out.push({ say: i % 2 === 1, text }); });
  return out;
}
const sentences = (s: string) => s.split(/(?<=[.!?…])\s+(?=[A-Z"'])/).map((x) => x.trim()).filter(Boolean);

type Mention = { name: string; at: number; active: boolean };
type Cast = { names: Map<string, string>; info: Map<string, { gender: Gender; age: Age; score: { m: number; f: number } }> };

// Finds the people in a story: names that act ("Kola peered", "Mama Ireti tied") at least twice, or that speak ("Nneka said") once.
export function findCast(text: string): Cast {
  const told = text.split("\n").map((p) => segments(p).filter((s) => !s.say).map((s) => s.text).join(" ")).join("\n");
  const acts = new Map<string, number>(), speaks = new Map<string, number>();
  const SUBJ = new RegExp(`(?:^|[.!?]\\s+|,\\s+(?:and\\s+|but\\s+|then\\s+)?|\\band\\s+|\\bthen\\s+)(${NAME_SEQ})\\s+(?:had\\s+|was\\s+|has\\s+|did\\s+|could\\s+|would\\s+)?([a-z][a-z'-]+)`, "gmu");
  for (const m of told.matchAll(SUBJ)) {
    const name = cleanName(m[1]);
    if (!name || NOT_VERB.has(m[2])) continue;
    if (SPEECH_RE.test(m[2])) speaks.set(name, (speaks.get(name) ?? 0) + 1);
    acts.set(name, (acts.get(name) ?? 0) + 1);
  }
  const SAID_NAME = new RegExp(`\\b(?:${SPEECH})\\s+(${NAME_SEQ})\\b`, "gu");
  for (const m of told.matchAll(SAID_NAME)) { const name = cleanName(m[1]); if (name) speaks.set(name, (speaks.get(name) ?? 0) + 1); }
  // A titled name ("Mrs Funke Bakare frowned") is a person the first time it acts.
  const found = [...new Set([...acts.keys(), ...speaks.keys()])].filter((n) => (acts.get(n) ?? 0) >= 2 || (speaks.get(n) ?? 0) >= 1 || ((acts.get(n) ?? 0) >= 1 && words(n).length > 1 && TITLES.test(words(n)[0])));
  // Short forms go to the fuller name they're part of: "Kola" → "Kola Ade", "Mrs Bello" → "Mrs Yemi Bello".
  const longest = [...found].sort((a, b) => words(b).length - words(a).length);
  const names = new Map<string, string>();
  for (const n of longest) {
    const toks = words(n);
    const supers = longest.filter((o) => o !== n && words(o).length > toks.length && toks.every((t) => words(o).includes(t)));
    const target = supers.length === 1 ? names.get(supers[0]) ?? supers[0] : supers.length > 1 ? null : n;
    if (target === null) continue;
    names.set(n, target);
  }
  // A fuller form the narration uses once ("Mrs Yemi Bello was at the door") becomes the name, the short forms its aliases.
  for (const c of [...new Set(names.values())]) {
    const ct = words(c);
    const longer = new Set<string>();
    for (const m of told.matchAll(new RegExp(`(${NAME_SEQ})\\s+([a-z][a-z'-]+)`, "gu"))) {
      const n = cleanName(m[1]); const nt = words(n);
      if (NOT_VERB.has(m[2]) || nt.length <= ct.length || !ct.every((t) => nt.includes(t))) continue;
      if (nt.some((t) => !ct.includes(t) && (STOP.has(t) && !TITLES.test(t)))) continue;
      longer.add(n);
    }
    if (longer.size !== 1) continue;
    const full = [...longer][0];
    for (const [k, v] of [...names]) if (v === c) names.set(k, full);
    names.set(full, full);
  }
  // A first name used alone that's the first word of exactly one full name ("Kola" in "Kola Ade") goes to it too.
  const canon = [...new Set(names.values())];
  for (const c of canon) {
    const first = words(c).find((w) => !TITLES.test(w));
    if (first && !names.has(first) && canon.filter((o) => words(o).includes(first)).length === 1) names.set(first, c);
  }
  const info = new Map<string, { gender: Gender; age: Age; score: { m: number; f: number } }>();
  for (const c of canon) {
    const t = words(c)[0];
    info.set(c, { gender: FEMALE_TITLES.test(t) ? "female" : MALE_TITLES.test(t) ? "male" : "", age: OLD_TITLES.test(t) ? "old" : "", score: { m: 0, f: 0 } });
  }
  // He or she: the pronouns that follow a sentence the person starts.
  for (const p of told.split("\n")) {
    const ss = sentences(p);
    ss.forEach((s, i) => {
      const who = subjectOf(s, names);
      if (!who) return;
      const rest = `${s.replace(new RegExp(`^.*?${escapeRe(words(who)[0])}`), "")} ${ss[i + 1] ?? ""}`;
      const sc = info.get(who)!.score;
      sc.f += (rest.match(/\b(?:she|her|hers|herself)\b/gi) ?? []).length;
      sc.m += (rest.match(/\b(?:he|his|him|himself)\b/gi) ?? []).length;
      if (/\b(?:SS[1-3]|JSS ?[1-3]|school uniform|primary school|(?:thirteen|fourteen|fifteen|sixteen|seventeen|1[3-7]) years old|was (?:thirteen|fourteen|fifteen|sixteen|seventeen))\b/i.test(rest + s)) info.get(who)!.age ||= "young";
      if (/\b(?:(?:[2-9]|ten|eleven|twelve|two|three|four|five|six|seven|eight|nine) years old)\b/i.test(s)) info.get(who)!.age ||= "child";
    });
  }
  for (const [, v] of info) {
    if (!v.gender && v.score.m + v.score.f >= 1) v.gender = v.score.f > v.score.m ? "female" : v.score.m > v.score.f ? "male" : "";
    if (!v.age) v.age = "adult";
  }
  return { names, info };
}
function cleanName(raw: string): string {
  const toks = words(raw.replace(/['’]s$/, ""));
  while (toks.length && isStop(toks[0]) && !(TITLES.test(toks[0]) && toks.length > 1)) toks.shift();
  if (!toks.length || toks.some((t) => /['’]s$/.test(t))) return "";
  if (toks.length === 1 && (isStop(toks[0]) || TITLES.test(toks[0]))) return "";
  return toks.join(" ");
}
const NOT_VERB = new Set("of and or the a an to in on at for with from by as into onto than that which who whose when where while if but so its their his her our my your this these those".split(" "));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function canonOf(raw: string, names: Map<string, string>): string {
  const n = cleanName(raw);
  if (!n) return "";
  const hit = names.get(n);
  if (hit) return hit;
  // "Mrs Yemi Bello" for "Mrs Bello", "Kola Ade" for "Kola": the longest known name all of whose words are here.
  const nt = words(n);
  const fits = [...names.keys()].filter((k) => words(k).every((w) => nt.includes(w)) && !(words(k).length === 1 && TITLES.test(k)));
  fits.sort((a, b) => words(b).length - words(a).length);
  return fits.length ? names.get(fits[0])! : "";
}
// The person a sentence starts with ("Kola peered at the box." → Kola Ade), if they're in the cast.
function subjectOf(s: string, names: Map<string, string>): string {
  const m = new RegExp(`^(${NAME_SEQ})\\s+[a-z]`, "u").exec(s.trim());
  if (!m) return "";
  // Longest prefix that is a known name: "Mama Ireti tied" → "Mama Ireti".
  const toks = words(m[1]);
  for (let k = toks.length; k > 0; k--) { const c = names.get(toks.slice(0, k).join(" ")); if (c) return c; }
  return "";
}

// A short "his mother said" / "Nneka said, turning a page": kept on the line, not shown.
function isTag(t: string): boolean {
  const w = words(t);
  return w.length <= 7 && SPEECH_RE.test(t);
}

export type ProseOptions = { title?: string };
// The writer's prose → episodes of panels. `rows` are the story's paragraphs; Episode/Scene/Hook/Title/Logline rows are understood as in
// scripts (lib/drama.ts parseScript), and a place-and-time line on its own starts a new scene.
export function parseProse(text: string): { title: string; logline: string; episodes: ProseEpisode[]; characters: ProseCharacter[] } {
  const rows = text.replace(/\r/g, "").split("\n").map((r) => r.trim()).filter(Boolean);
  const cast = findCast(rows.join("\n"));
  const { names, info } = cast;
  const episodes: ProseEpisode[] = [];
  let title = "", logline = "";
  const EP = /^(?:#+\s*)?(?:episode|ep\.?)\s*([0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(?:[:\-–—.]\s*(.*))?$/i;
  const SCENE = /^(?:#+\s*)?(?:scene\s*[0-9]*\s*[:\-–—.]?\s*(.*)|((?:int|ext|int\/ext)\.?\s+.*))$/i;
  const HOOK = /^(?:hook|cliffhanger)\s*:\s*(.+)$/i;
  // Per scene (a place and time): who was named last, who spoke last.
  let mentions: Mention[] = [], spoke: string[] = [], tick = 0, focus = "", prevSaid = false;
  const ep = () => { if (!episodes.length) episodes.push({ title: "", hook: "", scenes: [] }); return episodes[episodes.length - 1]; };
  const panel = () => { const e = ep(); if (!e.scenes.length) e.scenes.push({ setting: "", action: "", lines: [] }); return e.scenes[e.scenes.length - 1]; };
  const fresh = (setting = "") => { ep().scenes.push({ setting, action: "", lines: [] }); return panel(); };
  const newPlace = (setting: string) => { fresh(setting); mentions = []; spoke = []; focus = ""; };
  // Active: they spoke or a sentence was about them. A name only passed by ("Congratulations Nneka") counts for little.
  const mention = (name: string, active = true) => { if (name) mentions.push({ name, at: ++tick, active }); };
  // The story's main man and woman (most often the one a sentence is about): "he" with nobody else around is usually them.
  const lead = (g: Gender) => [...info.entries()].filter(([, v]) => v.gender === g).sort((a, b) => (acted.get(b[0]) ?? 0) - (acted.get(a[0]) ?? 0))[0]?.[0] ?? "";
  const acted = new Map<string, number>();
  for (const r of rows) for (const sen of sentences(segments(r).filter((x) => !x.say).map((x) => x.text).join(" "))) { const n = subjectOf(sen, names); if (n) acted.set(n, (acted.get(n) ?? 0) + 1); }
  // "she"/"he": the person the narration was just about, if that fits; else the last of that sex named who didn't just speak.
  // For "she said" straight after a speech, the one who just spoke is rarely the one answering (`said`).
  const byPronoun = (g: Gender, said = false): string => {
    if (focus && info.get(focus)?.gender === g && !(said && prevSaid && focus === spoke[spoke.length - 1])) return focus;
    // Right after someone spoke, "she" in the next paragraph is usually the one answering, not the one who just spoke.
    return (prevSaid ? lastOf(g, spoke[spoke.length - 1], true) : "") || lastOf(g, undefined, true) || lead(g) || lastOf(g);
  };
  const lastOf = (g: Gender, not?: string, activeOnly = false) => [...mentions].reverse().find((m) => (!g || info.get(m.name)?.gender === g) && m.name !== not && (!activeOnly || m.active))?.name ?? "";
  // "his mother", "the photographer": a mother-titled member of the cast, else a role of its own ("The Photographer").
  const roleSpeaker = (phrase: string): string => {
    // "Nneka's mother": the cast's Mrs/Mama with Nneka's surname, else a role of its own.
    const own = new RegExp(`^(${NAME_SEQ})['’]s\\s+(mother|mum|mummy|father|dad|papa)$`, "u").exec(phrase.trim());
    if (own) {
      const child = canonOf(own[1], names);
      const surname = words(child || own[1]).slice(-1)[0];
      const mum = /mother|mum/.test(own[2]);
      const parent = [...info.keys()].find((n) => n !== child && words(n).slice(-1)[0] === surname && (mum ? /^(?:Mama|Mummy|Mrs|Iya)\b/ : /^(?:Papa|Daddy|Mr|Baba|Chief)\b/).test(n));
      if (parent) return parent;
      const label = `${cleanName(own[1]) || own[1]}'s ${mum ? "Mother" : "Father"}`;
      if (!info.has(label)) info.set(label, { gender: mum ? "female" : "male", age: "old", score: { m: 0, f: 0 } });
      return label;
    }
    const p = phrase.toLowerCase();
    if (/\b(?:his|her|their|my)\s+(?:mother|mum|mummy|mama)\b/.test(p)) {
      // Someone's mother: one who shares the child's surname first; one whose surname is another person's is their mother, not this one's.
      const all = [...info.keys()].filter((n) => /^(?:Mama|Mummy|Mrs|Iya)\b/.test(n));
      const child = focus && !/^(?:Mama|Mummy|Mrs|Iya)\b/.test(focus) ? focus : "";
      const sur = (n: string) => (words(n).length > 2 || !/^(?:Mama|Mummy|Mrs|Iya)\b/.test(n) ? words(n).slice(-1)[0] : "");
      const own = child ? all.filter((n) => sur(n) && sur(n) === sur(child)) : [];
      const others = new Set([...info.keys()].filter((n) => n !== child && !all.includes(n)).map(sur).filter(Boolean));
      const mums = own.length ? own : all.filter((n) => !others.has(sur(n))).concat(all.filter((n) => others.has(sur(n))));
      const near = [...mentions].reverse().find((m) => mums.includes(m.name))?.name;
      return near ?? mums[0] ?? "Mother";
    }
    if (/\b(?:his|her|their|my)\s+(?:father|dad|papa|daddy)\b/.test(p)) {
      const dads = [...info.keys()].filter((n) => /^(?:Papa|Daddy|Mr|Baba)\b/.test(n));
      return dads[0] ?? "Father";
    }
    const m = new RegExp(`\\b(?:the|a|an)\\s+(?:[a-z]+\\s+)?(${ROLE_NOUNS})\\b`, "i").exec(p);
    if (m) {
      const role = m[1].replace(/\b\w/g, (c) => c.toUpperCase());
      const label = `The ${role}`;
      if (!info.has(label)) info.set(label, { gender: FEMALE_NOUN.test(role) ? "female" : MALE_NOUN.test(role) ? "male" : "", age: /old/i.test(role) ? "old" : /girl|boy|child/i.test(role) ? "young" : "adult", score: { m: 0, f: 0 } });
      return label;
    }
    return "";
  };
  // "Mrs Bakare's eyes filled with tears.": the sentence is about Mrs Bakare.
  const ownerOf = (sen: string) => { const m = new RegExp(`^(${NAME_SEQ})['’]s\\s+(?!(?:mother|mum|mummy|mama|father|dad|daddy|papa|sister|brother|friend|husband|wife|son|daughter|aunt|aunty|uncle|boss)\\b)[a-z]`, "u").exec(sen.trim()); return m ? canonOf(m[1], names) : ""; };
  // Who a bit of narration points at: a name, "she"/"he" (the last woman or man named), or a role.
  const ROLE_RE = new RegExp(`(?:${NAME}['’]s\\s+(?:mother|mum|mummy|father|dad|papa)|\\b(?:[Hh]is|[Hh]er|[Tt]heir|[Mm]y)\\s+(?:mother|mum|mummy|mama|father|dad|papa|daddy)|\\b(?:[Tt]he|[Aa]n?)\\s+(?:[a-z]+\\s+)?(?:${ROLE_NOUNS}))\\b`, "u");
  const pointedAt = (t: string): string => {
    const s = t.trim();
    const named = new RegExp(`(${NAME_SEQ})\\s+(?:had\\s+)?(?:${SPEECH})\\b`, "u").exec(s) ?? new RegExp(`\\b(?:${SPEECH})\\s+(${NAME_SEQ})`, "u").exec(s);
    if (named) { const c = canonOf(named[1], names); if (c) return c; }
    // A role that speaks ("the conductor shouted", "his mother said").
    const roleSaid = new RegExp(`(${ROLE_RE.source})\\s+(?:had\\s+)?(?:${SPEECH})\\b`, "u").exec(s);
    if (roleSaid) { const r = roleSpeaker(roleSaid[1]); if (r) return r; }
    // "she said" right by the quote (", she said."), not one inside a later clause ("the way she did when he said something").
    const pro = new RegExp(`^(?:[,;\\s]*)(?:[A-Z][a-z]+,\\s+)?(she|he)\\s+(?:had\\s+)?(?:${SPEECH})\\b`, "i").exec(s);
    if (pro) return byPronoun(pro[1].toLowerCase() === "she" ? "female" : "male", true);
    const subj = subjectOf(s, names) || ownerOf(s);
    if (subj) return subj;
    const role = ROLE_RE.exec(s);
    if (role && role.index < 3) {
      // "A woman's voice, and then Mrs Yemi Bello was at the door": the named person who then acts.
      for (const m of s.slice(role.index + role[0].length).matchAll(new RegExp(`(${NAME_SEQ})\\s+([a-z][a-z'-]+)`, "gu"))) { if (NOT_VERB.has(m[2])) continue; const c = canonOf(m[1], names); if (c) return c; }
      const r = roleSpeaker(role[0]); if (r) return r;
    }
    const lead = /^(?:[A-Z][a-z]+,\s+)?(she|he)\b/i.exec(s);
    if (lead) return byPronoun(lead[1].toLowerCase() === "she" ? "female" : "male");
    return "";
  };
  // Who the narration is about: every name it mentions, and the subject of its last sentence becomes the focus.
  const noteNames = (t: string) => {
    for (const sen of sentences(t)) {
      let subj = subjectOf(sen, names) || ownerOf(sen);
      if (!subj) { const role = ROLE_RE.exec(sen); if (role && role.index < 3) subj = roleSpeaker(role[0]); }
      if (!subj) { const pro = /^(?:[A-Z][a-z]+,\s+)?(she|he)\b/i.exec(sen); if (pro) subj = byPronoun(pro[1].toLowerCase() === "she" ? "female" : "male"); }
      for (const m of sen.matchAll(new RegExp(NAME_SEQ, "gu"))) { const c = canonOf(m[0], names); if (c && c !== subj) mention(c, false); }
      if (subj) { mention(subj); focus = subj; }
    }
  };
  const addAction = (t: string) => {
    for (const chunk of chunks(t, PANEL_ACTION)) {
      let sc = panel();
      if (sc.lines.length || (sc.action && sc.action.length + chunk.length + 1 > PANEL_ACTION)) sc = fresh();
      sc.action = sc.action ? `${sc.action} ${chunk}` : chunk;
    }
  };
  const addLines = (lines: ProseLine[]) => {
    for (const l of lines) {
      let sc = panel();
      const used = sc.lines.reduce((n, x) => n + x.text.length, 0) + sc.action.length;
      if (sc.lines.length >= PANEL_LINES || (sc.lines.length && used + l.text.length > PANEL_TEXT)) sc = fresh();
      sc.lines.push(l);
    }
  };

  for (const row of rows) {
    let m: RegExpExecArray | null;
    if ((m = /^title\s*:\s*(.+)$/i.exec(row))) { title = m[1].trim(); continue; }
    if ((m = /^logline\s*:\s*(.+)$/i.exec(row))) { logline = m[1].trim(); continue; }
    if ((m = EP.exec(row)) && row.length < 120) { episodes.push({ title: (m[2] ?? "").trim(), hook: "", scenes: [] }); mentions = []; spoke = []; focus = ""; continue; }
    if ((m = HOOK.exec(row))) { ep().hook = m[1].trim(); continue; }
    if ((m = SCENE.exec(row)) && row.length < 160) { newPlace((m[1] ?? m[2] ?? "").trim()); continue; }
    if (isPlaceTime(row)) { newPlace(norm(row)); continue; }
    const segs = segments(row);
    if (!segs.some((s) => s.say)) { prevSaid = false; noteNames(norm(row)); addAction(norm(row)); continue; }
    // A paragraph with speech: find who says it, then lay it out in order (quotes as lines, the rest as narration beats).
    const told = segs.filter((s) => !s.say).map((s) => s.text).join(" ");
    let who = "";
    for (const s of segs.filter((x) => !x.say)) { who = pointedAt(s.text); if (who) break; }
    if (!who) {
      // Nobody named: after narration, the person it was about (if they aren't the one who just spoke); else the other half of the exchange.
      const last = spoke[spoke.length - 1];
      const sc = ep().scenes.length ? panel() : null;
      const afterNarration = !!sc && !sc.lines.length && !!sc.action;
      const other = [...mentions].reverse().find((x) => x.active && x.name !== last && !x.name.startsWith("The "))?.name ?? [...spoke].reverse().find((x) => x !== last);
      if (afterNarration && focus) who = focus;
      else if (other) who = other;
      else if (last) who = lastOf("", last);
      else who = focus;
    }
    noteNames(told);
    const lines: ProseLine[] = [];
    let pendingTag = "";
    segs.forEach((s, i) => {
      if (s.say) {
        for (const piece of chunks(s.text, LINE_MAX)) lines.push({ who, text: piece });
        if (pendingTag) { lines[lines.length - 1].tag = pendingTag; pendingTag = ""; }
      } else if (isTag(s.text) && (lines.length || segs[i + 1]?.say)) {
        // A speech tag: kept with the quote it belongs to (the one before it, else the next).
        const tag = s.text.replace(/^[,\s]+/, "");
        if (lines.length && lines[lines.length - 1].who === who && !lines[lines.length - 1].tag) lines[lines.length - 1].tag = tag;
        else if (segs[i + 1]?.say) pendingTag = tag;
        // A second tag after a tagged quote, with no quote after it ('…said, "Danny," very quietly, and then said nothing else.'):
        // it's narration, not a tag waiting for a quote that never comes (it used to be dropped).
        else for (const piece of chunks(tag.replace(/^[a-z]/, (c) => c.toUpperCase()), LINE_MAX)) lines.push({ who: "", text: piece });
      } else {
        let rest = s.text.replace(/^[,\s]+/, "");
        // "Tolu said. She set the basket down.": the tag goes on the line, the rest is narration.
        const ss = sentences(rest);
        if (lines.length && ss.length > 1 && isTag(ss[0]) && !lines[lines.length - 1].tag) { lines[lines.length - 1].tag = ss[0]; rest = ss.slice(1).join(" "); }
        for (const piece of chunks(rest.replace(/^[a-z]/, (c) => c.toUpperCase()), LINE_MAX)) lines.push({ who: "", text: piece });
      }
    });
    // Never drop a tag that found no quote: it stays as narration.
    if (pendingTag) lines.push({ who: "", text: pendingTag.replace(/^[a-z]/, (c) => c.toUpperCase()) });
    if (who) { spoke.push(who); mention(who); }
    prevSaid = true;
    addLines(lines);
  }
  const characters: ProseCharacter[] = [...new Set([...names.values(), ...info.keys()])]
    .filter((n) => episodes.some((e) => e.scenes.some((s) => s.lines.some((l) => l.who === n))) || names.has(n))
    .map((n) => ({ name: n, gender: info.get(n)?.gender ?? "", age: info.get(n)?.age ?? "", aliases: [...names.entries()].filter(([k, v]) => v === n && k !== n).map(([k]) => k) }));
  return { title, logline, episodes, characters };
}
// Cuts text into pieces of up to `max` characters at sentence ends (or spaces), never inside a word.
export function chunks(text: string, max: number): string[] {
  const t = text.trim();
  if (t.length <= max) return t ? [t] : [];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences(t)) {
    if (s.length > max) {
      if (cur) { out.push(cur); cur = ""; }
      let rest = s;
      while (rest.length > max) { const cut = rest.lastIndexOf(" ", max); const at = cut > max / 2 ? cut : max; out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim(); }
      cur = rest;
      continue;
    }
    if (cur && cur.length + 1 + s.length > max) { out.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out;
}

// Is this pasted text prose (speech in quotes) rather than a script (NAME: line)?
export function looksLikeProse(text: string): boolean {
  const rows = text.split("\n").map((r) => r.trim()).filter(Boolean);
  const quoted = rows.filter((r) => /["“”]/.test(r)).length;
  const scripted = rows.filter((r) => /^[A-Za-zÀ-ÿ'][\wÀ-ÿ'.-]*(?:\s+[\wÀ-ÿ'.-]+){0,2}\s*(?:\([^)]{0,20}\))?\s*:\s*\S/.test(r) && !/["“”]/.test(r.split(":")[0]) && !/^(?:title|logline|hook|cliffhanger|scene|episode|ep)\b/i.test(r)).length;
  return quoted >= 3 && quoted > scripted;
}
// Does text pasted into the idea box look like a finished story (so it should be laid out, not developed from)?
export function looksLikeStory(text: string): boolean {
  const t = text.trim();
  if (t.length > 1500) return true;
  const paras = t.split(/\n+/).filter((r) => r.trim()).length;
  return paras >= 6 && (/^\s*(?:episode|ep\.?|chapter)\s*\d/im.test(t) || (t.match(/["“”]/g) ?? []).length >= 6 || looksLikeProse(t));
}
