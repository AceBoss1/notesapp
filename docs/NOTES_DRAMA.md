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
  defaults to 80% of its episodes). The buttons show, but payment is off (`DRAMA_PAID_UNLOCKS_LIVE = false`) until the owner sets
  the creator / NotesApp split.
- Ads come from the `drama` placement in `lib/ads.ts`. The server only sends locked episodes' titles, never their scenes or video.
- `dramaUnlocks/{uid}_{seriesId}`: `ads{episode: count}`, `partsOpened{part: day}`, `paidEpisodes[]`, `paidParts[]`, `lastAdAt`.
  Server only.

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
5. **Paid unlocks:** set the creator / NotesApp split, then turn on `DRAMA_PAID_UNLOCKS_LIVE` in `lib/drama-unlock.ts` and wire checkout.
2. Check the Cloudflare token can run Workers AI image models, and that `NEXT_PUBLIC_R2_PUBLIC_URL` is set (it is for media).

## Not built yet (next steps)

- **Voices** (ElevenLabs, when the credits arrive): a voice per character, audio per line, played in the player.
- **Translations:** Nana translates the lines into the other languages; the player picks the viewer's.
- Reporting and moderation of published series (today: Admin can unpublish by editing the document); likes, follows, comments, share cards.
- Paying to unlock: checkout and the creator's share, once the owner sets the split.
- Deleting a series doesn't yet delete its Stream videos or R2 pictures.
- Moving a scene keeps its picture only if it stays at the same place; reordering scenes is not in the editor yet.
