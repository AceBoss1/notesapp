# 👌 ClockIt-Na

Asked for by Adams on 11 Dec 2026: "a tiktok version with FYP that scrolls with playing to end of sliding the screen to play next ... should
have remix, should have a creation studio like new moments but better ... should be viewed from trending/explore/my profile".

ClockIt-Na is a way of watching and making **Media videos** (`docs/MEDIA.md`), not a new kind of post. Every ClockIt is a `mediaPosts`
video, so the NotesApp mark, plan limits (videos a week, longest video), audiences, teen rules, likes, remix, shares, gifts, downloads,
blocks and reports all work exactly as they do on Media. This is Media's planned phase M2 (the vertical feed), with comments on videos (Adams, 11 Dec 2026: "include now").

## Watching (`/clockit`)

- `app/(main)/clockit/page.tsx` → `components/clockit/ClockitFeed.tsx`: a full-screen overlay (520 px wide on a computer), one video at
  a time. Each video plays to its end and the next one comes up by itself (switch off in More: "Play the next video by itself", kept on
  the device with the sound setting, `clockit:prefs` in localStorage). Swipe or ↑ ↓ / j k / Page Up / Page Down to move.
- `components/clockit/SwipePlayer.tsx` is the reusable vertical pager (scroll snap, tells its parent which item is on screen, draws
  only the items near it). It is meant to be shared with the profile-videos swiping that is a separate task.
- `components/clockit/ClockitVideo.tsx`: Stream's iframe player driven by its SDK (play, pause, `ended`), with a progress bar and a
  fallback timer when the SDK can't load.
