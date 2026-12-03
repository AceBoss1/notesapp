# NotesDrama

Short drama series for phones, made with as much or as little help from Nana as the creator wants. Asked for by the owner on
2 December 2026 ("our own version of YouTube shorts, more like drama shorts … hybrid input, AI can assist at any level"). This is the
**scaffold** (v0.211.0): the story studio, the feed and the player. Voices and translations come later.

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
| **Finished story** | Pasted text is laid out word for word by `parseScript` (`lib/drama.ts`): `Episode 1: Title`, `Scene: …` / `INT.` / `EXT.`, `NAME: line`, `Hook: …`, `Title:` / `Logline:`; the rest is action. Free and instant. | Only if asked: fill the gaps or polish the lines. Never a rewrite from scratch. If Nana is busy, the story is still saved as written. |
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
- Ads come from the `drama` placement in `lib/ads.ts`. The server only sends locked episodes' titles, never their scenes or video.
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

- **＋ My list** on a published series (not your own) keeps it: `POST /api/drama { action: "mylist", id, add }` → `setInList`. Signed out, the button opens sign-in.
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

## Data

`dramaSeries/{id}`: `ownerUid`, `ownerName`, `idea`, `assist`, `status` (draft | published), `title`, `logline`, `genre`, `language`,
`characters[]`, `episodes[{ title, hook, scenes[{ setting, action, lines[{ who, text }], image?, imagePrompt? }] }]`, `cover`, `views`,
`createdAt`, `updatedAt`, `publishedAt`. Server only in `firestore.rules`. Index: `status` + `publishedAt` desc.
Episodes may carry `video` (a Stream id, set by the server only). `source`: idea | story | video.
Limits: 12 episodes, 8 scenes an episode, 10 lines a scene, 8 characters, 50 series per member.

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

- **Voices** (ElevenLabs, when the credits arrive): a voice per character, audio per line, played in the player.
- **Translations:** Nana translates the lines into the other languages; the player picks the viewer's.
- Reporting and moderation of published series (today: Admin can unpublish by editing the document); likes, follows, comments, share cards.
- Paying to unlock by card (today: wallet only).
- Deleting a series doesn't yet delete its Stream videos or R2 pictures.
- Moving a scene keeps its picture only if it stays at the same place; reordering scenes is not in the editor yet.
