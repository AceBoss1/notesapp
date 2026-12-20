// NotesDrama: short drama series, made with as much or as little help from Nana as the creator wants (docs/NOTES_DRAMA.md).
// The pure part, shared by the server (lib/drama-server.ts), the API (app/api/drama) and the pages: the series' shape, the cleaners
// that every saved series goes through, the prompts Nana gets, reading her reply, merging it into the creator's draft by the
// help level they chose, and the picture prompt for a scene. Nothing here touches Firestore, Cloudflare or the AI.

// scenes: panels (one swipe each) an episode can hold. A finished story laid out word for word needs many (Episode 1 of a 26,000-character
// story is about 70); Nana still writes short episodes of up to NANA_SCENES. lines: a panel's lines; text: a panel's action; line: one line.
import { looksLikeProse, parseProse } from "./drama-prose";
import { seriesListenSeconds } from "./drama-voice";

export const DRAMA_LIMITS = { episodes: 12, scenes: 160, lines: 12, characters: 24, title: 80, logline: 240, idea: 1500, text: 900, line: 700, tag: 160, name: 40 };
export const NANA_SCENES = 8, NANA_LINES = 10; // what Nana is asked to write per episode and per scene
export const DRAMA_DOC_MAX = 900_000; // a series is one Firestore document (1 MiB at most); the server refuses a save bigger than this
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

