# NotesDrama

Short drama series for phones, made with as much or as little help from Nana as the creator wants. Asked for by the owner on
2 December 2026 ("our own version of YouTube shorts, more like drama shorts … hybrid input, AI can assist at any level"). This is the
**scaffold** (v0.211.0): the story studio, the feed and the player. Listen mode (voices and sound) came in v0.231.0; translations come later.

It **stands alone** like Notes Arcade and Notes Life (owner, 2 Dec 2026): `drama.naapp.tech` (and `drama.notesapp.name.ng`), its own
header with no #NotesApp site chrome (`app/(drama)/layout.tsx`, `components/drama/DramaHeader.tsx`), and its own installable app
(`/drama/manifest.webmanifest`, icons in `public/drama/`: `icon-32/64/192/512.png`, `maskable-512.png`, `apple-touch-180.png`,
`wordmark.png` for computers' headers, `lockup.webp` for share cards). On that host `middleware.ts` maps `/` → the feed, `/studio` and
`/studio/<id>` → the studio, `/<series id>` → the player; `components/drama/links.ts` writes links without `/drama` there. On the main
site it is still at `/drama`.

## Three ways in (Nana optional in all)

Owner, 2 Dec 2026: "while Nana can help, users can drop finished stories or even finished short video series".

| Way in | What happens | Nana |
|---|---|---|
| **Idea** | Nana develops it at the chosen level (below) | Writes as much as asked |
| **Finished story** | Pasted text is laid out word for word by `parseScript` (`lib/drama.ts`): `Episode 1: Title`, `Scene: …` / `INT.` / `EXT.`, `NAME: line`, `Hook: …`, `Title:` / `Logline:`; the rest is action. A story written as prose with "quoted" speech goes through `lib/drama-prose.ts` instead (see Finished stories in prose). Free and instant. Up to 300,000 characters; if fewer than 90% of its words would be kept, or it won't fit one document, it is refused with a reason (split it with `Episode 2: …` lines), never cut. | Only if asked: fill the gaps or polish the lines. Never a rewrite from scratch. If Nana is busy, the story is still saved as written. |
| **Finished video series** | Empty episodes to upload into; each episode's video goes straight from the browser to Cloudflare Stream (public playback, like Media videos), up to 10 minutes and the Stream size limit. `video-start` / `video-done` in `/api/drama`, `dramaUploads/{id}` (TTL `expireAt`). | Not needed; scenes are optional beside a video |

An episode can mix: a video episode plays the video; others play their scenes.

## Where it is

| | |
|---|---|
| `/drama` | The feed: published series, newest first (`components/drama/DramaFeed.tsx`). Logo: `public/drama/`. |
| `/drama/<id>` | The player: full screen, one panel per scene, swiped up like Shorts; the episode's hook (cliffhanger) between episodes (`DramaPlayer.tsx`). A watch by anyone but the creator counts a view. |
| `/drama/studio` | Drop an idea, pick genre, language, episodes and the help level; the creator's own series (`DramaStudio.tsx`). |
| `/drama/studio/<id>` | The editor: characters (with a "look" for the pictures), episodes, scenes and lines; Ask Nana; Draw scene; Publish (`DramaEditor.tsx`). |
| `/api/drama` | Everything above goes through here (`app/api/drama/route.ts`). |
| `lib/drama.ts` | The pure rules: the series' shape and limits, cleaning, Nana's prompt and reply, merging by level, scene picture prompts. Tests: `npm run test:drama`. |
| `lib/drama-server.ts` | Firestore, Nana and Cloudflare. |

## How much Nana does (hybrid input)

| Level | What Nana does | What stays the creator's |
|---|---|---|
| `full` | Writes the whole series from the idea | Pictures stay with their scenes |
| `outline` | Characters, and each episode's title and hook | The scenes |
| `fill` | Only what's empty | Everything written |
| `polish` | Rewrites the lines and hooks | Characters, episodes, scenes |
| `none` | Nothing | Everything |

The level can be changed and Nana asked again at any time from the editor.

## Who pays

- **Words:** the creator's own connected AI account first (never metered), else #NotesApp's Pearl, paid from their Nana allowance and then
  Nana credit (`runAi` with the meter, as Nana's writing help). Up to 40 story calls a day per member on our account.
- **Pictures:** our Cloudflare Workers AI account (`CLOUDFLARE_AI_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` or `R2_ACCOUNT_ID`; model
  `DRAMA_IMAGE_MODEL`, default `@cf/black-forest-labs/flux-1-schnell`), kept in R2 under `drama/<series>/`. 24 a member a day
  (`dramaImageCounts/{uid}_{day}`). The token needs **Workers AI: Edit** to run image models (captions only needed Read): check it.
  Without the token the studio still writes stories and says pictures aren't switched on yet.

## Watching: parts, ads and unlocks (`lib/drama-unlock.ts`)

Every series is divided into 10 parts (fewer when it has fewer than 10 episodes; the remainder goes to the earliest parts).

- **Part 1 is free**, with no ads.
- **Later parts unlock episode by episode with short ads:** part 2 one ad an episode, part 3 three, part 4 six, then 10, 15, 21, 28, 36
  and 45 (part *p*, counting from 0, needs p(p+1)/2 ads an episode). An ad has to play for 5 seconds before it counts.
- **One new part a day by ads** (Lagos day). Episodes left in a part already opened today, or on earlier days, keep unlocking with ads.
  Parts open in order.
- Viewers must be signed in to unlock anything past part 1. The creator always sees everything.
- **Paying to unlock** an episode or a whole part (no ads, no daily limit) at the creator's prices (whole naira, up to ₦5,000; a part
  defaults to 80% of its episodes, and never costs more than its still-locked episodes one by one). Paid from **NotesApp Credit and
  Bonus Credits**, Bonus Credits first (owner, 2 Dec 2026). No card checkout here: members top up their wallet (/profile/wallet).
- **The creator's share:** `DRAMA_CREATOR_SHARE` (60%) of each unlock, into their wallet at once: the credit part as NotesApp Credit,
  the Bonus Credits part as Bonus Credits (90 days). Statement lines "NotesDrama earnings: <title>".
- **Referrals:** whoever invited the creator (`referrals/{creatorUid}`) earns `DRAMA_REFERRER_SHARE` (10%) of the creator's credit share as
  a `referralEarnings` entry with source `drama` (held 7 days, then cash or credit as usual), for 12 months from the invite. It comes
  out of NotesApp's 40%, not the creator's 60%. Bonus-Credits payments earn the inviter nothing (no real money came in).
  The inviter also earns 10% of the creator's monthly **ad share** (owner, 2 Dec 2026), again from NotesApp's part: `computeDramaAdShares`
  stores `inviterUid`/`inviterKobo` on the statement, and approving it (or rolling it over) in /admin/ad-share writes
  `referralEarnings/dramaad_{statementId}` (held 7 days). A withheld statement pays the inviter nothing.
- **Ad share for creators** (owner, 2 Dec 2026: "60% of adshares"): every unlock ad a viewer finishes (the server checks the 5 seconds)
  counts for the series' creator in `dramaAdViews/{day}_{creatorUid}` (`views`, `bySeries`); an ad for an episode that's already open
  doesn't. Admin → Ad share → Compute then makes `adShareStatements/{month}_{uid}_drama` (kind `drama`): the creator's views × the month's
  ad revenue per view × `DRAMA_AD_SHARE` (60%), reviewed, approved, held 30 days and paid to their bank like any ad share. The ad break
  also records the impression (and any click) under the `drama` placement, so advertisers and the month's revenue per view count it.
  No referral share on ad earnings (only on paid unlocks).
- Every paid unlock is kept in `dramaSales/{reference}` (buyer, creator, what was paid with what, both shares). Server only.
- The 60% / 10% are defaults set in `lib/drama-unlock.ts` and stated in the Terms (5h): change both together.
- Ads come from the `drama` placement in `lib/ads.ts`: picture adverts (Admin → Ads, or booked by advertisers) and video adverts
  (Admin → Content → NotesCube, `lib/video-ads.ts`), which play in Stream's player, muted until Tap for sound. The server only sends locked episodes' titles, never their scenes or video.
- `dramaUnlocks/{uid}_{seriesId}`: `ads{episode: count}`, `partsOpened{part: day}`, `paidEpisodes[]`, `paidParts[]`, `lastAdAt`.
  Server only.

## Episode list and analytics (owner, 3 Dec 2026)

**Episode list.** "☰ Episodes" on the series cover, and the ☰ button on every panel, open the list. Every episode is a tile marked with its part (P1–P10), and each tile shows where this viewer is with it:

| State | When |
| --- | --- |
| Watched (✓) | the viewer reached the episode's end |
| Started (▶, with a "Now" marker on the last one) | begun but not finished |
| Free or New | open and not watched yet |
| Unlocked (🔓) or Paid | opened by ads or by paying, not watched yet |
| Locked (🔒) | not open yet; the tile says what opens it (N ads, Tomorrow, Sign in) |

- Tapping an open tile jumps to that episode.
- Tapping a locked tile explains how to open it and offers Unlock now.
- The cover also shows "▶ Continue episode N".

**What counts as watching.**

- An episode counts as started when its first panel is in view, and as finished when its last panel (the hook) is in view. Each is sent to `POST /api/drama { action: "progress" }`.
- Signed-in members' progress is kept in `dramaProgress/{uid}_{seriesId}`.
- A guest's progress stays in their browser, and their plays are counted without saving who they are.
- The creator's own watching never counts.

**Analytics.** Creators see two pages:

- `/drama/studio/<id>/analytics` covers one series:
  - viewers, plays, the share who finished, unlocks, paying viewers and earnings;
  - a daily chart over 7, 30 or 90 days;
  - where viewers drop off, episode by episode, with the biggest drop called out;
  - each part's unlocks by ads and by paying;
  - money: credit and Bonus Credits split, unlock ads and ad share statements;
  - a table of every episode.
- `/drama/studio/analytics` shows all of a creator's series side by side.

The counts live in `dramaStats/{seriesId}`. They are updated as people watch, unlock and pay (`lib/drama-server.ts`).

## My list and Saved (owner, 3 Dec 2026)

"Both notescube and notesdrama should have saved that favorites and stores in my saved on both the app and notesapp."

- **＋ My list** on a published series (your own too, since 15 Dec 2026), or the **Save** bookmark on the player's rail under Share, keeps it: `POST /api/drama { action: "mylist", id, add }` → `setInList`. Signed out, the button opens sign-in.
- The list is `dramaList/{uid}_{seriesId}` (server only), up to 200 series. `GET /api/drama?id=` says `inList` for a signed-in viewer.
- `GET /api/drama?list=1` → `myList`: each series with when it was added and how far the member got (from `dramaProgress`). A series unpublished since is left out until it is back.
- `components/drama/DramaMyList.tsx` shows it two ways:
  - **NotesDrama:** a My list row above New series, with a progress bar on each poster;
  - **Saved** (`/saved` on the main site and the app): a NotesDrama section with Remove.

## The story rule (Nana-developed stories stay on NotesApp)

Owner, 2 Dec 2026: stories co-developed with Nana may not be used outside NotesApp, e.g. uploading the story concept to YouTube Shorts or
other drama-shorts apps. `NANA_STORY_RULE` (lib/drama.ts) is the wording members see; Terms 5h and the content rules carry the full rule.
- The studio shows the rule with a checkbox whenever Nana will help (idea with any help, or a story with fill/polish); the server refuses
  to create without `agree`, and `develop` refuses (428) on a series whose creator hasn't agreed yet. The editor asks once per series.
- The series records `nanaRuleAcceptedAt`, and `nanaAssisted: true` once Nana has written for it (server only). The editor shows
  "Developed with Nana: NotesDrama only".
- Enforcement is by report and review for now: unpublish, withhold earnings, suspend (Terms 5h). Stories written without Nana stay the
  creator's to use anywhere.

## Finished stories in prose (owner, 14 Dec 2026)

The owner pasted a whole episode into the idea box: it was cut to 1,500 characters and Nana wrote 4 scenes from it ("It only took 4 scenes
and trashed the rest"). Now:

- **The idea box never cuts.** Text that reads as a story (`looksLikeStory`) moves to "My finished story" with a note; an idea over 1,500
  characters is refused by the server with where to put it.
- **Prose is understood** (`lib/drama-prose.ts`, tests in `tests/drama/prose.test.ts`): each paragraph of telling becomes what we see
  (cut into panels of about 480 characters); each "quoted" speech becomes a line for whoever says it (named, "his mother said", "the
  conductor shouted", "she said" by who was just talked about), with the short speech tag kept on the line (`tag`) rather than shown;
  telling inside a speech paragraph becomes a Narrator line. A place-and-time line ("Yaba, Lagos. Morning.") starts a new scene. The cast
  is found from who acts and speaks, with full names, sex (titles and he/she) and age (Mama, Mrs, Chief: older; SS1–3, teens: young).
  Speakers can be wrong now and then: fix them in the editor's Who box (Narrator is a choice).
- **Limits are larger:** 160 panels an episode, 12 lines a panel, 700 characters a line, 900 of action, 24 characters. Nana still writes
  at most 8 scenes and 10 lines when she drafts, and "Polish the lines" only replaces a scene's lines when she returned as many as it had.


### Paste a full episode into an existing series (owner, 14 Dec 2026)

"Each episode should have a paste box": in the series editor every episode has **Paste full episode**. The pasted text (script or
prose, up to `DRAMA_SCRIPT_MAX`) goes through the same `parseScript` as "My finished story" with no Nana, in the browser
(`pasteEpisode` in `lib/drama.ts`): its scenes replace that episode's scenes (after a confirm when it had some), its episode title and
cliffhanger fill the episode's, new speakers join the cast with a guessed voice and age, and the series' title, logline, other episodes
and the episode's video stay. Nothing is stored until the creator presses Save. Pictures on the replaced scenes are dropped with them.

"NotesDrama analyses it and give you scenes breakdown, also allowing you to edit or add scenes or move scenes position and number": every
episode with scenes shows a **Scene breakdown** (opened by itself after a paste): each scene's place and time, a glimpse of it, who
speaks, its number of lines, and about how long the episode takes to listen to. Each row moves its scene up or down or to a chosen
number (`moveItem`), jumps to it for editing, or adds a scene after it; the scene cards have the same up, down and "+ Scene after".

## Listen mode: voices, sound and moving pictures (owner, 14 Dec 2026)

"Audio in English but should be able to pronounce African words", "sound effects and feeling", "male voice for male lines and female voice
for female lines. Young voice for youths and old voice for adults", and pictures that keep moving ("zoom in, zoom to right or left") while
a scene is read, then on to the next scene.

- **Voices** are the phone's or computer's own (Web Speech API): free, no account, nothing stored. A Nigerian English voice is used where
  the device has one (Microsoft's en-NG voices on Edge and Windows, for example), else the nearest English. `lib/drama-voice.ts` picks a
  male or female voice per character (the creator's choice in the editor, else a guess from the story and the name), sets pitch and pace
  by age (child, young, adult, older), and adds feeling from the speech tag and punctuation (whispered: softer, shouted: faster and
  higher). The narrator reads the setting and what we see. Two speakers of the same sex get slightly different pitches.
- **African words:** a built-in list of how to say common Nigerian (Igbo, Yorùbá, Hausa, Pidgin) and Swahili names, words and places for an
  English voice (`SAY_AS`), the creator's own list on top (editor: How to say words, `sayings` on the series), and tone marks taken off
  everything else. Add to `SAY_AS` when a common word is said wrong.
- **Sound** is made in the browser (Web Audio, no files): a bed for the place (see Scene themes below), short sounds the action names (horn, engine, knock, phone, camera, applause, door, bell, thunder) and a soft chord for the
  mood (warm, sad, tense). The creator can pick a scene's sound by hand.
- **Moving pictures:** the panel on screen zooms in, zooms out or pans left or right (by its place in the episode) for about as long as it
  takes to read, then Listen mode scrolls on to the next panel. Still for anyone whose device asks for less motion.
- **Watermark:** a see-through "NotesDrama" across the middle of every panel, videos included; it never takes a tap.
- A panel with a video (an episode or a scene clip) plays the video's own sound; Listen mode waits there until the viewer swipes on.
- **Sound on by default** (owner, 14 Dec 2026: "Series with audio should play audio automatically on default, except listener mutes then
  it can suggest a prompt to try non audio version"). A drama with scenes starts in Listen mode. Browsers only let a tap start sound, so:
  a viewer who tapped their way to the drama (the feed, a link inside NotesApp) hears it at once on most phones and computers; where the
  browser still holds sound back (a fresh tab, a link from WhatsApp, iPhones), a "Tap to listen" button shows and the first tap anywhere
  on the drama starts it (a swipe alone doesn't). Turning sound off with the 🔊 button offers "Read without sound" (captions only, kept
  in that browser as `notesdrama-sound = read`) or "Turn sound back on". Turning Listen on again clears that choice.
- **Studio voices later:** ElevenLabs could replace the device voices line by line behind the same choices (stored audio per line, made
  once by the creator). Not turned on: it costs money per character read (see the owner steps).


### Sound effects where the story calls for them (owner, 14 Dec 2026)

"One-off-effects like bike sound, car drive off or car parking, plane take off, door closing, gate closing, lightning, thunder,
clapping/applause, etc, that can be inserted where needed automatically": `cuesFor` (`lib/drama-voice.ts`) reads each sentence as it is
spoken and the player (`components/drama/dramaAudio.ts`) plays the sound at that sentence: car horn, engine, motorbike, car driving
off, car parking (then its door), plane taking off, knock, phone, camera, applause, door, gate (creak and clang), bell, lightning (then
thunder), thunder and footsteps. At most four a panel, each once. All made with Web Audio in the browser: no files, nothing to pay for.

Added the same day from a read of both of Adams's full series (`/mnt/project-files/notesdrama-series/`): police siren, gunshot, glass
breaking, generator starting, rain, storm wind, fire crackling, crying, market and crowd noise, danfo (diesel and horn), keke, church
bell, call to prayer (faint, far off), slap, wedding drums (talking drum and shekere) and a cock crow. Only narration triggers a sound
(a character saying "the police are coming" doesn't), and `cuesFor` drops words that name a sound without it happening: "no sirens",
"without a knock", "a voice like a church bell", "would have slapped", "shot at an angle" (a photo), "fired" (a job). Run against both
series, real sound moments are far fewer than plain mentions (gunshots almost never happen on the page), which is the point.

**Cock crow at dawn** ("scenes that show 4am to 5am or early in the morning will have it automatically"): `isDawn` sees a heading
between 4:00 and 6:30 a.m., or dawn, first light, daybreak, before sunrise or early morning in the heading or the scene's opening words,
and the player crows once as that scene starts. 36 scenes across the two series.

### Scene themes (owner, 14 Dec 2026)

"Would there be more scene themes that are needed to be created from the reads of both series? Add such and make them available for
authors to use." The bed under a scene, made in the browser. `bedFor` picks it from the heading and the scene's first words;
`sceneThemes` keeps it until the next heading (a storm or rain starting mid-scene takes over); the writer can pick any of them per scene
in the editor (the "pick for me" option says what it would choose), or No theme. Themes: street, crowd, water, rain, night, quiet room,
inside a bus or car (from before), and new: busy market, Lagos traffic (go-slow, horns), party/wedding/owambe (talking drum and
shekere), church (soft organ), mosque courtyard, hospital (monitor beep), office/bank/police station (air conditioning, typing),
court/Senate/big hall, airport (announcement chime, a jet far off), restaurant/bar/lounge (cutlery), village (birds, a hen), storm (rain,
wind, thunder), generator night, boat/creek (outboard engine) and kitchen (frying). The list lives in `BEDS` (`lib/drama-voice.ts`) and
`SCENE_SOUNDS` (`lib/drama.ts`); a test keeps them the same.

### Background music (owner, 14 Dec 2026)

"I have 2 African soundtracks on notesapp without voicing... can users be allowed to choose which part that plays on a loop with low
volume"; "On credits page, credit music used. So artist gets share"; "Any future artist or producer can also list their own sound track
or music and choose to make it available for notesdrama series".

- **Which songs:** NotesApp Sounds songs with `drama` (lib/songs.ts): the house instrumentals Highlife Beats 1 and 2, and any approved
  artist song whose artist ticks "Let NotesDrama writers use it as background music" in Your sounds (`setSongDrama`). The studio lists
  them from `GET /api/drama?music=1` (`listDramaMusic`).
- **The part that loops:** the writer picks a song in the editor's Background music, sets where the part starts and ends (at least 5
  seconds) and can play it. `series.music` = `{ song, from, to }`; on save the server fills title, artist, @username, file and length
  from the song (`resolveMusic`), so the page can't point it at another file. A song its artist stops offering stays on series that
  already use it. Listen mode plays the part again and again, quietly, and quieter still while a voice speaks.
- **Credit and the artist's share:** the cover and the end of the series ("Credits") name the song and its artist, linked to the song's
  page. A member turning on Listen mode in a published series counts one play of the song a day (`countDramaPlay`, source `drama`,
  "NotesDrama" in the artist's analytics), so it joins the monthly Sounds royalty split like plays on posts, moments, lives and Notes Life.

## Uploads in the studio (owner, 14 Dec 2026)

The creator can upload their own **cover** and a **picture for any scene** (JPEG, PNG, WebP, AVIF or GIF up to 10 MB, made smaller in the
browser), and a **short clip for any scene**, beside the episode video; and **delete** any of them. `image-start` (a 5-minute upload address
for `drama/<series>/up-….<ext>` in R2) → the browser PUTs the file → `image-done` checks it arrived and sets it; `media-remove` takes a cover,
scene picture, scene clip or episode video off and deletes the file. Replaced files are deleted too, and deleting a series deletes its own
pictures and videos. Saving can't point a scene at any picture the series didn't already have. The cover is the creator's own
(`coverMine`) until they delete it, else the first scene picture or episode video's first frame.

## Seasons (owner, 14 Dec 2026)

"Make them in seasons… runaway has 7 seasons and beggars has 5 seasons." A series is one Firestore document (12 episodes, about 900 KB),
so a long drama is a show of seasons. Season 1 is an ordinary series; each later season is another series of the same creator's with
`seasonOf` (Season 1's id) and `season` (2–20), set in the editor's Season box (`setSeason`, POST `action: "season"`).
- Viewers: the player shows Season 1, 2, 3… chips (published seasons only; the creator also sees drafts) and, after a season's last
  episode, a link to the next season (`seasonsOf` in `watchSeries`).
- The feed and the published list show Season 1 only (`listPublished`, `lib/feed-mix-server.ts`).
- Each season keeps its own parts and unlocks (its first part is free), its own cover, views and analytics.
- Deleting Season 1 leaves the later seasons as dramas of their own.
- A later season waits on the earlier ones (Adams, 14 Dec 2026: "one must have unlocked all previous episodes in previous series of
  that same series if it has more than 1 series"). Its first episode stays open as a taster (`SEASON_TASTER_EPISODES` in
  `lib/drama-unlock.ts`; set it to 0 to lock that too); every other episode shows "Finish Season N first" with a link to it until every
  episode of every earlier published season is open for that viewer (free, by ads or paid). `seasonGate` in `lib/drama-server.ts`
  works it out in `watchSeries`, and `watchedAd` and `paidUnlock` refuse with 409 while it holds. The creator is never held back.
- The home page (Adams, 14 Dec 2026): a drama with more than one season shows "N seasons" on its card and a row of every season's cover
  under the grid (`seasons` on the card from `listPublished`, published seasons of the same creator only).

### Seeding a show (Admin → Content → NotesDrama → Seeds)

"Make the seed happen from admin dashboard when I login @emmanuel" (owner, 14 Dec 2026). `lib/drama-seeds.ts` lists the shows
(Beggars Would Ride, 5 seasons; The Runaway Arrangement, 7), their writer (@emmanuel), genre, logline and background music. The words
are never in this public repository: on `/admin/drama` a super admin picks the season files (`<show>-season-01.txt`, one season of
"Episode N: Title" episodes each) and season covers (`<show>-cover-season-1.jpg`), or one zip of them; the page reads a zip itself.
`POST /api/admin/drama-seeds` (`lib/drama-seeds-server.ts`) then, per season in order: lays the text out word for word (refused if under
97% of its words land, or it's over a series' size), writes `dramaSeries/<show>-s<n>` owned by the writer with `seedKey`, links Season 2
onward to `<show>-s1`, and publishes it if ticked; then the cover goes up like the editor's (`imageStart`/`imageDone`), skipped when the
same picture (`seedCover`, its SHA-256) is already there. Seeding again rewrites the same seasons, keeping views, prices, publish date
and any voice, role, look or age the writer set for a character. The writer's older series with the show's title (not seeded) are
listed, and deleted after seeding only when the admin ticks the box.

## The author card (owner, 14 Dec 2026)

"Clicking author's name on the notes drama should open a short profile and link to NotesApp profile as well as show author's avatar
and badges while listing other series by the author." In the player, "by <name>" is a button that opens a sheet
(`components/drama/DramaAuthorCard.tsx`): the creator's picture, name, the same badges NotesApp shows beside every name (looked up by
@username through `/api/public/badges`), a short bio, **View NotesApp profile** (`/u/<username>`) and their other published dramas,
Season 1s only. Data: `GET /api/drama?author=<ownerUid>` → `dramaAuthor` in `lib/drama-server.ts`. It returns only what the public
profile shows; a suspended account shows its name and dramas only; a creator with no published drama has no card except for themselves.

## How to say words (Adams, 15 Dec 2026)

"Every scene should have how words are pronounced because it pronounce uni-lag as spelt instead of uniy-lag. Same with agbada." Three
lists, read aloud only (the words on screen never change): our built-in list (`SAY_AS` in `lib/drama-voice.ts`: common Nigerian names,
places, clothes, food, and universities said as words like Unilag), the series' list (`sayings`, up to 60, the editor's "How to say
words"), and each scene's list (`scene.sayings`, up to 20, "How to say words in this scene"). In `panelScript` the scene's list beats
the series' list, which beats ours. Seeded shows carry a first list of their names and words (`sayings` in `lib/drama-seeds.ts`), for
Adams to check; seeding again adds it and keeps any word the writer changed, and keeps each scene's own list.

## Editing on a phone (Adams, 15 Dec 2026)

Each line in the editor shows who says it and Remove on one row, and the line under them, on a phone (one row on wider screens).
Removing a line, scene, character, episode or word shows an Undo bar for 15 seconds that puts it back where it was.

## Reactions and comments (Adams, 14 Dec 2026)

"There should be likes, reaction comments on this cover page as well as on each episode." The cover page (ep 0) and each episode
(ep 1…) have a bar: ❤️ Like, React (❤️ 😂 😮 😢 😡 🔥, one per person per page; the same again takes it back) and Comments, a sheet with
replies one level deep. Rules (`lib/drama-reactions.ts`, `lib/drama-reactions-server.ts`, `/api/drama/reactions`): signed in, not a child
profile, not suspended, no block either way; a teen writer hears only from people they follow; commenting needs a verified email and
goes through the content checks (kind `drama_comment`). The writer gets one bell per person per page for a reaction and one per comment;
a reply bells the person replied to. The comment's author or the writer can take a comment down. Data: `dramaReactions/{seriesId}` (cover)
and `dramaReactions/{seriesId}_e{N}` hold the counts; `dramaReacts/{uid}` and `dramaComments/{id}` under them. Server only.

## Profile tabs (Adams, 14 Dec 2026)

A profile has NotesDrama, ClockIt-Na and NotesCube tabs, each shown only when the member has something there: published dramas
(`GET /api/drama?username=`, `dramaAuthorByUsername`), ready ClockIt-Na videos (with Media on), or NotesCube channel videos. NotesDrama and
ClockIt-Na (with Media on) are also in More from NotesApp and Add a shortcut (`lib/account-menu.ts`).
The All tab (Adams, 15 Dec 2026: "all is supposed to show all not only posts") also shows the first few dramas, NotesCube videos,
ClockIt-Na videos, courses and events, each with See all. NotesCube lists only public videos that have finished processing.

## Men's voices (Adams, 14 Dec 2026: "the male voice just looks like a female voice that is tweaked")

Listen mode reads with the device's own voices (Web Speech). Chrome on Android gives one voice per language with no man or woman in its
name, so with no man's voice the old code lowered a woman's voice a lot, which sounded tweaked. Now `lib/drama-voice.ts` knows more men's
voices by name (Microsoft Guy, Davis, Tony, Andrew…, Apple Reed, Eddy, Ralph…, Android's male voice codes), prefers a voice of unknown sex
over a woman's for a man, keeps pitch changes small (-0.12 for men), and the player says once when the phone has no man's voice. Edge or
Chrome on a computer and iPhones have real men's voices.

The real fix is audio made once per episode and stored in R2, which costs money and is not on. Prices read 14 Dec 2026, at about 25,000
characters an episode (both shows are about 3 million characters): Google Cloud Text-to-Speech WaveNet or Standard $4 per million
characters with 4 million free a month (about $0.10 an episode, both shows inside one month's free tier; needs a billing account),
Neural2 $16 (about $0.40), Chirp 3 HD $30 (about $0.75); ElevenLabs about $0.08 per 1,000 characters (about $2 an episode) or $0.04 for
Flash (about $1).

## Listen time (Adams, 15 Dec 2026: "each series and episode should display total Listen time")
- `episodeListenSeconds` and `seriesListenSeconds` (lib/drama-voice.ts) add up `readSeconds` of every scene's script, the same pace Listen mode reads at (about 14 characters a second, plus the pauses). An episode with an uploaded video counts 0, because it plays the video. `listenTime` shows it as "under 1 min", "32 min" or "3 h 41 min".
- The watch page gets `listen` (one value per episode) from the server, because locked episodes reach the page empty. Cards (`toCard`), seasons (`seasonsOf`) and the home page's season covers carry `listenSec`.
- The sound button sits under the close button: "Listen On 🔊" while voices read, "Listen Off 🔇" otherwise. The episode's reaction bar moved below it.

## Sharing and link previews (Adams, 15 Dec 2026)
- The reaction bar on the cover and on each episode has a Share button (ShareMenu): Share to Moments, Share to Journals (share kind `drama`, id `<series>` or `<series>~<episode>`), another app and Copy link. An episode's link is the series' address with `?ep=<n>`, and the player opens on that episode.
- Link previews come from `lib/share-preview-server.ts`: the series' or episode's title, its logline and its cover (sent through Next's resizer so WhatsApp takes it). A draft gets the plain NotesDrama card. NotesCube watch pages and ClockIt-Na's `?v=<post>` use the same helper.
- Early morning scenes play `public/drama/sounds/rooster.mp3` (Adams's recording) in place of the made cock crow; until it has loaded, or if it can't, the made one plays.
- Fixes (Adams, 15 Dec 2026: "Share buttons are there but doesn't share anywhere"): the ShareMenu sits at z-[145], above the player (z-[100]), comment sheets (z-[120]) and calls (z-[130]); its sign-in prompt and Moments sheet at z-[150]. On a host that isn't the main or app site (`shareAway` in `lib/host.ts`, e.g. cube.<domain>), Share to Moments or Journals goes to `/share` on the main site so the item isn't lost on a redirect. Share to Moments shows only while `NEXT_PUBLIC_MOMENTS_LIVE` is "true".
- Reactions, comments and Share now show on every scene of an episode and on its video, not only on the last scene.

## Episode covers (Adams, 15 Dec 2026: "Episodes do not have anywhere to generate or upload image for episode cover")
Each episode can carry `cover` (an https address), `coverMine` (our own R2 file) and `coverPrompt`. The editor's row under the episode title uploads one (media target `episode-cover`), draws one with Nana (`{action:"draw", episode, cover:true}`, `drawEpisodeCover` in `lib/drama-server.ts`, prompt from `episodeCoverPrompt`), or deletes it. Saving keeps only covers the server already holds; a reseed keeps them; a replaced or deleted cover's file is removed when nothing else uses it. The cover shows on the episode list (dimmed while locked), behind a scene without a picture, and as the picture of that episode's share link.

## Handing a series over (Adams, 15 Dec 2026: "Build way to hand over")
- In the studio, Hand over on a Season 1 offers it, with all its later seasons, to a member by @username (`lib/drama-handover-server.ts`, `dramaHandovers/{seriesId}`, server only). The member gets a bell and sees the offer at the top of their studio with Accept and Decline. Nothing moves until they accept. An offer lasts 14 days, and the writer can cancel it.
- On accepting, every season's `ownerUid` and `ownerName` change in one transaction and `handedOver` keeps who handed it over and when. The studio, the author card, analytics and every unlock paid from then on go to the new writer; what was already earned stays with the writer who earned it.
- Only an adult account can take a series over (not a teen or child profile), and never a suspended one. A seeded drama that has been handed over is not reseeded (the seed refuses another member's series).
- Writing together on one series (co-authors) is still on the 2027 roadmap.

## The player's rail and auto unlock (Adams, 15 Dec 2026: "below the volume toggle, we can have comment icon, beside it reaction button. Below it; auto unlock 🔓 toggle on and off and share button")
- While an episode's scene, video or end is in view, one rail sits under Listen On/Off (`DramaReactionBar rail`): 💬 Comment and React (❤️ is the first choice in its picker) on the first row, Auto unlock and Share on the second. It is for the episode in view and replaced the bar on each scene. The cover keeps its own bar; the cover, the lock and the series' end are `data-away`, so the rail hides there.
- Auto unlock is off until the viewer turns it on (signed in, while an episode is still locked); turning it on asks once and says what it does. It is kept per device (`localStorage` `notesdrama-auto-unlock`). With it on, when the lock comes into view (or Listen mode finishes the last open panel, which then scrolls to the lock and keeps listening), the episode unlocks without the usual question: paid at the episode price from NotesApp Credit (Bonus Credits first) when paying is open (`paidLive`), otherwise its next ad starts. Each episode and each ad is tried once per visit, so a refusal (say, too little Credit) shows its message and doesn't repeat. A season lock or a sign-in lock is never skipped.

## Withdrawn stories

Yolo Yolo centres on the sexual abuse of a 16-year-old, so NotesDrama doesn't carry it in any form, rewritten or not. `lib/drama-withdrawn.ts`
matches it by title (any case, spacing or season). Such a series reads as a draft, opens for no one (its creator included), isn't listed,
can't be shared, edited, published, handed over or made again, and its creator can only delete it from their studio.

The player's rail shows only on a published drama. Until the reaction counts load it still shows; Comment and React say they're loading.
### When the rail shows (15 Dec 2026)

Adams saw no rail on a playing, published episode. The rail now shows on every scene of a published drama as soon as it's in view: the
player reads the episode in view from the scroll position as well as from the visibility observer, and the rail no longer waits for the
reaction counts. Those are tried three times (now, after 2 and after 6 seconds); until they come, Comment and React say they're loading,
and if all three fail they say so. Share and auto unlock work either way.

The real reason it stayed hidden after that: the rail's box had both "absolute" (from the player) and "relative" (its own). Tailwind
writes .relative after .absolute, so the rail was laid out under the whole player, off the screen. The episode bars before it had the
same fault. A bar now takes "relative" only when the caller doesn't place it (lib/drama-reactions.ts barPosition).

On the creator's own draft the rail shows too (`draft` on DramaReactionBar): Comment, React and Share each say to publish first, since
nobody else can see a draft.

## Home, Discover, Library and Me (Adams, 17 Dec 2026: sample looks for NotesDrama)

Adams sent screenshots of another short-drama app as sample looks. We took the layouts and features only: no names, logos, artwork or
show titles from them; everything is NotesDrama's own colours and our own dramas.

- **Tab bar** (`components/drama/DramaNav.tsx`) along the bottom of Home, Discover, Library and Me: Home, Discover, Create (the studio),
  Library, Me. On `drama.<domain>` the pages are `/discover`, `/library` and `/me` (middleware.ts); on the main site `/drama/…`.
- **Home** (`DramaHome.tsx`): search (title, logline, writer, genre and tags, every word, accents ignored), then tabs:
  - *For you*: a hero carousel of the week's most-watched (Play, ＋ My list), Continue watching (from history, with the episode and how
    far), Top 3 this week (big numbers), Popular this month, New releases, then every series as before (with the seasons rows).
  - *Top charts*: Today, This week, This month, All time, ranked by plays (`dramaStats.days.<Lagos day>.plays`; all time: `plays`).
    #1 gets a big card; ties go to the newer series; series with no plays still show after the rest.
  - *New*, *Categories* (a tile per genre, then a genre's series with a language filter) and *Made with Nana* (`nanaAssisted`).
  - No adults' tab: NotesDrama stories stay fit for teenagers, and there are child accounts.
  - A small bar along the bottom resumes the last unfinished drama (× hides it for the visit).
- **Credit balance**: signed in, the header shows NotesApp Credit plus Bonus Credits (`/api/wallet?brief=1`) and opens the wallet, in
  place of the sample's coins. Hidden when the wallet isn't open.
- **Discover** (`DramaDiscover.tsx`): one drama a screen, swiped up: poster, logline, title, genre, language, plays this week; Save,
  Share and Details on the side; Watch episode 1.
- **Library** (`DramaLibrary.tsx`): Saved (My list, with Remove) and History (newest first, with how far and when), each with a search.
  Empty, it says so and shows Trending this week.
- **Me** (`DramaMe.tsx`): the member, their Credit with Top up and Wallet, History, Saved, Invite friends (`/profile/referrals`), My
  series, Analytics; settings kept on the device: reading speed (0.75x to 1.5x), start with sound, captions while listening, play the
  next episode, and the language shown first on Home and Discover; then Help, Contact, Content rules, Terms and Privacy. Changing or
  deleting the account stays on #NotesApp's account page.
- **Player**: a **Details** sheet (the ☰ button and a Details button on the cover) with the poster, genre, views, reactions and saves on
  top and three tabs: Episodes (the tiles, five a row, with the seasons as ranges), Synopsis (logline, the creator's tags, language,
  writer, date, music) and More like this (same genre or shared tags; the week's most watched when nothing is close). A **⋮ menu**
  beside ☰: reading speed, captions while listening, play the next episode, details, share the episode in view, and Report a problem.
  A report goes to the review queue as a report of the writer (`/api/reports`, kind `person`), with the series and episode attached.
  The rail under Listen (PR 444) is unchanged.
- **Tags**: a series may carry up to 6 tags of 24 characters (`tags`, studio → Tags); search and More like this use them.
- **Saves**: `dramaStats.saves` counts viewers who have the series on My list now (up on add, down on a real remove).

Settings keys (`localStorage`): `notesdrama-speed`, `notesdrama-captions`, `notesdrama-autoplay`, `notesdrama-lang`, and the player's own
`notesdrama-sound`. The sample's video quality and subtitle-language rows aren't built: our episodes have one quality, and translations
are still to come. Its rewards tab isn't either.

API: `GET /api/drama?home=1` (the feed with each drama's chart plays and saves, cached a minute) and `GET /api/drama?history=1` (the
signed-in member's history, from `dramaProgress` by `uid`; no new index).

## Data

`dramaSeries/{id}`: `ownerUid`, `ownerName`, `idea`, `assist`, `status` (draft | published), `title`, `logline`, `genre`, `language`,
`tags[]?`, `characters[{ name, role, look, voice?, age? }]`, `episodes[{ title, hook, video?, scenes[{ setting, action, lines[{ who, text, tag? }], image?,
imageMine?, imagePrompt?, video?, sound? }] }]`, `sayings[{ word, say }]?`, `cover`, `coverMine?`, `views`,
`createdAt`, `updatedAt`, `publishedAt`. Server only in `firestore.rules`. Index: `status` + `publishedAt` desc.
Episodes may carry `video` (a Stream id, set by the server only). `source`: idea | story | video.
Limits: 12 episodes, 160 scenes (panels) an episode, 12 lines a scene, 24 characters, 60 sayings, under 900 KB a series, 50 series per
member. `dramaUploads/{id}` also holds picture uploads (`kind: "image"`), with the same `expireAt` TTL. No new indexes or rules.

## Owner steps

1. `firebase deploy --only firestore` (rules for `dramaSeries`, `dramaImageCounts`, `dramaUploads` and `dramaUnlocks`, the feed index and the
   `dramaUploads.expireAt` TTL; until the index is built the feed errors).
3. **The address:** add `drama.naapp.tech` (and `drama.notesapp.name.ng`) to Vercel → Domains (the CNAME it shows), and to Firebase →
   Authentication → Authorised domains so sign-in works there.
4. **Video episodes** use `CLOUDFLARE_STREAM_TOKEN` (already set for courses and Media). Stream storage is billed by minutes stored:
   watch it in /admin/stream. Drama videos aren't watermarked yet and don't count against members' Media video limits (owner's
   decision, 2 Dec 2026).
5. **Paid unlocks** are on (`DRAMA_PAID_UNLOCKS_LIVE`), at a 60% creator share by default: change `DRAMA_CREATOR_SHARE` and Terms 5h
   together if you want another split.
2. Check the Cloudflare token can run Workers AI image models, and that `NEXT_PUBLIC_R2_PUBLIC_URL` is set (it is for media).

## Not built yet (next steps)

- **Studio voices** (ElevenLabs, when the credits arrive): recorded audio per line in place of the device's voices (Listen mode is built).
- **Writing a drama together (planned for 2027, owner, 14 Dec 2026):** co-writers invited to a series, credited on it and its
  author card, with a share of what it earns, like journal co-authors (`lib/coauthors-server.ts`). Also on `/roadmap`. Today a series has one creator.
- **Translations:** Nana translates the lines into the other languages; the player picks the viewer's.
- Moderating published series: viewers can report one from the player's ⋮ menu (it reaches the review queue as a report of the writer); Admin still unpublishes by editing the document. Follows.
- Paying to unlock by card (today: wallet only).
- Moving a scene keeps its picture only if it stays at the same place; reordering scenes is not in the editor yet.
