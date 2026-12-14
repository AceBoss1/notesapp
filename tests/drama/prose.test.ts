// NotesDrama: a finished story written as prose (lib/drama-prose.ts), and voices (lib/drama-voice.ts). The owner pasted a whole episode
// on 14 Dec 2026 and only 4 scenes were kept: a long story must keep every word. Run: npm run test:drama → "DRAMA PROSE OK".
import assert from "node:assert/strict";
import { looksLikeProse, looksLikeStory, parseProse } from "../../lib/drama-prose";
import { DRAMA_LIMITS, SCENE_SOUNDS, toCard, cleanStory, emptyStory, cleanMusic, mergeStory, moveItem, parseScript, pasteEpisode, sceneSummary, storyChars, type DramaStory } from "../../lib/drama";
import { BEDS, BED_LABEL, CUES, CUE_LABEL, SOUNDS, bedFor, cuesFor, isDawn, sceneThemes, feeling, guessVoice, moodOf, panelScript, pickVoice, planLine, rankVoices, voiceSex, hasMaleVoice, readSeconds, sayable, listenTime, episodeListenSeconds, seriesListenSeconds } from "../../lib/drama-voice";

const STORY = `Episode 3: The Market Letter

Ojota Market, Lagos. Morning.

Tolu Bakare pushed through the crowd with a basket on her head. The traders were already shouting their prices, and a danfo horn blared behind her.

"Tolu! Where have you been?" her mother called from the pepper stall.

"Mama, the bus was late," Tolu said. She set the basket down and wiped her face.

Mrs Funke Bakare frowned. "Every day the bus is late. Every single day."

"It is true this time," she said quietly.

Kunle Adeyemi walked up holding an envelope. He looked at Tolu and smiled.

"This came for you," Kunle said. "From the university."

Tolu stared at the letter. Her hands were shaking.

"Open it," Kunle whispered.

"I can't," Tolu said. "What if they said no?"

Her mother wiped her hands on her wrapper. "Give it to me." She tore it open and read it twice.

"Well?" Tolu asked.

Mrs Bakare's eyes filled with tears. "My daughter is going to read Law."

Hook: But the letter was addressed to someone else.`;

// It reads as prose, and as a story (not an idea)
assert.ok(looksLikeProse(STORY)); assert.ok(looksLikeStory(STORY)); assert.ok(!looksLikeStory("A nurse finds a diary on a bus."));
assert.ok(!looksLikeProse("Episode 1: X\nScene: Lagos\nADA: Hello\nHook: Bye"));