// who: a character's name, or "Narrator" for the story's own words between the speech. tag: how it was said, from the writer's prose
// ("his mother said", "she whispered"); not shown, used by the voices and to check who's speaking.
export type DramaLine = { who: string; text: string; tag?: string };
// image: a picture Nana drew or the creator uploaded (imageMine), always our own R2 address, set by the server. video: a short clip the
// creator uploaded for the scene (a Cloudflare Stream id, set by the server). sound: a sound picked by hand (lib/drama-voice.ts SOUNDS).
// The sounds a creator can pick for a scene by hand (the player makes them: components/drama/dramaAudio.ts).
export const SCENE_SOUNDS = [
  "street", "crowd", "water", "rain", "night", "room", "bus", "market", "traffic", "party", "church", "mosque", "hospital", "office", "hall",
  "airport", "restaurant", "village", "storm", "generators", "boat", "kitchen", "none",
] as const; // must match lib/drama-voice.ts SOUNDS (a test checks)
// sayings: how to say words in this scene only (Adams, 15 Dec 2026: "Every scene should have how words are pronounced"), on top of the
// series' list; read aloud only, the words on screen stay as written.
export type DramaScene = { setting: string; action: string; lines: DramaLine[]; image?: string; imagePrompt?: string; imageMine?: boolean; video?: string; sound?: string; sayings?: DramaSaying[] };
export const DRAMA_SAYINGS_MAX = 60; // a series' own list
export const DRAMA_SCENE_SAYINGS_MAX = 20; // one scene's list
// video: a finished episode the creator uploaded (a Cloudflare Stream id, set by the server only). An episode with a video plays the
// video; its scenes are optional (a synopsis or captions for the feed).
// cover: the episode's own picture (Adams, 15 Dec 2026: "Episodes do not have anywhere to generate or upload image for episode cover"),
// drawn by Nana (coverPrompt) or uploaded by the writer (coverMine); always our own R2 address, set by the server like a scene picture.
// It shows on the episode's tile in the episode list, behind its scenes that have no picture of their own, and when the episode is shared.
export type DramaEpisode = { title: string; hook: string; scenes: DramaScene[]; video?: string; cover?: string; coverMine?: boolean; coverPrompt?: string };
// voice and age pick the voice that reads their lines (male or female; child, young, adult or old).
export const DRAMA_VOICES = ["male", "female"] as const;
export type DramaVoice = (typeof DRAMA_VOICES)[number];
export const DRAMA_AGES = ["child", "young", "adult", "old"] as const;
export type DramaAge = (typeof DRAMA_AGES)[number];
export type DramaCharacter = { name: string; role: string; look: string; voice?: DramaVoice; age?: DramaAge };
// How to say a word the voice gets wrong: "Nneka" → "N-neh-kah". The creator's own list, on top of ours (lib/drama-voice.ts).
export type DramaSaying = { word: string; say: string };
export type DramaStatus = "draft" | "published";
// Background music under Listen mode (owner, 14 Dec 2026: "2 African soundtracks on notesapp without voicing... choose which part that
// plays on a loop with low volume"; "Any future artist or producer can also list their own sound track"): a NotesApp Sounds song offered
// for NotesDrama (Song.drama: our house instrumentals, or an artist's song they opted in), the part from `from` to `to` seconds, looped
// softly under the voices. title, artist, by (the artist's @username), src and length are filled by the server from the song when the
// series is saved (resolveMusic in lib/drama-server.ts), never taken from the page. null: the creator chose none.
export type DramaMusic = { song: string; from: number; to: number; title?: string; artist?: string; by?: string; src?: string; length?: number };
export const DRAMA_MUSIC_MIN_LOOP = 5; // seconds: a shorter loop sounds like a stuck record
// tags: the creator's own words for the series ("revenge", "Lagos", "slow burn"), shown on the player's Synopsis tab and used by search and
// "More like this" (Adams, 17 Dec 2026: sample looks for NotesDrama).
export type DramaStory = { title: string; logline: string; genre: DramaGenre; language: DramaLanguage; characters: DramaCharacter[]; episodes: DramaEpisode[]; sayings?: DramaSaying[]; music?: DramaMusic | null; tags?: string[] };
export const DRAMA_TAGS_MAX = 6, DRAMA_TAG_LEN = 24;
export type DramaSeries = DramaStory & {
  id: string; ownerUid: string; ownerName: string; idea: string; assist: DramaAssist; status: DramaStatus; source: DramaSource;
  cover?: string; coverMine?: boolean; createdAt: string; updatedAt: string; publishedAt?: string; views?: number;
  prices?: { episodeKobo: number; partKobo?: number }; // paid unlocks (lib/drama-unlock.ts)
  // Nana helped develop it (NANA_STORY_RULE), and when the creator agreed to the rule. Set by the server only.
  nanaAssisted?: boolean; nanaRuleAcceptedAt?: string;
  // Seasons (owner, 14 Dec 2026: "make them in seasons"): a later season is its own series pointing at Season 1's id, so a long drama
  // stays one show for viewers while each season keeps the one-document size. Season 1 itself has neither field.
  seasonOf?: string; season?: number;
};
// One season of a show, as the player's season picker lists it.
export type DramaSeason = { id: string; season: number; title: string; episodes: number; status: DramaStatus; listenSec?: number };
export const DRAMA_SEASONS_MAX = 20;
export const isSeasonNo = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 2 && (v as number) <= DRAMA_SEASONS_MAX;
// The NotesDrama story rule (owner, 2 Dec 2026): a story co-developed with Nana stays on NotesApp. The creator agrees before Nana's first
// draft for a series; the Terms (section 5h) carry the full wording.
export const NANA_STORY_RULE =
  "Stories developed with Nana are for NotesDrama only. You may not publish the story, its concept, plot, characters, script or a video made from it outside NotesApp: not on YouTube Shorts, TikTok, Instagram, Facebook or other short-drama apps. Stories you wrote entirely yourself stay yours to use anywhere.";
// How the series came in: an idea Nana develops, a finished story the creator pasted, or finished video episodes. Nana can help with all three.
export const DRAMA_SOURCES = ["idea", "story", "video"] as const;
export type DramaSource = (typeof DRAMA_SOURCES)[number];
export const isSource = (v: unknown): v is DramaSource => typeof v === "string" && (DRAMA_SOURCES as readonly string[]).includes(v);
export const DRAMA_VIDEO_MAX_SECONDS = 600; // one episode, up to 10 minutes
export const DRAMA_SCRIPT_MAX = 300_000; // characters of a pasted story (about ten episodes the length of a 26,000-character one)
export const isStreamId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
// What the public feed shows of a series.
export type DramaCard = Pick<DramaSeries, "id" | "title" | "logline" | "genre" | "language" | "ownerName" | "cover" | "publishedAt" | "views" | "seasonOf" | "season" | "tags"> & {
  episodes: number; status?: DramaStatus; listenSec?: number; // listenSec: every episode read aloud (lib/drama-voice.ts listenTime)
  withNana?: boolean; // Nana helped develop it (nanaAssisted): the home page's Made with Nana tab
  // On the home feed, a drama's published seasons in order, Season 1 first (Adams, 14 Dec 2026: the other seasons' covers should show too).
  seasons?: DramaSeasonCover[];
};
export type DramaSeasonCover = { id: string; season: number; cover?: string; episodes: number; listenSec?: number };

