// NotesDrama: short drama series, made with as much or as little help from Nana as the creator wants (docs/NOTES_DRAMA.md).
// The pure part, shared by the server (lib/drama-server.ts), the API (app/api/drama) and the pages: the series' shape, the cleaners
// that every saved series goes through, the prompts Nana gets, reading her reply, merging it into the creator's draft by the
// help level they chose, and the picture prompt for a scene. Nothing here touches Firestore, Cloudflare or the AI.

export const DRAMA_LIMITS = { episodes: 12, scenes: 8, lines: 10, characters: 8, title: 80, logline: 240, idea: 1500, text: 400, name: 40 };
export const DRAMA_IMAGES_PER_DAY = 24; // scene pictures a member can draw a day on our Cloudflare account

export const DRAMA_GENRES = ["romance", "family", "comedy", "thriller", "campus", "crime", "faith", "fantasy", "historical", "workplace"] as const;
export type DramaGenre = (typeof DRAMA_GENRES)[number];
// The language the story is written in. Translations and voices come later (ElevenLabs), into these same languages.
export const DRAMA_LANGUAGES = { en: "English", pcm: "Nigerian Pidgin", yo: "Yorùbá", ig: "Igbo", ha: "Hausa", sw: "Kiswahili", fr: "French" } as const;
export type DramaLanguage = keyof typeof DRAMA_LANGUAGES;

// How much Nana does. The creator can change it at any point and ask again.
//   full:    Nana writes everything from the idea: characters, episodes, scenes and lines.
//   outline: Nana writes the characters and each episode's title and hook; the creator writes the scenes.
//   fill:    Nana keeps everything the creator wrote and only fills what is empty.
//   polish:  Nana keeps the story and tightens the lines and the hooks.
//   none:    no Nana; the creator writes it all.
export const DRAMA_ASSIST = ["full", "outline", "fill", "polish", "none"] as const;
export type DramaAssist = (typeof DRAMA_ASSIST)[number];
export const ASSIST_LABEL: Record<DramaAssist, string> = {
  full: "Nana writes it all", outline: "Nana outlines, I write scenes", fill: "Nana fills the gaps", polish: "Nana polishes my lines", none: "I'll write it myself",
};

export type DramaLine = { who: string; text: string };
export type DramaScene = { setting: string; action: string; lines: DramaLine[]; image?: string; imagePrompt?: string };
// video: a finished episode the creator uploaded (a Cloudflare Stream id, set by the server only). An episode with a video plays the
// video; its scenes are optional (a synopsis or captions for the feed).
export type DramaEpisode = { title: string; hook: string; scenes: DramaScene[]; video?: string };
export type DramaCharacter = { name: string; role: string; look: string };
export type DramaStatus = "draft" | "published";
export type DramaStory = { title: string; logline: string; genre: DramaGenre; language: DramaLanguage; characters: DramaCharacter[]; episodes: DramaEpisode[] };
export type DramaSeries = DramaStory & {
  id: string; ownerUid: string; ownerName: string; idea: string; assist: DramaAssist; status: DramaStatus; source: DramaSource;
  cover?: string; createdAt: string; updatedAt: string; publishedAt?: string; views?: number;
  prices?: { episodeKobo: number; partKobo?: number }; // paid unlocks (lib/drama-unlock.ts)
  // Nana helped develop it (NANA_STORY_RULE), and when the creator agreed to the rule. Set by the server only.
  nanaAssisted?: boolean; nanaRuleAcceptedAt?: string;
};
// The NotesDrama story rule (owner, 2 Dec 2026): a story co-developed with Nana stays on NotesApp. The creator agrees before Nana's first
// draft for a series; the Terms (section 5h) carry the full wording.
export const NANA_STORY_RULE =
  "Stories developed with Nana are for NotesDrama only. You may not publish the story, its concept, plot, characters, script or a video made from it outside NotesApp: not on YouTube Shorts, TikTok, Instagram, Facebook or other short-drama apps. Stories you wrote entirely yourself stay yours to use anywhere.";
