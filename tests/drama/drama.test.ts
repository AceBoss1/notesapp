// NotesDrama, the pure parts (lib/drama.ts): cleaning a series, reading Nana's reply, merging it by help level, scene prompts.
// Run: npm run test:drama → "DRAMA OK".
import assert from "node:assert/strict";
import { barPosition } from "../../lib/drama-reactions";
import { DRAMA_LIMITS, cleanStory, isStreamId, parseScript, dramaPrompt, emptyStory, mergeStory, publishProblem, readDramaReply, scenePrompt, standInStory, type DramaStory } from "../../lib/drama";
import { withdrawnStory } from "../../lib/drama-withdrawn";

const mine: DramaStory = {
  ...emptyStory("thriller", "pcm"), title: "Danfo Diaries",
  characters: [{ name: "Ada", role: "nurse", look: "" }],
  episodes: [{ title: "", hook: "My hook", scenes: [{ setting: "Yaba", action: "", lines: [{ who: "Ada", text: "Who dey there?" }], image: "https://media.example/a.jpg" }] }],
};
const nana: DramaStory = {
  ...emptyStory("family", "en"), title: "Nana's title", logline: "Nana logline",
  characters: [{ name: "ada", role: "lead", look: "short hair, scrubs" }, { name: "Tunde", role: "neighbour", look: "beard" }],
  episodes: [
    { title: "The Diary", hook: "Nana hook", scenes: [{ setting: "Lagos", action: "She runs.", lines: [{ who: "Ada", text: "Polished line" }] }, { setting: "Flat", action: "Knock.", lines: [] }] },
    { title: "Page Twelve", hook: "Hook 2", scenes: [] },
  ],
};

// cleaning: limits, junk dropped, only https pictures kept, bad genre/language fall back
const c = cleanStory({ title: "  A\u0000B  ", genre: "nope", language: "xx", characters: [{ name: "" }, { name: "Z" }], episodes: Array(20).fill({ scenes: [{ action: "x", image: "javascript:alert(1)", lines: [{ who: "Z", text: "" }] }] }) }, { genre: "comedy" });
assert.equal(c.title, "A B"); assert.equal(c.genre, "comedy"); assert.equal(c.language, "en");
assert.equal(c.characters.length, 1); assert.equal(c.episodes.length, DRAMA_LIMITS.episodes);
assert.equal(c.episodes[0].scenes[0].image, undefined); assert.equal(c.episodes[0].scenes[0].lines.length, 0);

// Nana's reply: fenced JSON is read, the creator's language kept; nonsense is null
const read = readDramaReply("```json\n" + JSON.stringify(nana) + "\n```", mine)!;
assert.equal(read.title, "Nana's title"); assert.equal(read.language, "pcm");
assert.equal(readDramaReply("sorry", mine), null); assert.equal(readDramaReply("{}", mine), null);

// fill: everything the creator wrote stays; only blanks are filled; new characters added; pictures stay
const fill = mergeStory("fill", mine, nana);
assert.equal(fill.title, "Danfo Diaries"); assert.equal(fill.logline, "Nana logline");
assert.deepEqual(fill.characters.map((x) => x.name), ["Ada", "Tunde"]); assert.equal(fill.characters[0].look, "short hair, scrubs");
assert.equal(fill.episodes[0].title, "The Diary"); assert.equal(fill.episodes[0].hook, "My hook");
assert.equal(fill.episodes[0].scenes[0].setting, "Yaba"); assert.equal(fill.episodes[0].scenes[0].action, "She runs.");
assert.equal(fill.episodes[0].scenes[0].lines[0].text, "Who dey there?"); assert.equal(fill.episodes[0].scenes[0].image, "https://media.example/a.jpg");
assert.equal(fill.episodes.length, 2);

// polish: story kept, lines and hooks from Nana
const pol = mergeStory("polish", mine, nana);
assert.equal(pol.episodes.length, 1); assert.equal(pol.episodes[0].scenes[0].lines[0].text, "Polished line"); assert.equal(pol.episodes[0].hook, "Nana hook");
assert.equal(pol.episodes[0].scenes[0].setting, "Yaba");

// outline: Nana's episodes and characters, the creator's scenes
const out = mergeStory("outline", mine, nana);
assert.equal(out.episodes[0].title, "The Diary"); assert.equal(out.episodes[0].scenes[0].setting, "Yaba"); assert.deepEqual(out.episodes[1].scenes, []);