/** A creator's card on a drama (lib/drama-server.ts dramaAuthor): what their public profile shows, and their published dramas. */
export type DramaAuthor = { uid: string; name: string; username: string | null; avatar: string | null; bio: string; series: DramaCard[] };
/** A series on a member's My list (lib/drama-server.ts myList): the card, when it was added, and how far they got. */
export type DramaListCard = DramaCard & { addedAt: string; seen: number; done: number; last: number | null };
/** A series in a member's watch history (lib/drama-server.ts myHistory): the card, when they last watched, and how far they got. */
export type DramaHistoryCard = DramaCard & { watchedAt: string; seen: number; done: number; last: number | null };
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
// A list of how to say words: word and how it sounds, both filled in, cut to `max` entries.
export const cleanSayings = (v: unknown, max: number): DramaSaying[] =>
  arr(v).slice(0, max).map((x) => ({ word: clean(obj(x).word, 40), say: clean(obj(x).say, 80) })).filter((x) => x.word && x.say);
// The creator's tags: one line each, no "#", no repeats (any case), at most DRAMA_TAGS_MAX.
export function cleanTags(v: unknown): string[] {
  const out: string[] = [];
  for (const x of arr(v)) {
    const t = clean(x, DRAMA_TAG_LEN + 4).replace(/^#+/, "").trim().slice(0, DRAMA_TAG_LEN).trim();
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= DRAMA_TAGS_MAX) break;
  }
  return out;
}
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
      const voice = (DRAMA_VOICES as readonly unknown[]).includes(o.voice) ? (o.voice as DramaVoice) : undefined;
      const age = (DRAMA_AGES as readonly unknown[]).includes(o.age) ? (o.age as DramaAge) : undefined;
      return { name: clean(o.name, L.name), role: clean(o.role, 120), look: clean(o.look, 240), ...(voice ? { voice } : {}), ...(age ? { age } : {}) };
    }).filter((c) => c.name),
    ...(Array.isArray(r.sayings) ? { sayings: cleanSayings(r.sayings, DRAMA_SAYINGS_MAX) } : fallback.sayings ? { sayings: fallback.sayings } : {}),
    ...(() => { const t = cleanTags(Array.isArray(r.tags) ? r.tags : fallback.tags); return t.length ? { tags: t } : {}; })(),
    ...(() => { const m = "music" in r ? cleanMusic(r.music) : fallback.music ? cleanMusic(fallback.music) : null; return m ? { music: m } : {}; })(),
    episodes: arr(r.episodes).slice(0, L.episodes).map((e) => {
      const o = obj(e);
      const cover = httpsUrl(o.cover);
      const coverPrompt = clean(o.coverPrompt, 400);
      return {
        title: clean(o.title, L.title), hook: clean(o.hook, 240), ...(isStreamId(o.video) ? { video: o.video } : {}),
        ...(cover ? { cover } : {}), ...(cover && o.coverMine === true ? { coverMine: true } : {}), ...(cover && coverPrompt ? { coverPrompt } : {}),
        scenes: arr(o.scenes).slice(0, L.scenes).map((s) => {
          const so = obj(s);
          const image = httpsUrl(so.image);
          const imagePrompt = clean(so.imagePrompt, 400);
          const sound = (SCENE_SOUNDS as readonly string[]).includes(String(so.sound)) ? String(so.sound) : "";
          const sayings = cleanSayings(so.sayings, DRAMA_SCENE_SAYINGS_MAX);
          return {
            setting: clean(so.setting, 160), action: clean(so.action, L.text),
            lines: arr(so.lines).slice(0, L.lines).map((l) => {
              const tag = clean(obj(l).tag, L.tag);
              return { who: clean(obj(l).who, L.name), text: clean(obj(l).text, L.line), ...(tag ? { tag } : {}) };
            }).filter((l) => l.text),
            ...(image ? { image } : {}), ...(image && so.imageMine === true ? { imageMine: true } : {}), ...(imagePrompt ? { imagePrompt } : {}),
            ...(isStreamId(so.video) ? { video: so.video } : {}), ...(sound ? { sound } : {}), ...(sayings.length ? { sayings } : {}),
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
    `Genre: ${story.genre}. Episodes: ${episodes}. Up to ${NANA_SCENES} scenes an episode, up to ${NANA_LINES} lines a scene.`,
    LEVEL_ASK[level],
    "",
    `The creator's idea: ${idea || "(none given; work from the draft)"}`,
    "",
    "The draft so far (JSON):",
    JSON.stringify(stripImages(story)),
  ].join("\n");
}
const stripImages = (s: DramaStory): DramaStory => ({ ...s, episodes: s.episodes.map(({ cover: _c, coverMine: _cm, coverPrompt: _cp, ...e }) => ({ ...e, scenes: e.scenes.map(({ image: _i, imagePrompt: _p, imageMine: _m, video: _v, sound: _s, ...rest }) => rest) })) });

// Nana's reply → a story, or null if it can't be read. Tolerates a ```json fence or words around the object.
export function readDramaReply(text: string, fallback: DramaStory): DramaStory | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const story = cleanStory(JSON.parse(text.slice(start, end + 1)), { ...fallback, title: fallback.title });
    return story.characters.length || story.episodes.length ? { ...story, language: fallback.language } : null;
  } catch { return null; }
}

// A character keeps the voice and age the creator set, whatever Nana says.
const withVoice = (c: DramaCharacter, mine: DramaCharacter[]): DramaCharacter => {
  const m = mine.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
  const voice = m?.voice ?? c.voice, age = m?.age ?? c.age;
  const { voice: _v, age: _a, ...rest } = c;
  return { ...rest, ...(voice ? { voice } : {}), ...(age ? { age } : {}) };
};
// An episode's cover fields, to carry over when its scenes are rewritten or the season is seeded again.
export const episodeCoverOf = (e: DramaEpisode | undefined): Pick<DramaEpisode, "cover" | "coverMine" | "coverPrompt"> =>
  e?.cover ? { cover: e.cover, ...(e.coverMine ? { coverMine: true } : {}), ...(e.coverPrompt ? { coverPrompt: e.coverPrompt } : {}) } : {};
// Puts Nana's story into the creator's draft by the level they asked for. The creator's pictures stay with their scenes.
export function mergeStory(level: Exclude<DramaAssist, "none">, mine: DramaStory, nana: DramaStory): DramaStory {
  const keepPictures = (eps: DramaEpisode[]): DramaEpisode[] => eps.map((e, i) => ({
    ...e, ...episodeCoverOf(mine.episodes[i]), scenes: e.scenes.map((s, j) => {
      const old = mine.episodes[i]?.scenes[j];
      if (!old) return s;
      return { ...s, ...(old.image ? { image: old.image } : {}), ...(old.imageMine ? { imageMine: true } : {}), ...(old.imagePrompt ? { imagePrompt: old.imagePrompt } : {}), ...(old.video ? { video: old.video } : {}), ...(old.sound ? { sound: old.sound } : {}), ...(old.sayings ? { sayings: old.sayings } : {}) };
    }),
  }));
  if (level === "full") return { ...nana, language: mine.language, episodes: keepPictures(nana.episodes) };
  if (level === "outline") {
    return {
      ...mine, title: mine.title === "Untitled drama" ? nana.title : mine.title, logline: mine.logline || nana.logline,
      characters: nana.characters.length ? nana.characters.map((c) => withVoice(c, mine.characters)) : mine.characters,
      // Episodes Nana left out stay as the creator had them; each keeps its scenes and video.
      episodes: [
        ...nana.episodes.map((e, i) => ({ ...mine.episodes[i], title: e.title, hook: e.hook, scenes: mine.episodes[i]?.scenes ?? [] })),
        ...mine.episodes.slice(nana.episodes.length),
      ].slice(0, DRAMA_LIMITS.episodes),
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
            // Nana only sees the first NANA_LINES lines of a scene: her lines replace the creator's only when she returned as many as
            // there were, so a long scene never loses lines (owner, 14 Dec 2026: an episode "trashed the rest").
            return ns && ns.lines.length && ns.lines.length === s.lines.length && s.lines.length <= NANA_LINES
              ? { ...s, lines: ns.lines.map((l, k) => ({ ...l, ...(s.lines[k].tag && !l.tag ? { tag: s.lines[k].tag } : {}) })) } : s;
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
        return { ...withVoice(n ?? c, [c]), name: c.name, role: c.role || n?.role || "", look: c.look || n?.look || "" };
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
      return { ...e, title: e.title || n.title, hook: e.hook || n.hook, scenes };
    }),
  };
}

// The picture prompt for a scene: the look of everyone who speaks or is named in it, kept the same across scenes, in one style.
export const DRAMA_STYLE = "cinematic still from a modern African TV drama, vertical 9:16 frame, natural light, rich colour, photographic, no text, no captions, no watermark";
export function scenePrompt(story: DramaStory, scene: DramaScene): string {
  const said = new Set(scene.lines.map((l) => l.who.toLowerCase()));
  // A panel that carries on the scene before it has no setting of its own: use the last one given.
  if (!scene.setting) {
    for (const e of story.episodes) {
      const at = e.scenes.indexOf(scene);
      if (at >= 0) { const prev = e.scenes.slice(0, at).reverse().find((x) => x.setting); if (prev) scene = { ...scene, setting: prev.setting }; break; }
    }
  }
  const text = `${scene.setting} ${scene.action} ${scene.lines.map((l) => l.text).join(" ")}`.toLowerCase();
  const cast = story.characters.filter((c) => said.has(c.name.toLowerCase()) || text.includes(c.name.toLowerCase())).slice(0, 3);
  const people = cast.map((c) => `${c.name}: ${c.look || c.role}`).join("; ");
  const what = scene.action || scene.lines.filter((l) => l.who === "Narrator").map((l) => l.text).join(" ");
  return clean([scene.setting, clean(what, 450), people && `People: ${people}`, DRAMA_STYLE].filter(Boolean).join(". "), 1200);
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
  cover: s.cover, publishedAt: s.publishedAt, views: s.views ?? 0, episodes: s.episodes.length, listenSec: seriesListenSeconds(s),
  ...(s.seasonOf && s.season ? { seasonOf: s.seasonOf, season: s.season } : {}),
  ...(s.tags?.length ? { tags: s.tags } : {}), ...(s.nanaAssisted ? { withNana: true } : {}),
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
// A story written as prose, with its speech in "quotes" (a novel's chapter), goes to lib/drama-prose.ts instead, which keeps every
// word: paragraphs become panels, quotes become lines with a guessed speaker, and the narration between them the Narrator's lines.
const EP = /^(?:#+\s*)?(?:episode|ep\.?)\s*([0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(?:[:\-–—.]\s*(.*))?$/i;
const SCENE = /^(?:#+\s*)?(?:scene\s*[0-9]*\s*[:\-–—.]?\s*(.*)|((?:int|ext|int\/ext)\.?\s+.*))$/i;
const LINE = /^([A-Za-zÀ-ÿ'][\wÀ-ÿ'.-]*(?:\s+[\wÀ-ÿ'.-]+){0,2})\s*(?:\((?:v\.?o\.?|o\.?s\.?|cont'?d|[^)]{0,20})\))?\s*:\s*(.+)$/;
const HOOK = /^(?:hook|cliffhanger)\s*:\s*(.+)$/i;
const NOT_NAMES = new Set(["note", "notes", "setting", "time", "location", "title", "logline", "genre", "synopsis", "summary", "act", "part"]);
const titleCase = (n: string) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s|-)\p{L}/gu, (m) => m.toUpperCase()) : n);