- Query: `?feed=foryou|following|trending`, `?days=1|7|30` (Trending), `?u=<username>` (one creator's videos, from their profile),
  `?v=<post>` (open on that video). The address follows the video on screen, so it can be shared.
- Rail: the creator (with + to follow), Like (the ❤️ Media reaction), Comments (the sheet below; hidden when the creator turned
  comments off), Remix (`/clockit/create?remix=<post>`), Share (the Media share
  menu), More (Not interested, auto-next, Copy link, the creator's Media, gifts, block and report).

## The feeds (`lib/clockit.ts`, `lib/clockit-server.ts`, `GET /api/clockit`)

- **For you**: the newest 400 ready videos for Everyone (`POOL_SIZE`), minus teens' and the ones you marked Not interested (your own public videos stay in and say "Your video"),
  ranked by `forYouScore`: engagement per view (watched to the end 3, gift 3, remix 2.5, share 2, comment 1.5, reaction 1) × a 48-hour
  half-life × 2.5 for people you follow, then at most 2 in a row from one creator (`spreadCreators`). Each video says why it was picked.
- **Trending**: the same pool within 1, 7 or 30 days, by engagement with a small boost for reach (`trendingScore`).
- **Following**: videos by people you follow (any audience you may see), newest first. Needs sign-in.
- **Creator** (`?u=`): one member's videos you may see, newest first.
- Pages of 8 (`?cursor=`), visibility checked per video with `relationOf` and `mediaVisible` (blocks, followers/subscribers, teen mode).
- `GET /api/clockit/shelf?days=` gives up to 12 trending tiles for Explore and Trending (`components/clockit/ClockitShelf.tsx`).
- **Watched to the end:** `POST /api/media/posts/<id>` `{action:"complete"}` (`completeMediaPost`) counts once per signed-in viewer
  (not the owner) in `mediaPosts/<id>/views/<uid>.completed` and `completeCount` on the post.
- **Not interested:** `POST /api/clockit` `{action:"not-interested", id, on}` keeps up to 500 post ids in `clockitPrefs/<uid>.hidden`
  (server only; deleted with the account).
- **Saved (15 Dec 2026):** the bookmark on the rail, `POST /api/clockit` `{action:"save", id, on}`, keeps up to 500 post ids (newest last) in
  `clockitPrefs/<uid>.saved` (server only, removed with the account). `GET /api/clockit/saved` → `{ ids, videos }`: every id for the rail, and tiles
  for Saved (/saved → 👌 ClockIt-Na, components/saved/SavedClockit.tsx) checked like the feed. No new index or rule.

## Sponsored slides (`lib/video-ads.ts`, Adams, 19 Dec 2026)

After every `CLOCKIT_AD_EVERY` (5) videos in For you, Following and Trending, one advert with the `clockit` spot (`lib/ads.ts`): a video
advert (uploaded on Admin → Content → NotesCube with the ClockIt-Na spot ticked) plays to its end, a picture advert stays
`CLOCKIT_PICTURE_SEC` (6) seconds, and either can be swiped past. Never first, never after the last video loaded, never in one creator's
own videos. Impressions and clicks go to `/api/ads/track` like every advert; Admin → Ads can switch the spot off.

## Suggested accounts (`lib/suggestions*.ts`, Adams, 24 Dec 2026)

One slide a day in For you, after the 8th video (`PEOPLE_AFTER`; last in a shorter feed that has ended), and the whole Following tab while
it is empty. `components/people/SuggestedAccounts.tsx` (`look="clockit"`) is the list, made to be reused under a list of followers. The
slide is asked for once someone is 3 videos in, goes in only while its place is still ahead of them, moves on after 15 seconds unless
touched, and is remembered per device (`clockit:people-slide`).

- **The same picks for the feed and NotesCube** (`GET|POST /api/suggestions`): a pool of creators with public ClockIt-Na or NotesCube
  videos, shared by everyone and rebuilt at most every 3 hours (`statCache/suggestPool`, about 320 video reads), then the member's own
  ties: who follows them, who the people they follow also follow (30 people, 200 follows), NotesCube history (30, not while paused),
  ClockIt-Na saves, and a count of videos watched to the end kept on the device (`clockit:watched:<uid>`). The browser keeps an answer an
  hour, and asks only when a card is near the screen (the feed asks at once when signed in, so Who to follow can leave blocked people
  out). Signed out: what's popular, kept by the CDN.
- **Never suggested:** blocked either way, suspended, child profiles, teen mode, kept off lists, already followed (or subscribed to).
  Accounts and videos are read again for each answer. "Followed by @x" obeys both sides' list switch. Phone contacts are never read.
- **✕** keeps up to 300 ids in `clockitPrefs/<uid>.notSuggested`. No new index or rule.
- Tests: `test:suggestions`, `test:suggestions-server`.

## Lives and highlights (Adams, 19 Dec 2026)

Every live goes out to ClockIt-Na unless its host unticks it in the setup's "Where it goes out", and a recorded one leaves a 45-second
highlight here that ends with "Watch the full live on NotesCube". How it works: `docs/CUBE_LIVE.md` → ClockIt-Na.

## Making (`/clockit/create`, `components/clockit/ClockitStudio.tsx`)

- **Record:** camera (front or back) and microphone (kept separately, so flipping keeps the sound; Mic off mutes it) drawn onto a
  720×1280 canvas at 30 fps with the look (`LOOKS`, a canvas filter) and a line of words (`TEXT_STYLES`, top / middle / bottom) on every
  frame; `MediaRecorder` records the canvas. Tap to record, tap to pause: clips add up to the plan's longest video (`recordLimit`), then
  it stops. Timer 0 / 3 / 10 seconds. A chosen NotesApp Sound plays while recording (headphones advised).
- **Upload:** an MP4, WebM or MOV up to the plan's length. With no look and no words it is sent as it is; otherwise it is played
  through once onto the canvas (sound through an `AudioContext`) and that recording is sent.
- **Review, then details:** caption, NotesApp Sound, remix card ("Not a remix"), who can see it, and the Comments / shares and
  remixes / gifts / downloads switches. Posting uses the usual Media video route (`/api/media/video`, Stream, `/api/media/posts`);
  recordings say 720×1280 so Stream lays the 9:16 mark.
- Signed out → sign in; a plan without videos, a used-up week or Stream switched off → a short note and See plans.
- **Subtitles** (v0.271.0; Adams, 19 Dec 2026: "momemts have awesome subtitle that I want on ClockIt-Na as well"): the Moments
  captions (`docs/MOMENTS_TIDY.md`, `lib/moments-tidy.ts`), offered on the details screen when Moments captions are switched on
  (`GET /api/moments/captions`). The video's sound is read on the device (`readSound`) and sent a piece at a time to the same speech
  route (`POST /api/moments/captions`, counted with Moments in `momentCaptionUse`, nothing kept), up to `CLOCKIT_CAPTION_WORDS` (1,600
  words, about 10 minutes). **Check subtitles** shows the video with them on, every line to tap and fix, the look (Clean, Bold word,
  Colour word) and the place (`components/clockit/ClockitSubtitles.tsx`). They go on the post as `captions` (`MediaPostDoc`), cut to the
  video's length and checked with the caption (content checks); `PATCH /api/media/posts/<id>` with `captions: null` takes them off.
- **Watching subtitles:** the feed draws the line being said with `CaptionOverlay`, its word marked, from the Stream player's
  `timeupdate`, between the left edge and the rail and above the caption (`subtitleBox` in `ClockitVideo.tsx`). They follow the
  viewer's caption settings (`lib/caption-prefs.ts`: Show captions, size, colours, font, place). More has Subtitles on/off, Subtitle
  size and style, and, on your own video, Remove subtitles from this video. The Media viewer doesn't draw them yet.

## Original sounds (`lib/original-sounds*.ts`, `lib/sound-print*.ts`; Adams, 19 Dec 2026)

"Can audios posted first by a creator on ClockIt-Na be tagged original and added to NotesApp sounds as the first uploaded own with link
for claim/removal by whoever actually owns it in future. That way other creators can reuse just the audio."

- **Who gives a sound:** a video for Everyone with its own sound (no NotesApp Sound), shares and remixes allowed, by a creator who isn't a
  child or in teen mode (`originalEligible`), at least 3 seconds long. The studios say so under the shares switch. Pictures don't.
- **The print:** before posting, both studios read the video's sound on the device (`printOfVideo`: `decodeAudioData`, mono, the first two
  minutes) and send a print (24 bits every 32 ms from 25 bands, `lib/sound-print.ts`) and 90 lookup keys with the post (`soundPrint`,
  `soundKeys`, or `silent`). Stored on the post as `osPrint`/`osKeys`/`osSilent` until settled. A browser that can't decode sends none:
  the video still gives its sound, without the copy check.
- **When the video is ready** (`refreshVideo` → `startOriginalSound`): the print is looked up in `soundPrints` (array-contains-any on
  `keys`, then a full comparison, `comparePrints`; same audio = at most 30% of bits differ). A match links the post to that sound
  (`originalSound: { state: "matched", soundId }`, its sound line says the first creator). Otherwise Stream is asked for the audio as an
  M4A (`POST /stream/{uid}/downloads/audio`) → `extracting`, `osPending`.
- **The media cron** (`sweepProcessingVideos` → `stepOriginalSound`): once Stream's M4A is ready it is copied to our bucket
  (`sounds/<uid>/original-<username>-<hex>.m4a`, the poster as its cover), `sounds/{id}` is made (status approved, `origin: "original"`,
  `fromPost`, `firstAt`, title "Original sound", artist "@username") with its print in `soundPrints/{id}`, Stream's copy is deleted and the
  post becomes `ready`. Given up after a day (`none` with the reason).
- **Using it:** it is a song like any other (`findSong`, plays under a video, `/sounds/<id>`). The pickers list the 100 most used
  (`ORIGINALS_IN_LIST`); any other plays through `/api/sounds/<id>?head=1`. ClockIt-Na's More menu has Use this sound, the sound page has
  Make a ClockIt with it, and a remix of the video uses it. Views of the video count plays of it. Its creator can take it down in Your sounds.
- **No royalty:** plays of an Original sound are counted (`songPlays.noRoyalty`) but left out of the royalty pool, unless the team moved
  the credit after a claim and ticked that its plays earn one (`royalty`).
- **Claims:** every Original sound's page links to `/sounds/<id>/claim` (anyone, signed in or not; 5 an hour; 3 open per email):
  name, email, owner or acting for the owner, credit or take down, links, a note and a box that it's true (`soundClaims`). The team gets an
  email (SUPPORT_EMAIL) and decides on Admin → Sounds: move the credit (only to a claimant signed in to NotesApp; name, title and royalty
  set then), take it down (`claimRemoved`: the same audio can't come back as someone else's Original sound), or don't uphold it. The
  claimant gets the answer by email; the first creator gets a bell when the credit moves or the sound comes down.
- **Deploy:** `firebase deploy --only firestore` (rules for `soundPrints` and `soundClaims`, field overrides that don't index the prints),
  then the app. Stream must allow audio downloads (the same token as MP4 downloads).

## Ways in

Explore (a ClockIt-Na tab, and the card under Apps on #NotesApp), Trending (a ClockIt-Na tab that follows the period), and every
Media tab with ready videos (Watch in ClockIt-Na → `?u=<username>`; the owner also gets Make a ClockIt), and a 👌 ClockIt-Na tab in the
phone's bottom bar, between Explore and Market (Adams, 11 Dec 2026: "Bottom bar"; with seven tabs the labels drop to 10px). This
replaces the 3 Nov 2026 decision in `docs/MEDIA.md` not to change the tab bar. Not in the left menu on a computer.

## Profiles (`/clockit/u/<username>`, `lib/clockit-profile*.ts`; Adams, 21 Dec 2026, v0.287.0)

Adams: "opening profile on clockit-na should actually open clockit-na profile which would then have a link to open the notesapp profile,
if you open a creator profile you will still see the creators details plus clockit-na contents plus, followings, fans leaderboard,
gifts, and messaging, opening your own profile add analytics". Mockups: `docs/mockups/clockit-profile/`. On approval: "borrow top 20 fan
leaderboard from profile".

- **Ways in:** the picture and name on a video (`ClockitFeed`) and Profile on ClockIt-Na's bar (`ClockitBar`, your own). The page links on
  to `/u/<username>` (#NotesApp profile ›).
- **Data:** `GET /api/clockit/profile?u=` (`clockitProfile`): details, counts (followers; following only when their lists are public;
  likes and ClockIts over what this viewer may see), the creator's ClockIts (Media's `mediaPageVisible` / `mediaVisible`, pinned first),
  Lives (listed replays, `replaysFor`, and highlights), remixes of their ClockIts by others (the Remixes feed's checks), their Original
  sounds, gift kinds and counts (`receivedGifts`, money left out) and, on your own, your 7 days (`clockitAnalytics`: first views by
  signed-in members on your newest 50 ClockIts, new followers, and your share of gifts from the ledger, each against the 7 days before).
- **Pins** (Adams, 24 Dec 2026: "Pin doesn't need a special tab ... ClockIt-Na should make it possible for creators to pin right from the
  ClockIt-Na profile"): 📌 Pin / Unpin on each of your own tiles, through `PATCH /api/media/posts/[id] { pinned }`; everyone sees 📌 PINNED
  on the tile, first in Videos. No Pinned tab (`?tab=pinned` opens Videos). The limit is Media's (`MEDIA_PINNED_MAX`, every pinned post).
- **Lists:** fans are the Top fans board (`/api/fans/board`, `fanBoard`), its top 20 plus your place, with Top gifters this week
  (`/api/gifts/boards`, counts only). Gifts (`/api/clockit/profile/gifts`, `clockitGifts`): kinds and counts, the most gifted ClockIts
  (from `gifts/{ref}` sent on them, up to 500 read) and the latest 15 gifters ("A fan" when anonymous, or a member kept off lists whom
  the viewer doesn't follow); no money and no gift messages. Followers / Following / Friends (`/api/clockit/profile/people`,
  `clockitPeople`): `listFollows` with Follow / Follow back on each row; Friends looks at the first 200 accounts they follow.
- **Not here yet:** Liked (reactions are kept per video, so a list needs a collection-group index), Suggested creators, the "This live"
  fans tab, the full ClockIt-Na analytics page of mockup 6 (Open › goes to /profile/analytics), and the Duet / Stitch / download privacy
  switches (☰ links to Privacy and settings and the Media studio).
- **Deploy:** `firebase deploy --only firestore:indexes` for `gifts (toUid, createdAt desc)` (the latest gifters), then the app.

## Comments (`lib/media-comments.ts`, `lib/media-comments-server.ts`, `/api/media/posts/[id]/comments`)

- A comment is `mediaPosts/{id}/mediaComments/{cid}` (server only, like the rest of `mediaPosts`), and the post's `commentsCount`
  (which the For you ranking already counts at 1.5) goes up and down with it. Every comment goes through the AI content checks
  (kind `media_comment`) before anyone sees it.
- Who may comment (`mediaCommentRefusal`): signed in, not a child profile, not suspended, email verified, not across a block, the
  creator's Comments switch on, and a teen creator hears only from people they follow. The creator can always comment and remove
  any comment on their post; anyone can remove their own. Replies are one level deep and reach the person replied to (blocks and
  teen rules apply there too). The creator gets a bell for a comment, the person replied to for a reply.
- Only people who may see the post see its comments, and people you blocked (or who blocked you) are left out of what you see.
- For now comments are on videos only, shown in ClockIt-Na; Media's picture posts and the profile Media viewer get them later.
- The sheet (`components/media/MediaComments.tsx`) works like the profile-picture comments sheet (PR #416), so the two can
  become one comments system later.
- Erasing an account deletes its comments on other people's posts (a collection-group query on `mediaComments.uid`, which needs the
  field override in `firestore.indexes.json`).

- **Likes on comments** (v0.317.0): `mediaCommentLikes/{commentId}_{uid}` (server only) and `likes` on the comment. Who may comment may like;
  never across a block, and a teen's comment only by people they follow. A like taken back stays as `on: false`, so its author is told once.

## Notifications (`/clockit/notifications`, `lib/clockit-notices.ts`, `lib/clockit-notices-server.ts`; Adams, 24 Dec 2026, v0.317.0)

Adams: "ClockIt-Na need a notifications system", with TikTok's Activity (filter: Activity, Likes and saves, Comments, Mentions; Like and
Reply on a comment's row) and New followers (Follow back). Our own look; sample approved the same day.

- **One store, never told twice.** These are ordinary `notifications/{id}` with `app: "clockit"`, a `kind` (like, save, comment, reply,
  comment_like, mention, remix, gift, follow) and what a row needs (`postId`, `commentId`, `thumb`, `text`, `who`, `n`), so the page reads no
  videos or profiles. Reading them here clears them in the main bell, and the other way round. They send no email and no push.
  `isClockitNotice` also takes in the ones written before v0.317.0 (their link goes to /clockit).
- **Counted together:** likes and saves per video, and follows per member, are one record per Lagos day
  (`notifications/ck_{kind}_{key}_{day}`) that counts up and turns unread again. Saves never carry a name (the Saved page promises "Only you
  see them"); `clockitPrefs.saveTold` remembers who has been counted, so saving again tells nobody.
- **Follows** are written by the browser (`lib/follows.ts`), which then sends the usernames in one batch to `POST /api/notify/follow`; the
  server checks each follow is there, and skips the accounts everyone follows and blocks.
- **Mentions** in a ClockIt's title or description, once it's ready and for everyone, never from a teen's video (`captionMentions`).
- **Reads:** the bell in ClockIt-Na and the main bell share one Firestore listener (`subscribeToNotifications`, kept per member). Older pages
  are read straight from Firestore, 25 at a time. Only New followers is an API call (`GET /api/clockit/followers`), when its tab opens, kept a minute.
- **Profile views are left out on purpose:** telling people who looked at them is a privacy decision nobody has made.
- **Suggested accounts** (`components/people/SuggestedAccounts.tsx`) are under New followers, without anyone already in that list. Asked for only when that tab is open.
- **Deploy:** rules (`mediaCommentLikes`, closed) and two indexes, `notifications (recipientUid, app, createdAt desc)` and
  `follows (username, followedAt desc)`. Until they're built, Activity shows what the main bell holds and New followers the last 90 days.

## To deploy (in this order)

1. `firebase deploy --only firestore` for the new composite index `mediaPosts (kind, status, createdAt desc)`, the
   `mediaComments.uid` collection-group field override and the `clockitPrefs` rule. The For you and Trending feeds fail until the index has finished building.
2. Then the app.

## Not in this release

- Comments on Media picture posts and in the profile Media viewer (videos in ClockIt-Na have them).
- Swiping through videos on a profile and likes/comments on profile pictures, and the admin shortcut in the menu: a separate task.
- Duets and stitches (side by side, or cutting in), trimming clips, speed, and more than one line of words.

Tests: `npm run test:clockit` (ranking, spreading, links, studio helpers; no emulator).