// full: Nana's, with the creator's language and the picture at the same place
const full = mergeStory("full", mine, nana);
assert.equal(full.title, "Nana's title"); assert.equal(full.language, "pcm"); assert.equal(full.episodes[0].scenes[0].image, "https://media.example/a.jpg");

// prompts
assert.match(dramaPrompt("fill", "idea", mine, 3), /Nigerian Pidgin/); assert.doesNotMatch(dramaPrompt("fill", "idea", mine, 3), /media\.example/);
const sp = scenePrompt(fill, fill.episodes[0].scenes[0]);
assert.match(sp, /Ada: short hair, scrubs/); assert.doesNotMatch(sp, /Tunde/); assert.match(sp, /no text/);

// publishing needs a title and a scene
assert.match(publishProblem(emptyStory())!, /title/); assert.match(publishProblem({ ...emptyStory(), title: "X" })!, /scene/); assert.equal(publishProblem(mine), null);
assert.equal(standInStory("idea", emptyStory(), 9).episodes.length, 3);
// a finished story, laid out word for word
const script = `Title: Danfo Diaries
Logline: A nurse, a diary, a bus.
Episode 1: The Diary
Scene: Lagos, a bus stop at night
Ada waits under a flickering light.
ADA: Who leaves a diary on a bus?
MAMA BISI (V.O.): Close am, my daughter.
She closes it.
Hook: The diary already knows her name.
EPISODE 2 - Page Twelve
INT. ADA'S FLAT - NIGHT
Tunde: You found it.
Narrator: Nobody slept that night.`;
const ps = parseScript(script, emptyStory("thriller", "pcm"));
assert.equal(ps.title, "Danfo Diaries"); assert.equal(ps.logline, "A nurse, a diary, a bus."); assert.equal(ps.language, "pcm");
assert.equal(ps.episodes.length, 2); assert.equal(ps.episodes[0].title, "The Diary"); assert.equal(ps.episodes[1].title, "Page Twelve");
assert.equal(ps.episodes[0].hook, "The diary already knows her name.");
assert.equal(ps.episodes[0].scenes[0].setting, "Lagos, a bus stop at night"); assert.equal(ps.episodes[0].scenes[0].action, "Ada waits under a flickering light.");
assert.deepEqual(ps.episodes[0].scenes[0].lines, [{ who: "Ada", text: "Who leaves a diary on a bus?" }, { who: "Mama Bisi", text: "Close am, my daughter." }]);
assert.equal(ps.episodes[0].scenes[1].action, "She closes it."); // action after lines starts a new beat
assert.equal(ps.episodes[1].scenes[0].setting, "INT. ADA'S FLAT - NIGHT");
assert.deepEqual(ps.characters.map((c) => c.name), ["Ada", "Mama Bisi", "Tunde"]); // the narrator isn't a character
assert.equal(publishProblem(ps), null);
// no headings at all: one episode, one scene
const loose = parseScript("Kemi: I'm late.\nShe runs.", emptyStory());
assert.equal(loose.episodes.length, 1); assert.equal(loose.episodes[0].scenes.length, 2);
// videos: only Stream ids, and a video episode is enough to publish
assert.ok(isStreamId("0123456789abcdef0123456789abcdef")); assert.ok(!isStreamId("https://x"));
assert.equal(cleanStory({ episodes: [{ video: "javascript:1" }] }).episodes[0].video, undefined);
assert.equal(publishProblem({ ...emptyStory(), title: "X", episodes: [{ title: "", hook: "", scenes: [], video: "0123456789abcdef0123456789abcdef" }] }), null);
console.log("DRAMA OK");

// Withdrawn stories (lib/drama-withdrawn.ts): matched by title, whatever the season, case or spacing.
{
  for (const t of ["Yolo Yolo", "YOLO-YOLO", "Yolo Yolo Season 2", "yoloyolo (reworked)"]) assert.equal(withdrawnStory(t), true, t);
  for (const t of ["Yolo", "Beggars Would Ride", "The Runaway Arrangement", "", undefined]) assert.equal(withdrawnStory(t), false, String(t));
}

// The player's rail is placed with "absolute"; adding "relative" as well moved it under the whole player, off the screen (15 Dec 2026).
{
  assert.equal(barPosition("absolute right-3 top-[6.5rem] z-10"), "absolute right-3 top-[6.5rem] z-10", "a placed rail keeps only its own position");
  assert.equal(barPosition("mt-4"), "relative mt-4", "a bar in the flow is relative, so its picker sits against it");
  assert.ok(!/(^|\s)relative(\s|$)/.test(barPosition("fixed inset-0")), "fixed stays fixed");
}