export function parseScript(text: string, base: DramaStory): DramaStory {
  if (looksLikeProse(text)) return fromProse(text.slice(0, DRAMA_SCRIPT_MAX), base);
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
      scene().lines.push({ who, text: clean(m[2], DRAMA_LIMITS.line) });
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

function fromProse(text: string, base: DramaStory): DramaStory {
  const p = parseProse(text);
  const known = new Set(base.characters.map((c) => c.name.toLowerCase()));
  const spoke = new Set(p.episodes.flatMap((e) => e.scenes.flatMap((s) => s.lines.map((l) => l.who))));
  const ages: Record<string, DramaAge> = { child: "child", young: "young", adult: "adult", old: "old" };
  const cast: DramaCharacter[] = p.characters
    .filter((c) => spoke.has(c.name) && !known.has(c.name.toLowerCase()))
    .map((c) => ({ name: c.name, role: c.aliases.length ? `also called ${c.aliases.join(", ")}` : "", look: "", ...(c.gender ? { voice: c.gender } : {}), ...(ages[c.age] ? { age: ages[c.age] } : {}) }));
  return cleanStory({
    ...base, title: clean(p.title, DRAMA_LIMITS.title) || base.title, logline: clean(p.logline, DRAMA_LIMITS.logline) || base.logline,
    characters: [...base.characters, ...cast],
    episodes: p.episodes.map((e) => ({ title: e.title, hook: e.hook, scenes: e.scenes.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, who: l.who || "Narrator" })) })) })),
  }, base);
}