// How the series came in: an idea Nana develops, a finished story the creator pasted, or finished video episodes. Nana can help with all three.
export const DRAMA_SOURCES = ["idea", "story", "video"] as const;
export type DramaSource = (typeof DRAMA_SOURCES)[number];
export const isSource = (v: unknown): v is DramaSource => typeof v === "string" && (DRAMA_SOURCES as readonly string[]).includes(v);
export const DRAMA_VIDEO_MAX_SECONDS = 600; // one episode, up to 10 minutes
export const DRAMA_SCRIPT_MAX = 60_000; // characters of a pasted story
export const isStreamId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
// What the public feed shows of a series.
export type DramaCard = Pick<DramaSeries, "id" | "title" | "logline" | "genre" | "language" | "ownerName" | "cover" | "publishedAt" | "views"> & { episodes: number; status?: DramaStatus };

/** A series on a member's My list (lib/drama-server.ts myList): the card, when it was added, and how far they got. */
export type DramaListCard = DramaCard & { addedAt: string; seen: number; done: number; last: number | null };
export const isGenre = (v: unknown): v is DramaGenre => typeof v === "string" && (DRAMA_GENRES as readonly string[]).includes(v);
export const isLanguage = (v: unknown): v is DramaLanguage => typeof v === "string" && Object.prototype.hasOwnProperty.call(DRAMA_LANGUAGES, v);
export const isAssist = (v: unknown): v is DramaAssist => typeof v === "string" && (DRAMA_ASSIST as readonly string[]).includes(v);

// One line of plain text: no control characters, spaces squeezed, cut to `max`.
export function clean(v: unknown, max: number = DRAMA_LIMITS.text): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
// Pictures are only ever our own R2 addresses (set by the server), never whatever a page sends.
const httpsUrl = (v: unknown): string | undefined => (typeof v === "string" && /^https:\/\/[^\s"'<>]+$/.test(v) && v.length < 500 ? v : undefined);

export function cleanStory(raw: unknown, fallback: Partial<DramaStory> = {}): DramaStory {
  const r = obj(raw);
  const L = DRAMA_LIMITS;
  return {
    title: clean(r.title, L.title) || fallback.title || "Untitled drama",
    logline: clean(r.logline, L.logline) || fallback.logline || "",
    genre: isGenre(r.genre) ? r.genre : fallback.genre ?? "family",
    language: isLanguage(r.language) ? r.language : fallback.language ?? "en",
    characters: arr(r.characters).slice(0, L.characters).map((c) => {
      const o = obj(c);
      return { name: clean(o.name, L.name), role: clean(o.role, 120), look: clean(o.look, 240) };
    }).filter((c) => c.name),
    episodes: arr(r.episodes).slice(0, L.episodes).map((e) => {
      const o = obj(e);
      return {
        title: clean(o.title, L.title), hook: clean(o.hook, 240), ...(isStreamId(o.video) ? { video: o.video } : {}),
        scenes: arr(o.scenes).slice(0, L.scenes).map((s) => {
          const so = obj(s);
          const image = httpsUrl(so.image);
          const imagePrompt = clean(so.imagePrompt, 400);
          return {
            setting: clean(so.setting, 160), action: clean(so.action, L.text),
            lines: arr(so.lines).slice(0, L.lines).map((l) => ({ who: clean(obj(l).who, L.name), text: clean(obj(l).text, 280) })).filter((l) => l.text),
            ...(image ? { image } : {}), ...(imagePrompt ? { imagePrompt } : {}),
          };
        }),
      };
    }),
  };
}

// ── Nana ──
export const DRAMA_SYSTEM = [
  "You are Nana, the story developer in NotesDrama, a #NotesApp studio for short vertical drama series watched on phones.",
  "Each episode is 1 to 2 minutes: a few short scenes, quick lines, and a cliffhanger at the end that makes people swipe to the next one.",
  "Write African stories with real places, names and everyday detail; no stereotypes. Keep it suitable for teenagers: no explicit sex, no graphic violence, no hate.",
  "Reply with JSON only, no other words, in this shape:",
  '{"title":"","logline":"","genre":"","characters":[{"name":"","role":"","look":""}],"episodes":[{"title":"","hook":"","scenes":[{"setting":"","action":"","lines":[{"who":"","text":""}]}]}]}',
  "`look` describes a character's appearance for an illustrator (age, build, hair, clothes), the same in every scene.",
  "`setting` is where and when, `action` what we see, `lines` what is said; `who` is a character's name, or \"Narrator\".",
].join("\n");

const LEVEL_ASK: Record<Exclude<DramaAssist, "none">, string> = {
  full: "Develop the full series from the idea: characters, then every episode with its scenes and lines.",
  outline: "Write the characters and, for every episode, only the title and the hook (the cliffhanger). Leave `scenes` as empty lists.",
  fill: "Keep everything already written exactly as it is. Only fill what is empty: missing characters' details, episode titles and hooks, scenes without lines, episodes without scenes.",
  polish: "Keep the characters, the episodes and the scenes as they are. Rewrite only the lines and the hooks to be sharper, shorter and more gripping.",
};

export function dramaPrompt(level: Exclude<DramaAssist, "none">, idea: string, story: DramaStory, episodes: number): string {
  const lang = DRAMA_LANGUAGES[story.language];
  return [
    `Write in ${lang}${story.language === "en" ? "" : " (the lines and the hooks; titles may stay in English if that reads better)"}.`,
    `Genre: ${story.genre}. Episodes: ${episodes}. Up to ${DRAMA_LIMITS.scenes} scenes an episode, up to ${DRAMA_LIMITS.lines} lines a scene.`,
    LEVEL_ASK[level],
    "",
    `The creator's idea: ${idea || "(none given; work from the draft)"}`,
    "",
    "The draft so far (JSON):",
    JSON.stringify(stripImages(story)),
  ].join("\n");
}
const stripImages = (s: DramaStory): DramaStory => ({ ...s, episodes: s.episodes.map((e) => ({ ...e, scenes: e.scenes.map(({ image: _i, imagePrompt: _p, ...rest }) => rest) })) });

// Nana's reply → a story, or null if it can't be read. Tolerates a ```json fence or words around the object.
export function readDramaReply(text: string, fallback: DramaStory): DramaStory | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const story = cleanStory(JSON.parse(text.slice(start, end + 1)), { ...fallback, title: fallback.title });
    return story.characters.length || story.episodes.length ? { ...story, language: fallback.language } : null;
  } catch { return null; }
}