// Laid out: one episode, every speech kept with its speaker, the telling as what we see, nothing lost
const p = parseProse(STORY);
assert.equal(p.episodes.length, 1);
assert.equal(p.episodes[0].title, "The Market Letter");
assert.equal(p.episodes[0].hook, "But the letter was addressed to someone else.");
const all = p.episodes[0].scenes.flatMap((s) => s.lines);
const said = (t: string) => all.find((l) => l.text.includes(t));
assert.equal(said("Where have you been?")?.who, "Mrs Funke Bakare"); // "her mother called" → the mother in the cast
assert.equal(said("the bus was late")?.who, "Tolu Bakare");
assert.equal(said("Every single day")?.who, "Mrs Funke Bakare");
assert.equal(said("This came for you")?.who, "Kunle Adeyemi");
assert.equal(said("Open it")?.who, "Kunle Adeyemi");
assert.equal(said("Open it")?.tag, "Kunle whispered.");
assert.equal(said("What if they said no?")?.who, "Tolu Bakare");
assert.equal(said("read Law")?.who, "Mrs Funke Bakare");
assert.equal(p.episodes[0].scenes[0].setting, "Ojota Market, Lagos. Morning.");
const words = (t: string) => t.replace(/["“”]/g, " ").split(/\s+/).filter(Boolean);
const kept = new Set(p.episodes.flatMap((e) => [e.title, e.hook, ...e.scenes.flatMap((s) => [s.setting, s.action, ...s.lines.flatMap((l) => [l.text, l.tag ?? ""])])]).flatMap(words));
const lost = words(STORY.replace(/^Episode 3:|^Hook:/gm, "")).filter((w) => !kept.has(w));
assert.deepEqual(lost, []);
// Cast: names, sex and age from the story
const cast = p.characters;
assert.equal(cast.find((c) => c.name === "Tolu Bakare")?.gender, "female");
assert.equal(cast.find((c) => c.name === "Kunle Adeyemi")?.gender, "male");
assert.equal(cast.find((c) => c.name === "Mrs Funke Bakare")?.age, "old");

// Through parseScript (what "My finished story" uses): the same, with voices on the cast and the telling read by the Narrator
const story = parseScript(STORY, emptyStory());
assert.equal(story.episodes.length, 1);
assert.ok(story.episodes[0].scenes.length >= 4);
assert.equal(story.characters.find((c) => c.name === "Kunle Adeyemi")?.voice, "male");
assert.equal(story.characters.find((c) => c.name === "Mrs Funke Bakare")?.age, "old");
assert.ok(storyChars(story) >= 0.9 * STORY.replace(/\s/g, "").length);

// A long story is never cut by the old small limits: 60 paragraphs of speech make many panels, all kept
const long = Array.from({ length: 60 }, (_, i) => `"Line number ${i} is here, and it matters," Ada said. She looked at Tunde Okafor for a long time before going on.`).join("\n\n");
const ls = parseScript(`Episode 1: Long\n\nLagos. Night.\n\n${long}`, emptyStory());
const lines = ls.episodes[0].scenes.flatMap((s) => s.lines.map((l) => l.text)).join(" ");
for (let i = 0; i < 60; i++) assert.ok(lines.includes(`Line number ${i} is here`), `line ${i} kept`);
assert.ok(ls.episodes[0].scenes.length <= DRAMA_LIMITS.scenes);
assert.ok(ls.episodes[0].scenes.every((s) => s.lines.length <= DRAMA_LIMITS.lines));

// New story fields survive cleaning: tags, voice and age, sayings, uploaded-picture flag, a picked sound (and only a known one)
const cleaned = cleanStory({
  characters: [{ name: "Ada", voice: "female", age: "young" }, { name: "Bo", voice: "robot", age: 9 }],
  sayings: [{ word: "Chiamaka", say: "chee-ah-mah-kah" }, { word: "", say: "x" }],
  episodes: [{ scenes: [{ action: "x", image: "https://media.example/a.jpg", imageMine: true, sound: "rain", lines: [{ who: "Ada", text: "Hi", tag: "Ada whispered" }] }, { action: "y", imageMine: true, sound: "lasers" }] }],
});
assert.deepEqual(cleaned.characters[0], { name: "Ada", role: "", look: "", voice: "female", age: "young" });
assert.equal(cleaned.characters[1].voice, undefined); assert.equal(cleaned.characters[1].age, undefined);
assert.deepEqual(cleaned.sayings, [{ word: "Chiamaka", say: "chee-ah-mah-kah" }]);
assert.equal(cleaned.episodes[0].scenes[0].imageMine, true); assert.equal(cleaned.episodes[0].scenes[0].sound, "rain");
assert.equal(cleaned.episodes[0].scenes[0].lines[0].tag, "Ada whispered");
assert.equal(cleaned.episodes[0].scenes[1].imageMine, undefined); // no picture, no flag
assert.equal(cleaned.episodes[0].scenes[1].sound, undefined);

// Nana's polish never shortens a long scene, and keeps the creator's voices
const longScene: DramaStory = { ...emptyStory(), characters: [{ name: "Ada", role: "", look: "", voice: "female", age: "old" }], episodes: [{ title: "", hook: "", scenes: [{ setting: "", action: "", lines: Array.from({ length: 12 }, (_, i) => ({ who: "Ada", text: `L${i}` })) }, { setting: "", action: "", lines: [{ who: "Ada", text: "a" }, { who: "Ada", text: "b" }] }] }] };
const nanaPolish: DramaStory = { ...emptyStory(), characters: [{ name: "Ada", role: "lead", look: "" }], episodes: [{ title: "T", hook: "H", scenes: [{ setting: "", action: "", lines: [{ who: "Ada", text: "P0" }] }, { setting: "", action: "", lines: [{ who: "Ada", text: "A" }, { who: "Ada", text: "B" }] }] }] };
const polished = mergeStory("polish", longScene, nanaPolish);
assert.equal(polished.episodes[0].scenes[0].lines.length, 12); // Nana saw 10 lines: hers don't replace 12
assert.deepEqual(polished.episodes[0].scenes[1].lines.map((l) => l.text), ["A", "B"]);
const outlined = mergeStory("outline", { ...longScene, episodes: [...longScene.episodes, { title: "Two", hook: "", scenes: [] }] }, nanaPolish);
assert.equal(outlined.characters[0].voice, "female"); assert.equal(outlined.characters[0].age, "old");
assert.equal(outlined.episodes.length, 2); assert.equal(outlined.episodes[1].title, "Two");

// ── Voices ──
// African words said right: tone marks off, known words respelled, the creator's own list first
assert.equal(sayable("Ọmọ mi, wahala dey!"), "aw-maw mee, wah-hah-lah deh!");
assert.equal(sayable("Chiamaka came home."), "chee-ah-mah-kah came home.");
assert.equal(sayable("Chiamaka came home.", [{ word: "Chiamaka", say: "Chee-AH-mah-ka" }]), "Chee-AH-mah-ka came home.");
assert.equal(sayable("Ẹ̀gbọ́n"), "Egbon");
assert.equal(sayable("The oga's sister"), "The aw-gah's sister");
assert.equal(sayable("Gold is good"), "Gold is good"); // no word inside a word
// Adams, 15 Dec 2026: "it pronounce uni-lag as spelt instead of uniy-lag. Same with agbada... instead of a-gba-da"
assert.equal(sayable("She studied at Unilag in an agbada."), "She studied at yoo-nee-lag in an ah-gbah-dah.");
assert.equal(sayable("UNILAG"), "yoo-nee-lag");
// A scene's own list wins over the series' list; the words on screen are untouched (panelScript reads only).
{
  const sc = { setting: "", action: "Ada at Unilag.", lines: [{ who: "Narrator", text: "Ada smiled." }], sayings: [{ word: "Ada", say: "ah-dah-ah" }] };
  const said = panelScript(sc, [], [{ word: "Ada", say: "AY-dah" }, { word: "smiled", say: "smiled softly" }]).map((x) => x.text);
  assert.deepEqual(said, ["ah-dah-ah at yoo-nee-lag.", "ah-dah-ah smiled softly."]);
  assert.equal(sc.action, "Ada at Unilag.", "the scene's text is unchanged");
  assert.deepEqual(panelScript({ ...sc, sayings: undefined }, [], [{ word: "Ada", say: "AY-dah" }]).map((x) => x.text)[0], "AY-dah at yoo-nee-lag.");
}
// Who reads: the creator's choice, then a guess from the name; age moves pitch; feeling from the tag and punctuation
const team = [{ name: "Tolu Bakare", role: "", look: "", voice: "female" as const, age: "young" as const }, { name: "Baba Sule", role: "", look: "" }];
const t = planLine({ who: "Tolu", text: "Hello." }, team);
assert.equal(t.voice, "female"); assert.equal(t.age, "young"); assert.ok(t.pitch > 1);
const b = planLine({ who: "Baba Sule", text: "Sit down." }, team);
assert.equal(b.voice, "male"); assert.equal(b.age, "old"); assert.ok(b.pitch < 1 && b.rate < 1);
assert.equal(planLine({ who: "Narrator", text: "She waits." }, team).voice, "narrator");
assert.deepEqual(guessVoice("Mama Ngozi"), { voice: "female", age: "old" });
assert.deepEqual(guessVoice("The conductor"), { voice: "male", age: "adult" });
assert.ok(feeling({ text: "Open it", tag: "Kunle whispered" }).volume < 1);
assert.ok(feeling({ text: "Get out!", tag: "she shouted" }).rate > 0);
// The device's voices: Nigerian English first, by sex; with none of that sex, pitch is moved instead
const ranked = rankVoices([{ name: "Google US English", lang: "en-US" }, { name: "Microsoft Ezinne Online (Natural) - English (Nigeria)", lang: "en-NG" }, { name: "Microsoft Abeo Online (Natural) - English (Nigeria)", lang: "en-NG" }, { name: "Daniel", lang: "en-GB" }]);
assert.equal(ranked.female[0].name.includes("Ezinne"), true); assert.equal(ranked.male[0].name.includes("Abeo"), true);
assert.equal(pickVoice(t, ranked).voice?.name.includes("Ezinne"), true);
const onlyMen = rankVoices([{ name: "Daniel", lang: "en-GB" }]);
assert.ok(pickVoice(t, onlyMen).pitchShift > 0);
// Men's voices are found by every name a device gives them (Adams, 14 Dec 2026: "the male voice just looks like a female voice that is
// tweaked"), and a phone with none moves the pitch only a little, on a voice not known to be a woman's.
for (const n of ["Google UK English Male", "Microsoft Guy Online (Natural) - English (United States)", "Microsoft Ryan Online (Natural) - English (United Kingdom)", "Daniel", "Aaron", "en-gb-x-rjs-local", "en-us-x-iom-network"])
  assert.equal(voiceSex({ name: n, lang: "en-GB" }), "male", n);
for (const n of ["Google UK English Female", "Microsoft Ezinne Online (Natural) - English (Nigeria)", "Samantha", "en-us-x-sfg-network"])
  assert.equal(voiceSex({ name: n, lang: "en-US" }), "female", n);
assert.equal(voiceSex({ name: "English United Kingdom", lang: "en-GB" }), null, "Chrome on Android doesn't say whose voice it is");
const android = rankVoices([{ name: "English Nigeria", lang: "en-NG" }, { name: "English United Kingdom", lang: "en-GB" }, { name: "English United States", lang: "en-US" }]);
assert.equal(hasMaleVoice(android), false);
const man = planLine({ who: "Kunle", text: "Hi" }, [{ name: "Kunle", role: "", look: "", voice: "male" }]);
const asMan = pickVoice(man, android);
assert.ok(asMan.pitchShift < 0 && asMan.pitchShift > -0.2, "a small step down, not a woman's voice pushed low");
assert.equal(hasMaleVoice(ranked), true);
// A panel's script: what we see by the narrator, then each line with its speaker; and how long it takes (for the moving picture)
const parts = panelScript({ setting: "Yaba, night", action: "Rain falls.", lines: [{ who: "Tolu Bakare", text: "Abeg come." }] }, team);
assert.deepEqual(parts.map((x) => [x.plan.voice, x.text]), [["narrator", "yah-bah, night"], ["narrator", "Rain falls."], ["female", "ah-beg come."]]);
assert.ok(readSeconds(parts) >= 5);
// Sounds under a scene
assert.equal(bedFor("Inside a danfo on Third Mainland Bridge"), "bus");
assert.equal(bedFor("University of Lagos auditorium"), "hall");
assert.equal(bedFor("Lagoon front, Akoka"), "water");
assert.equal(bedFor("Her room", "Rain hammered the roof."), "rain");
assert.deepEqual(cuesFor("A horn blared. Someone knocked. The camera flashed."), ["horn", "knock", "camera"]);
assert.equal(moodOf("She cried alone."), "sad");
// Owner, 14 Dec 2026: two whole series (50 and 70 episodes) laid out episode by episode. A second tag after a tagged quote was dropped,
// and "Whatever Tola…", an episode title running into the next paragraph, and "Bankole-" made wrong speakers.
{
  const ep = `Episode 4: Damage Control

Tobe Eze looked at the door. Tobe Eze sat down.

Musa, in the doorway behind him, said, "Danny," very quietly, and then said nothing else.

Whatever Tola had said, she had said it herself. Chief Bankole-Davies frowned.

"Sit down," Chief Bankole-Davies said.`;
  const p = parseProse(ep);
  const all = p.episodes.flatMap((e) => e.scenes.flatMap((s) => [s.action, ...s.lines.flatMap((l) => [l.text, l.tag ?? ""])])).join(" ");
  assert.ok(all.toLowerCase().includes("very quietly, and then said nothing else."), "a second tag with no quote after it stays as narration");
  const names = p.characters.map((c) => c.name);
  assert.ok(!names.some((n) => n.startsWith("Whatever")), `no "Whatever" speaker: ${names}`);
  assert.ok(!names.some((n) => n.includes("Control")), `the episode title isn't part of a name: ${names}`);
  assert.ok(names.includes("Chief Bankole-Davies") && !names.some((n) => n.endsWith("-")), `double-barrelled names stay whole: ${names}`);
}

// Pasting a full episode into an existing series' episode (the editor's "Paste full episode"): every scene replaces that
// episode's scenes, new speakers join the cast, the series' own title and the episode's video stay, other episodes untouched.
{
  const base: DramaStory = { ...emptyStory(), title: "My Series", logline: "Kept", characters: [{ name: "Tolu Bakare", role: "lead", look: "tall", voice: "female", age: "young" }],
    episodes: [{ title: "", hook: "", video: "0123456789abcdef0123456789abcdef", scenes: [{ setting: "Old", action: "Old scene", lines: [] }] }, { title: "Two", hook: "h", scenes: [{ setting: "S", action: "A", lines: [] }] }] };
  const r = pasteEpisode(base, 0, STORY);
  assert.ok(r, "laid out");
  const want = parseScript(STORY, { ...base, episodes: [] });
  assert.equal(r!.scenes, want.episodes.flatMap((e) => e.scenes).length);
  assert.ok(r!.scenes > 1, "more than one scene");
  assert.equal(r!.story.title, "My Series"); assert.equal(r!.story.logline, "Kept");
  assert.equal(r!.story.episodes[0].title, "The Market Letter");
  assert.equal(r!.story.episodes[0].video, base.episodes[0].video);
  assert.ok(!r!.story.episodes[0].scenes.some((sc) => sc.action === "Old scene"), "old scenes replaced");
  assert.deepEqual(r!.story.episodes[1], base.episodes[1]);
  assert.deepEqual(r!.story.characters[0], base.characters[0], "creator's character kept as set");
  assert.ok(r!.story.characters.some((c) => c.name.startsWith("Kunle")), "new speaker added");
  assert.equal(r!.added, r!.story.characters.length - 1);
  assert.ok(storyChars({ ...r!.story, episodes: [r!.story.episodes[0]] }) >= storyChars(want) * 0.99, "no words lost");
  assert.equal(pasteEpisode(base, 5, STORY), null); assert.equal(pasteEpisode(base, 0, "   "), null);
}

// Scene breakdown in the editor: move a scene to another position, and a short summary of each scene.
{
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b"], 1, 1), ["a", "b"]);
  assert.deepEqual(moveItem(["a", "b"], 0, 5), ["a", "b"]);
  const sum = sceneSummary({ setting: "Ojota Market, Lagos. Morning.", action: "Tolu pushed through the crowd with a basket on her head while the traders shouted their prices and a horn blared behind her somewhere.", lines: [{ who: "Tolu", text: "Mama!" }, { who: "Narrator", text: "She waited." }, { who: "Tolu", text: "Again" }, { who: "Kunle", text: "Hi" }] });
  assert.equal(sum.place, "Ojota Market, Lagos. Morning.");
  assert.deepEqual(sum.who, ["Tolu", "Kunle"]);
  assert.equal(sum.lines, 4);
  assert.ok(sum.glimpse.endsWith("…") && sum.glimpse.length <= 108, sum.glimpse);
  assert.equal(sceneSummary({ setting: "", action: "", lines: [{ who: "A", text: "Hello" }] }).glimpse, "Hello");
}

// One-off sounds the words call for (owner, 14 Dec 2026), and background music's shape.
{
  assert.deepEqual(cuesFor("The car drove off into the night."), ["driveoff"]);
  assert.deepEqual(cuesFor("He parked the car outside the gate."), ["park"]);
  assert.deepEqual(cuesFor("An okada zoomed past them."), ["bike"]);
  assert.deepEqual(cuesFor("The plane took off from the runway."), ["plane"]);
  assert.deepEqual(cuesFor("Mama shut the gate behind her."), ["gate"]);
  assert.deepEqual(cuesFor("Lightning split the sky, then thunder rolled."), ["lightning", "thunder"]);
  assert.deepEqual(cuesFor("She slammed the door."), ["door"]);
  assert.deepEqual(cuesFor("The hall burst into applause."), ["applause"]);
  assert.deepEqual(cuesFor("He took off his shoes and sat down."), [], "taking off shoes is not a plane");
  assert.deepEqual(cuesFor("They heard footsteps on the stairs."), ["footsteps"]);
  assert.equal(cleanMusic(null), null); assert.equal(cleanMusic({ song: "../x" }), null);
  assert.deepEqual(cleanMusic({ song: "highlife-beats-1", from: 90, to: 20, length: 96 }), { song: "highlife-beats-1", from: 90, to: 95, length: 96 });
  assert.deepEqual(cleanMusic({ song: "a-song", from: -3, to: 2 }), { song: "a-song", from: 0, to: 5 });
  assert.equal(cleanMusic({ song: "a-song", src: "javascript:alert(1)" })?.src, undefined);
}

// More one-off sounds and scene themes from Adams's two series (14 Dec 2026), and the cock crow at dawn.
{
  assert.deepEqual([...SCENE_SOUNDS], [...SOUNDS], "the scene sounds the server keeps match the ones the player makes");
  for (const b of BEDS) assert.ok(BED_LABEL[b], b);
  for (const c of CUES) assert.ok(CUE_LABEL[c], c);
  const has = (t: string, c: string) => assert.ok(cuesFor(t).includes(c as never), `${c}: ${t} → ${cuesFor(t)}`);
  const not = (t: string, c: string) => assert.ok(!cuesFor(t).includes(c as never), `not ${c}: ${t} → ${cuesFor(t)}`);
  has("Outside, very far off, a siren rose and fell on the Airport Road.", "siren");
  not("That was the bargain: one car, no sirens, no flag.", "siren");
  not("The convoy left by the back road, sirens off.", "siren");
  has("A gunshot cracked across the yard.", "gunshot");
  has("He pulled the trigger.", "gunshot");
  not("It was a page from a board paper, shot at an angle on a desk.", "gunshot");
  not("She shot him a look.", "gunshot");
  has("The bottle hit the floor and shattered.", "glass");
  not("She put her glass down on the wall.", "glass");
  not("Her cracked-screen phone was in her other hand.", "glass");
  has("Somewhere below, a generator coughed and caught.", "generator");
  not("The lights came on, no generator roaring, no diesel smoke.", "generator");
  has("The rain came down on Oja-Oba straight and heavy.", "rain");
  not("It opened doors.", "rain");
  has("The wind howled through the louvres.", "wind");
  has("She heard the fire again, the crackle of it behind the door.", "fire");
  not("He was fired on Monday.", "fire");
  has("Tobe was crying now, openly.", "crying");
  has("Three hundred people roared and the crowd surged forward.", "crowd");
  has("A danfo conductor shouted the route, CMS, CMS.", "danfo");
  not("No danfos at the gate, no keke.", "keke");
  has("A church bell somewhere, practising.", "churchbell");
  not("She had a voice like a church bell.", "churchbell");
  has("The call to prayer came across from the National Mosque.", "prayer");
  has("Mrs Adeyemi slapped the table.", "slap");
  not("Ada wiped her nose, a thing their mother would have slapped her for.", "slap");
  has("The talking drums went mad.", "drums");
  not("It had been burned in an oil drum on the jetty.", "drums");
  has("Somebody knocked on the front door.", "knock");
  not("The door opened without a knock.", "knock");
  has("His phone buzzed in his pocket.", "phone");
  has("Somewhere a cock was crowing.", "rooster");
  not("The Minister, an engineer, sat down.", "engine");

  assert.equal(isDawn("Mushin, Lagos. Thursday, 5:50 a.m."), true);
  assert.equal(isDawn("Bourdillon Road, Ikoyi. 4:12 am"), true);
  assert.equal(isDawn("Tobe's flat, Yaba. 6:55 a.m."), false);
  assert.equal(isDawn("Lekki. Friday, 5:40 p.m."), false);
  assert.equal(isDawn("The compound", "At first light the women were already at the tap."), true);
  assert.equal(isDawn("Victoria Island. 11:20 a.m."), false);

  assert.equal(bedFor("Mile 12 Market, Lagos. Thursday, 7:10 p.m."), "market");
  assert.equal(bedFor("St Brendan's Hospital, Ikoyi. Thursday 4 March, 2:10 a.m."), "hospital");
  assert.equal(bedFor("Federal High Court, Courtroom 2. Friday 11 June, 11:40 a.m."), "hall");
  assert.equal(bedFor("The Senate gallery, National Assembly, Abuja."), "hall");
  assert.equal(bedFor("Murtala Muhammed International Airport, Ikeja. 8:41 p.m."), "airport");
  assert.equal(bedFor("State CID, Panti, Yaba. 10:05 a.m."), "office");
  assert.equal(bedFor("A gaming lounge, Admiralty Way, Lekki. 9:20 p.m."), "restaurant");
  assert.equal(bedFor("Seibiri, in the creeks of the Delta."), "boat");
  assert.equal(bedFor("The Obiora family house, Nnewi. 6:41 a.m.", "A rooster called from the compound."), "village");
  assert.equal(bedFor("The reception hall", "The owambe was in full swing."), "party");
  assert.equal(bedFor("Third Mainland Bridge. 7:40 a.m.", "The traffic had not moved in an hour."), "traffic");
  assert.equal(bedFor("Her room", "Thunder rolled and the storm broke."), "storm");
  assert.equal(bedFor("Mushin. 11:40 p.m.", "NEPA had taken light and every generator on the street was running."), "generators");
  assert.equal(bedFor("Iya Basira's kitchen"), "kitchen");
  assert.equal(bedFor("Christ Apostolic Church, Ebute-Metta. Sunday."), "church");
  assert.equal(bedFor("The central mosque, Kano."), "mosque");
  // A theme carries on until the next heading; the writer's pick wins; "none" is silence.
  assert.deepEqual(sceneThemes([{ setting: "Mile 12 Market", action: "" }, { setting: "", action: "She waited." }, { setting: "", action: "Then the rain came down hard.", sound: undefined }, { setting: "Her office, Ikoyi" }, { setting: "", sound: "church" }, { setting: "", sound: "none" }]),
    ["market", "market", "rain", "office", "church", null]);
}

{
  // Listen time (Adams, 15 Dec 2026: "each series and episode should display total Listen time").
  assert.equal(listenTime(20), "under 1 min");
  assert.equal(listenTime(90), "2 min");
  assert.equal(listenTime(3600), "1 h");
  assert.equal(listenTime(13230), "3 h 41 min");
  const cast = [{ name: "Tolu", role: "lead", look: "" }];
  const sc = { setting: "Ojota Market", action: "Tolu pushed through the crowd.", lines: [{ who: "Tolu", text: "Mama, the bus was late." }] };
  const one = episodeListenSeconds({ title: "Ep 1", hook: "", scenes: [sc, sc] }, cast);
  assert.ok(one >= 10, "two scenes, at least 5 seconds each");
  assert.equal(episodeListenSeconds({ title: "Video", hook: "", scenes: [sc], video: "abc" }, cast), 0, "an episode with a video plays the video, not the script");
  const series = { episodes: [{ title: "1", hook: "", scenes: [sc, sc] }, { title: "2", hook: "", scenes: [sc] }], characters: cast, sayings: [] };
  assert.ok(Math.abs(seriesListenSeconds(series as never) - (one + episodeListenSeconds({ title: "2", hook: "", scenes: [sc] }, cast))) <= 1);
  assert.equal(toCard({ ...series, id: "x", title: "T", logline: "", genre: "family", language: "en", ownerName: "A", views: 0 } as never).listenSec, seriesListenSeconds(series as never));
}

console.log("DRAMA PROSE OK");