// Lay a pasted episode (script or prose) into one episode of a series the creator is editing: its scenes are replaced
// by the pasted ones, new speakers join the cast, and the series' own title, logline and the episode's video stay.
export function pasteEpisode<T extends DramaStory>(story: T, index: number, text: string): { story: T; scenes: number; added: number } | null {
  const target = story.episodes[index];
  if (!target || !text.trim()) return null;
  const parsed = parseScript(text, { ...story, episodes: [] });
  const scenes = parsed.episodes.flatMap((e) => e.scenes).slice(0, DRAMA_LIMITS.scenes);
  if (!scenes.length) return null;
  const first = parsed.episodes.find((e) => e.title)?.title ?? "";
  const hook = [...parsed.episodes].reverse().find((e) => e.hook)?.hook ?? "";
  const episodes = story.episodes.map((e, i) => (i === index ? { ...e, title: first || e.title, hook: hook || e.hook, scenes } : e));
  return { story: { ...story, characters: parsed.characters, episodes }, scenes: scenes.length, added: Math.max(0, parsed.characters.length - story.characters.length) };
}

// A creator's background music, checked for shape: a song id and a part at least DRAMA_MUSIC_MIN_LOOP seconds long (inside the song
// when its length is known). The server checks the song itself on save.
export function cleanMusic(v: unknown): DramaMusic | null {
  const o = obj(v);
  const song = typeof o.song === "string" && /^[a-z0-9][a-z0-9-]{1,63}$/.test(o.song) ? o.song : "";
  if (!song) return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : NaN);
  const length = num(o.length) >= DRAMA_MUSIC_MIN_LOOP ? num(o.length) : undefined;
  const top = length ?? 3600;
  const from = Math.min(Math.max(0, num(o.from) || 0), top - DRAMA_MUSIC_MIN_LOOP);
  const to = Math.min(top, Math.max(from + DRAMA_MUSIC_MIN_LOOP, Number.isNaN(num(o.to)) ? top : num(o.to)));
  const src = typeof o.src === "string" && (/^\/songs\/[\w.-]+$/.test(o.src) || /^https:\/\/[^\s"'<>]+$/.test(o.src)) ? o.src : undefined;
  const text = (x: unknown) => clean(x, 80) || undefined;
  const by = typeof o.by === "string" && /^[\w.]{1,40}$/.test(o.by) ? o.by : undefined;
  return { song, from, to, ...(text(o.title) ? { title: text(o.title) } : {}), ...(text(o.artist) ? { artist: text(o.artist) } : {}), ...(by ? { by } : {}), ...(src ? { src } : {}), ...(length ? { length } : {}) };
}

// Move one item of a list to another position (scene order in the editor); out-of-range moves change nothing.
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

// One row of an episode's scene breakdown: where it happens, who speaks, how many lines, and a short look at it.
export function sceneSummary(sc: DramaScene): { place: string; who: string[]; lines: number; glimpse: string } {
  const who = Array.from(new Set(sc.lines.map((l) => l.who.trim()).filter((w) => w && w.toLowerCase() !== "narrator")));
  const first = sc.action || sc.lines[0]?.text || "";
  const glimpse = first.length > 110 ? `${first.slice(0, 107).replace(/\s+\S*$/, "")}…` : first;
  return { place: sc.setting, who, lines: sc.lines.length, glimpse };
}

// How many characters of the creator's own writing a story holds (spaces left out), to check a layout kept all of it.
export function storyChars(s: DramaStory): number {
  const n = (t: string | undefined) => (t ?? "").replace(/\s+/g, "").length;
  return s.episodes.reduce((a, e) => a + n(e.title) + n(e.hook) + e.scenes.reduce((b, sc) => b + n(sc.setting) + n(sc.action)
    + sc.lines.reduce((c, l) => c + n(l.text) + n(l.tag), 0), 0), 0);
}
// About how big the saved series is (Firestore counts UTF-8 bytes).
export const storyBytes = (s: DramaStory): number => new TextEncoder().encode(JSON.stringify(s)).length;

// The picture prompt for an episode's cover: a poster-like still of the episode's main moment, from its title and hook and the first
// scene that says where it happens, with the look of the people in it, in the same style as the scenes.
export function episodeCoverPrompt(story: DramaStory, ep: DramaEpisode): string {
  const first = ep.scenes.find((sc) => sc.setting || sc.action) ?? ep.scenes[0];
  const text = `${ep.title} ${ep.hook} ${ep.scenes.slice(0, 3).map((sc) => `${sc.setting} ${sc.action} ${sc.lines.map((l) => `${l.who} ${l.text}`).join(" ")}`).join(" ")}`.toLowerCase();
  const cast = story.characters.filter((c) => text.includes(c.name.toLowerCase())).slice(0, 3);
  const people = cast.map((c) => `${c.name}: ${c.look || c.role}`).join("; ");
  return clean([
    "Poster for an episode of a drama series",
    ep.title && `Episode: ${clean(ep.title, 120)}`,
    ep.hook && clean(ep.hook, 240),
    first?.setting, first?.action && clean(first.action, 300),
    people && `People: ${people}`, DRAMA_STYLE,
  ].filter(Boolean).join(". "), 1200);
}

// Translate with Nana (lib/translate.ts; Adams, 19 Dec 2026): an episode's words as pieces, in a fixed order (title, hook, then each
// scene's setting, action and lines), and the episode rebuilt from their translation. Names, pictures, videos and sounds stay; the
// voice still reads the original lines.
export function episodeTexts(ep: DramaEpisode): string[] {
  return [ep.title, ep.hook, ...ep.scenes.flatMap((sc) => [sc.setting, sc.action, ...sc.lines.map((l) => l.text)])];
}
export function translatedEpisode(ep: DramaEpisode, out: string[]): DramaEpisode {
  let k = 2;
  const next = (was: string) => { const v = out[k++]; return typeof v === "string" && v ? v : was; };
  return {
    ...ep, title: out[0] || ep.title, hook: out[1] || ep.hook,
    scenes: ep.scenes.map((sc) => ({ ...sc, setting: next(sc.setting), action: next(sc.action), lines: sc.lines.map((l) => ({ ...l, text: next(l.text) })) })),
  };
}

export { withdrawnStory, WITHDRAWN_MESSAGE } from "./drama-withdrawn";