// Puts Nana's story into the creator's draft by the level they asked for. The creator's pictures stay with their scenes.
export function mergeStory(level: Exclude<DramaAssist, "none">, mine: DramaStory, nana: DramaStory): DramaStory {
  const keepPictures = (eps: DramaEpisode[]): DramaEpisode[] => eps.map((e, i) => ({
    ...e, scenes: e.scenes.map((s, j) => {
      const old = mine.episodes[i]?.scenes[j];
      return old?.image ? { ...s, image: old.image, ...(old.imagePrompt ? { imagePrompt: old.imagePrompt } : {}) } : s;
    }),
  }));
  if (level === "full") return { ...nana, language: mine.language, episodes: keepPictures(nana.episodes) };
  if (level === "outline") {
    return {
      ...mine, title: mine.title === "Untitled drama" ? nana.title : mine.title, logline: mine.logline || nana.logline,
      characters: nana.characters.length ? nana.characters : mine.characters,
      episodes: nana.episodes.map((e, i) => ({ title: e.title, hook: e.hook, scenes: mine.episodes[i]?.scenes ?? [] })),
    };
  }
  if (level === "polish") {
    return {
      ...mine,
      episodes: mine.episodes.map((e, i) => {
        const n = nana.episodes[i];
        return {
          ...e, hook: n?.hook || e.hook,
          scenes: e.scenes.map((s, j) => {
            const ns = n?.scenes[j];
            return ns && ns.lines.length ? { ...s, lines: ns.lines } : s;
          }),
        };
      }),
    };
  }
  // fill: whatever the creator wrote wins; Nana's only goes where theirs is empty.
  const count = Math.max(mine.episodes.length, nana.episodes.length);
  const names = new Set(mine.characters.map((c) => c.name.toLowerCase()));
  return {
    ...mine,
    title: mine.title === "Untitled drama" ? nana.title : mine.title,
    logline: mine.logline || nana.logline,
    characters: [
      ...mine.characters.map((c) => {
        const n = nana.characters.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
        return { name: c.name, role: c.role || n?.role || "", look: c.look || n?.look || "" };
      }),
      ...nana.characters.filter((c) => !names.has(c.name.toLowerCase())),
    ].slice(0, DRAMA_LIMITS.characters),
    episodes: Array.from({ length: Math.min(count, DRAMA_LIMITS.episodes) }, (_, i) => {
      const e = mine.episodes[i], n = nana.episodes[i];
      if (!e) return n!;
      if (!n) return e;
      const scenes = e.scenes.length
        ? e.scenes.map((s, j) => {
          const ns = n.scenes[j];
          return { ...s, setting: s.setting || ns?.setting || "", action: s.action || ns?.action || "", lines: s.lines.length ? s.lines : ns?.lines ?? [] };
        })
        : n.scenes;
      return { title: e.title || n.title, hook: e.hook || n.hook, scenes };
    }),
  };
}

// The picture prompt for a scene: the look of everyone who speaks or is named in it, kept the same across scenes, in one style.
export const DRAMA_STYLE = "cinematic still from a modern African TV drama, vertical 9:16 frame, natural light, rich colour, photographic, no text, no captions, no watermark";
export function scenePrompt(story: DramaStory, scene: DramaScene): string {
  const said = new Set(scene.lines.map((l) => l.who.toLowerCase()));
  const text = `${scene.setting} ${scene.action}`.toLowerCase();
  const cast = story.characters.filter((c) => said.has(c.name.toLowerCase()) || text.includes(c.name.toLowerCase())).slice(0, 3);
  const people = cast.map((c) => `${c.name}: ${c.look || c.role}`).join("; ");
  return clean([scene.setting, scene.action, people && `People: ${people}`, DRAMA_STYLE].filter(Boolean).join(". "), 1200);
}

// A small series for development and screenshots when no AI key is set (never on the live site; lib/drama-server.ts).
export function standInStory(idea: string, base: DramaStory, episodes: number): DramaStory {
  const lead = "Adaeze", rival = "Tunde";
  return {
    ...base,
    title: base.title === "Untitled drama" ? clean(idea, 40) || "The Last Bus to Yaba" : base.title,
    logline: base.logline || clean(idea, 200) || "A night-shift nurse finds a stranger's diary that predicts tomorrow.",
    characters: [
      { name: lead, role: "the lead, 26, night-shift nurse", look: "young Nigerian woman, short natural hair, blue scrubs, small gold earrings" },
      { name: rival, role: "her neighbour, who knows more than he says", look: "Nigerian man, early 30s, beard, white kaftan, wristwatch" },
    ],
    episodes: Array.from({ length: Math.max(1, Math.min(episodes, 3)) }, (_, i) => ({
      title: `Episode ${i + 1}`,
      hook: i === 0 ? "The diary already knows her name." : "Someone else has read it too.",
      scenes: [
        { setting: "Lagos, a bus stop at night", action: `${lead} waits under a flickering light, holding a worn diary.`, lines: [{ who: lead, text: "Who leaves a diary on a bus?" }] },
        { setting: "Her flat, minutes later", action: `${rival} knocks before she has taken off her shoes.`, lines: [{ who: rival, text: "You found it. Don't open page twelve." }, { who: lead, text: "How do you know about page twelve?" }] },
      ],
    })),
  };
}

export const emptyStory = (genre: DramaGenre = "family", language: DramaLanguage = "en"): DramaStory => ({ title: "Untitled drama", logline: "", genre, language, characters: [], episodes: [] });
export const toCard = (s: DramaSeries): DramaCard => ({
  id: s.id, title: s.title, logline: s.logline, genre: s.genre, language: s.language, ownerName: s.ownerName,
  cover: s.cover, publishedAt: s.publishedAt, views: s.views ?? 0, episodes: s.episodes.length,
});
// What a series needs before it can be published: a title, and at least one episode with a scene that has a line.
export function publishProblem(s: DramaStory): string | null {
  if (!s.title || s.title === "Untitled drama") return "Give the series a title first.";
  if (!s.episodes.some((e) => e.video || e.scenes.some((sc) => sc.lines.length || sc.action))) return "Add at least one scene or one video episode before publishing.";
  return null;
}

// ── A finished story, pasted in ──
// Lays out a story the creator already wrote, word for word, without Nana (free, instant). What it understands:
//   "Episode 2: The Diary" (or "Ep 2", "EPISODE TWO", "# Episode 2") starts an episode, with its title after the colon or dash;
//   "Scene 3: Her flat, night", "INT. KITCHEN – NIGHT", "EXT. …" start a scene, with the setting;
//   "ADA: Who dey there?" or "Ada: …" is a line (a name of up to 3 words before a colon); "(V.O.)", "(O.S.)" are dropped from the name;
//   "Hook:" or "Cliffhanger:" is the episode's hook; anything else is what we see (the scene's action).
// The speakers become the characters. Nana can fill the gaps or polish it afterwards, if the creator asks.
const EP = /^(?:#+\s*)?(?:episode|ep\.?)\s*([0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(?:[:\-–—.]\s*(.*))?$/i;
const SCENE = /^(?:#+\s*)?(?:scene\s*[0-9]*\s*[:\-–—.]?\s*(.*)|((?:int|ext|int\/ext)\.?\s+.*))$/i;
const LINE = /^([A-Za-zÀ-ÿ'][\wÀ-ÿ'.-]*(?:\s+[\wÀ-ÿ'.-]+){0,2})\s*(?:\((?:v\.?o\.?|o\.?s\.?|cont'?d|[^)]{0,20})\))?\s*:\s*(.+)$/;
const HOOK = /^(?:hook|cliffhanger)\s*:\s*(.+)$/i;
const NOT_NAMES = new Set(["note", "notes", "setting", "time", "location", "title", "logline", "genre", "synopsis", "summary", "act", "part"]);
const titleCase = (n: string) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s|-)\p{L}/gu, (m) => m.toUpperCase()) : n);

export function parseScript(text: string, base: DramaStory): DramaStory {
  const rows = text.slice(0, DRAMA_SCRIPT_MAX).replace(/\r/g, "").split("\n").map((r) => r.trim()).filter(Boolean);
  const episodes: DramaEpisode[] = [];
  const cast = new Map<string, string>();
  let title = "", logline = "";
  const ep = () => { if (!episodes.length) episodes.push({ title: "", hook: "", scenes: [] }); return episodes[episodes.length - 1]; };
  const scene = () => { const e = ep(); if (!e.scenes.length) e.scenes.push({ setting: "", action: "", lines: [] }); return e.scenes[e.scenes.length - 1]; };
  for (const row of rows) {
    let m: RegExpExecArray | null;
    if ((m = /^title\s*:\s*(.+)$/i.exec(row))) { title = m[1]; continue; }
    if ((m = /^logline\s*:\s*(.+)$/i.exec(row))) { logline = m[1]; continue; }
    if ((m = EP.exec(row)) && row.length < 120) { episodes.push({ title: clean(m[2] ?? "", DRAMA_LIMITS.title), hook: "", scenes: [] }); continue; }
    if ((m = HOOK.exec(row))) { ep().hook = clean(m[1], 240); continue; }
    if ((m = SCENE.exec(row)) && row.length < 160) { ep().scenes.push({ setting: clean(m[1] ?? m[2] ?? "", 160), action: "", lines: [] }); continue; }
    if ((m = LINE.exec(row)) && !NOT_NAMES.has(m[1].toLowerCase())) {
      const who = clean(titleCase(m[1].replace(/\s+/g, " ")), DRAMA_LIMITS.name);
      if (who.toLowerCase() !== "narrator") cast.set(who.toLowerCase(), cast.get(who.toLowerCase()) ?? who);
      const sc = scene();
      if (sc.lines.length >= DRAMA_LIMITS.lines) ep().scenes.push({ setting: sc.setting, action: "", lines: [] });
      scene().lines.push({ who, text: clean(m[2], 280) });
      continue;
    }
    const sc = scene();
    if (sc.lines.length) ep().scenes.push({ setting: sc.setting, action: clean(row, DRAMA_LIMITS.text), lines: [] }); // action after lines: a new beat
    else sc.action = clean(sc.action ? `${sc.action} ${row}` : row, DRAMA_LIMITS.text);
  }
  const story = cleanStory({ ...base, title: title || base.title, logline: logline || base.logline, episodes,
    characters: [...base.characters, ...Array.from(cast.values()).filter((n) => !base.characters.some((c) => c.name.toLowerCase() === n.toLowerCase())).map((name) => ({ name, role: "", look: "" }))] }, base);
  return story;
}
