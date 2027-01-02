# #NotesApp hand-over note

**Date:** 17 October 2026 · **Latest version:** v0.43.0 · **Repository:** `AceBoss1/notesapp`
**Owner:** the founder and CEO of NotesApp Technologies Ltd (product decisions, approvals, deploys that need console access).

Read `docs/ENGINEERING_GUIDE.md` first for where the platform is going and why. Start with `README.md` (what is live, the docs index, the checks); settings are in `docs/ENVIRONMENT.md`, deploying in
`docs/DEPLOY.md`, how the newer pieces work in `docs/ARCHITECTURE.md`, the full history in `docs/BUILD_LOG.md`.
This note covers how the work is done, what's in flight, and what to watch.

**Owner set-up steps** (Firebase deploy and TTL policies, Cloudflare Realtime, the live rooms worker, the Cloud Run recorder, Stream,
cron-job.org, authorised domains, counsel review and the testing checklist) are gathered, click by click, in `docs/OWNER_SETUP.md`.

---

## 1. Where the code is right now

| | State |
|---|---|
| `main` | **v0.36.0** (merged 16 Oct 2026, with this note and the updated README): Notes Life hotel stays (11 AM checkout, room service, 100% needs in the suite), the calm sound in the suite / VIP bar / classes, site-wide links, chat link previews and the @mention picker; before it, #145 and #146 (Digital Witch landing cards, the partner card, the VIP bar 360° view, the pool shape, the street billboard). Vercel deploys `main` on merge. |
| `push/calabash` | **v0.378.0:** Calabash, the 14th Notes Arcade game (Adams, 1 Jan 2027: "simple can be open no vase or obstacles, hard can be open with obstacles, then this wizard will be like in this video"; "Develop it" on the pictures, "Build it in" on the playable sample). Rules are pure and seeded in fixed ticks: `lib/arcade/calabash.ts` (changed in place on purpose, up to 1,200 balls; **only + - * / and sqrt on positions**, so a server could replay a run), `lib/arcade/nana-calabash.ts`. Screen: `components/games/CalabashGame.tsx`, art in `calabash-art.ts` (bricks on their own layer; quality drops by itself on a slow phone). The name was still Adams's to change. **Keep its look our own:** the video he sent is another company's game. Not built: tournaments, streaming on ClockIt-Na. Tests: `tests/arcade/calabash.test.ts`, `tests/smoke/arcade.spec.ts`. |
| `push/block-industry` | **v0.376.0:** Block Industry, the 13th Notes Arcade game (Adams, 1 Jan 2027: "I also want a brick game... with 3 difficulties too"; "the coloured one that has obstacles one has to fill shaped into preset can be higher difficulties"; "Build it" on the samples). Rules are pure: `lib/arcade/blockindustry.ts` (Simple, falling bricks on a 9 × 15 wall, seeded), `lib/arcade/blockindustry-puzzles.ts` (Hard and Wizard) reading the drawings in `lib/arcade/blockindustry-moulds.ts` (adding a puzzle is adding a drawing; the tests solve every one), `lib/arcade/nana-blockindustry.ts`. Screens: `components/games/BlockIndustryGame.tsx` (level picker), `BlockIndustryWall.tsx`, `BlockIndustryMould.tsx`, art in `blockindustry-art.ts`. **Keep its look and blocks our own:** no four-brick shape but the square, brick-and-mortar art, its own wall size. Leaderboard: best wall + 200 a star in Hard, 400 in Wizard (`lib/arcade/boards.ts`). Not yet: tournaments and streaming it on ClockIt-Na. |
| `push/crimson-qr` | **v0.357.0:** every QR code in the crimson "na" look (Adams, 30 Dec 2026: "Can all notesapp qrcode look like this?"). `lib/na-qr.ts` decides how it looks, `components/NaQr.tsx` draws it on screen; never use the `qrcode` package directly (`npm run test:qr` checks). Error correction stays high, or the mark stops the scan. **Not tried:** CardTap's own app reading its code. Apple and Google Wallet passes keep their own plain codes |
| `push/new-job-post` | **v0.356.0:** a card to post after a member saves a new role or workplace (Adams, 30 Dec 2026: "give them the opportunity to make a post like this"; "Build it" on the samples). `docs/WORK_POSTS.md`; `lib/work-posts.ts`, `lib/work-posts-server.ts`, `/api/work-posts`, `/work/{id}`. New server-only collection `workPosts`. **Deploy rules and indexes: `firebase deploy --only firestore:rules,firestore:indexes`** (the feed and account deletion use them). Tests: `test:work-posts`, `test:work-posts-server`. |
| `push/event-screen` | **v0.353.0:** the finished picture by a private link: an event's LED screen in 1080p, and OBS (Adams, 30 Dec 2026: "Build both"). `docs/EVENT_SCREEN.md`; `lib/screen-link-server.ts`, `/rooms/screen/{key}`. New server-only collection `screenLinks`; no rules or indexes to deploy. Tests: `test:limits`, `test:picture-server`. Rehearse with the real screen and with OBS. |
| `push/sharper-picture` | **v0.352.0:** 720p from every camera in an approved live, 480p or 720p for viewers, 480p for all under strain, each camera's size for the producer, the Quarter inset (Adams, 30 Dec 2026: "Build both"; "give a choice of view"). `docs/PICTURE_SIZE.md`; `lib/picture-size.ts`, Admin → Picture size (super admins). **Starts switched off.** New server-only documents `serverConfig/pictureSize`, `pictureSizeLog`, `pictureUse`; no rules or indexes to deploy. The recorder needs deploying again for its part. Tests: `test:limits`, `test:picture-server`. Rehearse on real phones first. |
| `push/studio-dji-feed` | **v0.350.0:** a DJI drone straight from DJI Fly (Adams, 30 Dec 2026: "Build dji"). `docs/DRONE_FEED_SERVER.md`; `services/feed-server`, `.github/workflows/feed-server.yml` (by hand only). **The server is off and costs money while on: the owner starts it, nobody else.** Tests: `cd services/feed-server && npm test`, `test:studio-feeds-server`. |
| `push/studio-phone-screen` | **v0.349.0:** a drone's or a phone's screen sent straight from the phone, no laptop (Adams, 30 Dec 2026: "Build ... drones without laptop"). `docs/MEDIA_STUDIO_PRO.md` "A drone without a laptop"; `lib/studio-feeds-server.ts`, `/api/studio/whip`, `/studio/feed/{key}`. New server-only collection `studioFeedKeys`; no rules or indexes to deploy. Tests: `test:studio-feeds`, `test:studio-feeds-server`. Rehearse with a real phone. |
| `push/studio-state-leads` | **v0.347.0:** a lead for each state in Media Studio Pro (Adams, 30 Dec 2026: "Build ... state leads"). `docs/MEDIA_STUDIO_PRO.md` "State leads"; `lib/studio-lead-server.ts`, `/studio/state/{live}`. No new collections or indexes. Tests: `test:studio-crew`, `test:studio-leads-server`. |
| `push/nana-gaps-delete-groups` | **v0.331.0:** owners delete or hand over their group chats and communities, and Nana's open answer gaps (Adams, 27 Dec 2026: "check all nana response gaps and fix the ones that needs fixing"; "people should be able to delete a group they created"; "Build it" on the sample). `docs/COMMUNITY.md` "Handing over and deleting". |
| `push/valentine-visible` | The Valentine challenge's page says what's coming (Adams, 27 Dec 2026: "should be visible only not available for anyone to start yet"; `docs/VALENTINE.md`). New switch `details` holds back the prizes, dates and rules. No changelog line: Adams took Valentine off it. |
| `push/valentine-challenge` | **v0.328.0:** the Valentine creator challenge, switched off (Adams, 27 Dec 2026: "Build it", on the samples; `docs/VALENTINE.md`). /valentine with entering, points, the closing show, the rules, "This story is about me" and a judges' page; Admin → Growth → Valentine challenge with previews. Also: share links carry `?by=` so a creator is credited with sign-ups, and a host can present a battle between two people on stage. Tests: `test:valentine`, `test:valentine-server`, `test:live-wars`. |
| `push/live-popularity` | **v0.327.0** (after #575): live popularity (Adams, 27 Dec 2026: "the higher a live goes, the more visible they are made to every notesapp user online"; sample approved "Build it"). `docs/LIVE_POPULARITY.md`: points from taps, comments, reactions, shares and gifts order every list of lives, the two corners of a ClockIt-Na live with boards floating over it, ClockIt-Na's own fan list, category and opt-in state at Go live, and the top live's bar. Settings: Admin → Limits → Live popularity. Deploy Firestore rules and indexes. Tests: `test:live-popularity`, `test:live-popularity-server`. |
| `push/clockit-notifications` | **v0.317.0:** ClockIt-Na's own notifications (Adams, 24 Dec 2026: "ClockIt-Na need a notifications system", with TikTok's Activity and New followers screens; sample approved "Build all"). `/clockit/notifications`: Activity (filter on the tab; Like and Reply on comment rows) and New followers (Follow back). One store with the main bell: `notifications/{id}` tagged `app: "clockit"` with a `kind` (`lib/clockit-notices.ts`, `lib/clockit-notices-server.ts`), so reading in one clears both, and the two bells share one Firestore listener. Likes, saves and follows are one record per video (or member) per Lagos day. New: likes on comments (`mediaCommentLikes`), mentions in captions, bells for follows. Needs `firestore:rules,firestore:indexes` deployed; works without (fallbacks). Tests: `test:clockit`, `test:clockit-notices`. See `docs/CLOCKIT.md`. |
| `push/suggested-accounts` | **v0.316.0:** suggested accounts on the feed, ClockIt-Na and NotesCube (Adams, 24 Dec 2026: "aside who to follow on feed, we should have suggested following on both feed and ClockIt-Na and NotesCube"; his "Build all" on the sample the same day). `lib/suggestions.ts` (why and in what order), `lib/suggestions-server.ts` behind `/api/suggestions`, `lib/suggestions-client.ts` (one answer an hour per device), `components/people/SuggestedAccounts.tsx` (feed and ClockIt-Na) and `components/cube/CubeSuggested.tsx` (Subscribe, not Follow). Picks only from what we already have, never phone contacts; who is never suggested and what it costs in reads: `docs/CLOCKIT.md` → Suggested accounts. Who to follow now leaves out people you blocked. No rules, index or env change. Tests: `test:suggestions`, `test:suggestions-server`. |
| `push/clockit-pins` | **v0.303.0:** pins on the ClockIt-Na profile itself (Adams, 24 Dec 2026: "Pin doesn't need a special tab ... ClockIt-Na should make it possible for creators to pin right from the ClockIt-Na profile and pinned videos will just have 📌 PINNED"). 📌 Pin / Unpin on each of your own tiles (`components/clockit/ClockitProfile.tsx`, through the existing `PATCH /api/media/posts/[id] { pinned }`; the limit is still Media's 3, every pinned post counted), `withPin` and `pinLimitNote` in `lib/clockit-profile.ts`, no Pinned tab (`?tab=pinned` opens Videos). The roadmap's meetings card no longer names Daily, which was never used. Nothing to deploy beyond the app. |
| `push/sign-in-help` | **v0.300.3:** help for people who can't sign in (23 Dec 2026, after someone locked out told Nana's chat that an emailed code never came). We have never emailed a sign-in code: emails carry links (Firebase sends the main site's reset and confirmation links from its own address; `/api/auth/branded` and Admin → Users send theirs through `lib/email.ts`). New built-in article `cant-sign-in`, which Nana answers from; both reset screens say "a link to tap, not a code"; links sent from Admin → Users are `priority`, so they are never held for tomorrow past the day's limit. Test: `tests/help/sign-in-help.test.ts` (in `test:nana`). Nothing to deploy beyond the app. |
| `push/printed-card-pictures` | **v0.300.1:** photos and logos on printed cards (Adams, 23 Dec 2026, on a card he printed: "Not showing company logo... and not showing staff image"). `/api/cards/print` and the two wallet addresses that make pictures weren't given Next's picture codecs in `next.config.js` (`outputFileTracingIncludes`), so on Vercel every WebP (all uploads) and PNG was left out; it only worked where node_modules was whole. `photoFor` also falls back to our own site for a picture not packed, and logs any picture left out. The front's background is one PDF shade, not 24 bands. A new address that converts pictures needs the codecs listed there too. Test: `tests/cards/card-files.test.ts` (in `test:cards`). |
| `push/large-amounts` | **v0.299.1:** large amounts are asked about once and saved, never refused (Adams, 22 Dec 2026, when the ledger turned away a real ₦130,000,000: "I couldn't bypass it... I hope users won't have such issues using our teamhub"). `lib/large-amount.ts` holds the rule and the sizes (staff over ₦100 million, an hourly rate over ₦100,000, organisations over ₦1 billion; one record holds up to ₦1 trillion) and `components/AskLargeAmount.tsx` asks "Is this amount right?" in figures and words. The page sends what was agreed as `confirmLarge` (kobo); the server saves a large amount only when it is in that list. Ledger (and CSV import), Expenses due, Grants "Add to ledger", staff Payroll, organisations' Payroll, Business books (asked before an offline entry is kept). No rules, index or env change. Tests: `test:money`, `test:books`, `test:org-payroll`. |
| `push/staff-team-hub` | **v0.298.0:** the staff Team hub (`/admin/team`) gets the tabs organisations' Team hub has (Adams, 22 Dec 2026: "NotesApp staff needs updated teamhub"; "why would staff card be limited to only digital share card"; "I hope teams library files will be seen at important pages in the staff portal"). `lib/staff-hub.ts` (rights, tabs, library places) and `lib/staff-hub-server.ts` behind `/api/admin/staff-hub`; records sit in the organisations' server-only collections under the reserved id `notesapp-staff-team` (`STAFF_ORG`), so no rules, index or env change. People & duties, Reviews, Compliance (same reminder cron), My payslips, Staff cards with Use your card; `components/admin/LibraryPanel.tsx` on mapped staff pages. Payroll: PAYE, pension and NHF per person (`PayStaff.tax`), off until switched on. Printed staff cards carry the accent, tagline and logo, organisations' too. Tests: `test:staff-hub`, `test:staff-hub-server`. Details: `docs/BUILD_LOG.md`. |
| `push/staff-menu-shortcuts` | **v0.297.0:** staff pages in the account menu (Adams, 22 Dec 2026, circling the "#NotesApp staff" section: "add important shortcuts in the attached area already"). `STAFF_PAGES` in `lib/account-menu.ts`: Admin dashboard, Team hub, Staff library, Message hub, Time, Nana-HR & hiring for everyone on staff; #NotesApp inbox, Reports, Payroll and Team access by role. `MenuCtx.staff` is now the person's `Access`, and `ADMIN_SECTIONS`' `need` decides each one. UI only; `/admin` checks the claims itself. Test: `test:menus`. Nothing to deploy beyond the app. Next: the staff Team hub's own update (sample shown, waiting for the owner). |
| `push/outage-alert` | **v0.296.2:** an email to the owner when the site stops answering (Adams, 22 Dec 2026: "Yes, build the alert"). `workers/cron/src/alert.ts`, called after the 5-minute `/api/status` check: two failed checks in a row send one "isn't answering" email, two good ones send "answering again", nothing in between; an answer that says the database is down counts as failed. State in the `OutageWatch` Durable Object, sent through the `ALERT_EMAIL` binding (Cloudflare Email Service; free to a verified address). Off until the `ALERT_EMAIL_TO` secret is set and **Deploy cron** is run. Once deployed, Cloudflare can't roll the worker back past the version that added the Durable Object: to switch it off, delete the secret. Owner steps: `workers/cron/README.md`, "The outage alert". Tests: `test:cron-worker`. |
| `push/prebuilt-deploys` | **v0.296.1:** build the live site on GitHub Actions and send Vercel the finished build, so Vercel bills no build minutes (Build CPU Minutes were US$28.53 of US$52.65 in the cycle to date, 22 Dec 2026). `.github/workflows/deploy-vercel.yml` (Deploy to Vercel): every push to main and by hand; `vercel pull` → `vercel build --prod` → `vercel deploy --prebuilt --prod` (CLI pinned at 69.7.0), in the `production` GitHub Environment; skips green without the VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID secrets. A push that changes only notes, docs, tests, workers or CI is skipped with the same list as Vercel's ignore step (`scripts/site-unchanged.sh`, now shared), unless the run before it didn't finish green (cancelled by the newer push, or failed). `scripts/vercel-ignore-build.sh`: `VERCEL_BUILDS_ON_GITHUB=1` in Vercel (Production) skips every git-triggered production build. Owner steps: `docs/CLOUDFLARE_MOVE.md`, "Vercel's build bill". Tests: `test:vercel-builds`. |
| `push/platform-links` | **v0.292.1:** other platform profiles on every profile (Adams, 22 Dec 2026: "I LIKE HOW YOU ADDED OTHER PLATFORM PROFILES in notes drama profile, can you do same to other profiles including original notesapp profile and chat profile"). Based on `push/drama-profile` (#527). One rule set: `lib/platform-links.ts` (pure: `pickPlatforms`, `platformHref`, `cleanPlatforms`, `offSiteHref`/`standsAlone`) and `lib/platform-links-server.ts` (`platformLinks(db, owner, rel, from)`, `platformLinksFor(db, viewer, {username}\|{uid}, from)`); one row component `components/profile/PlatformLinks.tsx` (`tone` notesapp/chat/clockit/cube/drama, brand icons, `useOffSiteHref` → main site from drama.<domain> and cube.<domain>). #NotesApp always (never on /u/ itself); ClockIt-Na once a ready ClockIt the viewer may see (`mediaVisible`, peek of 10); NotesCube once `cubeChannels/{uid}.videos > 0`; NotesDrama once a published series (`limit(1)`); never the page's own surface; nothing for suspended/child accounts; hidden profile (`mediaPageVisible` false: teen not mutual, block) → #NotesApp only. Where: `/u/[username]` (`ProfilePageClient` → new `GET /api/profile/platforms?u=`, in `ProfileHeader` children under the facts), chat Contact info ("Also on #NotesApp" section from `/api/messages/[id]/info` → `contactInfo().platforms`, no extra call), ClockIt-Na (`clockitProfile().platforms`), NotesCube channel (`getChannel().platforms`, first page only; replaced the lone #NotesApp profile button, `NotesAppProfileLink` removed), NotesDrama (`dramaProfile().platforms` replaces `links`). No new index (equality-only queries). Tests: `tests/platforms/platform-links.test.ts` (`test:platforms`), `tests/platforms/platform-links.emulator.ts` (`test:platforms-server`); `tests/drama/profile.emulator.ts` updated. |
| `push/drama-profile` | **v0.292.0:** NotesDrama creator profiles with analytics (Adams, 22 Dec 2026: "build Drama creator profile page with analytics, the Drama creator profile page should have same functions needed like others already created", i.e. the approved ClockIt-Na profile). `/drama/u/[username]` (drama.<domain> `/u/<name>` and `/@<name>`, middleware.ts) in `components/drama/DramaProfile.tsx` and `DramaProfileLists.tsx`; `lib/drama-profile.ts` (pure: addresses, tabs, `groupShows`, `latestEpisodes`, period maths) and `lib/drama-profile-server.ts` (`dramaProfile`, `dramaWeek`, `dramaGifts`, `dramaProfilePreview`) behind `/api/drama/profile`, `/profile/gifts`, `/profile/people`. Reuses `relationOf` + `mediaPageVisible` (teen/blocks), `receivedGifts` (money stripped), `giftSenders` (split out of `clockitGifts`), `clockitPeople`/`listFollows`, `/api/fans/board` (top 20), `/api/gifts/boards`, `DarkFollow` (new `tone="drama"`), `GiftButton`, `SubscribeButton`, `ShareMenu` (QR), `ReportDialog`, the block API. Drafts only to the creator (Drafts tab); suspended or child accounts get no profile. Analytics `/drama/analytics` (`components/drama/DramaCreatorAnalytics.tsx`, `lib/drama-analytics-server.ts`, `GET /api/drama/analytics?days=7\|28\|60`, 401 signed out / 403 for `u` not you): Overview, Series, Episodes, Audience, Earnings from `dramaStats` days (period vs period before), `eps` (all time), follows count(), reactions/comments by `createdAt` on the 24 busiest pages, ledger gifts. Watch time and traffic sources aren't recorded, so not shown. The author card's picture/name, a commenter's name and Me link to the profile; `useOffDramaHref` sends #NotesApp links to the main site from drama.<domain>. No new index. Tests: `tests/drama/profile.test.ts` (in `test:drama`), `tests/drama/profile.emulator.ts` (in `test:drama-server`). |
| `push/clockit-analytics` | **v0.291.0** (renumbered after #524 and #525): ClockIt-Na analytics, approved mockup 6 in `docs/mockups/clockit-profile` (Adams, 22 Dec 2026: "clockit profile for profile owner should have analytics button"). `/clockit/analytics` (`app/(main)/clockit/analytics`, noindex; `components/clockit/ClockitAnalytics.tsx`): 7 / 28 / 60 days against the same length before; Overview, ClockIts, Lives, Followers, Earnings. `lib/clockit-analytics.ts` (pure: periods, tabs, `dailyBars`, `watchedPct`, `shownMetrics`), `lib/clockit-analytics-server.ts` (`clockitStudio`: signed-in owner only, `?u=` someone else → 403), `GET /api/clockit/analytics` (30 per 10 min). 📊 Analytics in the owner row of `ClockitProfile.tsx`, and the 7-day card's Open › now go there (`clockitAnalyticsHref` in lib/clockit.ts). Watch time, shares and where views came from are left out (not recorded). **Deploy:** `firebase deploy --only firestore:indexes` for `mediaPosts (remixOf.ownerUid, createdAt)` before the app, or the ClockIts tab's remixes fail. |
| `claude/amazing-archimedes-zw87q6` | **v0.305.0:** switching to an organisation you help run (`docs/ACTING-AS.md`), built on the owner's "that order right please build" (24 Dec 2026): admins and writers tap Switch in the account menu and post journals, comments, ClickIt-Na posts and NotesCube uploads and comments as the organisation, with a crimson Posting as bar. Messages as the organisation come with the NotesChat button (both need the organisation's shared inbox). Next: the monthly and yearly recap, then the NotesChat button. |
| `claude/amazing-archimedes-zw87q6` | **v0.304.0:** Business books delivery (`docs/BUSINESS-BOOKS.md` section 13), built on the owner's "please build" (24 Dec 2026): Deliver this sale, Arrange delivery for online orders with none, wallet or direct pay to the delivery partner, NotesChat before WhatsApp, a Deliveries tab and delivery in profit and loss. Next in the owner's order: switching to a business you help run, the monthly recap, the NotesChat button (on by default on /s/username and business pages). |
| `claude/amazing-archimedes-zw87q6` | **v0.290.2:** next/image off Vercel's bill (Adams, 21 Dec 2026: "my vercel bill is becoming outrageous ... we are moving first things covered by the $100,000 cloudflare grant"). `mediaLoader` / `mediaImage()` in `lib/media-image.ts` send media-bucket pictures to the media-images worker when `NEXT_PUBLIC_MEDIA_IMAGES` is on; off by default. `docs/CLOUDFLARE_MOVE.md` gains where the move stands, rolling back on Cloudflare, and the step. Also (22 Dec, "move vercel back to free"): `ignoreCommand` (`scripts/vercel-ignore-build.sh`) skips preview builds and docs/tests/workers-only main commits (Build CPU was US$28.78 of US$38.06); the media worker now resizes only with `?w=`, so share pictures stay the original JPEG/PNG. Owner: Build Machine → Standard; new CRON_SECRET in Vercel and GitHub. Tests: `test:media-images`. |
| `push/profile-previews` | **v0.290.1:** link cards for ClockIt-Na, NotesCube and NotesDrama (Adams, 22 Dec 2026: "sharing any profile link from notesapp anywhere on notesapp atleast should have a preview be it .../clockit/u/emmanuel or drama profile, or cube profile same way the contents on each should show a unique link and meta description"). `lib/chat-cards.ts` `parseCardLink` adds `clockitProfile` (/clockit/u/x), `clockit` (/clockit?v=, /u/x/media?post=), `cubeChannel` (/cube/channel/x, cube.<domain>/@x), `cube` (/cube/watch/id, cube.<domain>/watch/id) and `drama` (/drama/id[?ep=n], drama.<domain>/id). `lib/chat-cards-server.ts` builds them from Share to Moments' `resolveShareCard` (guest view) and `getChannel(db, null, …)`. `OwnLinkCard` now also under Drama, NotesCube and picture comments and community posts and comments; Notes Life chat uses `NotesAppCard` for our links. Page metadata was already per item (clockit/u, cube channel and watch, drama, /clockit?v=). Tests: `tests/messages/chat-tools.test.ts`, `tests/messages/forward.emulator.ts`. |
| `push/clockit-game-stream` | **v0.290.0** (renumbered: #522 took v0.289.0): Stream a game on ClockIt-Na, from the approved ClockIt-Na live mockups, screens 1 to 4 and 14 (Adams, 21 Dec 2026: "what about game streaming, lets build it"; "the player video should be made smaller if multiplayers are playing the game"). Go live from ClockIt-Na → Stream a game (`RoomDoc.format` "game") asks the game, who you play (Me vs Nana, Let viewers vote, Invite a player) and the corner (camera, avatar, nothing); the game is `RoomDoc.game` (`lib/live-games.ts` pure, `lib/live-games-play.ts` the Arcade's chess and draughts rules behind one interface, `lib/live-games-server.ts`, `{ action: "game", op }`). Chess and Draughts go out as their move list on the room doc (every move checked: whose turn, legal), drawn by every screen (`components/lives/GameBoards.tsx`); Nana's replies are worked out on our server; votes one per viewer per move (`games/` subcollection, server-only, sharded counters, top 3 on the room every 2 s). Naija Run and Puff-Puff Rush go out as the host's video: `GameCapture` draws the game canvas and the camera onto one canvas (`captureStream`) and sends it in place of the camera (`ArcadeEmbed` renders a game without the Arcade frame). Highlights captioned "Streamed chess · won in 32 moves". Tests `test:live-games`, `test:live-games-server`. Not pushed. |
| `push/clockit-duet-fixes` | **v0.288.2:** Duet fixes (Adams, 21 Dec 2026, with two screenshots: "Duets will have one problem ... cluster of watermark"; answered "Corner logo only", and "tapping any duet inside the list or tapping notification that someone made a duet from your video should open that particular duet and not open profile or original"). A remix that shows the original (`cornerOnlyRemix` in `lib/media-mark.ts`: side, stack, pip, stitch) is uploaded with a second Stream profile per creator and shape, slot `"<shape>-corner"` in `mediaWatermarks/{uid}.profiles`, drawn by `renderVideoMark(..., cornerOnly)` without the centre logo. `startMediaVideo` takes `remixKind` and stores `cornerOnly` on the upload; `createMediaPost` refuses a corner-only upload unless it posts as such a remix. The remix notice links to `/clockit?remixes=<orig>&v=<remix>`; `ClockitFeed` follows a change of `username`/`remixesOf`/`start` after it opened. Remixes posted before keep both logos (no back-fill). Tests: `tests/media/media.test.ts`, `tests/media/media.emulator.ts`. |
| `push/view-totals` | **v0.302.0:** total views (Adams, 24 Dec 2026: "there should be total view counters on each platform and overall view counts on all platform shown at notesapp main profile"): the overall total on `/u/<username>` with each platform's count behind a tap (`components/profile/ViewTotals.tsx`), Views on ClockIt-Na profiles and NotesCube channels, one stored total (`viewTotals/{uid}`, `lib/view-totals*.ts`) shared with the challenge (docs/CHALLENGE.md). Deploy: `firebase deploy --only firestore` (five indexes; it reads documents until then). |
| `push/clockit-profile` | **v0.288.0:** ClockIt-Na profiles (Adams, 21 Dec 2026: "opening profile on clockit-na should actually open clockit-na profile which would then have a link to open the notesapp profile ... followings, fans leaderboard, gifts, and messaging, opening your own profile add analytics"; on approval "borrow top 20 fan leaderboard from profile"; mockups `docs/mockups/clockit-profile/`). `/clockit/u/[username]` (`components/clockit/ClockitProfile.tsx`, `ClockitProfileLists.tsx`), `lib/clockit-profile.ts` (pure) and `lib/clockit-profile-server.ts` (`clockitProfile`, `clockitAnalytics`, `clockitGifts`, `clockitPeople`) behind `/api/clockit/profile`, `/profile/gifts` and `/profile/people`. Reuses Media's visibility rules, `listFollows`, `receivedGifts` (money stripped), `replaysFor`, the Top fans board (`/api/fans/board`, top 20), `/api/gifts/boards`, `GiftButton` (sheet), `SubscribeButton`, `ShareMenu` (QR), `ReportDialog`, the block API and `/api/lives?profile=`. `ClockitFeed`'s picture and name and `ClockitBar`'s Profile open it. Left out: Liked, Suggested, the "This live" tab, mockup 6's full analytics page. **Deploy:** `firebase deploy --only firestore:indexes` (`gifts (toUid, createdAt desc)`), then the app. Tests: `tests/clockit/clockit-profile.test.ts`, `tests/clockit/profile.emulator.ts`. |
| `push/clockit-live-wars` | **v0.287.0:** ClockIt-Na live wars, from the approved ClockIt-Na live mockups (Adams, 21 Dec 2026: "approved all your mocks-build"). Going live from ClockIt-Na asks Just me · Fan wars · Tap wars · Gifting challenge (Stream a game, Play a friend live: Coming soon), kept as `RoomDoc.format`; a round is `RoomDoc.battle` (`lib/live-wars.ts` pure, `lib/live-wars-server.ts`): paid live gifts to either side count through `notifyGift` → `countBattleGift` (once per payment), Tap wars batch taps (`{ action: "taps" }`, 12 a second each, sharded counters, room totals every 2 s), a challenge fills a goal bar. UI `components/lives/LiveWars.tsx` in `AudioRoom` (classic, feed, studio). A recorded war's highlight goes to both creators with the result as caption. Tests `test:live-wars`, `test:live-wars-server`. |
| `push/clockit-photos` | **v0.286.0:** photo ClockIts (approved mockups 15 and 16, 21 Dec 2026: "creators can post one image patched with sound or multiple image patched with sound and transitions"). `lib/photo-reel.ts` (`reelCuts`, `beatCuts`, `findOnsets`, `reelFrame`, `slideAt`, `cleanReel`); the studio's Photos source draws the reel on its canvas (`drawReel`) and records it in real time with the song decoded and mixed in (`songBuffer`); a song that can't be fetched still goes on the post and plays beside it. Posts keep `reel: { cuts, songIn }`; players skip the SongPlayer when `songIn`, Edit hides the sound picker, and `updateMediaPost` refuses a song change. Nothing to deploy. Tests: `tests/clockit/photo-reel.test.ts` (in `test:clockit`), `tests/media/media.emulator.ts`. |
| `push/clockit-download` | **v0.283.0:** the date beside the creator on every ClockIt-Na video (`clockitWhen` in lib/clockit.ts, Lagos time; "each clockit-na should have date") and Download in ClockIt-Na's Share (Adams, 21 Dec 2026: "share should have a download button that allows viewers to download clockit-na videos... if possible fix download"). `ShareMenu` takes a `top` row; ClockIt-Na passes Download video, which calls the existing marked-MP4 download (`downloadMediaVideo`, `downloadVideo` in lib/media-server.ts: the creator's allowDownloads, teen block, mark, Stream MP4). Off: shown greyed with why; on your own video it turns downloads on (PATCH allowDownloads). Nothing to deploy. |
| `push/clockit-sound-edit` | **v0.282.0:** a NotesApp sound after posting and the Original sound notice (Adams, 21 Dec 2026: "every clockit-na should have option of adding notesapp sound if creator wants and add the notice to \"Use this sound\" and the sound picker, as one change"; no backfill of older videos, by the same message). `updateMediaPost` takes `songId` (a NotesApp Sounds id, or "" to take it off; checked with `findSong`, not the post's own Original sound; `sound` and the songTotals use counts follow). `EditClockit` has a `SongPicker`. `SongPicker` shows `ORIGINAL_USE_NOTICE` (lib/original-sounds.ts) under an Original sound when one is chosen, and keeps a chosen sound outside the list (Use this sound) at the top; ClockIt-Na's More → Use this sound says it too (`isOriginalSoundId`). Nothing to deploy. Tests: `tests/media/media.emulator.ts` (add, refuse, take off). |
| `push/clockit-bar-logo` | **v0.281.1:** ClockIt-Na's bar: the ClockIt-Na logo replaces Analytics and opens For you from the first video (Adams, 21 Dec 2026: "analytics should change to clockit-na logo and should open this rather"). `ClockitBar` takes `onClockit` and `here`; Analytics stays in the studio's top bar and on the profile. Nothing to deploy. |
| `push/clockit-stitch` | **v0.284.0:** Duet, Stitch and Swap (Adams approved the live mockups 21 Dec 2026, screens 11 to 13, and "all remix should have possibility of swapping creator position with other position"). `REMIX_KINDS` adds `stitch`; `side` is labelled Duet. `stitchPart` / `STITCH_MAX_SECONDS` (lib/clockit.ts) choose the part; the studio plays it full frame (`introRef`, drawn by `drawFrame`) at the start of the first clip, or after yours when swapped, and in the upload render. `remixRects(..., swap)` swaps the places; picture in picture draws whichever is in the corner box on top. Feed: "Stitched from" / "Duet with". Nothing to deploy. Tests: `test:clockit`. |
| `push/clockit-remix-layouts` | **v0.281.0:** the kinds of remix (Adams, 21 Dec 2026: "Remix should also allow placing the original video by side or top/bottom position or using only sound... people should be able to choose the kind of remix they want"; mockups 5 and 6 in `docs/mockups/clockit-tiktok/`). The studio's chooser (`RemixChooser`) and chip; the original plays from Stream's HLS (`remixSource.hls`, `streamHlsOf`) through **hls.js 1.7.4** (new dependency, loaded only in a remix; Safari's own HLS otherwise) in `lib/remix-original.ts`, is drawn by `drawFrame` with `remixRects` (side, stack, pip with `PIP_CORNERS` and Move) and mixed into the recording through one studio `AudioContext` (mic + original, or upload + original). Layouts stop at the original's end (`remixLimit`); a tainted canvas or a failed load falls back to Sound only with a note. Posts `remixKind`. Stream sends `Access-Control-Allow-Origin: *` on playlists and segments (checked 21 Dec 2026). Nothing to deploy. Tests: `test:clockit` (`remixRects`, `remixLimit`, `coverCrop`). |
| `push/clockit-titles-remix` | **v0.280.0:** ClockIt-Na like TikTok (Adams, 21 Dec 2026: "it should have title which is short... Descriptions... show first 3 lines with a show more/less... a hide all icon... Creators should be able to edit title or descriptions... a remix counter on the original as well as clicking counter should show a pile of remix"; then "inbox which is shared with whole of notesapp, replace friends with... analytics, retain everything else"; then "there has to be a way to get back to either notesapp home or profile": Home is `/journals`). `mediaPosts.title` (80, one line, content-checked with the caption; PATCH `/api/media/posts/[id]` `title`, empty removes it), `remixOf.kind` (`sound` \| `side` \| `stack` \| `pip`; the studio sends `sound` until the side-by-side, top-and-bottom and picture-in-picture recorder lands), the Remixes feed `/clockit?remixes=<id>` and the pile `GET /api/clockit/remixes?id&sort=top\|new` (`clockitRemixes`, public remixes only), `components/clockit/{ClockitBar,RemixPile,EditClockit}.tsx`. Uses the existing `remixOf.id` equality query (single-field index), so nothing to deploy. Tests: `test:clockit`, new `test:clockit-server`. |
| `push/clockit-brand` | **v0.279.0:** ClockIt-Na's logo from the owner's brand sheet (Adams, 21 Dec 2026: "fix on ClockIt-Na and on brand guide and add to emoji sets and sticker sets"): the icon, app icon, landscape and stacked logos and brand sheet in `public/images/brand/clockit-*`, `lib/brands.ts` (logo page, emoji, stickers, logo pack), and `ClockitMark` in place of the 👌 across ClockIt-Na. Nothing to deploy beyond the app. |
| `push/challenge-gift-viewers` | **v0.326.0:** gifts toward the challenge win (Adams, 27 Dec 2026: "Toward the ₦1m too", "Build it that way"), behind `giftsCount` (off). ₦500+ gifted to the host during a live = one viewer, at most 500 a live, once per person, same account checks (`giftCandidates`, `liveGifts` in lib/challenge-server.ts). Rule line on /challenge only while on. Nothing to deploy beyond the app. Tests: `test:challenge`, `test:challenge-server`. |
| `push/challenge-rules` | **v0.301.0:** the challenge rules Adams chose (23 Dec 2026: "Add all four"): disputes within 14 days, no staff or household winners (`admin`/`staff` role can't enrol, isn't counted, fails good standing), wins kept if cancelled, and linked-account signals: scrambled device ids (`accountDevices`, `deviceAccounts`) and sign-up network (`signupNetworks`) from the growth "seen" report (`lib/account-signals*.ts`), read by the challenge's `deviceSignals`. Privacy Policy paragraph added. **Deploy:** `firebase deploy --only firestore` (rules and the two TTL overrides), then the app. Tests: `test:challenge`, `test:challenge-server`. |
| `push/challenge-redesign` | **v0.278.1:** `/challenge` redesigned from the owner's Moda canvas (Adams, 21 Dec 2026: "redo challenge page"): hero, step cards, the prize bar and cards, numbered rules and a closing band with Nana. All figures now come from the challenge settings instead of being typed in the page; `ChallengeStatus.tsx` exports `ChallengeHeroStatus` and `ChallengeClosing`. Nothing to deploy beyond the app. |
| `push/original-sounds` | **v0.277.0:** Original sounds (Adams, 19 Dec 2026: "audios posted first by a creator on ClockIt-Na ... tagged original and added to NotesApp sounds as the first uploaded own with link for claim/removal"). A ready video for everyone with its own sound and shares on gives its audio to NotesApp Sounds, credited to the first creator; the same audio later is linked to that sound (print matched, `lib/sound-print.ts`, read on the device by `lib/sound-print-client.ts`). Cloudflare Stream makes the M4A (`/downloads/audio`), the media cron copies it to R2 (`lib/original-sounds-server.ts`). Claims at `/sounds/<id>/claim` (`soundClaims`, email to SUPPORT_EMAIL), decided on Admin → Sounds. Original sounds earn no royalty unless the team says so after a claim. Deploy: `firebase deploy --only firestore` (rules for `soundPrints`, `soundClaims`; field overrides) then the app. Docs: `docs/CLOCKIT.md`, Original sounds. Tests: `test:sounds`. Not merged: waiting on Adams's yes. |
| `push/ad-share-settings` | **v0.276.0:** creator ad shares for NotesCube, ClockIt-Na and NotesDrama set in admin (Adams, 20 Dec 2026: "There's no place in admin dashboard to set ad shares for ClockIt-Na, drama and cube"). `serverConfig/adShares` (`lib/ad-earnings-server.ts getAdShareSettings`, `saveAdShareSettings`), Admin → Ad share's Creator ad shares card, the Creators' ad share box on each product's page (`POST /api/admin/ad-items`), NotesCube and ClockIt-Na statements (`computeItemAdShares`), NotesDrama at the set share. Nothing to deploy: `serverConfig` is already server-only. |
| `push/million-naira-challenge` | **v0.275.0:** the #1MillionNairaNotesAppChallenge built end to end and **switched off** (owner, 19 Dec 2026: "activate the million naira challenge... Build anything needed that is not built"): enrolling, views and new followers, every live counted wherever it started, wins, the review queue, picks, prizes after the Dojah check, cash only into the payout ledger for Finance (`docs/CHALLENGE.md`, `lib/challenge.ts`, `lib/challenge-server.ts`, `/profile/challenge`, `/admin/challenge`). Nothing to deploy beyond the app (server-only collections, no new indexes). A super admin opens it from Admin → Growth. Tests: `test:challenge`, `test:challenge-server`. |
| `push/ad-share-analytics` | **v0.273.0:** ad share in analytics (Adams, 19 Dec 2026: Analytics in NotesCube's profile menu, ad-share earnings in analytics, per-video ads on the admin dashboard, "state that it's estimate", and the same for ClockIt-Na, NotesDrama and journals). `adItemStats/{kind}_{id}` counts ads per item from 19 Dec 2026 (`lib/ad-earnings-server.ts`, `/api/ads/track` `item`, NotesDrama's `recordAd`); `lib/ad-earnings.ts` (shares already decided only: journals' plan share, NotesDrama 60%; NotesCube and ClockIt-Na "not set yet"), `/api/ad-earnings`, `/api/admin/ad-items`, `components/analytics/AdEarningsPanel.tsx`, `components/admin/AdItems.tsx`, Analytics → Ad share. Nothing to deploy: the `adItemStats` rule line only writes down the default deny, and the queries need no new index. Tests: `test:ads`, `test:ad-earnings`, `test:drama-server`, `test:rules`. |
| `push/schedule-calls` | **v0.252.0:** schedule a voice or video call from a chat or group (Adams, 18 Dec 2026: "Allow users schedule calls right from chat messages too"). `lib/scheduled-calls.ts` (pure), `lib/scheduled-calls-server.ts` (the card is a normal message sent through `sendMessage`/`sendGroupMessage` with `scheduledCall` on it; `scheduledCalls/{id}` is a server-only index), `POST /api/calls/schedule` (create, rsvp, cancel), `components/messages/ScheduledCall.tsx`, the reminder in the 15-minute cron (`scheduledCalls` job). Nothing to deploy: no rules (default deny), no index (one range on `startsAt`). Tests: `test:chat`, `test:messages`. |
| `push/content-product-pages` | **v0.236.0:** a page for each content product under Admin → Content with its analytics and settings (Adams, 14 Dec 2026: "So it can host general analytics as well as settings... same with other content products"). New: `/admin/clockit`, `/admin/cube`, `/admin/lives`, `/admin/events`, `/admin/market`; NotesDrama (`/admin/drama`, from #429), Journals, Academy and Sounds gain the Analytics section, and NotesDrama opens to content, moderation and product staff with Seeds still super-only. `lib/content-products.ts` (pure: the products and `summarise`), `lib/content-stats-server.ts` (reads what each product already stores, kept in `statCache/content_<key>` for an hour), `/api/admin/content-stats` (who may read follows the page's menu entry), `components/admin/ContentProductPage.tsx`, `ProductOverview.tsx`, `ProductSettings.tsx` (the Limits rows, room settings and watermark for that product, saved through `/api/admin/limits`; Product & tech edit). Admin → Pricing sections gained anchors the pages link to. Nothing to deploy: no new rules or indexes. Tests: `test:menus` (content-stats.test.ts), `test:admin-users` (content-stats.emulator.ts). Not merged: waiting on Adams's yes. |
| `push/hiring-offers` | **v0.214.0:** offer letters and contracts on Notes Jobs (`lib/job-offers.ts`, `lib/job-offers-server.ts`, `jobOffers`): the hiring team drafts, previews and sends; the applicant accepts by typing their name (Hired, and the staff invitation) or declines. Batch 2 of the all-in-one paragraph work. **Before it goes live:** `firebase deploy --only firestore:rules` (`jobOffers` closed to clients) and a TTL policy on `jobOffers.purgeAt`. |
| `push/books-customers` | **v0.217.0:** Customers in Business books (`lib/books-crm.ts`, `lib/books-crm-server.ts`, `bookCrm`, the Customers tab): books customers, store buyers and session clients in one list with tags, notes and history; a paid sale can name its customer. Batch 4b of the all-in-one paragraph work ("customer relationships"). Deploy: `firebase deploy --only firestore:rules` (`bookCrm`). |
| `push/org-hub` | **v0.218.0:** the Team hub for organisations at `/organisation/hub` (`lib/org-hub.ts`, `lib/org-hub-server.ts`, `/api/org/hub`): duties, SOPs and policies with acknowledgements, attendance, reviews and compliance with reminders, on every plan and its seats (owner, 10 Dec 2026). Batch 5 of the all-in-one paragraph work ("Team Hub ... responsibilities, permissions, SOPs and policies ... attendance, performance, compliance"). Deploy: `firebase deploy --only firestore:rules` (five `orgHub*` collections), then the app. |
| `push/org-payroll` | **v0.219.0:** payroll on the Team hub for organisations (`lib/org-payroll.ts`, `lib/org-payroll-server.ts`, `/api/org/payroll`, the Payroll tab): pay setups, monthly runs with PAYE on the 2026 bands, pension, NHF and rent relief, payslips, and remittances on the Compliance list (owner, 10 Dec 2026). Batch 6 of the all-in-one paragraph work ("payroll and remittances"). Deploy: `firebase deploy --only firestore:rules` (`orgPaySetups`, `orgPayRuns`), then the app. |
| `push/profile-swipe` | **v0.223.0:** profile videos play one after another in a full-screen swipe feed, photos swipe sideways (`components/media/SwipeFeed.tsx`, `components/media/PhotoFeed.tsx`, `MediaPanel` split out of `MediaViewer`, `lib/stream-sdk.ts`), and likes and comments on profile pictures (`lib/picture-reactions*.ts`, `/api/media/pictures/[id]`, `profilePictures/{id}/pictureLikes` and `pictureComments`, the Media studio switch `pictureReactions`). Deploy: `firebase deploy --only firestore:rules` (new subcollection rules), then the app; no new indexes. If ClockIt-Na merges first, renumber this to the next version. |
| `push/everything-feed` | **v0.229.0:** one feed for everything (owner, 14 Dec 2026: "feed should show every content including drama, ClockIt-Na, cube, live, journal, shops, courses, everything on chronological order of time as long as the user is subscribed to that category or location"). `/journals` mixes journals with NotesDrama, ClockIt-Na videos, Media pictures, NotesCube, paid lives (`liveEvents`), events, Notes Market and Notes Academy, newest first (`lib/feed-mix.ts`, `lib/feed-mix-server.ts`, `/api/public/feed?before=`, `components/feed/FeedCard.tsx`). Pages are public and the same for everyone (5-minute server cache, `s-maxage=300`); For you, Following and the topic filter run in the browser. "Subscribed" = interests (topics); places are the Places topics (Lagos, Abuja, Nigeria, Africa), matched against events' city and state. Kinds without topics get them from their category, genre or #hashtags. Top · 7d stays journals. No new indexes or rules (it uses `dramaSeries status+publishedAt`, `mediaPosts kind+status+createdAt`, `cubeVideos visibility+status+publishedAt`, single-field `createdAt` on `events` and `liveEvents`). Test: `npm run test:feed`. |
| `push/fewer-requests` | **v0.223.1:** fewer Vercel requests and a quicker chat (owner, 14 Dec 2026). Every internal link is `components/IntentLink.tsx` (all 404 `next/link` imports point there): it preloads a page only on hover, touch or focus, not when the link comes on screen (`prefetch={true}` brings back the old behaviour for one link). Cached pages refresh less often: pricing-backed pages and the root layout's pricing an hour (Admin → Pricing already rebuilds them on save), help an hour (Admin → Help now rebuilds on save), journal/note share cards an hour, client-only shells (shop item, course, lesson) a day, jobs/careers/tasks 5 minutes. Coupon reminder, 18th-birthday check and push offer ask once a day or skip. Chat: words-only messages show at once as Sending… (`pending` in `Thread.tsx`); Nana's inbox count no longer re-asked per chat. robots.txt keeps crawlers off `/api/` (coupon share picture allowed). No rules or index changes. |
| `push/clockit-na` | **v0.222.0:** 👌 ClockIt-Na, Adams's "tiktok version with FYP" (11 Dec 2026, `docs/CLOCKIT.md`): the full-screen feed of Media videos at `/clockit` (For you, Following, Trending, one creator), the studio at `/clockit/create`, comments on its videos (`mediaPosts/{id}/mediaComments`, content-checked), a 👌 tab in the phone's bottom bar, and ways in from Explore, Trending and Media tabs. **Needs `firebase deploy --only firestore` first** (index `mediaPosts kind+status+createdAt`, the `mediaComments.uid` field override, the `clockitPrefs` rule). Not merged: waiting on Adams's yes. |
| `push/seat-packs` | **v0.220.0:** extra team seats for organisations as packs (`lib/seat-packs.ts`, payment kind `seat_pack`, the Extra seats section on `/organisation/team`, Admin → Pricing → Team seat packs): small 3 seats ₦4,500, medium 5 ₦6,000, large 9 ₦9,000 a month, a year for 10 months (owner, 10 Dec 2026). Free Basic and Pro: small only; Business: any. Each pack adds the same Business books staff seats. Deploy: the app only (no rules change; `seatPack` is server-written and already outside the profile allowlist). |
| `push/staff-admin-shortcut` | **v0.221.0:** the Admin dashboard in the account menu for #NotesApp staff (`lib/account-menu.ts` `staff`, the "#NotesApp staff" section with an Add to shortcuts button; first in the Add a shortcut list). Staff = the `admin` claim, read in the browser (`adminAccess`); UI only, `/admin` checks the claims itself. A pin is dropped for anyone who stops being staff. Deploy: the app only. |
| `push/scheduled-journals` | **v0.216.0:** scheduled journals, "Publish later" in the editor (`lib/scheduled-posts.ts`, `lib/scheduled-posts-server.ts`, published by `/api/cron/reminders`). Batch 4 of the all-in-one paragraph work ("planning your journals"). Nothing to deploy beyond the app: no rules or index change (`publishAt` is a field the author already writes; the cron's query is on one field). |
| `push/books-invoices` | **v0.215.0:** invoices and proformas in Business books (`lib/books-invoices.ts`, `lib/books-invoices-server.ts`, `bookInvoices`, the Invoices tab, the customer's copy at `/bill/<code>`): sending an invoice books a sale on credit. Batch 3 of the all-in-one paragraph work. **Before it goes live:** `firebase deploy --only firestore:rules` (`bookInvoices`). No new index (one field queries). |
| `push/hiring-shortlist-scores` | **v0.213.0:** hiring on Notes Jobs: Shortlisted, interview scorecards (`jobScores`) with Nana-HR's scores, and Hired invites the person to the organisation's team as Staff. Batch 1 of the owner's "support every claim in the all-in-one paragraph" work (10 Dec 2026), one pull request per batch; merged on the owner's "merge any build finished" (10 Dec 2026). **Before it goes live:** `firebase deploy --only firestore:rules` (`jobScores` closed to clients) and a TTL policy on `jobScores.purgeAt` (like `jobApplications`). Merging to `main` doesn't deploy (`vercel.json` turns off git deploys for `main`). |
| `claude/vigilant-franklin-xgf9ee` | **v0.185.0:** Themes and kits: Nana sets up your site, and Review my site (`docs/SITE_NANA.md`), built on the owner's "approved, build" (17 Nov 2026). Needs `firebase deploy --only firestore:rules` (`siteSetups`). Cost of a draft not measured. |
| `claude/vigilant-franklin-xgf9ee` | **v0.186.0:** Merch in 3D (`docs/MERCH_3D.md`), built on the owner's "approved build" (19 Nov 2026) with their four custom shirts. **The store takes no orders until Batch 2's dates are set in Admin → Merch → Settings**; the extras are placeholders. |
| `claude/vigilant-franklin-xgf9ee` | **v0.193.0:** watch a live without an account (`docs/GUEST_LIVES.md`), built on the owner's "approve build" (19 Nov 2026). Needs `firebase deploy --only firestore:rules`; try it on staging with the relay on. |
| `claude/moments-redesign` | **v0.180.0:** the owner's Moda design "Moments Redesign" applied to the composer, the viewer and the settings (`docs/MOMENTS_TIDY.md`, "The redesign"); screenshots approved by the owner on 16 Nov 2026. Notes Planner (v0.178.0, #355) and Moments tidy up and captions (v0.179.0, #356) are merged. Next, each with mockups first: Themes and kits, then Merch. |
| `claude/studio-subtitles-plan` | **v0.181.0:** automatic subtitles in Notes Live Studio (`docs/STUDIO_SUBTITLES.md`), built on the owner's "build now" (17 Nov 2026). Needs `CLOUDFLARE_AI_TOKEN`; nothing to deploy for Firestore beyond the Moments rules. **Untested:** the real speech service and the microphone capture in a real room; try it on the staff test pass with two people on stage. Next: Themes and kits, then Merch last. |
| `push/growth-measure` | **v0.175.0:** Growth measurement, step 1 of the growth plan (`docs/GROWTH.md`): channels, first value, returns, installs, Admin → Growth and Your invite link. Not pushed or merged yet. |
| `push/my-calendar` | **v0.166.0:** My Calendar (`docs/MY_CALENDAR.md`), built on the approved plan branch `push/my-calendar-plan`. Not pushed or merged yet. |
| `claude/festive-lovelace-r64np9` | **v0.177.0:** Notes Live Studio (`docs/NOTES_LIVE_STUDIO.md`; mockup approved by the owner on 15 Nov 2026). Pushed; no pull request yet. |
| `push/content-checks` | **v0.174.0:** AI content checks (`docs/CONTENT_CHECKS.md`; mockups approved by the owner on 15 Nov 2026). Not pushed or merged yet. |
| `push/my-cycle` | **v0.163.0:** My Cycle (`docs/MY_CYCLE.md`), built on the approved plan branch `push/cycle-hotel-plan`. Not pushed or merged yet. |
| `claude/pensive-allen-5tvypx` | The previous session's working branch, reset to `main` after each merge. |
| `push/discovery` | **v0.40.0:** the new look from the owner's Moda designs (the phone header and tab bar, the app frame on computers, the journal feed, Explore, saved journals, Messages, calls, the profile header, Trending), Journals, Notes Market (`/shop`) and Notes Academy (`/academy`) in one order (For you, Most viewed this week, Recent), profile tabs and buttons, Trending tabs, badges after every name, the ℹ️ on Gift me, and demo data for the emulators (`scripts/seed-demo.ts`). |
| `claude/interests-and-courses` | v0.39.0, merged: hashtag interests and one topic list (`lib/topics.ts`, `/interests`, the journal form, For you in the feed, the Topics tab, the digest), and the course platform plan (`docs/COURSES.md`). |
| `claude/server-writes-and-docs` | v0.38.0, merged: server-owned comments and notifications, shared rate limits (Upstash), one place for settings (`lib/config.ts`), journals by account id, the staging plan and CI, the digest admin page, the short README and `docs/`, and the fund and launch tasks on the team hub. |
| `claude/notesapp-tech-and-digest` | v0.37.0, merged: the primary address setting, link-preview fix, @mention bells, the weekly digest. |

Working branch convention (owner's instruction, 17 Oct 2026): branches are named `push/<what it is>`, for example
`push/interests-and-courses`. Vercel doesn't deploy `push/*` or the older `claude/*` branches (`vercel.json`); only `main` goes live. After each squash merge the branch is reset to `main`
(`git fetch origin main && git checkout -B <branch> origin/main && git push -f -u origin <branch>`).

Ship-docs rule (owner's instruction, 19 Oct 2026): everything that ships updates the main front pages and docs in the same release:
Home (`app/(main)/page.tsx`), About, the desktop footer (`app/(main)/layout.tsx`), the changelog (`lib/changelog.ts`), Status (`lib/status.ts`), the Roadmap (live and not-live lists),
the help articles (`lib/kb-articles.ts`), `README.md` and these handover notes. Push list rule (19 Oct 2026): every finished item gets its own
`push/<topic>` branch and a row in `docs/PUSH_LIST2.md` (kept on the working branch); a pull request carries only the items the owner names.
Before opening any pull request, fetch `main` and make sure the branch is on the current `main` (merge or rebase it, re-run the checks); anything new
on `main` that isn't understood is raised with the owner first.

## 2. Waiting on the owner

1. **`firebase deploy --only firestore`**: done by the owner on 17 Oct 2026 (through v0.45.0: saved journals, courses, profile pictures, kept messages). Run it again after any release that changes `firestore.rules`.
2. **Firestore index suggestions** (Query insights, e.g. `ledger WHERE status = ? COUNT`): create them with the console's one-click
   "Create index" when they appear.
3. **The agent-layer scope PDF**: attach it to the staff library entry "Where AI agents meet #NotesApp".
4. **Legal draft set** (counsel pack, fixed documents 1.2–3.2, equity plan, five-director consent): drafts are **kept out of the
   repository on purpose** and are still open.
5. **Dojah live mode** and **Paylony live keys**: both are still on test/sandbox (`docs/BUILD_LOG.md` "Going live with Dojah"; `lib/paylony.ts`).
6. **naapp.tech (the .tech No Excuses Fund, applications close 15 Dec 2026; the owner chose naapp.tech over notesapp.tech on 30 Oct 2026 and is applying for it through the .tech startup programme, `docs/FUNDING.md`):** register it in the company's name, then
   follow `docs/DOMAIN_SWITCH.md` (Vercel domains, Firebase authorised domains, Resend, webhooks, LinkedIn/X callbacks,
   then `NEXT_PUBLIC_ROOT_DOMAIN=naapp.tech`). The fund wants the **primary** site on .tech: every link we publish should use it.
7. **Before the fund's code review** (terms 4.5: read-only repository access may be asked for): decide what reviewers should
   not see (company numbers, counsel's advice, partner details in `docs/BUILD_LOG.md` and this note) and move it out. Removing it
   from the files is not enough: git history keeps it, so share a clean copy of the repository (a fresh repo from the current
   files) rather than this one.
8. **Weekly digest:** Admin → Weekly digest: Preview, Send me a test, then Turn on. Check the Resend plan first (free = 100
   emails a day for everything). Links are signed with `CRON_SECRET` unless `EMAIL_LINK_SECRET` is set.
9. **After merging v0.38.0:** `firebase deploy --only firestore` (browsers can no longer create notifications or comments;
   until it's deployed the old rules still allow it), create the Upstash database (`UPSTASH_REDIS_REST_URL`,
   `UPSTASH_REDIS_REST_TOKEN`), and run the journal author backfill (Admin → Maintenance: Dry run, then Apply; or `npx -y tsx scripts/backfill-author-uids.ts` then `--apply`).

10. **Staging:** `docs/STAGING.md` (a second Firebase project and the `staging` branch on Vercel Preview).

11. **After merging v0.39.0:** file older journals under topics (Admin → Maintenance: Dry run, then Apply; or `npx -y tsx scripts/backfill-topics.ts` then `--apply`).

12. **Courses:** the owner's decisions are in `docs/COURSES.md` ("Decisions", 17 Oct 2026). Step 1, free courses with the publisher's YouTube, goes live as Notes Academy in this release; certificates, paid courses and the Enterprise packages follow. The package prices are in Admin → Pricing.

13. **MCP server (v0.46.0):** point `mcp.notesapp.name.ng` (and later `mcp.naapp.tech`) at Vercel (Vercel → Domains, then the CNAME it shows); the Firestore **TTL policy** on `agentActions.expireAt` (the log keeps 12 months) is set (owner, 19 Oct 2026) and now also declared in `firestore.indexes.json`; decide the phase 2 questions on the team hub (which plans, AI budget, referral fee) before OAuth and write tools.

14. **Discord changelog:** `DISCORD_CHANGELOG_WEBHOOK_URL` in Vercel (Production), from a new webhook (the first one was shared in chat), then redeploy.

15. **Nana gems (v0.47.0):** in Admin → Pricing → Nana AI check the model prices (US dollars per million tokens, for Pearl, Emerald and Ruby) and the naira to the dollar, and the allowances. Optional in Vercel: `NANA_MODEL_EMERALD`, `NANA_MODEL_RUBY` (defaults claude-sonnet-5-5, claude-opus-5-5), `NANA_BANK_DAYS` (7). The **TTL policy** on `nanaBank.expireAt` is declared in `firestore.indexes.json` (v0.54.0), so the next `firebase deploy --only firestore` creates it. Then `firebase deploy --only firestore` (rules for `nanaAccounts`, `nanaSpend`, `nanaBank`).

16. **Nana costs (v0.47.1):** the default model prices are now the real ones (Pearl $0.10/$0.50, Emerald $2/$10, Ruby $4/$20 per million tokens). If Admin → Pricing → Nana AI was saved with the old $1/$5, $3/$15, $5/$25, change them there: a saved config keeps its own values.

17. **Certificates (v0.48.0):** `firebase deploy --only firestore` (rules for `academies`, `certificates`, `creditTopups`). Check Admin → Pricing → certificate minimum and late claim fee. Admin → Academy (content and moderation staff) has the accreditation queue, the Certified seal per course, and find / revoke. Certificate refunds go through `refundPayment`, which revokes the certificate. Course FAQ text: `lib/academy-faq.ts` (also the help article `notes-academy-faq`).

18. **Chat reactions and Delete for me (v0.49.0):** `firebase deploy --only firestore` (read rule for `chatHidden/{uid}/chats/{cid}`); until then a member's "Delete for me" is saved but the messages stay on their screen.

19. **Course likes, saves and reviews (v0.52.0):** `firebase deploy --only firestore` (rules for `courseReviews`, `courseLikes`, `savedCourses`). Until then the Saved page and course cards can't show your saved courses. Reporting a review isn't built yet: remove abusive ones in the Firestore console for now.

20. **Nana's suggestions, subtopics and subcategories (v0.53.0):** `firebase deploy --only firestore` (read rules for `subtopics` and `storeSubcategories`, and `subcategory` on store items). Until then saving a Market item with a subcategory is refused by the rules; journals and courses work. Suggestions use the platform AI key (`ANTHROPIC_API_KEY`) on Pearl; without it they fall back to matching words in the title. New subtopics go live without review: check Admin → Topics now and then.

21. **Paid courses, co-tutors and course details (v0.55.0):** `firebase deploy --only firestore` (a paid course's lessons stop being public; rules for `courseLinks`, `courseTutorInvites`, `coursePurchases`). Uploaded video needs `CLOUDFLARE_STREAM_TOKEN` (already used by view-only items) and PDFs `R2_PRIVATE_BUCKET`. Course sales go through the usual ledger as kind `course` (paid out automatically after 7 days, like downloads); Admin → Payments refunds a course only within 7 days and before the learner started, which is also what the learner's own Refund button does. The live-class and group links are private (`courseLinks/{id}`).

22. **Shipments (v0.56.0):** `firebase deploy --only firestore:indexes` (the new `parcels` index on sellerUid, kind, createdAt; until it's built the Shipments list errors). Logistics businesses switch Track on in Your site. Shipments come with Business and Enterprise; deliveries are paid by the customer (`/logistics`, `/pricing`). Next: API and webhooks on Enterprise (to be agreed with the owner).

23. **Logistics network (v0.57.0):** `firebase deploy --only firestore` (rules: `weightKg` on store items, `logisticsProviders` server-only). Until then saving a store item with a weight is refused. Check Admin → Pricing → Logistics network (add-on ₦4,500/month, 30-day trial, our commission 10% of providers' delivery earnings, at least ₦100). Delivery partners' earnings are `shipping` ledger entries (`<ref>_ship`), held with the store order and released with it on confirm; release them in Admin → Payments like store orders. Add-on providers' tracking links go to /track (their own Track page needs Business). Later: Nana rate suggestions, provider API and webhooks on Enterprise.

24. **Community and Events (coming soon, v0.57.1):** pages only (`/community`, `/events`). The owner's decisions (19 Oct 2026) and the phases are in `docs/COMMUNITY.md`. The giving charges there (wallet bands like bank transfers, card at Paystack's cost plus the band) were approved on 19 Oct 2026; giving itself is phase 2.

25. **Call safety code and screen sharing (v0.60.0):** nothing to deploy. The code is made in the browser from both devices' per-call certificates (`lib/calls.ts`), so it proves no one sat in the middle of the handshake that passes through `calls/{id}`. Screen sharing shows only on computers (`getDisplayMedia` and a fine pointer); phone browsers and installed web apps can't capture the screen.

26. **Group calls (v0.61.0):** `firebase deploy --only firestore` (rules for `groupCalls` and their `links`, and the index on `groupCalls` memberUids + status; until the index is built, nobody is rung and Join call doesn't show). Calls stay phone to phone (a mesh), so they cost nothing to run; the TURN relay is used as for 1:1 calls. A call everyone left without saying so is closed when someone next starts one in that group. Bigger meetings need a paid video service (Community phase 3).

27. **Analytics (v0.64.0):** `firebase deploy --only firestore` (the `ownerViews` rule and four indexes: ledger and payments by publisherUid + createdAt, bookings by publisherUid + createdAt, storeOrders by sellerUid + paidAt). Until the indexes are built the page still works, reading each member's documents and filtering them (slower for big sellers). Visits by page and source count only from deploy day. The sites plan (looks, kits, the Community theme) is `docs/SITES.md`.

28. **Sites for every plan (v0.65.0):** `firebase deploy --only firestore` (the `sites/{uid}` rule: anyone reads, only the server writes). From this release Free Basic and Pro members have a site at `/s/<username>` (readers still don't); a Free Basic site doesn't show Track (Business and above); Shop stays, at the plan's store commission, and Aurora and Maroon fall back to Legacy below Pro; nothing stored is deleted. Site reminders (About and Contact) still show only on Business and Enterprise. After a downgrade from Business a member's own domain keeps working on purpose (owner, 21 Oct 2026); everything else follows the new plan, commissions included (they are read from the current tier).

29. **Scholar and the academic sections (v0.66.0):** nothing to deploy beyond item 28. Dark mode turns the site's ink, paper, card, slate and rule colours round through CSS variables (`app/globals.css`, `[data-site-dark]`); the colours are variables everywhere now, with the old values as the fallback, so the main site is unchanged. The globe's land is a 2° mask made once from Natural Earth (public domain) in `lib/globe-land.ts`; places are `lib/places.ts`.

30. **Free trials (v0.67.0):** nothing to deploy. Every trial is 15 days (`lib/trials.ts`): Pro and Business each once per account (`users.trials`), Business once per registration number for organisations (`orgTrials`), and a paid plan between two trials (`users.lastPaidAt`, set by payments and renewals). The old organisation trial (`trialUsedAt`) counts as a Business trial. The logistics add-on's trial is capped at 15 days even if Admin → Pricing still says 30. The daily expiry (`expireOrgTrials`) returns an account to the plan it pays for, or Free Basic. Terms updated without a new legal version (no re-acceptance asked).

31. **Inventory (v0.68.0):** `firebase deploy --only firestore` (rules for `inventory` and `inventoryMoves`, server-only, and two indexes on `inventoryMoves`: ownerUid + at, ownerUid + itemId + at; the history works without them, more slowly). Sales are recorded from the deploy on; stock changed in the item editor isn't in the history (only Inventory's own changes, orders and refunds are). The add-on's price and trial are in Admin → Pricing.

32. **Publications import (v0.69.0):** nothing to deploy. Crossref and ORCID are public APIs with no key (Crossref is sent our contact address, as it asks). The ORCID sync runs in the reminders cron (`syncOrcidSites`, 25 sites a run, each at most every 20 hours). Google Scholar can't be read by other sites, so Scholar lists come in through its BibTeX export.

33. **More kits and the cover photo (v0.70.0):** nothing to deploy. 16 kits (`lib/site-kits.ts` KITS); the cover is `sites/{uid}.cover` (https pictures only).

34. **Courses on sites, the storefront and basket, WebP (v0.72.0):** nothing to deploy. A member's course opens inside their site (`app/(site)/s/[username]/courses/[slug]`, with `MemberProvider`; middleware rewrites `/courses/<slug>` on their domain and lets `/api/academy/…` through); only a course they teach shows. The site shop is `components/site/Storefront.tsx` with `shopStyleOf`/`sortItems` in `lib/site-kits.ts` (state in the address: `?cat=&sort=&q=`); the announcement bar is `sites/{uid}.announce` (`cleanAnnounce`, 90 characters); "Order on WhatsApp" buttons are gone (owner: orders stay on #NotesApp; `cleanButton` turns a saved one into Contact us; the strip still lists WhatsApp as a contact). **The basket:** `payments/{ref}` kind `store_cart` lists its orders `{ref}_1…n`, each an ordinary `store` payment with `cartRef`; `fulfillPayment` settles them (`paidWith`), then the basket; delivery once on the first order (`lib/cart-server.ts basketDelivery`, also `/api/logistics?view=basket`); `refundPayment` refunds an order's share of the basket's Paystack transaction and refuses the basket itself; reports skip `store_cart`; card only (not the wallet); tests `test:cart`, `test:cart-server`; a shop-first home with a cover opens with `StoreBanner` in `SiteHome.tsx`. Pictures go up as WebP: `asWebp` in `lib/upload.ts` (rules in `lib/upload-rules.ts`, test `npm run test:uploads`); academy logos and signatures stay PNG for the certificate renderer.

35. **Beauty and wellness kit (v0.73.0):** nothing to deploy. Four kits `beauty-spa|massage|hair|nails` (`beautyKits()` in `lib/site-kits.ts`, `family` groups them into one card in `KitPicker`); the old `spa`/`salon` ids resolve through `kitOf` and `isBeautyKit`. Hero `style: "photo"` + `eyebrow` (`SitePhotoHero`, Clean look only); services take `minutes`, `group`, `image` (menu cards in `Services`); the side/bottom Book your appointment tab is in the site layout when `isBeautyKit(kit)` and sessions are on; background `night` sets `data-site-dark` (the Scholar dark colours). Per-service booking (own price and length) is not built: the owner said not yet. Since then (same item): the **Luxe** look (`lib/site-themes.ts`; `isCleanLike` covers Clean and Luxe; Luxe always uses the photo hero, falling back to the cover); `sites/{uid}.focus` (`SITE_FOCUS`: mix, shop, services, courses, notes) orders Home in `SiteHome.tsx`; button kind `services` → `/#services`; `info.email` shown in the strip instead of the phone; `SocialLinksRow light` over the photo and in the footer; Fashion uses Luxe with `ShopByCategory`.

36. **Community and Events (v0.74.0):** `firebase deploy --only firestore` (server-only rules for `communities`, `communityMembers`, `communityPosts`, `communityComments`, `communityLikes`, `events`, `eventRsvps`, `eventReminders`; indexes: communityPosts by cid + channel + createdAt, events by hostUid + nextStartAt; posts load without the index, more slowly). Event reminders run in the reminders cron (`eventReminders`). Circles are group chats with a `communityId` (up to 50 people, the group-chat limit; bigger rooms are phase 2). Not yet: giving, paid tickets, our own live streaming, reports to #NotesApp from inside a community (community moderators remove posts today), an Events tab on profiles and in Explore.

37. **Audio rooms and the group-style feed (v0.75.0):** `firebase deploy --only firestore` (rules for `communityRooms`, its links and chat, 2 indexes: cid+status, hostUid+status). `lib/rooms.ts` (who is on stage, `linksFor`: stage mesh, host→listener links with the host's Web Audio mix), `lib/rooms-server.ts`, `/api/community/rooms`, `components/community/AudioRoom.tsx`. Phone to phone, 20 listeners; the Team hub shows a reminder until `CLOUDFLARE_REALTIME_APP_ID`/`_TOKEN` are set (the relay is not built yet; owner: start small, upgrade later). Room chat: `communityRooms/{id}/chat` (rules: people in a live room write as themselves, 500 characters, no edits; `removeChat` for the host or a moderator via `{action:"unchat"}`; `endRoom` deletes it). Churches and NGOs kit: `COMMUNITY_KITS` in `lib/site-kits.ts`; `components/site-settings/CommunityPanel.tsx` on Your site (start a community prefilled, or link one the member owns/admins via `/api/community?run=1` + `POST /api/site/community`, `linkCommunity` in `lib/site-server.ts`); `sites/{uid}.community` puts a Community link in `SiteNav`. Own pages: `/community/[feature]` from `lib/community-features.ts` (general, spaces, circles, audio-rooms; screenshots in `public/images/community/`), linked from the footer and `/community`. `leave`/`removeMember` also take the person out of the community's Circles. Help articles added for every feature since v0.60 that had none (see the changelog). Feed redesign in `components/community/Feed.tsx`; comments now keep `authorAvatar`.

38. **Shop collections, Notes topics, Community Events page (v0.76.0):** nothing to deploy. `shopCollections`/`collectionKey` in `lib/site-kits.ts` (labels = the publisher's subcategories when any item has one, otherwise each item's badge; spellings grouped) drive `SiteShop` links (top 5, rest as chips, `?c=` in the address); `SiteNotes` links by `topicsOf`; `/community/events` from `lib/community-features.ts`.

39. **Kits refreshed (v0.77.0):** nothing to deploy. The 11 business kits in `lib/site-kits.ts` now carry grouped starter menus, industry FAQs, hours, two buttons and `bestFor` (shown on `KitPicker`); food, fitness, events and real estate are Luxe, school and church use the photo hero on Clean. `menuActionOf(kit)` sets the menu card button (Order/Apply/none/Book now). `SiteHome` shows the store banner only when the shop leads Home or a shop without journals has no hero. Below-fold site images are lazy with `decoding="async"`.

40. **Community on the member's site (v0.78.0):** nothing to deploy. `app/(site)/s/[username]/community` renders `CommunityView` inside the site when `sites/{uid}.community` is set and `communityPage !== false`; `middleware.ts` rewrites `/community` on member domains and lets `api/community`, `api/events` and `api/upload` through. `components/community/place.tsx`: `CommunityPlaceProvider` (tabs stay on `<site>/community`), `mainHref` (profiles and Messages go to www on a member domain), `communityUrl` (invite/share links). Step 3 has `CommunityPageCard` (link or switch the page; `/api/site/community { cid, page }`).

41. **Naija Exam Prep (v0.79.0):** three steps before it's live. (1) Vercel → Domains: add `prep.notesapp.name.ng` (CNAME to Vercel). Until it's added, leave this release unmerged: the main site sends `/exam-prep` to that address. (2) Firebase → Authentication → Settings → Authorised domains: add `prep.notesapp.name.ng` (students sign in on that address). (3) Vercel → Environment Variables: `EXAM_PREP_PASS_KEY`, a P-256 private key (the one-liner is in docs/ENVIRONMENT.md); without it, free questions still save offline but pack questions don't. No rules or indexes to deploy (the `prep*` collections are server-only, closed by default). Then Admin → Naija Exam Prep → Import → Import the starter set (120 original questions, labelled Nana AI-assisted draft), have reviewers approve them, and publish: nothing shows to students before that. `lib/exam-prep.ts` (pure rules), `lib/exam-prep-server.ts`, `/api/exam-prep/*`, `/api/admin/exam-prep`, `app/exam-prep/*`, `public/sw.js` (offline, prep pages only). Packs are platform revenue: `fulfillPayment` grants the months (kind `exam_pack`) and writes no publisher ledger entry.

42. **Note wording, brand guidelines, young members (v0.80.0):** nothing to deploy. The guidelines are `lib/brand-guidelines.ts` (the page and the zip share them); after changing a logo file, rebuild the zip with `npx -y tsx scripts/brand-pack.mjs` (needs `zip`). The young-members plan is `docs/YOUNG_MEMBERS.md`; its team hub items, Legal included, are `PREP_YOUNG_BACKLOG` in `lib/team-seed.ts`, added once when a super admin opens the hub. Exam Prep invites now carry subjects (`prepInvites.subjects`, `kind` single|open, `maxUses`, `acceptedBy`, `active`); a reviewer's `prepReviewers.subjects` limits their queue and reviews, and `reviews`/`reviewsByMonth` count their work (for wallet pay later). Any reviewer added before this has no subjects and sees nothing until Admin gives them a subject link.

43. **Communities in Explore and Trending; Notes Life across NotesApp (v0.81.0):** nothing to deploy (single-field queries only). `isDiscoverable` (not invite-only) and `trendScore` in `lib/community.ts`; `directory` hides invite-only communities from non-members, `trendingCommunities` (`/api/community?trending=1|7|30`, CDN-cached 5 min). Notes Life: `lib/life/social.ts` (pure: twice-a-day card, privacy, who may be shown), `lib/life/social-server.ts`, `/api/life/social` (`?feed=1`, `?uid=`, `?privacy=1`, POST the switches `users.lifeShow`/`users.lifeCard`, written by the server so no rules change), `components/life/LifeFeedCard.tsx` (feed), `components/life/PlaysLife.tsx` (profile, store, course). Tests: `test:life-social`, `test:life-social-server`, both in CI.

44. **Team hub → Time (v0.82.0):** nothing to deploy beyond `firebase deploy --only firestore:rules` (seven new server-only collections, closed by default anyway: `timeTimers`, `timeEntries`, `timeSheets`, `timeLeave`, `timeProjects`, `timeLeads`, `timeNudges`; single-field queries only, so no indexes). The rules the owner set are at the top of `lib/time.ts` (pure): a 20-hour week, check-ins every 30 minutes with 10 minutes to answer (unanswered stops at the last answer), meetings wait for their planned length, midnight stop, Friday 4 pm reminder, approval by team leads of the person's departments or super admins and never your own. `lib/time-server.ts` (timer, entries with `uidWeek`/`week` keys, timesheets, leave, projects with running minute totals, leads, `approvedMinutesByUid` for payroll, `sweepTimers` and `fridayNudges` in the 15-minute cron), `/api/admin/time`, `app/(main)/admin/team/time/page.tsx`, `components/TimeCheck.tsx` (the check on every page, staff only). Payroll: `PayStaff.basis` (hourly is the default for new people; existing records stay monthly until finance edits them) and `hourlyKobo`; a run pays hourly staff their approved minutes in the month × rate and needs their staff login linked. The setup steps are on the team hub (`TIME_BACKLOG`). Tests: `test:time`, `test:time-server` (Firestore + Auth emulators), both in CI.

45. **Teen protections (v0.83.0):** nothing to deploy. `lib/young.ts` (pure age rules, birth month and year only), `prepTeens.birth` (asked when teen mode is turned on, 13 to 17; teens from before are asked once on the Exam Prep card), `teenGate` in `lib/comments-server.ts` (replies to a teen's journal or comment only from people they follow, moderators aside), and teens' moments for mutual follows only (`canSee`/`listFeed` in `lib/moments-server.ts`; `setMomentPrefs` refuses public). Tests: `test:young`, `test:young-server`, in CI.

47. **Kids mode (v0.85.0):** `firebase deploy --only firestore:rules` (`isKid()`: a child profile can't edit `users`, claim a `usernames` entry or create `follows`; `kidProfiles`, `kidPlay`, `kidReports` are server-only). It needs the service-account key (already set) to mint custom tokens. `lib/kids.ts` (pure), `lib/kids-server.ts` (add/update/remove, `enterKid` and `exitKid` mint the sign-ins, PIN by scrypt with 5 tries then 15 minutes, `lifeGate`, `sendKidReports` on Sundays from 5 pm in the cron), `/api/kids`, `/profile/family`, `/kids`, `components/KidGuard.tsx`. Kids' Notesville: `richList(…, kidView)`, no friends, invites, referral or VIP bar in `/api/life`. Child profiles can't buy (`/api/exam-prep/checkout`, `/api/paystack/initialize`; no email elsewhere). Tests: `test:kids`, `test:kids-server`, in CI.

48. **Turning 18 (v0.86.0):** nothing to deploy. `lib/young.ts` (`graduationDue`, `cleanChoice`, `keepFlags`), `lib/young-server.ts` (`graduationStatus`, `exportMine`, `graduate`, `birthdayBells` in the cron), `/api/young`, `/eighteen`, `components/EighteenBanner.tsx`. The keep flags are read in `serverPublicUsers` (lib/users.ts), `sendMessage`, `checkAddable`, `teenGate` and the moments rules. The digest skips teen accounts; the Exam Prep board shows the real name only with `prepBoard.realName`. Tests: in `test:young`, `test:young-server`.

49. **Schools on Naija Exam Prep (v0.87.0):** nothing to deploy (the `prep*` collections are closed by default; single-field and array-contains queries). `lib/prep-schools.ts` (pure), `lib/prep-schools-server.ts` (`applySchool`, `decideSchool`, `setAgreement`/`signAgreement`, `addTeacher`, `createClass` with a unique code in `prepClassCodes`, `joinClass`, `classView`), `/api/exam-prep/schools`, Admin → Naija Exam Prep → Schools, `app/exam-prep/schools`, `app/exam-prep/class/[id]`, `components/exam-prep/ClassCode.tsx` (on Progress), `/schools` and `/class` in the prep routing (`middleware.ts`). **The agreement text is Legal's and lives only in `prepConfig/schoolAgreement`** (the owner's rule: no legal drafts in the code); until it's set, approved schools can't sign. Tests: `test:prep-schools`, `test:prep-schools-server`, in CI.

50. **Client invoices (v0.88.0):** `firebase deploy --only firestore:rules` (four server-only collections: `invoices`, `invoiceCounters`, `invoicePays`, `invoiceSettings`; single-field and array-contains queries only). `lib/invoices.ts` (pure), `lib/invoices-server.ts` (drafts from approved billable entries, send with number and the client's link token, Paylony transfer account / CardTap / Paystack, `checkPay` on a clear yes only, `settlePaid` → ledger `income/client_invoice` as the system, `weekInvoiced` blocks returning a billed week, `sendInvoiceReminders` in the 15-minute cron), `/api/admin/invoices` (finance), `/api/invoices` (the client's link), `/invoice/[id]`, `components/time/InvoicesTab.tsx`. The Paylony webhook also calls `checkPay`. The Paylony transfer account's reply fields are read loosely (`account_number`/`accountNumber`…): check the first real one in Admin → Paylony and adjust `startPay` if it differs. Tests: `test:invoices`, `test:invoices-server`, in CI.

51. **More Exam Prep subjects (v0.89.0):** nothing to deploy. Admin → Naija Exam Prep → Import → Import the starter set again: `addMissingSubjects` (lib/exam-prep-server.ts) first writes the default subjects the site doesn't have yet (Physics, Chemistry, Biology, Economics and Government for each exam; subjects already there are left as edited), then the 300 new questions go in as in review; the English and Maths ones already imported are skipped by id. Each subject is one file in `scripts/exam-prep-questions/` (`node scripts/exam-prep-questions/check.mjs <subject>` checks it); `scripts/exam-prep-starter.mjs` builds them in with every answer letter used 5 times in 20. Invite a reviewer per new subject, approve, publish.

52. **The school pack (v0.90.0):** nothing to deploy. A class now has a size (`seats`, 1 to 300, required when it's made; the teacher or lead can change it, never below who has joined). Joining with the class code gives a place and the class's exam pack for 12 months, free during the pilot: an access source of kind `school` (`ref` `school:<classId>`) in `prepAccess`, added on top of anything the student paid for. A full class refuses new students. Leaving, or the teacher's Remove, frees the place and sets `endedAt` on that source, and `recomputeExpiry` drops it, so a pack the student paid for is kept. `lib/prep-schools.ts` (`cleanSeats`, `seatsLeft`, `SCHOOL_PACK_MONTHS`), `lib/prep-schools-server.ts` (`joinClass`, `endPlace`, `removeStudent`, `setSeats`), `/api/exam-prep/schools` actions `seats` and `remove`. Classes made before this have no size: their students are asked to wait until the teacher sets one. Billing per student after the pilot is still to build.

53. **Backfill safety and admin masking (v0.91.0):** `firebase deploy --only firestore` (rules and the two `adminViewLog` indexes). The rules now keep `payments`, `merchOrders` and `leads` from every staff browser, so Payments, Merch and Leads load through `/api/admin/payments`, `/api/admin/merch` and `/api/admin/leads` (GET), which mask emails and phones (`maskContacts`, `lib/pii.ts`); `/api/admin/user-emails` and the Credits search mask too. `<Masked>` (`components/admin/Masked.tsx`) has Show: a reason, then `/api/admin/reveal` returns the real value for the departments in `REVEALS` and writes `adminViewLog` (Admin → View log, super admins and Legal). Merch keeps the delivery address readable. Backfills (`lib/backfills.ts`): the dry run returns a `planHash`; Apply needs it and `backupConfirmed` (the command-line scripts need `--apply --backup-taken`); every apply is a `maintenanceRuns/{runId}` with `changes/{noteId}` before-images, and `undoRun` restores those not edited since. Deploy the rules after the code, or the old pages' direct reads fail in between.

54. **Stage-trigger numbers (v0.92.0):** `firebase deploy --only firestore:rules` (`opsDaily` server-only). The dashboard card (`components/admin/StageTriggers.tsx`, `/api/admin/triggers`, `lib/ops-metrics.ts` lines, `lib/ops-metrics-server.ts`) gathers the five numbers at most every 30 minutes. Timings (page LCP, feed, search from a quarter of visits through `/api/perf`; the revenue report's build time) are samples in Upstash Redis, `perf:<metric>:<day>`. `opsDaily/<day>` counts scheduled-job starts and finishes (`trackJob` around `/api/cron/reminders`; a start with no finish is a run the time limit cut off), NKENNEAi firewall blocks, and the day's active members (presence in the last 24 hours). **Owner, for reads per member:** give the server's service account the **Monitoring Viewer** role in Google Cloud (IAM); until then the card says "not connected". Video stored reads Cloudflare Stream's storage usage against the plan.

55. **Backups and restoring (v0.93.0):** `firebase deploy --only firestore:rules` (`backupLog` server-only). Admin → Backups (`app/(main)/admin/backups`, the owner only) works in the browser with the owner's own Google sign-in (`lib/backups-client.ts`, Google Identity Services, scope `datastore`) against Google's Firestore Admin API; the site's server key gets no backup or restore rights, and `/api/admin/backups` only gates the page and keeps `backupLog`. **Owner, once:** in Google Cloud → APIs & Services → Credentials, create an OAuth client ID (Web application) with authorised JavaScript origins `https://www.notesapp.name.ng` and `https://notesapp.name.ng` (and the new domain later); put its id in Vercel as `NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID`; redeploy. The Google account you sign in with needs Owner or Cloud Datastore Owner on the project. Then on the page: switch on point-in-time recovery and delete protection, add daily (kept 14 days) and weekly (kept 14 weeks) backups. Switching either protection off is left to the Google Cloud console on purpose. **Restoring:** a restore or point-in-time copy always makes a new database (`restore-YYYYMMDD-HHMM`, `clone-…`). To switch the site to it: deploy the rules and indexes to it (a `"database"` entry in firebase.json, then `firebase deploy --only firestore`), set `NEXT_PUBLIC_FIRESTORE_DATABASE_ID` to its name in Vercel and redeploy; `lib/firebase.ts` and `getAdminDb()` both read it. The off-project vault and change log in the plan doc are separate work.

56. **WAEC and NECO question bank (v0.94.0):** nothing to deploy. Admin → Naija Exam Prep → Import → **Import the starter set** once more: `addMissingSubjects` adds the 11 new WAEC/NECO subjects (`SSCE_EXTRA` in `lib/exam-prep-catalog.ts`), then 1,520 new questions arrive **in review** (provenance AI draft), 50 per exam per subject, 20 free; the 420 already there are skipped. `importQuestions` now reads and writes in batches of 400 so the whole set fits the 60-second route limit (1,940 in under a second on the emulator). `reviewQueue` now filters exam and subject in the query (one query per subject for a reviewer) instead of after its 500 limit, which had hidden whole exams; the Questions tab has a subject filter. Source: `scripts/exam-prep-questions/ssce/<subject>.mjs` (one file per subject, WAEC and NECO lists), checked by `node scripts/exam-prep-questions/ssce/check.mjs`; rebuild with `node scripts/exam-prep-starter.mjs`. **Reviewers, look twice at:** Government (why Nigeria nationalised BP in 1979), Civic Education (the 2024 anthem "Nigeria, We Hail Thee"), Financial Accounting (Consolidated Revenue Fund), Commerce (stale cheque after six months), Islamic Studies (kaffarah wording) and CRS (Bible translation wording). Invite a teacher per new subject (Reviewers → Make a link).

57. **The Wuse streets, errands and Emerald (v0.95.0):** **Done:** the owner deployed `firebase deploy --only firestore:rules` (confirmed 29 October 2026). Still waiting: Emerald's and Chinasa's photos. (lifePresence accepts `market` and `wuse2`). Two new places beside the first street (`lib/life/catalog.ts` `MARKET_SHOPS`, `STREET`, `ERRANDS`; the 3D strip is `strip()` in `components/life/world.ts`, one builder for both, with walking, a following camera, traffic, hawkers and night lights). Errands are server-paid (`errand_start`/`errand_finish`/`errand_cancel` in `lib/life/server.ts`), each once a game day (`errandDay`, `errandsDone`); street food and the barber go through `street` (and CardTap). Emerald Ezurukam is a resident at N$ 12bn (#1); his real photo goes in `photo` on his `RESIDENTS` entry when the owner sends it (`public/images/life/partners/`). His convoy (`CONVOY`, `convoyAt`) is at the Wuse bus stand at 8 AM, 1 PM and 6 PM game time for 30 game minutes; `convoy_gift` pays N$ 100,000 once per 30 game days per player (`convoyAt` on the player, a `gift` line in lifeTx). Tests: `npm run test:life` ("wuse streets ok").

58. **Restrooms away from home (v0.96.0):** nothing to deploy. `RESTROOMS` and `restroomBoost` in `lib/life/catalog.ts`; the `restroom` action in `lib/life/server.ts` works out the boost (100 fills the need, 50 adds 50) and charges the Wuse Market units (WC N$ 500, shower N$ 800, through CardTap). The player now keeps `lastSwimAt` (pool day pass or lesson) and `lastVipAt` (VIP bar), set by the `hotel` action: the pool shower and VIP restroom fill the need only within 24 game hours of those. 3D: an outdoor shower stand on the pool lawn and the mobile WC/shower cabins at the west end of Wuse Market (`world.ts`). Tests: `npm run test:life` ("restrooms ok").

59. **LUXNAS, billboards and walking people (v0.97.0):** nothing to deploy. LUXNAS (partner, CEO Chinasa Odina, @luxnas / @chinasa, `LUXNAS` in `lib/life/catalog.ts`) replaces the tailor shop on Wuse Market: brand `luxnas` with jobs (`lux_*`, place `market`, `needLuxCert`), LUXNAS Academy (`LUX_COURSES`; `lux_enroll` / `lux_class`; certificates in `luxCerts`, kept apart from Digital Witch `certs` so they don't open tech jobs or the giveaway), shifts counted in `luxShifts`, and the `luxnas_studio` outlet (partner panels now take `chef_adams`, `itel` or `luxnas`, styled by `PS` in `LifeGame.tsx`). Chinasa is a resident (her photo goes in `photo` when sent). 3D: rooftop and roadside billboards on both Wuse streets, a LUXNAS board drawn in code, scrolling red LED street signs (`ledSign`), and `person()` limbs that swing from hip and shoulder (`walkCycle`) with dress styles `gown`, `skirt` and `bikini`. Tests: `npm run test:life` ("luxnas ok").

60. **Motion in the older scenes (v0.98.0):** nothing to deploy. `walkers()` and `traffic()` in `components/life/world.ts` are shared by every outdoor scene (the first street, Chef Adams, itel Energy, Digital Witch, the Candellux front, and the Wuse streets); the Candellux pool has ladies in bikinis swimming, on loungers and walking the poolside. Animations run from `anims` each frame and are cleared with the scene.

61. **Exam Prep second batch (v0.99.0):** **Imported on production** (the owner confirmed it on 29 October 2026); the 2,150 are in review. Nothing to deploy. Admin → Naija Exam Prep → Import → **Import the starter set** once more: the 1,940 already there are skipped and 2,150 new questions arrive **in review** (50 more in every subject of every exam: JAMB to 70 a subject, WAEC and NECO to 100; 20 free in each new set). Source: `scripts/exam-prep-questions/batch2/<subject>.mjs` (one file a subject, keyed by exam; `batch2/topics.mjs`), checked by `node scripts/exam-prep-questions/batch2/check.mjs <subject>`, which also rejects any repeat of a question already in the set; rebuild with `node scripts/exam-prep-starter.mjs` (ids carry on: `jamb-phy-21`…`70`, `waec-hist-51`…`100`). **Reviewers, look twice at:** Islamic Studies (Jama'atu Nasril Islam founded 1962), Civic Education (loss of citizenship for a naturalised citizen jailed 3+ years within 7 years, section 30), Geography (774 = 768 LGAs + 6 FCT area councils; heaviest rainfall around Bonny and Calabar; bitumen in Ondo State), Financial Accounting (5% interest on partners' loans under the Partnership Act 1890 when there is no agreement), Computer Studies (magnetic core memory as second-generation).

62. **Send-Na (plan only, v0.99.1):** nothing built, nothing to deploy. The owner decided on 29 October 2026: NotesApp verifies WhatsApp; the NotesApp team owns deliverability and the compliance department reviews abuse; WhatsApp booking reminders are a paid add-on. Suggested and awaiting a yes: Termii with Africa's Talking for SMS, Pearl at 4,000 emails (§9). `docs/SEND-NA.md` is the plan: an email platform priced in Naira on Na-Emperor (SES first, Resend kept as the fallback for our own mail), with a WhatsApp and SMS channel that also delivers the booking reminders still open on the roadmap, sign-in codes now and wallet codes later. Prices set by the owner: Free 3,000 a month (used first on every plan), Pearl ₦1,500, Emerald ₦12,500, Ruby ₦40,000, also a NotesApp add-on; the email counts and Pearl's thin margin are in §6. The owner's decisions are listed in its §9 (name and address, prices, SMS gateway, WhatsApp Business verification, who owns deliverability and abuse). Shown on `/roadmap` (an item and the "not live" list) and on About.

63. **Day, Night, the African pattern and emoji packs (v0.100.0):** nothing to deploy. Day is the default; to make Auto the default for new devices, change `DEFAULT_THEME_CHOICE` in `lib/theme.ts`. Night flips the colour variables on `<html>` and pins ivory words on crimson, rose crimson words and dark overlays back (`app/globals.css`), so pages using the usual colour names follow on their own; a few hard-coded light boxes (some Moments dialogs, the pricing table) may still need a look in Night. The pattern's drawings are in `lib/africa-drawings.ts` (add one there and rerun `npx -y tsx scripts/african-pattern.ts`); the Afro culture emoji pack reuses them. Paid packs (Summer, Spooky, Celebrate) are refused on send for Free Basic and Standard; an edited message isn't checked yet. Flags use Google's Noto Color Emoji font so they show on Windows too. The header's round ☀/☽/◐ button taps through the three. Pro, Business and Enterprise choose their own chat background (pattern, plain, six colours or their own picture, `userPrefs.chatBackground`); a lapsed plan shows the pattern again and keeps the choice for when the plan comes back.

64. **Payments and the mobile apps (plans, v0.100.2):** nothing to deploy. The owner decided on 29 October 2026: Paystack keeps cards and subscriptions and is the payout backup; Paylony takes bank transfers and Tap2Pay; Flutterwave comes with Kenya, then Ghana (`docs/PAYMENTS.md`). NotesApp Inc (Delaware) is due to be incorporated in about two weeks: then get its D-U-N-S number, and open the Apple and Google developer accounts in its name. The apps are scaffolded in `mobile/` (Capacitor around the app address, its own packages, outside the web build; `docs/MOBILE-APPS.md`). Decided later the same day: app ID `tech.naapp.app` (applied for through the .tech startup programme), store name "NotesApp" with the line "Publish. Book. Sell. Connect. Get paid.", plans sold only on the web, Flutterwave in Kenya first (Kenyan members are already here: account checks now, payment layer in November, pilot in early December, open in January 2027), Ghana four to six weeks later; Termii for Send-Na SMS; Send-Na Pearl at 4,000 emails a month on top of the free 3,000.

65. **Vision and mission (v0.100.3):** nothing to deploy. The owner chose the vision "Africa's knowledge, shared, valued and rewarded." on 29 October 2026. The words live in `lib/site.ts` (`VISION`, `MISSION`, `MISSION_PILLARS`, `VALUES`), shown on About (`#vision`) and copied into `docs/ENGINEERING_GUIDE.md` and the investor deck's opening slide; change them in all three together.

66. **Discount codes, referrals and affiliates (plan, v0.100.5):** nothing built, nothing to deploy. `docs/REFERRALS.md`. The owner decided on 30 October 2026: a referred friend's first month free with a card billed from month two (annual: one month's value off, billed up front); referrer paid in cash or NotesApp Credit with a bonus; affiliates 20% of plan payments for 12 months; commission on the discounted price; publisher codes on every plan; any verified member can be an affiliate. Also decided: +10% when taken as NotesApp Credit, a ₦2,000 minimum cash payout, no monthly cap (admin is alerted to sudden jumps instead).

67. **Discount codes, step 1 of docs/REFERRALS.md (v0.101.0):** `firebase deploy --only firestore` (rules for `discountCodes` and `discountRedemptions`, and four indexes). Publishers make codes at `/profile/discounts` on every plan; Growth and Finance make #NotesApp's at `/admin/discounts`. Codes work on shop items and baskets, downloads, courses, booked sessions, boosts, Nana credit, merch and the two add-ons; not yet on plans (step 2, with referrals) or certificates. A code's limits are checked when the checkout starts; if two buyers take the last use at once, both keep the price they paid and the use is marked. On packs (Nana credit, boosts) the field's preview uses the cheapest pack, so a percentage shows a smaller saving there; the server always charges the right price.

68. **Referrals and affiliates, steps 2 and 3 of docs/REFERRALS.md (v0.102.0):** `firebase deploy --only firestore` (rules for `referrals`, `referralEarnings`, `referralWithdrawals`, `affiliateOffers`, `referralAlerts`, and the new indexes). Members: `/profile/referrals` (link, earnings, cash or Credit, a bank account for members who don't sell, and the affiliate share on their own products); everyone: `/affiliates`; Finance and Growth: `/admin/referrals` (weekly leaders, jump alerts, hold). The friend's free month relies on Paystack's create-subscription with a start date and on refunding the ₦100 card check: test both on Paystack test mode before announcing. Credit withdrawals wait for `WALLET_LIVE`. The same day the owner chose **naapp.tech as the primary domain**, to be applied for through the .tech startup programme (startup.tech: sponsored for 10 years if it's the primary domain, in use within 4 months, never redirected) rather than buying n-app.tech; whether the app ID stays `tech.notesapp.app` is still to be confirmed before the first store upload.

69. **Funding applications (drafts, 30 October 2026):** nothing to deploy. `docs/FUNDING.md` has the owner's drafts for the .tech startup programme (naapp.tech as the primary domain, sponsored for 10 years: in use within 4 months, never redirected), the pitch.tech form (deadline 20 November 2026), Emergent Ventures (free exam prep, written by paid teachers), and a company summary to reuse. Fill the `[brackets]` with real numbers before sending. Peachscore was declined unless it costs nothing. The applications are on the team hub board (`lib/team-seed.ts` `FUNDING_APPS_BACKLOG`, seeded once as "funding-apps-2026-10" when a super admin opens the hub): fill the numbers by 2 Nov, startup.tech by 6 Nov, pitch.tech by 18 Nov (closes 20 Nov), Emergent Ventures by 27 Nov; the No Excuses Fund stays `fund-submit` (due 8 Dec, closes 15 Dec). NotesApp also received a Special Recognition at the Build With NKENNEAi Hackathon (October 2026) for its Swahili work.

70. **NKENNEAi recognition (v0.102.1):** nothing to deploy. #NotesApp won Special Recognition at the Build With NKENNEAi Hackathon (announced on their Discord, October 2026); it is shown on About (`#recognition-h`). The prize payment is handled by email between the owner and NKENNEAi; no bank details belong in the repository.

71. **Codes on plans and referral codes, step 3 (v0.103.0):** nothing new to deploy (the Firestore deploy from items 67 and 68 covers it). Growth and Finance make plan codes at `/admin/discounts` with the target "Plans (first payment)": the first month or year is charged at the code's price without a Paystack plan, then `startReferralSubscription` starts the plan on that card at the period's end (it refunds only a referred friend's ₦100 card check, never a real payment). A member's referral code is their username, typed under "Have a discount code?" on the pricing page. Same Paystack test before announcing: a subscription created with a start date.

72. **Coupons and Nana's pick (v0.104.0):** `firebase deploy --only firestore` again (the `savedCoupons` rule). Publishers tick **Show it as a coupon in my shop** and **Affiliates can share it** on a code (`/profile/discounts`) and **Share** it as a card; Growth's codes with **Offer it at checkout** are applied at #NotesApp's checkouts. At every checkout the field asks `/api/coupons/best` and applies the best coupon it can (marked "Nana's pick": a calculation, the largest saving after every limit, not a model call); removing it keeps it off. A code from another store is refused with "Input a coupon from this store." Saved coupons ending within 3 days: the cron's `couponReminders` job rings the bell once a day per coupon (`couponReminders/{saved id}_{day}`), and `components/CouponReminder.tsx` shows a bar on the first visit of the day (per device) and after each sign-in.

73. **Quizzes on courses (v0.105.0):** tutors add a **Quiz** lesson (CourseEditor's question builder: 1 to 50 questions, 2 to 6 answers each, the right one ticked, an optional explanation, a pass mark, 70% by default) on free and paid courses, on every plan that can teach. The lesson document holds the questions only; the answers and explanations live in `quizKeys/{courseId}_{lessonId}`, written in the same transaction as the lesson and deleted with it (or when it becomes another kind). Learners submit to `POST /api/academy/quiz` (`submitQuiz` in `lib/courses-server.ts`, enrolled learners only): it is marked on the server (`gradeQuiz` in `lib/courses.ts`), recorded in `quizAttempts/{courseId}_{lessonId}_{uid}` (attempts, best, lastPercent, passedAt) and, on a pass, the lesson is ticked off, so completion and the certificate follow. `markLesson` refuses to tick off a quiz that hasn't been passed. The editor gets the answers through the tutors' own course read (`courseForOwner`). Both collections are server-only in `firestore.rules`. Tests: `npm run test:courses` (pure) and `npm run test:quizzes-server` (emulator). Deploy: `firebase deploy --only firestore`.

74. **Community giving and paid event tickets (v0.106.0):** Deploy: `firebase deploy --only firestore` (server-only rules for `communityGifts`, `eventTickets` and `tickets`; no new indexes). Giving: a community's admins switch it on under Admin → Giving and name funds; gifts are payment kind `giving` (card, bank or the wallet), with the owner-approved charges in `lib/giving.ts` (bands ₦10/₦25/₦50; by card, Paystack's charge at cost as "card charge", in `PAYSTACK_LOCAL`: **check Paystack's current rates before launch**); the giver can cover them; no commission. Each gift is a receipt in `communityGifts` (email + `/giving`) and a `giving` ledger entry to the community owner's account (gross after the card charge, commission = the band), held 24 hours and released at the next 10:00 Lagos by the usual auto-payout run, only to the owner's payout account. Until a community is verified (`communities/{id}.verified`, or the owner's `org.rcStatus` "verified", `verified` or gold badge: `communityVerified` in `lib/community-server.ts`) each gift is capped at ₦20,000: set `verified: true` on a community from the console to lift it for an organisation checked another way. Tickets: whoever can edit an event adds ticket types on the event page (`eventTickets/{eventId}`); payment kind `ticket` (card only), sold counts move in the fulfil transaction (a payment that lands after the last ticket is `paid_slot_conflict`, to refund), one `tickets/{code}` per admission with a QR of `/events/<id>/checkin?code=…`; the host's `ticket` ledger entry has their usual commission and is released after the event ends plus the usual hold. Check-in at `/events/<id>/checkin` (typed code, or in-page scanning where the browser has BarcodeDetector). A whole refund through Admin → Payments voids the tickets (back on sale) or marks the gift refunded. Not done: one bank transfer for many gifts (each gift is its own transfer, all on the same run), Admin → Pricing for the bands, discount codes on tickets, tickets paid from the wallet, campaigns with a goal.

75. **Notes Life Low res (v0.106.1):** nothing to deploy. The owner reported the game freezing on computers (phones were fine): the full look draws soft shadows for about 100 objects at up to twice the screen resolution with edge smoothing. `components/life/world.ts` `createWorld(canvas, { low })`: Low res = pixel ratio 0.6, no shadows, no antialiasing, at most 30 frames a second; any mode skips drawing while the tab is hidden. The HD / LOW RES button in the game's top bar and Settings → Low res switch it (`notesLife:lowRes` on the device); the world is rebuilt and the current place shown again. On 1 November 2026 the owner set the next step: Low res becomes a pixel-art look, and HD a richer look with your own avatar and a city map (`docs/NOTES-LIFE-LOOKS.md`: plan and build steps, mockups first). On the roadmap as coming soon.

76. **The Notes Academy home page (v0.107.0):** `/academy` is now a product page around the catalogue. `components/academy/AcademyLanding.tsx` holds the sections (hero with the most-enrolled real course card, or a sample one when none is published, plus a quiz chip and a certificate chip; "Courses from" with the real teachers and organisations; three problem-then-answer feature blocks for building, quizzes and certificates, drawn from our own UI and the seals in `public/images/academy/`; the Teach/Sell/Grow/Learn tabs; a six-card "why" grid; live numbers; "Notes Academy for…" six audiences; help-article cards; the closing call to teach). `components/academy/AcademyPageClient.tsx` puts the catalogue (search, topics, filters, Naija Exam Prep, the shelves) in the middle at `#courses`; a `?tab=` or `?topic=` link scrolls straight to it. The numbers are counted from the same `/api/public/academy` list (courses published, the sum of `enrolCount`, distinct teachers, lessons), and any that is 0 is hidden; certificates issued are not shown because there is no public count (add one to the API, as a Firestore `count()` on `certificates` that aren't revoked, if the owner wants it). FAQ: `AcademyFaq` now takes `items`/`title`; `lib/academy-faq.ts` has a quiz question (so the course pages and `/help/notes-academy-faq` have it too) and `academyTeachFaq()` for the teachers' questions; "Visit the help centre" goes to `/help/academy`. The old "What's coming" box (which still listed quizzes) is gone. No new dependencies, no deploy steps.

77. **Public pages caught up (v0.107.1):** nothing to deploy. Every public page now describes what shipped in v0.101 to v0.106:
    `/pricing` (rows for discount codes and coupons, referrals, the affiliate marketplace, quizzes, paid event tickets and giving; a
    line on codes under Pro and Business; four more "Learn more" links), `/store-selling` (new **Discount codes and coupons** and
    **Affiliates** sections, `#discount-codes`, `#affiliates`), `/community` (a Paid tickets card, giving and ticket charges under
    What it costs), `/community/events` (`lib/community-features.ts`: a Tickets fact, Paid tickets and Giving sections), `/events`
    (links to My tickets, the tickets help article and Giving), `/organisations`, `/boost` (codes at checkout), home and About (the
    discount codes card), `/roadmap` (intro and description, last updated 1 Nov), `/status` (`lib/status.ts`: database, payments,
    email and scheduled-jobs descriptions), the footer (Affiliates, Discount codes & coupons, Community giving, My tickets, My
    giving, My coupons), `lib/site.ts` `WHAT_YOU_CAN_DO` (About, the help centre, Nana and the meta description), `lib/site-kits.ts`
    (Churches/NGOs kit), `lib/academy-faq.ts` (quizzes and discount codes) and the help articles (`plans-and-prices`,
    `commission-rates`, `payouts`, `referrals`, `discount-codes`, `selling-physical-goods`, `digital-downloads-and-courses`,
    `discovery`, `academy`, `event-tickets`, `giving`, now linked to each other). The owner's rule is in §3 and in
    `docs/ENGINEERING_GUIDE.md` (How we work). The /academy landing page was left to its own redesign branch.

78. **Our own tools first: course groups, and swiping Nana's suggestions (v0.108.0):** nothing to deploy (no rules or indexes: the course group lives in the server-only `courseLinks/{id}` as `communityId` and `spaceId`, with a public `hasGroup` flag on the course). The owner, 1 Nov 2026: "we should never suggest users to setup or add what we have to external platforms … we have community, spaces and circles … smart suggestions should be easy to adopt by swiping". The course editor's WhatsApp/Telegram field is gone: **Course group on #NotesApp** links a community the editor runs (owner or admin) and a Space in it, adds a members-only Space named after the course in one tap, or starts an invite-only community for the course (`createCourseGroup` in `lib/courses-server.ts`, `POST /api/academy/courses/<id>` `{ action: "group" }`). Enrolled learners (and buyers) get the invite with the links (`/api/academy/links`) and **Join the course group** joins them and opens the Space (`/c/<id>?invite=…&tab=spaces&space=…`). Circles weren't used for this: they're Business-only, up to 50, and admins add each person by hand. Old outside links stay and still show to learners ("Join the WhatsApp group") until a course group replaces them or the teacher removes them; `updateCourse` refuses any new or changed `communityUrl`. Live classes: audio rooms (host + 4 speakers + 20 listeners) or a meeting link for video and bigger classes. Swipe: `components/SwipeChip.tsx` (pointer events, Undo, a first-time hint and removed suggestions kept per title in localStorage, `prefers-reduced-motion`), used by `components/NanaSuggest.tsx` for topics, subtopics, Market categories and the new course lines (`kind: "course-lines"` on `/api/nana/suggest`, one Pearl call on a tap, cached an hour). Nana's prompt has the rule too (`lib/nana-prompt.ts`). Kept on purpose: share buttons, social profile links, contact WhatsApp numbers, payment providers, Join live links for streamed or video events, the comparisons with Calendly on Home and About, and the founders' Selar catalogue on `/merchstore` (`lib/store.ts` STORE_ITEMS, real products sold there; moving them onto the #NotesApp store is the owner's call).

79. **Co-author and co-tutor access and agreements (v0.109.0):** `firebase deploy --only firestore` (rules: server-only `inviteAgreements` and `coAuthorEditPings`; a note's `coEditedAt`/`coEditedBy`/`coEditedByName` can't be written from a browser; no new indexes). The lead picks the access when inviting (`lib/invite-terms.ts`): **Can view** (journals: read the draft; courses: see the course and every lesson, read-only) or **Can view and edit** (journals: the draft's title and text through `GET/POST /api/coauthors/draft`; courses: details, About, modules and lessons). Publishing, the price, the split, invitations and deleting stay with the lead. A view-only journal co-author may have 0%; one who edits keeps the 5% minimum (courses keep 0% allowed for both). The invitee answers on **`/invites/<journal|course>/<id>`** (the bell and email link there): **Accept and agree** needs `agree`, the current `INVITE_TERMS_VERSION` and the access and share they saw, and stores `agreedAt` + `agreedTerms` on the invite (the lead's panel shows "Accepted on …") plus the full wording and user agent in `inviteAgreements`. The lead changes terms with `action: "change"` (`/api/coauthors`, `/api/academy/courses/<id>/tutors`): less access applies at once; more access or any share change is stored as `change` and waits for the member to agree, the agreed terms staying in force (and counting the larger share against the lead's minimum). Old invites: a journal invite with no `access` reads as credit only (no draft, as before), a co-tutor with none as edit (as before). Journal co-authors can now **leave** before publishing; nothing changes once a post is published (a pending change lapses), while courses keep allowing changes after publishing, as before. Tests: `npm run test:coauthors-server`, `test:courses-server` (viewer and contributor co-tutors), `test:rules`.

80. **Course seeds and credited YouTube lessons (v0.110.0):** nothing to deploy (no new rules or indexes; lessons and courses gain fields only). **YouTube lessons** can carry `body` (Markdown notes, shown under the video as "Lesson notes") and `videoCredit: { title, name, url }`, which the lesson routes fill from YouTube's oEmbed on every save (`lib/youtube-oembed.ts`; a credit sent by the editor is ignored; if YouTube doesn't answer, the lesson keeps its credit for the same video). The player shows "Video: <title> by <creator>, on YouTube. Shared here with credit to the original creator." **Seeds:** Admin → Academy → **Seed courses** (super admins and the owner; `POST /api/admin/course-seeds`) writes the two courses in `lib/course-seeds.ts` as **@emmanuel**'s, after a dry run that shows what changes. *How to Restart Your Life After a Breakdown* is created as a **draft** for him to preview and publish. *IT Support Training* (`wLQCJdqolPh6A3WbvEZL`) is rewritten **in place**: details, cover and lessons replaced; id, address, published status, enrolments, reviews, likes, views and certificates kept. Seeded lessons have fixed ids, so seeding again rewrites the same lessons (no copies) and learners keep ticks on them. **Existing learners:** nothing is revoked; their old ticks no longer count (the lessons are new), so progress shows the new lessons; a learner who finished but hadn't claimed a certificate can claim until they tick a new lesson (ticking recomputes completion). Covers are original art in `public/images/academy/covers/` (1600×900 WebP). Videos were verified with oEmbed on 1 Nov 2026; the helpline numbers (112; SURPIN's toll-free 0800 078 7746 and hotlines) were checked on ncc.gov.ng and surpinng.com that day, so recheck them before re-seeding much later. Tests: `npm run test:courses`, `npm run test:courses-server`, `npm run test:course-seeds-server`.

81. **Course covers by Nana (v0.111.0):** `firebase deploy --only firestore` (server-only rules for `courseCovers`, `coverCounts` and `coverImages`; no new indexes). In the course editor's cover area, **✨ Make a cover with Nana** (`components/academy/CoverMaker.tsx`) calls `POST /api/academy/covers` `{ courseId, prompt?, baseId? }` (`lib/covers-server.ts`). There is no picture model: Pearl answers with a small JSON design (template, palette, pattern, icon, headline, subline, tag, layout; checked by `lib/covers.ts` `cleanSpec`, with our own design from the course when the answer can't be read), and `lib/cover-render.tsx` draws it at 1600 × 900 with next/og and makes WebP with the encoder Next.js ships (`next/dist/server/lib/squoosh`), stored in the media bucket under `academy/covers/<courseId>/` (Firestore `coverImages` only where the bucket isn't set up, served by `/api/academy/covers/image/<id>`). Eight templates, eight palettes, six patterns and 31 icons, all drawn in `lib/cover-art.ts`; titles are measured from the font files (`lib/font-metrics.ts`) so they never overflow. Who: the course's lead, accepted co-tutors and admins. How many: Admin → Pricing → Course covers by Nana (`academyCovers`, defaults Free 0, Free Basic 3, Pro 10, Business 25, Enterprise 50; admins at least Enterprise's), one per new cover or edit, counted per Lagos day in `coverCounts/{uid}_{day}`. Pearl is metered like writing help (`meterCheck`/`meterCharge`): allowance, then credit; when both are used up the editor says when the allowance refreshes. A member's own AI key is used first and not metered, but the daily number still applies. The last 8 per course are in `courseCovers/{courseId}`. Admins and scripts: `adminCover()` and `npx -y tsx scripts/course-covers.ts --course <id> [--spec '{…}']` (no count, no charge). Nine sample covers for our own AI courses are in `public/images/academy/covers/<slug>.webp` (`--samples` redraws them from `lib/cover-samples.ts`). In development with no AI key, a design made without the AI stands in for Pearl (only when `NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST` is set). Tests: `npm run test:covers`, `npm run test:covers-server`.

82. **Monthly referrals and affiliate report (v0.112.0):** Deploy: `firebase deploy --only firestore:rules` (server-only rules for `referralReports` and `referralReportRuns`; no new indexes: every query is a range on one field). The owner asked for a monthly report "only if user has activity so mails won't be wasted". `monthlyReferralReports` (`lib/referral-report-server.ts`) runs in the reminders cron as `referralReports`: from 08:00 Lagos on the 1st, for three days, about the month before (Lagos calendar month). It finds who had activity from the month's own records, not by reading every member: `referrals` by `referredAt` (sign-ups) and `paidSince` (paid conversions), `referralEarnings` by `createdAt` (plan payments and affiliate sales) and `releaseAfter` (earnings that cleared their hold), `referralWithdrawals` by `at`. Link visits are not recorded (`/r/<username>` only sets the cookie), so the report has no visitor count; recording them would need a write on every link click. Each run sends to the next 40 members due; `referralReports/{uid}_{YYYY-MM}` is created before the email (so a re-run or an overlapping run never sends twice) and `referralReportRuns/{YYYY-MM}.done` stops the month. No activity: no email, no marker. Skipped: `emailPrefs/{uid}.referralReport === false` (Account settings → Email, on by default, and the signed link `/api/referrals/report/unsubscribe`, with List-Unsubscribe headers), suspended, teen or kid accounts, no email. The email (`lib/referral-report.ts`, its own layout in our crimson and ivory): the month's totals, all-time available, pending and withdrawn (the same `summary` as the Referrals page), a table of the month's sign-ups and sales (date, what, amount paid, commission, status), the link and code, "See your referrals", a tip, and a plain-text part. Buyers and friends are never named, as on the Referrals page (it shows earnings without buyers). A bell (`referral` type, 📈) carries the month in one line. Admin → Referrals: "Send me a preview" (any member and month, to your own email; Finance and Growth) and "Send due reports now" (super admins, if the cron missed the window). Resend's quota: count last month's active referrers before the first run. Test: `npm run test:referral-report-server`.

83. **The one-month anniversary: announcement, feedback and Exam Prep reviewers (v0.113.0):** **Deploy:** `firebase deploy --only firestore:rules` (new server-only `announcements` and `announcementSends`; `leads` now refuses browser-created `feedback` and `volunteer` leads, which come only through their rate-limited routes). No new indexes (the volunteer look-up is two equality filters). Set `EMAIL_LINK_SECRET` (or `CRON_SECRET`) in Vercel if it isn't already: the announcements' unsubscribe links are signed with it, and Send to everyone refuses without it. **Announcements** (`lib/announcements.ts` pure, `lib/announcements-server.ts`, `/api/admin/announcements`, `app/(main)/admin/announcements`, owner and super admins): the first time the page opens it writes the one-month draft (`ANNIVERSARY_DRAFT`, seed key `anniversary-2026-11` in `teamSeeds`, never written again). Write → Preview (the branded email with a hidden preheader, `renderEmailHtml`'s new `extra`) → **Send me a test** (needed after the last change) → **Send to everyone** (confirm). Sending is batches of 50 members by id, each member claimed with `announcementSends/{id}_{uid}` (`create()`), so a repeat or overlapping run never reaches anyone twice; the page loops the batches and the reminders cron (`continueAnnouncements`) finishes one left half-sent. Bell (`type: "announcement"`, linking to `/announcements/{id}`) to every member except suspended accounts and child profiles; email to members with a confirmed email, not in teen mode, whose `emailPrefs/{uid}.announcements` isn't false (unset counts as false only if they switched the weekly digest off). Unsubscribe: `/api/announcements/unsubscribe` (signed, one-click, List-Unsubscribe) and a second switch in Account settings → Email (`/api/account/email-prefs` takes `announcements`). Nothing was sent: the owner presses Send. Resend's free plan is 100 emails a day for everything, so raise it before sending to more members than that. **Feedback** (`lib/feedback.ts`, `components/FeedbackForm.tsx`, `/api/feedback`, 5 an hour per address and per member): Contact → Feedback in the topic list, `/contact?topic=feedback` and the banner on `/contact`; saved as `leads` with `category: "feedback"`, `feedback: { mood 1-5, love, missing, recommend 0-10, contactOk }` and `uid` when signed in. Admin → Leads → **Feedback** shows each reply's scores and the averages and NPS. **Reviewer sign-up** (`lib/prep-reviewers.ts`, `/exam-prep/reviewers` = `prep.<domain>/reviewers` (middleware), `/api/exam-prep/reviewers`, 5 an hour): the 18 subjects (English counts once for Use of English and English Language), JAMB/WAEC/NECO, background, years, optional phone (masked on Leads), "Join the reviewers' community (optional)" unticked. A lead with `category: "volunteer"`; a second sign-up from the same email while the first waits updates it. Admin → Leads → **Exam Prep reviewers**: **Approve** (Editorial or super admin; `approveVolunteer` in `lib/leads-server.ts`) writes `prepReviewers/{uid}` with their subject keys when the sign-up was signed in or an account has that email (the same record an invite link writes, so they appear under Admin → Naija Exam Prep → Reviewers), otherwise makes a one-person invite (`createInvite`, 14 days) and emails the link; either way an email and, for accounts, a bell. **The reviewers' community** (`seedReviewersCommunity`): one tap on that tab (super admins) makes `/c/naija-exam-prep-reviewers`, private (invite link only, not in the directory, non-members see only the name and about), verified, with Spaces Start here (admins post, a pinned welcome), Sciences, Arts and humanities, Commercial and Questions to discuss, members-only. The person who taps it owns it (`@na-notesapp` is a channel with no account, so it can't run a community); give other staff admin there. Volunteers who asked to join get the invite link with their approval (email and bell), not at sign-up, so it stays reviewers only. Tests: `npm run test:anniversary-server` (feedback to Leads, sign-up and approval both ways, the community seed run twice, the announcement: test-before-send, batches rewound and repeated, bell to all, email only where allowed) and `npm run test:rules`. The final announcement text is in Admin → Announcements; facts come from `lib/changelog.ts` (October 2026 and 1 November), the rewards from `lib/referrals.ts`, "coming soon" from the roadmap's not-live list, and "50 members with no ads" is the owner's own figure.

84. **Share to Moments, Share to Journals, and Paystack transfer OTPs on Payments & payouts (v0.114.0):** deploy `firebase deploy --only firestore` (one explicit server-only rule, `payoutOtpLog`; no new indexes). **Sharing:** `lib/share-targets.ts` (pure: the kinds `journal | course | certificate | coupon | post | item | service | event`, the card builders that return null for anything not public, `journalDraftFromCard`, `/share` links) and `lib/share-targets-server.ts` `resolveShareCard` (reads the item as it is now: published journals and courses, valid certificates, open coupons via `couponCard`, community posts only in a public channel of a findable, non-invite-only community). `components/share/ShareToNotesApp.tsx` holds the two buttons (`look` menu, pill or link), the sign-in prompt for visitors, the Moment compose sheet and `ShareMenu` (Moments, Journals, another app, Copy link). Items: `storeItems` with `sellable: true`, in stock or not, refused when the seller is suspended or `shopHidden`; the card carries `price` in naira. Services: id `<username>` = their 1:1 sessions (`publisherSettings.session.enabled`, price and minutes) or `<username>~<n>` = line n of `sites/{uid}.blocks.services` while it is on. Events: `visibility: "public"` and not cancelled. A `ShareButton` (opens `ShareMenu`) was added where there was no share at all: `ShopItemView` (main site and member sites), `MarketCard` (Notes Market and Explore), `BookingCard` (profile and site home), each service in `SiteBlocks` Services, and `EventDetail`. The others are on `SocialBar` (journal page), `FeedPost` (feed cards), community `Feed` posts (`shareable` from `CommunityView`), `CourseView` (top Share and `ShareRow`), `CertificateActions` and `CouponView`. Not added: the Exam Prep pay link (a private payment link), chat media and Notes Life; profiles have no share menu yet (a member's own domain sends both buttons to `/share` on #NotesApp). Moments: `kind: "link"` with `link` (the card) in `lib/moments-server.ts` `shareToMoment` (POST `/api/moments { share: { kind, id }, text?, hours? }`): normal hours, audience, teen mode, the daily limit and mentions, child profiles refused, `ownsMedia: false` so the item's cover is never deleted with the moment. Journals: the draft goes through `sessionStorage["notesapp:chatDraft"]` with `from: "share"` to `/write/new` (a quoted Markdown block: title link, cover, "Shared from @creator"; never auto-published). Card API: GET `/api/share?kind=&id=`. Tests: `npm run test:share`, `npm run test:share-server`. **Transfer OTP:** with Transfers OTP on in Paystack, `POST /transfer` answers `status: "otp"`; `releaseLedgerEntry` now stores `transferCode`, `awaitingOtp: true`, `otpSentAt` (status stays `transferring`) and the auto-release run skips the publisher's "on its way" email. `/admin/payments` shows **Awaiting OTP** cards (`components/admin/PayoutOtpPanel.tsx`: 6-digit field, Confirm, Resend OTP, 30-minute countdown from `otpSentAt`), each payout with its own field. POST `/api/admin/payouts/otp` (Finance; 10 a staff member per 10 minutes) → `lib/payout-otp-server.ts`: `finalize` calls `POST /transfer/finalize_transfer { transfer_code, otp }`, `resend` calls `POST /transfer/resend_otp { transfer_code, reason: "transfer" }` (checked against Paystack's API reference, 1 Nov 2026). 5 tries per code (counted before Paystack is asked), 5 resends per payout; every try is in `payoutOtpLog` with the staff member and the result, never the code. A finalize answering `success` marks it paid out; the `transfer.success / failed / reversed` webhook still settles it as before (it now also clears `awaitingOtp`). Test: `npm run test:payout-otp`. **Bulk transfers:** we don't use them (each payout is its own `POST /transfer`), so OTP works per payout. Paystack's `POST /transfer/bulk` can't be used with OTP on. For fully automatic payouts (or bulk later), the owner switches OTP off in the Paystack dashboard, Settings → Preferences → "Confirm transfers before sending" (or `POST /transfer/disable_otp` then `/transfer/disable_otp_finalize { otp }`). The trade-off: with OTP on, a leaked secret key alone can't move money; with it off, anyone holding `PAYSTACK_SECRET_KEY` can, so keep the key in Vercel only and IP-whitelist it in Paystack if switching off.

85. **Seven AI courses from LWB Academy (v0.116.0):** nothing to deploy (no rules or indexes); nothing is seeded until someone taps it. **Seed them:** Admin → Academy → Seed courses → **LWB Academy (@lwb)**: a dry run per course, a confirm per course, or **Seed all seven**. Before that, @lwb must be an organisation account (`accountKind: "organisation"`) with @emmanuel on its team as an **admin or writer** (`orgMembers/{lwbUid}_{emmanuelUid}`); if either is missing the card says so and the seed is refused (all seven are checked before anything is written). Each course is created as a **draft** owned by the organisation (`ownerUid` = @lwb, `isOrg: true`), made by Emmanuel (`createdByUid` = his uid, `madeByName`/`madeByUsername`), so the course page shows **Taught by Emmanuel Adams** under LWB Academy and he edits them from Teach; the organisation (or Emmanuel) previews and publishes them. Seeding again updates the same courses and lessons (found by `seedKey`), never copies them, and keeps their status. Courses: AI for Everyday Africans, AI for Small Businesses and Traders, AI for Farmers and Agribusiness, AI for Teachers, Schools and Students, AI for NGOs, Churches and Public Organisations, AI Careers and Freelancing in Africa, and AI for Professionals (`lib/course-seeds-ai.ts`, one file each in `lib/course-seeds-ai/`): 70 Markdown lessons, fixed lesson ids, a "Try this today" exercise and a privacy check in every lesson, a closing quiz with explanations, and 19 YouTube lessons whose `videoCredit` is YouTube's oEmbed answer word for word (checked 1 November 2026). One type for every seed: `SeedCourse` in `lib/course-seeds.ts` (`ownerUsername`, `byline`, and for an organisation's course `teacherUsername` and `group`); `ALL_COURSE_SEEDS` is Emmanuel's two plus these seven. Covers: `public/images/academy/covers/<slug>.webp`, the cover-art set (nine in all, Emmanuel's two refreshed to the same style). Organisation courses made from Teach now also record `madeByName`, so they credit their maker the same way. Platform facts in the careers course (Remotasks, Outlier, Mindrift, CrowdGen, Sama) change often: re-check them before seeding. Tests: `npm run test:ai-seeds`, `npm run test:courses`, `npm run test:course-seeds-server` (an organisation owner, the membership check, drafts, `createdByUid`, and re-seeding without copies).

86. **Business books (plan, v0.115.0):** nothing to deploy. `docs/BUSINESS-BOOKS.md` plans books for sellers. It covers walk-in sales with receipt links and PDFs, expenses with photos, stock linked to inventory, money owed to you (email and bell reminders, SMS with Send-Na) and money you owe, profit and loss by day, week and month with cash in hand, offline entry (PWA outbox), cashier and manager roles, Nana entries from a sentence (Pearl, from the allowance), a monthly email only with activity, and honest numbers (stock value never added to activity). It also lists exactly what can be imported today: inventory CSV updates only, publications (BibTeX, ORCID, DOI), plus staff-only Exam Prep and finance CSVs. It plans imports from Excel/CSV, Google Sheets, Tralo's CSV exports, Shopify, WooCommerce, Selar, Paystack, bank CSV and paper-ledger photos, with column matching, a dry-run preview, dedupe, undo for 24 hours and limits. Pricing options A/B/C (recommended: A, free with 150 entries a month on Free Basic, Inventory unchanged), a data model and ten open questions are in the doc. Owner decision (1 Nov): non-members get receipts and debt reminders by WhatsApp (click-to-send through `wa.me` from the seller's phone first, the Business API later) and by SMS once the seller opts in to Send-Na, each with a short #NotesApp line, an approved exception to "our own tools first". **Waitlist, not "coming soon" (owner, 2 Nov):** the public page `/books` (`app/(main)/books/page.tsx`, three mockups in `public/images/books/`) has the form `components/BooksWaitlistForm.tsx`. It posts to `/api/books/waitlist` (rate limited 5 an hour per address and per member; `lib/books-waitlist.ts` checks the answers). `submitBooksWaitlist` in `lib/leads-server.ts` saves one lead per email, category `books-waitlist`, sends a thank-you email and, for members, a bell (type `books`). Admin → Leads has a **Business books waitlist** tab with counts. `/store-selling#business-books`, the home features, the roadmap and the two help articles link to `/books`. **Deploy:** `firebase deploy --only firestore:rules` (browsers may not create `books-waitlist` leads). Tests: `npm run test:books-server`, `npm run test:rules`. **Waiting on the owner:** approve the plan and the mockups (phone and desktop, Day and Night, shared separately) before step 3. On the roadmap's not-live list.

87. **No written-in domains; tickets like gifts; events on Explore and Trending (v0.117.0):** nothing to deploy (no rules; no new
    indexes: the new queries are on one field each: `events.nextStartAt`, `eventRsvps.at`, `tickets.createdAt`). **Domains** (owner,
    2 Nov 2026: "by notesapp was hard coded on prep.naapp.tech … powered by #NotesApp on publisher's site are also hard coded"):
    `mainSiteUrl(host, path)` in `lib/host.ts` is the main site of the family being viewed (prep.naapp.tech → www.naapp.tech), or the
    primary address (`MAIN_HOST`) on localhost, previews, members' own domains and unknown domains. Exam Prep's header and footer
    (`app/exam-prep/layout.tsx` → `PrepChrome mainUrl`), the member-site footer mark and "Go to #NotesApp"
    (`app/(site)/s/[username]/layout.tsx`), `components/site/PoweredBy.tsx` and team tags (`useMainSiteUrl` in
    `lib/use-family-url.ts`) use it. Other written-in domains now come from `lib/host.ts`: the Exam Prep admin (reviewer invite links
    were `https://prep.notesapp.name.ng/...`: now `PREP_URL`), certificate addresses on home, About, `/certificates/<id>`, the Academy
    page and FAQ (`ROOT_DOMAIN`), sample certificates' QR (`SITE_URL`), the Notes Life billboard, LUXNAS's shop link, and the NKENNEAi and
    Crossref User-Agents. Kept on purpose: the brand page, help articles stating an address (Exam Prep schools, the MCP address), the
    changelog, contact and test email addresses, the calendar UID `@notesapp.name.ng` in `lib/events.ts` (changing it would duplicate
    events in people's calendars), `media.notesapp.name.ng`, `lib/team-seed.ts` and `lib/config.ts` descriptions, comments. Member sites
    on their own domain link to `https://www.<NEXT_PUBLIC_ROOT_DOMAIN>`, so they show naapp.tech once that setting is changed in
    Vercel (docs/DOMAIN_SWITCH.md step 4). `npm run test:host` (with the setting unset and as naapp.tech). **Tickets** (owner: "Event
    tickets commissions should be like Gifts to a community, because they bring us more members"): no commission on any plan; giving's
    band per ticket by its price (`bandChargeKobo`, ₦10/₦25/₦50) plus Paystack's card charge at cost on the payment (`quoteTickets` in
    `lib/tickets.ts`, reusing `lib/giving.ts`, so a change to `GIVING_BANDS` moves both). Checkout records `bandKobo`,
    `cardChargeKobo` and `netKobo` on `payment.ticket` with `commissionRate: 0`; the `ticket` ledger entry is gross after the card
    charge, commission = the band, like a gift. A payment without those fields (sold before v0.117.0) keeps its recorded commission
    (`ledgerFor`). ₦5,000 on Pro: the organiser got ₦3,750 (25%), now ₦4,815 (₦10 + ₦175 card charge). Kept from tickets: paid out
    after the event ends (plus the usual hold), refunds void the tickets, card only, no discount codes. Not taken from gifts: the
    ₦20,000 cap until verified (a ticket is admission sold by a named host, held until the event is over and refundable, so a cap
    would only block ordinary gala and conference prices) and the giver's "cover the charges" (the buyer pays the ticket price).
    Giving's bands aren't in Admin → Pricing, so tickets' aren't either; both would move there together. **Explore and Trending**
    (owner: "explore and trending should also list events"): `listedEvents` (public, not cancelled, not over, not from an invite-only
    community; `isListedEvent` in `lib/events.ts`) feeds Explore's new Events tab (`GET /api/events?explore=1`, `EventCard`, soonest
    first, searchable) and `trendingEvents` Trending's new Events tab (in `/api/trending`): tickets sold ×5, RSVPs ×3 and visits to the
    event page in the period (`eventTrendScore`), then events with no interest yet, soonest first. Visits: `/api/views` takes kind
    `event` (public, not cancelled) and `EventDetail` records one per session (not the organiser's). Tests: `test:giving` (ticket
    charges, which events are listed), `test:giving-server` (ledger, the older-ticket case, listed and trending events). Docs:
    `docs/SITES.md` (phase 5, the Powered by link, live and planned), `docs/BUILD_LOG.md` (v0.82.1 to v0.117.0), and the new rule in §3
    and `docs/ENGINEERING_GUIDE.md`.

88. **Business books, the first working release (v0.118.0):** deploy `firebase deploy --only firestore` (rules: server-only
    `bookEntries`, `bookParties`, `bookItems`, `bookReceipts`, `bookReminders`, `bookImports`, `bookSettings`; index: `bookEntries
    (ownerUid ASC, on ASC)`; until it's built, reads fall back to the seller's entries and filter in memory). No new settings. The app
    is `/profile/books` (My account → Business books; `/books` stays the public page, now to say it's open): Record a sale (store items,
    Books-only items or typed; cash, transfer, POS, credit with a due date), Add expense (categories, up to 3 private receipt photos
    through the private bucket), Today, Sales, Expenses, Stock, Money owed (WhatsApp `wa.me` click-to-send for non-members with the
    footnote built from `ROOT_DOMAIN`, email and bell for members, one a day, stop from the statement), Profit and loss (day and week;
    month on Pro and above; stock value always apart), Import and export (CSV only; Tralo preset; dry run, dedupe, undo for 24 hours;
    templates; export everything). Receipts are `/receipt/<code>` (not `/r/`, which is referrals) and statements `/statement/<code>`.
    Paid store orders are written by `bookOnlineOrder` from `lib/payments.ts` and the admin refund, and caught up when Books opens.
    Walk-in sales move stock through Inventory (`bookStockMove` in `lib/inventory-server.ts`, moves carry `bookRef`). Free Basic caps
    in `lib/pricing.ts` `books` (150 entries a month, 20 customers owing, 500 rows a file), editable on Admin → Pricing. Who: the
    seller and an organisation's admins. Tests: `test:books`, `test:books-server`, and the rules test, in CI. Public pages: `/books` is the live landing
    (Open Business books / Start free, `components/books/BooksCta.tsx`); the waitlist form is gone, its leads stay in Admin → Leads. What differs from the
    plan, and what's next (Nana entries, offline, the monthly email, roles, paying a debt online): `docs/BUSINESS-BOOKS.md` section 10.

89. **Business books: Nana entries, offline entry, the monthly email, staff roles and paying a debt online (v0.119.0):** deploy
    `firebase deploy --only firestore:rules` (new server-only collections `bookStaff`, `bookStaffInvites`, `bookReports`,
    `bookReportRuns`; every Books collection stays server-only). **No new indexes** (the new queries are equality-only or a range on one
    field). **Cron:** nothing new to schedule; the reminders cron (`/api/cron/reminders`, every ~15 min) now runs `booksReports`
    (`lib/books-report-server.ts`): the 1st of each month from 08:00 Lagos, in batches of 40, catch-up for 3 days, one marker
    `bookReports/{uid}_{YYYY-MM}` per seller and month, `bookReportRuns/{YYYY-MM}`; only sellers with entries; preference
    `emailPrefs/{uid}.booksReport` (Email settings, on by default) and a signed one-click unsubscribe `/api/books/report/unsubscribe`
    (uses `EMAIL_LINK_SECRET` or `CRON_SECRET`, like the digest). No new settings.
    - **Nana entries** (`lib/books-nana.ts` pure, `lib/books-nana-server.ts`; `/api/books` action `nana`): Pearl reads a sentence into
      draft entries against a strict JSON shape, matched to the seller's items and customers; nothing saved until each draft is saved.
      Paid by the books' **owner** (their own AI key first, else their Nana allowance then credit, `meterCheck`/`meterCharge`); 40 an
      hour per person, 120 per shop, 200 a day per shop on our key. With no AI key and the emulator set (development), a stand-in reader.
    - **Offline** (`lib/books-outbox.ts` pure, `components/books/outbox.tsx`, `lib/books-sync-server.ts`, action `sync`; `public/sw.js`
      caches `/profile/books` and its scripts and runs Background Sync tag `books-outbox`): every entry kind is saved once at
      `bookEntries/{owner}_{clientId}`; offline entries keep the day they were recorded (14 days at most) and are marked `offline`.
    - **Staff** (`lib/books-staff-server.ts`; `lib/books.ts` `can`): Cashier and Manager, invited by the owner or an organisation's
      admins (bell and email; accept at `/invites/books/<id>`, also listed on `/invites`). Seats: `lib/pricing.ts`
      `books.staffSeatsBusiness` 4, `staffSeatsPro` 0 (open question 4 unanswered), Enterprise unlimited. Roles are checked in
      `/api/books` for every view and action. Entries keep who made them in `by` (the uid); the seller filters Sales and Expenses by person.
    - **Paying a debt online** (`lib/books-debt-server.ts`, `/api/books/debt`, Pay now on `/statement/<code>`): payment kind `debt`
      (Paystack card or bank transfer, no sign-in), fulfilled in `lib/payments.ts` (return page or webhook, once): a payment entry
      `debt_<ref>` applied oldest first, a receipt, and `ledger/<ref>` kind `debt` held `books.debtHoldDays` (7) then auto-paid like a
      download sale (`lib/payouts.ts`). Commission `books.debtCommission`: `"store"` (the seller's physical-goods rate, the default) or
      `"none"`, editable on Admin → Pricing → Business books until the owner answers open question 5.
    - Tests: `test:books`, `test:books-server` (both extended), `test:pricing`, `test:rules`. Plan and what's left:
      `docs/BUSINESS-BOOKS.md` section 10.

90. **Business books imports from other apps (v0.120.0, branch `push/books-imports`):** no deploy step (no new collections or
    indexes; entries gain `extRef`, customers `email`). `lib/books-import.ts` has a preset per source with the export headings and
    where they were checked: Shopify products and orders (help.shopify.com, verified), WooCommerce products (the Product CSV schema,
    verified) and orders (no built-in export: the Customer / Order / Coupon Export and Advanced Order Export plugins, matched, seller
    checks), Selar (not documented anywhere we found: guessed headings), Bumpa (export steps documented, columns not: guessed),
    Paystack (the export is documented, the default headings aren't: matched) and bank statements (GTBank, Access, Zenith, First
    Bank, UBA, Opay, Moniepoint, Kuda layouts from common statements, not from the banks). `detectSource` picks the source from the
    headings. Orders with several rows are one sale; only paid ones come in; refunds become refund entries; other currencies are
    refused. Re-imports match by `extRef` (`<source>:<order no.>`) before date + amount + item. Paystack skips `na_` references
    (`lib/paystack.ts` `newReference`) and any `bookEntries/online_<ref>`, and its fees become one Bank and POS charges expense a day.
    Bank lines come back in the plan (`plan.bank`) for the seller to tick and label (a rules-based guess from the narration; Nana
    isn't used, to keep it free); only the ticked `choices` are saved. Bank PDFs are read in the browser with `pdfjs-dist` (already a
    dependency) by `statementFromPdfLines`; a scan asks for CSV. **Open question:** Bumpa's customer export (and some bank apps) give
    Excel only; there's still no xlsx reader, so the wizard asks for CSV. The owner decided on 2 Nov 2026: no Excel library; sellers save Excel files as CSV (the wizard says how). Fixtures
    in `tests/books/fixtures/`, tests in `test:books` and `test:books-server`.

91. **Teen mode on Moments and Notes Life (v0.121.0, branch `push/teen-moments-life`):** deploy `firebase deploy --only
    firestore:rules` (`lifePresence`: a member with `users.teen` or a child profile can't read or write it; they can still delete
    their own entry). No new indexes or collections. Closes the team hub item `young-moments`. `lib/young.ts` has the pure rules
    (`hearsOnlyFromFollowed` = `teen` or `keepRepliesFollowers`, `mayReach`, `teenAudience`, `mayReshare`, `keptOffLists` = `teen` or
    `keepHidden`, `lifeRowShown`, `inviteeShown`). `lib/moments-server.ts`: `mentionGate` (a moment @mentioning a teen who doesn't
    follow the author is refused with a friendly message), `replyToMoment` checks the owner's follow, `reshare` refuses a teen's
    moment or a teen's reshare, and `rootOk` keeps older reshares of a teen's moment to the teen's audience in `canSee`,
    `listForOwner` (which now checks reshares one by one) and `listFeed`. `lib/mentions-server.ts` `notifyMentions`: no bell to a
    teen from someone they don't follow (every kind). `lib/life/server.ts`: `richList` drops teens (and `keepHidden`) for anyone but
    themselves and people they follow back (one `users` read per listed player, plus two follow reads per teen); `invites` masks
    teens who don't follow the inviter. Moments were already signed-in only (no public route), so nothing changed for signed-out
    pages. Not built because there's nothing to restrict: player-to-player gifts or trades, calls and room visits in Notes Life.
    Tests: `npm run test:young-social` (pure), `npm run test:young-server` (moments, mentions, the Billionaires List and invites
    against the emulator), `npm run test:rules` (presence).

92. **Courses step 3: course plans and limits in Admin → Limits (v0.122.0, branch `push/course-limits`):** no deploy step (no new
    collections or indexes; `serverConfig/limits` already exists and is server-only; course lessons gain `fileBytes` on PDFs and
    `videoSeconds` on videos, written by the server). `lib/limits.ts` has a Courses group: three switches (`freeCourses`,
    `paidCourses`, `courseVideoUploads`, `kind: "switch"`, 0/1, shown as tick boxes) whose defaults come from the new flags in
    `lib/tiers.ts`, and `coursesPerMember` (30), `coursesPerOrganisation` (90), `courseStorageGB` and `courseVideoHours` (0 = no limit,
    `noLimitAt0`). `canSellCourses` / `canUploadVideo` / `canTeachFreeCourses` / `canMakeCourses` / `courseCap` in `lib/courses.ts`
    take the saved overrides; with none they give exactly the old answers. Enforced in `lib/courses-server.ts` (`createCourse`,
    `updateCourse` price, `setPublished` free and paid, `checkUploadStart` for the upload route, `checkUpload` on lesson save with
    `uploadUse` across all the owner's courses; an edit that keeps the same upload is never stopped) and `courseCheckout`. Messages
    name the plans from the settings (`onPlans`), as do the editor, the Teach page (`maxCourses` from `teachingStatus`) and the
    pricing page's courses row and section. PDFs and videos uploaded before v0.122.0 have no measured size: a PDF counts as 0 bytes and
    a video by its minutes, which only matters once an admin sets a storage or hours cap. Marketing copy elsewhere (about, roadmap,
    Academy landing, FAQ) still describes the defaults in words. Tests: `test:limits` (new, in CI), `test:courses`,
    `test:courses-server` (adds `tests/courses/limits.emulator.ts`).

93. **Nana operator and Connect NotesApp, agent layer phase 1 (v0.123.0, branch `push/agent-operator`; 91 and 92 are reserved for
    other pending PRs):** design, decisions and code map in `docs/AGENT_LAYER.md`. **Deploy steps:** (1) `firebase deploy --only
    firestore` (server-only rules for `agentGrants`, `agentAuthRequests`, `agentCodes`, `agentClients`, `agentUsage`,
    `agentProposals`, `agentActions`, `agentEvents`, `nanaOps`; composite indexes `agentProposals` uid+createdAt and
    status+expiresAt, `agentActions` uid+at). (2) TTL policies on `agentActions.expireAt`, `agentProposals.purgeAt`,
    `agentUsage.expireAt`, `agentEvents.expireAt`. (3) cron-job.org: `GET https://www.<root>/api/cron/agents` every 15 minutes with
    `Authorization: Bearer $CRON_SECRET`; `vercel.json` now also has a daily Vercel Cron for it (06:05 UTC, inside Hobby's once a
    day). (4) Firebase → Authentication → Authorised domains: add `mcp.<root>` for every domain family (members sign in on the Connect
    screen there). (5) No new environment variables. (6) Admin → Limits → "Nana and connected agents": the plan flags (`nanaOperator`
    Business and Enterprise, `agentConnect` every plan) and the numbers (90 days, 100 actions, ₦2,000, 2 minutes, 24 hours, 48 hours,
    12 months, 10-minute codes, 3 days, Monday 07:00). **Decisions taken while building, for the owner to confirm:** Nana's jobs stay
    off until the member switches them on once; "confirmations go" means a thank-you to someone who already paid; journal drafts take
    pasted notes or a voice note's words (automatic transcription is phase 2); Standard accounts may connect an assistant; an
    account tool called without a credential answers HTTP 401 (so OAuth assistants start the Connect screen). Tests:
    `test:agents`, `test:agents-server`, `test:mcp-server` (updated for the 401), `test:rules`.

94. **Team hub "+ New task" and the rooms relay task (v0.123.1, branch `push/team-new-task`; 92 is reserved for a pending PR):**
    nothing to deploy. A "+ New task" button beside the hub's title opens a form with every field an item has (title, details with
    clickable links, due date with Today / In 1 week / In 2 weeks, when, status with the decision question or blocker, departments,
    people, monthly repeat); the quick "Add work" row stays lower down. Item details now show web addresses as links
    (`components/LinkedText.tsx`). Seed `rooms-relay-2026-11` (`ROOMS_RELAY_BACKLOG`) adds the owner's task "Audio rooms past 20
    listeners: Cloudflare relay (Realtime SFU)", due 9 Nov, with the Cloudflare steps for `CLOUDFLARE_REALTIME_APP_ID` /
    `_TOKEN` and the TURN keys; the standing "rooms-relay" signal in `lib/team-server.ts` is unchanged. Tests: `test:team`,
    `test:team-server`.

95. **Live commission and figures on booking, bookings, pricing and the help (v0.123.2, branch `push/live-rates`):** nothing to
    deploy (no rules or indexes). Owner, 2 Nov 2026: "booking, bookings, pricing didn't show commission rate for booking Session,
    subscription and gift cut... help should not hardwire figures that can be changed from admin limits/pricing". Root cause: the saved
    pricing (`platformSettings/pricing`) is applied to the live objects only by `ensurePricing()`, which only money paths called. Server
    pages (pricing, gifts, booking, badges, …) never called it, and most were built once at deploy, so they showed the defaults or
    whatever that server instance had last loaded; screens drawn in the browser always had the defaults bundled; the help
    (`lib/kb-server.ts`) never loaded pricing, limits or agent settings. Now: `loadLivePricing()` (`lib/pricing-server.ts`) at the top
    of every server page that shows prices, with `revalidate = 60`; `/api/pricing` + `useLivePricing()` for browser screens
    (Rates & payouts, BadgeCard, boosts, course editor, Academy FAQ, NoteForm…); `getArticles` loads pricing, `serverConfig/limits` and
    `serverConfig/agents` and passes them to `builtInArticles(live)`, rebuilding at once when a figure changes. Publishers' own rate:
    `/api/publisher/rates` (`lib/my-rates.ts`, `commissionRateFor(tier, customRates)`) shown by `components/MyCommission.tsx` on
    `/profile/publishing`, `/bookings` (publishers only), `/booking` and `/gifts`. Fixed figures (referral share, discount limits,
    giving bands, Paystack's card charge, ad-share hold and minimum, co-tutor limits) are quoted from their constants. Left as text on
    purpose: `/terms` (legal wording), `/roadmap` (history), Notes Life game prices, the challenge prize, example sentences. Tests:
    `test:help` (new: saves a non-default config in a stand-in database, loads it as the help does, checks the articles, the pricing
    row and the publisher lines, and guards `lib/kb-articles.ts` against literals equal to an admin default), `test:pricing`,
    `test:limits`, `test:nana`.

96. **Audio rooms on the Cloudflare relay (v0.124.0, branch `push/rooms-relay`; 95 is reserved for PR #251):** built and **off until
    the keys are set**: without `CLOUDFLARE_REALTIME_APP_ID` and `CLOUDFLARE_REALTIME_APP_TOKEN` every room runs phone to phone exactly
    as before (20 listeners). **Owner steps:** (1) dash.cloudflare.com → Realtime → Serverless SFU → Create application (e.g.
    notesapp-audio-rooms). (2) Vercel → Settings → Environment Variables, Production: `CLOUDFLARE_REALTIME_APP_ID` = the App ID,
    `CLOUDFLARE_REALTIME_APP_TOKEN` = the App Token (shown once; mark it **Sensitive**). (3) While in Realtime → TURN Server: the Turn
    Token ID into `CLOUDFLARE_TURN_KEY_ID` and its API token into `CLOUDFLARE_TURN_API_TOKEN` (same place, Production, token
    Sensitive); /status → "Calls and audio rooms" says exactly which is wrong if they don't match. (4) Redeploy. (5) `firebase deploy
    --only firestore:rules` (new server-only `communityRooms/{id}/relay/{uid}` and `communityRooms/{id}/people/{uid}`, listeners in
    people/ may read the room, and a relay room's chat is written only by the server). No new indexes (single-field only). (6) Check
    /status → "Audio rooms relay" says "relay ready" (it opens a free Cloudflare session to prove the App ID and token), then start a
    test room: the room line says "through the relay". The Team hub's standing "rooms-relay" reminder disappears once both keys are
    set; after that, relay trouble shows on /status only (with the reason a real room met in the last half hour).
    **Settings** (Admin → Limits → Audio rooms, `serverConfig/rooms`): "Use the Cloudflare relay" (on by default; only with the keys),
    listeners per room with the relay (500), phone to phone (20), slow mode above (200 listeners) and its gap (10 s). Rooms already open
    keep their mode; a room whose start can't reach Cloudflare runs phone to phone and the host sees why. **What limits a relay room is
    Firestore, not Cloudflare:** every person in a room keeps a live read on the room doc and on the chat, so each change to either is
    read by everyone in it. To keep that bounded, in relay rooms only the stage (host and speakers, at most 5) beats into the room doc;
    each listener's presence is its own `people/{uid}` doc; the listener count on the room doc is re-counted at most every 15 s
    (claimed in a transaction, one recount per window); listeners see the count and open a paged "People here" list; the chat goes
    through the server with slow mode past the setting. Roughly: a 500-listener room reads ~0.4 room-doc changes a second × 500 ≈ 200
    reads/s, plus 500 reads per chat message, so watch Firestore reads (Firebase console → Firestore → Usage, and the team hub's reads-per-member trigger) before raising the listener setting much past 500,
    and lower "slow mode above" if chat gets busy. Cloudflare bills egress only (first 1,000 GB a month free); a 500-listener hour is
    roughly 500 × ~25 MB. **Unverified until the keys exist:** the calls were written against Cloudflare's OpenAPI
    (`realtime-api-2024-05-21`: sessions/new, tracks/new local and remote, renegotiate, tracks/close with `force`) and tested against a
    stand-in; the exact error codes for a wrong App ID or token, and real audio through the SFU in browsers (Safari especially), need
    one live test room. Tests: `test:rooms` (mode choice, push/pull permissions, cap, settings, the count window, slow mode, the help
    and public page figures, the Cloudflare client against a stand-in fetch), `test:rooms-server` (emulator: the server flow with a
    stand-in Cloudflare, the fallback, the cap, people/, the recount, slow mode, the Team hub reminder), `test:rules` (two new tests),
    `test:community`, `test:community-server`.

97. **Calls: earpiece for voice, speaker for video, and a Sound picker (v0.124.3, branch `push/call-audio-route`; 95 and 96 are
    reserved for pending PRs, as are v0.123.2 and v0.124.0):** nothing to deploy. Root cause: iPhone Safari routes a page that has
    the microphone open to the loudspeaker unless `navigator.audioSession.type` is "play-and-record" (and Notes Life's game sound sets
    "playback"); Android Chrome, left on the "default" microphone, picks wired > USB > Bluetooth > speakerphone and only uses the
    earpiece when the microphone called "Headset earpiece" is opened. Also, 1:1 video played the remote voice through both the
    `<video>` and the `<audio>` element. Now `lib/call-audio.ts` (pure rules, `tests/calls/audio.test.ts` in `test:calls`) and
    `components/calls/useCallAudio.ts` (used by `CallManager.tsx` and `GroupCall.tsx`): iPhone sets the audio session for the call
    ("play-and-record" = earpiece, "auto" = speaker; the previous type comes back afterwards); Android opens Chrome's route by
    microphone id (with echo cancellation, which puts Android in call mode) and swaps it in with `replaceTrack`; computers use
    `setSinkId` for speakers (Firefox: "Choose another speaker…" via `selectAudioOutput`) and a separate microphone list. Remote
    sound always plays through `<audio>` elements (videos are muted). Headsets win on `devicechange` unless the person picked
    something in this call; choices are remembered per device in `localStorage` (`na-call-sound`). Can't be done from a web page:
    choosing AirPods/Bluetooth on iPhone (Control Centre), any route on iPad (no earpiece), and Android browsers other than Chrome
    (no route names: the note says so). Untested on real phones from here: please try a voice and a video call on an iPhone and an
    Android phone, with and without headphones.

101. **Pricing table without repeats (v0.124.2, branch `push/pricing-merge-cells`; 97–100 are reserved for pending PRs):** nothing to
    deploy. In the /pricing compare table, neighbouring plans whose cell says the same thing are shown once across those plans
    (`mergeCells` in `lib/pricing.ts`, worked out from the live text, so an Admin change that makes plans differ splits the cell again).

98. **Live mode in audio rooms: video, poster, Audio only, video-minutes budget, host prompts (v0.126.0, branch `push/live-mode`, cut
    from `push/rooms-relay`; 96 is PR #253 and 97 is reserved for the calls PR):** needs item 96 merged and the relay's keys set; on
    phone-to-phone rooms only the poster applies. **Deploy:** `firebase deploy --only firestore:rules` (new server-only
    `communityRooms/{id}/live/{doc}`); no new indexes; no new env vars (posters use the existing R2 upload, new purpose `poster`, kept
    under `posters/{uid}/`). **Settings** (Admin → Limits → Audio rooms → Live mode, `serverConfig/rooms`, read live in the help and on
    /community/audio-rooms): video on (on), video minutes per live (15; each camera on counts), grace when they run out (30 s), "back to
    audio" when this many minutes are left (2) or after a burst of (3 min), the drop prompt's suggested minutes (2), drop share (10%)
    and window (2 min), and the camera caps (600 kbps, 24 fps, 480p). The relay listener setting's ceiling went from 5,000 to 10,000
    (default still 500). **How it works:** `lib/rooms-live.ts` (pure: who may send/pull video, the minutes, samples, prompts, Audio
    only's default) and `lib/rooms-live-server.ts` (the shared state behind small functions: `noteListenerSample`, `markVideoOn`,
    `markVideoOff`, `stopVideo`, `enforceVideoBudget`, `hostLive`, `closeLive`, so step 2b can move the transport). The camera goes up
    through `/api/community/rooms` action "relay", op `video` (host; speakers only when the host ticks "Speakers can turn video on",
    `stageVideo`) as a second track on the person's existing Cloudflare session (track name on `relay/{uid}.video`), op `unvideo` closes
    it with `force` (no reconnect); `pull` with `video: true` pulls cameras (a viewer on Audio only never asks). The room doc carries only
    `videoOn` (uid → when), `stageVideo`, `poster`, `hostUsername`/`hostBooks`, and `videoUsedMs` when it ends; the minutes, open
    cameras, listener samples (one per 15-second count window, taken in `recount`) and prompt times are in `live/state`. The host's beat
    returns `host` (minutes left, prompt, grace); a speaker's beat with a camera up enforces the budget; listeners' beats never touch it.
    Budget: a camera can't go up once the minutes are used (checked before Cloudflare and again in the transaction); once used with a
    camera up, the grace starts and the next host or sending-speaker beat after it cuts every camera at Cloudflare. Posters: action
    "poster" (source upload | profile | challenge | none; an upload must be in the host's own `posters/{uid}/` folder), also accepted
    on "start". Audio only: `localStorage` "rooms.audioOnly", default on for `navigator.connection.effectiveType` slow-2g/2g/3g or
    `saveData`. **Teen mode:** rooms are community-scoped (members only, no follower audience), so a teen moderator hosting is unchanged
    from before; nothing new to mirror from `lib/young.ts`. **Scale:** nothing writes per listener or sends the full listener list;
    each camera on/off is one room-doc write (read by everyone in the room); samples and prompts go to `live/state`. **Step 2b**
    (`push/live-chat-edge`): the count and beats moving to a Durable Object should keep calling `noteListenerSample` (or its
    replacement) and pass the host's `hostLive` back on its beat; the camera ops stay on the relay route. **Untested live:** real video
    through Cloudflare's SFU in browsers (the `sendEncodings` caps, a second transceiver on the same connection, `replaceTrack(null)`
    then a new transceiver for the next burst, Safari), and the prompts' feel in a real room. Tests: `test:rooms` (new
    `rooms-live.test.ts`), `test:rooms-server` (new `rooms-live.emulator.ts`: video on/off, speakers, pulls, minutes, drop prompt,
    budget grace and refusal, posters, clean-up), `test:rules` (one new test), `test:help` (Live figures from a saved config),
    `test:limits`, `test:uploads`.
99. **Live chat and signals for big audio rooms on a Cloudflare Durable Object (v0.127.0, branch `push/live-chat-edge`, cut from
    `push/rooms-relay`; 97 and 98 are reserved for pending PRs):** built and **off until the worker is deployed and both settings are
    set**; until then relay rooms keep the Firestore chat and count exactly as in item 96. Why: in a relay room every chat message is
    read by everyone in it (10,000 listeners = 10,000 reads a message). Now each relay room opened while it's on (`edge: true` on the
    room doc) has one Durable Object (`workers/live-rooms`, class `LiveRoom`, WebSocket Hibernation API) holding everyone's socket: it
    broadcasts the chat (slow mode at the edge: automatic past the "slow mode above" setting, or the host's own switch; a rate limit per
    connection; 2 KB per frame), the live listener count, raised hands, stage moves and camera on/off (mirrored from step 2a's server
    state: `markVideoOn`/`markVideoOff` tell the room; browsers can't), and lets the host and moderators remove a message, mute and
    unmute, or ban for the room. Firestore stays the source of truth: a socket needs a 10-minute
    token our server mints only for someone the room already let in (`/api/community/rooms` action `livetoken`; joining still holds the
    cap), stage moves and the end are pushed by our server (signed), and the room sends back, signed, the chat in batches (every 3 s or
    50 messages) to `/api/community/rooms/edge`, which writes `communityRooms/{id}/chat` (the record, and what anyone on the fallback
    polls), removals, and into `communityRooms/{id}/edge/state` (server-only by the existing rules): bans, raised hands (the host's
    beat returns them, so they survive a socket failure) and the exact count every 15 s (the cap's count; Live mode's
    `noteListenerSample` runs on each report, so drop prompts work). The room doc, which everyone in the room reads, gets the count only
    once a minute (`edgeAt`). **Listeners on the worker don't heartbeat:** they write their people/ doc once on join; the worker reports
    each person's sessions (first tab in, last tab out), which mark people/`edgeIn` and add up in `communityRooms/{id}/listenTime/{uid}`
    (server-only: ms, sessions, first/last, role; one write per person per batch, kept after the room ends for the challenge's counted
    listeners; open sessions are closed at the end). "Here" for such a listener is `edgeIn` while the worker reports (`listenerPresent`
    in `lib/rooms.ts`); if it stops reporting for 150 s, listeners' apps (already on the fallback) heartbeat again and the people/
    recount takes over. The host's beat (and its `hostLive` minutes and prompts) is unchanged. The browser reconnects with backoff and,
    after 3 failures, polls Firestore for new chat every 10 s, heartbeats, and sends through the server (which also forwards to the
    room) while it keeps trying. **Still a live read:** everyone in an edge room still listens to the room doc (the stage, cameras,
    the poster and pulls come from it), so its writes are read by everyone: the stage's heartbeats (up to 5 people every 20 s), stage
    moves, cameras and the count once a minute, about 16 writes a minute, so roughly 160,000 reads a minute in a 10,000-listener room.
    Moving the stage and cameras onto the socket too (the room doc read once on join) would remove that, but it means reworking how
    the room screen pulls audio and video, which step 2a just built; left for a follow-up. **Owner steps:** (1) Cloudflare → Workers & Pages → Plans: the **Workers Paid** plan
    ($5 a month; Durable Objects with WebSockets need it for this load). (2) My Profile → API Tokens → Create Token → "Edit Cloudflare
    Workers" template (Account: Workers Scripts: Edit, which includes Durable Objects; your account only) → copy it; note the Account
    ID from the Workers overview. (3) GitHub → the repository → Settings → Secrets and variables → Actions: add `CLOUDFLARE_API_TOKEN`
    and `CLOUDFLARE_ACCOUNT_ID` (optionally `LIVE_ROOMS_SECRET` too, and the workflow sets it on the worker). (4) Make the shared secret
    once: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. (5) Actions → **Deploy live rooms** → Run
    workflow; it prints the worker's `https://notesapp-live-rooms.<subdomain>.workers.dev` address. (6) Set the worker's secret:
    `cd workers/live-rooms && npx wrangler@4.40.0 secret put LIVE_ROOMS_SECRET` (skip if you added the repository secret in 3);
    `https://…workers.dev/health` then answers `ok`. (7) Vercel → Settings → Environment Variables, Production: `LIVE_ROOMS_SECRET` =
    the same value (**Sensitive**), and `NEXT_PUBLIC_LIVE_ROOMS_URL` = `wss://notesapp-live-rooms.<subdomain>.workers.dev`. (8)
    Redeploy. /status → "Live room chat" says "worker ready" (it reaches the worker and proves both secrets match, or says which is
    wrong). Start a test room: the help's "Chat in big rooms" paragraph appears, and the host sees "Slow mode (automatic: off)" under
    the chat. No new Firestore rules or indexes (the `edge` subcollection is denied to browsers by default; the settings push queries
    `status ==` and `edge ==`, equality only). Without the workflow: `npx wrangler deploy` from `workers/live-rooms`
    (`workers/live-rooms/README.md`). The worker deploys again by itself on pushes to `main` that touch it, and skips (green) while the
    two production environment secrets are missing. **Cost to watch:** Durable Objects bill requests (a WebSocket message counts as 1/20 of a
    request; "ping" keep-alives are answered by the runtime without waking the room) and duration (a hibernating room costs nothing
    between messages); each chat message is one incoming message and N outgoing sends. **Unverified until it is deployed:** no part ran
    on Cloudflare; the Durable Object was tested against an in-memory stand-in of the runtime (storage, alarm, hibernatable sockets
    with attachments and tags), so check in one live room: sockets connecting through `wss://`, hibernation and waking (attachments,
    storage), the alarm cadence, `setWebSocketAutoResponse` for "ping", the 101 upgrade, and the batch reaching Vercel. Tests:
    `test:live-rooms` (tokens and signatures, rate limits, slow mode, batching, the count cadence, the help; the Durable Object with
    fakes, including waking from hibernation, a failed batch and its retry, bans and the end; and `tsc -p workers/live-rooms`),
    `test:live-rooms-server` (emulator: tokens only for people let in, with their role and never past a ban, the cap with the edge's
    count, batch signatures, the chat record, removals, the count and the recount standing aside, stage/chat/unchat/end pushed to the
    room, and a real `LiveRoom` wired to the server code end to end), plus `test:rooms`, `test:rooms-server`, `test:help`.

100. **Live recording and replays, step 2c (v0.128.0, branch `push/live-replays`, cut from `push/rooms-relay`, with 2a `push/live-mode` (98) merged in; 97 and
    99 are reserved for pending PRs, including step 2b chat on the edge):** built and **off until the recorder is set up**: without
    `RECORDER_URL` and `RECORDER_SECRET` the Record this live switch is hidden (with a note), nothing is recorded and every room works as
    before. **Owner steps:** (1) Deploy the recorder on Google Cloud Run (Google Cloud credits) following `docs/RECORDER.md`: build
    `services/room-recorder` (Dockerfile included), deploy with CPU always allocated, at least 2 GiB memory, a 60-minute request timeout
    and `RECORDER_SECRET` (make one with `openssl rand -hex 32`) and `APP_ORIGIN` (the site's own address) set. (2) Vercel →
    Environment Variables, Production: `RECORDER_URL` = the Cloud Run service URL, `RECORDER_SECRET` = the same secret (Sensitive);
    `R2_PRIVATE_BUCKET` must already be set (recordings are kept there). Replays need `CLOUDFLARE_STREAM_TOKEN` (already used for course
    videos). Redeploy. (3) `firebase deploy --only firestore` (rules: new server-only `roomRecordings` and `replays`, and a post's
    `replayId` can't be added or changed from a browser; no new indexes, every query is single-field). (4) Optional transcripts:
    `REPLAY_TRANSCRIBE` = `nkenne-english` or `nkenne-swahili` uses NKENNEAi speech to text (`NKENNE_API_KEY`, already set for
    Kiswahili). It is the only speech-to-text provider in the codebase; it takes one file up to 25 MB, so only recordings whose sound file
    is under that (about an hour and a half at 32 kbps) get a transcript, and whether it accepts WebM/Opus (our recorder's format) must be
    checked with one real replay. Without it, transcripts are off and Share to Journal drafts without a transcript or Nana summary.
    (5) **Counsel review (NDPA):** the notice wording ("This live is being recorded", the speaker's one-tap agreement, the help article
    `live-recording-and-replays` and the new privacy paragraph) should be checked by counsel before recording is switched on. The privacy
    paragraph was added without bumping `LEGAL_VERSION` (no re-acceptance asked); bump it if counsel says the change is material.
    (6) A live test: start a relay room with Record this live, bring a speaker up (they agree), talk for a minute, end it, then check
    Media → Recordings (Play), publish a replay, open it from Explore → Replays, tap Share to Journal, and unpublish.
    **How it works:** the host's switch (or Admin's force switch) marks the room `recording` with a recording id; the server creates
    `roomRecordings/{rid}` and calls the recorder (`POST /start`, HMAC-signed, `lib/recorder-sign.ts`) with the hidden page URL
    `/rooms/record/{room}?token=…` (a 15-minute-plus-length, one-room, receive-only token: the page can only pull, answer and close on the
    relay, never push) and the upload URL `/api/rooms/recorder`. The recorder opens the page in headless Chromium, which mixes the stage's
    microphones (Web Audio) and draws the picture on a canvas (the host's video track when one arrives, else the room's `poster` field,
    else a title card) and records two files with MediaRecorder: `stage` (picture and sound) and `audio` (sound only, for transcripts).
    Every ~10 s each chunk is signed and uploaded; chunks wait as small objects in the private bucket until 5 MiB make a multipart part
    (R2's minimum), and finalize sends the rest as the last part. Ending the room calls `POST /stop`; the keep timer
    (`keepDays` after the end) starts then. The reminders cron deletes unpublished recordings past their date (job "recordings"), finishes
    any the recorder never finalized, and makes queued transcripts ("replayTranscripts"). Publishing copies the stage file to Cloudflare
    Stream (`/stream/copy` from a 6-hour signed link, `requireSignedURLs`), into `replays/{id}`; it shows in the host's Media area
    (`/profile/media`, a placeholder page around `components/replays/ReplaysList.tsx` for the Media studio to reuse) and, for everyone or
    subscribers, on Explore and Trending (new Replays tabs). **Owner change (2 Nov 2026):** a replay is not a journal post unless the
    host taps Share to Journal (a draft with `replayId`, Nana's summary and chapters, and the transcript; premium when the replay is for
    subscribers). Unpublishing removes the replay, its post and its Stream copy; inside the first keep window the timer restarts, after
    it the recording is deleted. Teen mode: a host or a speaker in teen mode keeps the replay inside the community and off every list.
    Admin → Live recordings (`/admin/recordings`, Trust & safety and Legal) plays any recording for safety review.
    **Settings:** Admin → Limits → Live recording (`serverConfig/recording`): days to keep (30), longest recording (4 hours), record
    every relay room (off); plan switches "Audio rooms and live" in the limits table: who can record and who can publish replays (every
    plan by default). The help reads all of them live (`tests/help/live-figures.test.ts`).
    **With 2a (Live mode, merged into this branch):** the recorder page pulls every stage microphone and every camera that's up
    (`videoPullsFor`, pulled with `video: true`; the host's camera and those of speakers the host allows, side by side on the canvas)
    and draws the room's `poster` while every camera is off (else a title card). In a recorded room a speaker's camera, like their
    microphone, waits for their agreement. The recorder has no `people/` doc and no heartbeat, so it's in no listener count, drop prompt
    or challenge figure, and pulling cameras never touches the video-minutes budget (it counts cameras up, not viewers). `startRoom`'s
    arguments are now `(…, deps, poster?, opts: { record })`. **With 2b (chat on the edge, to merge after):** nothing of the recorder
    goes through the chat or the count; keep it out of any listener presence the Durable Object adds.
    **Unverified until it runs for real:** the recorder in Cloud Run's headless Chromium against the real relay (audio mixing,
    MediaRecorder in headless mode, Cloud Run keeping CPU between requests), R2 multipart against the real bucket, Stream's copy-from-URL
    of a WebM with a still picture, and NKENNEAi with WebM. Tests: `test:recording` (consent and notice, whether a room records, keep
    dates, audiences and teen mode, the share card, signing in both the app and the service, the page token), `test:recording-server`
    (emulator with a real stand-in recorder HTTP server checking signatures: start and stop calls, consent before the mic, the
    receive-only page, chunk ingest and multipart finalize into a stand-in bucket, playing, the keep-days cron, publish, audiences,
    transcripts, Share to Journal, unpublish, the force switch and a recorder that can't start), `test:rules` (one new test),
    `test:help`, `test:rooms`, `test:rooms-server`.
102. **Media, phase M1 (v0.129.0, branch `push/media-core`; plan in `docs/MEDIA.md`):** before or after merging, the owner:
    - `firebase deploy --only firestore` (server-only rules for `mediaPosts` and its `views`, `mediaUploads`, `mediaUsage`, `mediaSettings`).
    - The TTL policy on `mediaUploads.expireAt` is in `firestore.indexes.json` (a video upload never posted goes after 2 days).
    - Media videos need `CLOUDFLARE_STREAM_TOKEN` (already set for courses; Stream:Edit). Media uses Stream's **public** playback
      (`requireSignedURLs: false`, `meta.purpose: "media"`), so nothing to change in the Stream dashboard; videos show in
      `/admin/stream` with the creator's uid. Without the token the studio takes pictures only.
    - Check Admin → Limits → **Media** (defaults from `docs/MEDIA.md`: videos a week 0/2/7/14/30, longest 60 s/60 s/3 min/3 min/10 min,
      picture posts a day 5/10/20/40/100, storage 1/5/20/50/200 GB).
    - `NEXT_PUBLIC_MEDIA_LIVE=false` hides Media everywhere (it is on by default).
    Code: `lib/media-rules.ts` (pure: audiences, teen rule, site pictures, settings), `lib/media-server.ts` (posting, quotas in
    `mediaUsage/{uid}`, Stream processing via `refreshVideo` and the cron's `mediaVideos` job, creator page, studio, downloads),
    `lib/media-watermark.tsx` (next/og badge + Next's own WebAssembly codecs: decode, stamp @username + mark bottom right, JPEG out;
    traced in `next.config.js`), `lib/media-replays.ts` (`replaysFor`: the creator's ready, listed replays from #256, newest first, the host's picture as the tile),
    `/api/media/*`, `components/media/*`, `/u/[username]/media`, `/profile/media`. Moments: `pinMoment` / `listPinnedMoments` in
    `lib/moments-server.ts` (pinned ones lose their TTL field and are skipped by the sweep; unpinning an expired one deletes it).
    Profile picture history: the picture in use is recorded server-side when Media reads the album (`profileAlbum`), on top of the
    browser's note after each change. **Merged with #256:** the studio's Lives & replays tab is `<ReplaysList />`, and `/profile/media`
    shows `ReplaysList` alone while Media is switched off, so hosts keep their recordings either way. **Not done in M1 (docs/MEDIA.md "M2"):** the `/media` feed,
    comments, reactions, gifts UI, shares to Moments/Journals of a Media post, reports on Media posts, the automatic safety check,
    and **video downloads** (Stream burns a watermark profile into every rendition at upload, so a per-creator watermarked MP4 needs
    a second, watermarked copy: `POST /stream/copy` with `watermark.uid`, then `POST /stream/{uid}/downloads`; see `docs/MEDIA.md`).
103. **Animated gifts, VIP gifts and daily gift targets (v0.133.0, branch `push/gifts-animated`):** deploy the Firestore rules
    (`giftDaily` server-only, `giftShows` read by signed-in members, `giftBursts` public read) and the two new `giftDaily` indexes
    (`day` + `grossKobo` desc, `day` + `netKobo` desc) before the code. Owner decisions of 3 Nov 2026. The catalogue
    (`lib/gift-catalogue.ts`), the owner's list: six **premium** gifts (Garden Egg ₦200, Kola Nut ₦1,000, Zobo Bottle ₦2,000, Jollof
    Plate ₦5,000, Talking Drum ₦10,000, Adire Fan ₦20,000) and eight **VIP** gifts for verified senders (Golden Gele ₦25,000, Kente
    Crown ₦50,000, Baobab of Blessings ₦100,000, Cricova Champagne (plays its own video) ₦150,000, Argungu Fishing ₦250,000, Durbar Horse ₦500,000, Ijele
    Masquerade ₦750,000, Kilimanjaro Sunrise ₦1,000,000). The owner wrote "Arugungu"; it is spelt Argungu (the festival) here and
    can be renamed in Admin. Settings saved with the pricing config (`platformSettings/pricing`, `gifts`) from Admin → Pricing →
    Gifts and applied live; a config saved before keeps the defaults: `grand` (VIP from ₦25,000, announce on), `uplift` (premium
    +10%, VIP +20% **of the creator's rate**, e.g. 8% → 8.8% / 9.6%; typed-amount gifts keep the normal rate) and `daily` (target
    ₦50,000 gross, 6 places, 3 different senders). The uplifted rate is fixed at checkout (`commissionRate`, `gift.uplift`) and a
    co-author's share gets the same uplift on their own rate. Every gift plays full screen (`components/GiftOverlay.tsx`) with its
    fixed mix of rays, stars, fireworks, confetti and sound (`MOTIF_EFFECTS`); drawings are inline SVG in `components/GiftArt.tsx`.
    VIP gifts need the ✔ or gold badge (`senderVerified`), as does anything over `UNVERIFIED_GIFT_CAP_KOBO` (₦20,000). **Sitewide
    announcement:** after a VIP gift is paid, `announceGrandGift` writes `giftBursts/latest`; `components/GiftBurstBanner.tsx` (main
    layout, signed in or not) shows it for 15 s, fresh for 2 minutes, once per tab, with **Join to witness** (`/c/{cid}?room={id}`
    while the live is on; `CommunityView` opens `?room=`) or **See it** (`/u/{username}`). Never for a teen-mode receiver; anonymous
    stays anonymous. One document read by every open page: each VIP gift costs one read per open page. `playGift()` / the
    `notesapp:gift-play` event (`lib/gift-play.ts`) is what the live room calls on each gift broadcast (not wired yet: Media M2). In
    `fulfillPayment`'s transaction the receiver's `giftDaily/{lagosDay}_{uid}` is read first and updated, and `giftShows/{uid}` is
    set for animated gifts. The shelf (`topGiftedToday`, `/api/gifts/top-today`, `components/TopGiftedShelf.tsx`) is cached a minute
    in `statCache/giftShelf_{day}`; teens show only to followers. **Open:** no linked-account check yet (same device, bank or phone);
    teen mode does not stop teens receiving money gifts from strangers (owner to decide); the GiftButton isn't in the live room yet,
    so `liveId` is only set once Media M2 puts it there. Tests: `test:gifts`, `test:gifts-server`, the rules test, `test:help`.

108. **Watermarked video downloads for Media (v0.134.0, branch `push/media-video-downloads`, cut from `push/media-core` (102); merge
    after #259):** a creator who allows downloads on a video gets a second Cloudflare Stream copy with a see-through mark burned in
    (transparent PNG: "na" mark, @username, NotesApp), and MP4 downloads only on that copy; the video people watch stays clean. One
    Stream watermark profile per creator (`mediaWatermarks/{uid}`), the look from Admin → Limits → **Video download watermark**
    (`serverConfig/mediaWatermark`: opacity 40%, width 22%, padding 4%, bottom right by default). The copy counts in Media storage
    (about double per downloadable video). Owner, after merge: `firebase deploy --only firestore` (the new server-only
    `mediaWatermarks` rule); nothing new in Vercel (`CLOUDFLARE_STREAM_TOKEN` with Stream:Edit covers watermarks, copies and downloads);
    if `docs/OWNER_SETUP.md` has landed (#261), add a line to its section 5 (Stream) saying video downloads use the same token. Then try one: post a
    video, switch downloads on, wait for "Download ready" in the studio, download it signed out, and check the mark is see-through.
    **Not run against real Stream:** the watermark upload, copy-from-URL, signed MP4 links and `?filename=`. Code and steps in
    `docs/MEDIA.md` ("Watermarked video downloads").

All of these are on the team hub board with departments and dates (`lib/team-seed.ts`: `FUND_BACKLOG`, `LAUNCH_BACKLOG`, `COURSES_BACKLOG`, `TOPICS_BACKLOG`, `BIMI_BACKLOG`). Items can have several people (`ownerUids`; `ownerUid` stays as the first of them for older readers) and can repeat monthly (`repeat: "monthly"`: done moves the due date on a month).

104. **Chief of Staff in Team access (team hub, no changelog entry; branch `push/cos-departments`):** nothing to deploy (custom claims only). The owner
    names the Chief of Staff from Team access (an admin's row → Edit departments → tick Chief of Staff). Test: `npm run test:access`.

105. **Passkeys (v0.132.0, branch `push/passkeys`):** deploy `firebase deploy --only firestore` (server-only rules for `passkeys` and
    `passkeyChallenges`, and the TTL on `passkeyChallenges.expireAt`). New dependencies `@simplewebauthn/server` and `@simplewebauthn/browser`.
    A passkey belongs to one domain family, so members add one again after the move to naapp.tech. Test: `npm run test:passkeys`.

106. **Careers (v0.131.0), with Nana-HR and the staff library in the team hub (no changelog entry for the team hub parts; branch `push/nana-hr`, built on `push/cos-departments` (104)):** deploy
    `firebase deploy --only firestore` (server-only rules for `careerRoles`, `careerApplications`, `hrDrafts`, `staffMeta`; the TTL on
    `careerApplications.purgeAt`). New dependency `remark-gfm`. The library and the five vacancies seed themselves on first use. After
    editing the handbook, SOPs or briefs, export them to `content/staff-library/` and run `node scripts/staff-library-content.mjs`.
    Interview booking by Nana-HR is not built yet (the hiring manager messages the applicant on NotesApp). Test: `npm run test:hr`.

107. **Help backfill (no version, no changelog entry; branch `push/help-backfill`):** nothing to deploy. New help articles for
    questions Nana couldn't answer: posting a moment (status/story), verifying your email (Resend link), Nana's suggestions on
    forms, and currency (naira only, no exchange rates), plus a team hub article on adding a task. Search synonyms for status,
    story, dp, photo and dollar (`lib/kb.ts`); a short follow-up such as "what about mcp?" is now searched on its own first
    (`lib/nana-prompt.ts`). The Add item "Nana suggests" box now has **Not now**. When "Couldn't answer" fills up in
    [Help & Nana](/admin/help), write the missing article or a synonym, then check it with `searchArticles`.

110. **Calls reconnect after a network change (v0.136.0, branch `push/calls-ice-recovery`):** deploy `firebase deploy --only firestore`
    (the new `restart` / `restartAnswer` writes on `calls/{id}` and `groupCalls/{id}/links/{linkId}`; until it's deployed a restart is refused
    and a dropped call ends after about 30 seconds, as before but later). Once a call has connected, a drop is recovered by an ICE restart
    (`lib/ice-recovery.ts`, the state machine; `components/calls/ice-recovery-client.ts`, the browser side): the caller restarts in a 1:1
    call, the smaller uid of each pair in a group call; the other side answers. "disconnected" waits 2 seconds, "failed" restarts at once;
    two direct restarts of 8 seconds each, then one restart forced through the TURN relay (`iceTransportPolicy: "relay"`, only when TURN is
    configured; it stays forced for the rest of that call); the call ends 28 seconds after the drop (the answering side waits 32). Fresh
    relay credentials come from `GET /api/calls` before every restart. The safety code is recomputed after each reconnect and shown again
    if it ever changes. Candidates sent for a restart's offer wait until that offer arrives (`candidateFits`). **Not yet tried on real
    phones or real network changes:** test a call switching Wi-Fi to mobile data, on iPhone Safari and Android Chrome, and a group call of
    three, before relying on it. Tests: `npm run test:calls` (`tests/calls/ice-recovery.test.ts`) and the rules test.
111. **Staff test pass (no version, no changelog entry: staff only; branch `push/staff-live-pass`):** deploy `firebase deploy --only firestore`
    (the server-only rule for `staffPassLog`; `serverConfig/staffPass` is covered by the existing `serverConfig` rule). A super admin turns it on
    from **Admin → Limits → Staff test pass** with an end ("on until", 7 days by default, at most 30); it turns itself off then. While on,
    #NotesApp team accounts (`isTeamMember`: role admin, staff or volunteer, not suspended) skip the listener cap when they join a room, and
    every room they host skips it too (up to the relay's ceiling, or the top of the phone-to-phone setting) and the video-minutes budget;
    their recordings may run to the top of the "Longest recording" range; and the plan switches for recording and publishing replays don't
    stop them. Teen rules, suspensions, recording notices and consent, moderation, the stage size, rate limits and keep days are unchanged.
    Turning it off puts every limit back at once, even in rooms already open. Every change is in `staffPassLog` (shown on the panel, with
    who made it), and super admins see a strip across the admin area while it's on. Code: `lib/staff-pass.ts`, `lib/staff-pass-server.ts`,
    `app/api/admin/staff-pass`, `components/admin/StaffPassPanel.tsx`, `StaffPassNotice.tsx`. Tests: `npm run test:limits` (pure),
    `npm run test:rooms-server` (`tests/community/staff-pass.emulator.ts`) and the rules test. Before the challenge: turn it on, test, turn it off.
109. **Fan levels and Premium / VIP / VVIP subscriptions (v0.135.0, branch `push/fan-levels`; 108 is left for the video downloads PR
    to renumber into):** deploy the Firestore rules (`fanScores` and `fanPrefs` server-only) and the two `fanScores` indexes
    (`creatorUid` + `points` desc and asc) before the code. Owner decisions of 3 Nov 2026, mockups approved. Pure rules in
    `lib/fans.ts` (tiers, ranges and shares, `tierOffers` for settings from before tiers, audiences, points, rank badges, next band,
    entrance vehicles); server in `lib/fans-server.ts` (settings in `serverConfig/fans` with a 30 s cache, Admin → Limits →
    Subscriptions and fans via `/api/admin/fans`; `addFanPoints` with daily caps per Lagos day; `topFanList` cached a minute;
    `fanBadges`, `fanBoard`, `setVehicle`, `liveEntrance`). **Tiers:** `publisherSettings.subscription.tiers` (premium/vip/vvip, each
    with its own Paystack plan); the old `enabled/priceKobo/planCode` mirror Premium. Checkout takes `tier`; the payment's
    `commissionRate` is `tierRate` (rate + share of it) and the subscription record gets `tier` (Premium when missing). A tier
    change starts now, carries the days left, records `previousPlanCode` and best-effort disables the old Paystack subscription
    (`findPaystackSubscription` + `disableSubscription`); renewals keep the tier's share. Posts get `minTier` (`premium` stays true
    for any tier); `PremiumGate` checks the tier. **Points:** subscriptions and gifts (`afterFanPayment`, renewals), comments
    (`postComment`), the first like per journal (`notifyLike`), shares to Moments (`shareToMoment`, by the card's creator).
    **Badges:** `components/fans/FanBadges.tsx` on journal comments and shop/course reviews (one `/api/fans/badges` call per list).
    **Top fans:** `/u/{username}/fans` (`/api/fans/board`), with the creator's hide switch (`publisherSettings.fansHidden`) and teen
    rules (teens only for followers; a teen creator has no public list). **Live entrances:** `joinRoom`/`leaveRoom` write the
    latest `entrance` on the room doc for a top-three fan who qualifies; `components/fans/LiveEntrance.tsx` plays it. **Not done:**
    Media and profile-picture comments don't exist yet (the badge component is ready for them); course notes, replays and Media
    posts keep their own audiences (only journal posts take a tier); gifts' fan points use the gift payment on main (the animated
    gifts branch adds no separate hook); an upgrade charges the full new price (no proration in kobo). Tests: `test:fans`,
    `test:fans-server`, rules, `test:help` (live figures), `test:pricing`, `test:limits`.

112. **Duplicate-account warning on Users (admin only, no version, no changelog entry; branch `push/duplicate-accounts`):** nothing
    to deploy. A shared display name alone no longer flags an account. The warning shows only for accounts that sign in with the
    same email (`/api/admin/user-emails` returns which accounts share one, Gmail dots and +tags ignored, never the address) or
    that have the same name and the same job title, workplace and field.

113. **Printed QR codes (v0.136.2, branch `push/receipt-qr-print`):** nothing to deploy. Receipt and certificate QR
    codes (`lib/certificate-qr.ts`, now `lib/na-qr.ts`) are now drawn as filled rectangles instead of the 1-unit lines the `qrcode` package draws. A receipt
    saved as PDF on an Android phone came out with a faint pink, unreadable QR while the screen showed it clearly. Same modules as before.
115. **Sign in with Google and LinkedIn (v0.138.0, branch `push/social-signin`):** owner steps in `docs/OWNER_SETUP.md` section 11:
    check Firebase's authorised domains (every www./app./life./prep. address of both families and `notesapp.ng`), add the two LinkedIn
    redirect URLs (`https://www.notesapp.name.ng/api/auth/linkedin/callback`, `https://www.naapp.tech/api/auth/linkedin/callback`),
    deploy `firebase deploy --only firestore` (server-only `authLinks`, `authStates`, `authTickets`, `authAudit`; TTL on
    `authStates.expireAt` and `authTickets.expireAt`). Optional: `NEXT_PUBLIC_FIREBASE_AUTH_ON_SITE=on` after adding each host's
    `/__/auth/handler` to the Google OAuth client (redirect sign-in on Safari and in-app browsers), and `LINKEDIN_LOGIN_CLIENT_ID/SECRET`
    for a separate LinkedIn app (otherwise the publishing app is used). How it fits: `lib/social-auth.ts` (rules), `lib/social-oidc.ts`
    (LinkedIn's ID token: RS256 against LinkedIn's JWKS, issuer, audience, expiry, nonce), `lib/social-auth-server.ts`,
    `lib/social-auth-client.ts`, `components/SocialSignIn.tsx`, `components/SignInMethods.tsx`, `/api/auth/{google,methods}`,
    `/api/auth/linkedin/{start,callback,finish}`. A first Google or LinkedIn sign-in finishes its profile in `SignupFlow`
    (`completeUser`); `lib/member-client.tsx` sends a signed-in Google/LinkedIn account without a profile to `/signup`. No silent merge:
    when Firebase attaches Google to an existing account, `/api/auth/google` takes it off again and revokes the session; a LinkedIn
    email that has an account gets "sign in, then link". **Untested against the real Google and LinkedIn** (the container has no
    internet; the flows were tested with the Auth emulator's Google and a stand-in LinkedIn): check whether LinkedIn echoes the `nonce`
    in its ID token (the code accepts a missing nonce but refuses a wrong one) and whether Firebase links a verified Google email to an
    existing password account by itself or throws `auth/account-exists-with-different-credential` (both are handled). Tests:
    `npm run test:social-signin`, `test:passkeys`, rules.

114. **Anya smart glasses: the /anya page and the brand guidelines (v0.137.0, branch `push/anya-trademark`):** nothing to deploy.
    The owner adopted the names for NotesApp's own Qualcomm-based glasses: **Anya Display** (screen, side camera, mic, speakers,
    translation, transcripts, teleprompter), **Anya Nana** (audio with Nana) and **Anya Audio** (audio without AI); "anya" is Igbo for
    "eye". `lib/brand-guidelines.ts` now lists them with the other product names and trademarks on /brand. Still to do: file Anya in
    class 9 (Nigeria, and the US, UK and EU when the products go there), after a clearance search.
    The page (`app/(main)/anya/page.tsx`) uses the owner's launch artwork (`public/anya/anya-launch.webp`) as its hero; pricing and
    pre-orders say "coming soon". Its one action opens the contact form on the new lead topic **anya** (`lib/leads.ts`) with a
    starter message, so interest lands in Admin → Leads. Footer (Company), sitemap, Nana's pages and the help article
    `anya-smart-glasses` link to it.
    **v0.137.1:** the hero is now `public/anya/anya-display-hero.webp`, made from the official logo (logo pack) and the supplier's
    product photo with its app screen removed and arm markings toned down, plus Anya Display's eight functions (AI voice assistant,
    real-time translation, 139 languages, voice recording, image recognition, 1080p video, music, app control). The Display card,
    comparison table and help article list the same functions.
    **v0.137.2:** a hero for each model (`public/anya/anya-{display,nana,audio}-hero.webp`, same layout), shown by
    `components/anya/AnyaHeroCarousel.tsx`: a dissolve every 5.5 s, paused on hover or focus, model buttons underneath, and no
    auto-advance with reduced motion. Nana and Audio use the same product photo with the camera removed and tinted lenses (blue,
    dark). Anya Nana also has AI real-time translation (139 languages), with Nana as a companion.
    Each model's case is in the "In the box" section: Display's battery-display case (`anya-display-case.webp`, the owner's photo),
    Nana's tan leather case and Audio's black leather pouch (`anya-nana-case.webp`, `anya-audio-case.webp`: the supplier's photos with
    the glasses removed, since those frames have cameras).
    **v0.137.3:** Audio's is a plain leather pouch (no charging); Nana's case photo shows its glasses again (the owner's choice);
    Display's case comes in black or brown (`anya-display-case-{black,brown}.webp`), switched by swatches (`components/anya/AnyaCasePicture.tsx`).
    **v0.137.4:** Anya Nana is the owner's square-frame model in black, pink or clear (`anya-nana-{black,pink,clear}.webp`), with touch
    controls, built-in speakers and Bluetooth; its hero uses the black frame. Every model card has its picture (Nana's with frame swatches).
    **v0.137.5:** Anya Audio is the owner's square black frame with clear lenses (`anya-audio-glasses.webp`; the hero uses the side view):
    calls, open-ear speakers, extra-long-range Bluetooth, controls on the arm, and it works with the phone's own voice assistant (no AI
    of its own). The owner asked not to use the aviator sunglasses photo.
117. **Stage seats and moderators in audio rooms (v0.139.0, branch `push/stage-seats`):** nothing to deploy for Firestore (every new
    write goes through `/api/community/rooms`; `firestore.rules` is unchanged), but **redeploy the live-rooms worker** (the "Deploy live
    rooms" workflow) so rooms on it learn the new signals (stage mode, hands sent through our server, mic off, invitations, moderators'
    permissions, removals through our server, the moderators' log). An old worker ignores the new ops (it answers 400): the room doc still
    carries everything, so the app keeps working, but Solo doesn't stop hands raised over the socket, and moderators named for the live
    have no chat powers on the socket until it's redeployed. Owner's rule (5 Nov 2026): the community's own moderators keep their chat
    powers (`COMMUNITY_MOD_PERMS`) only in lives hosted as community lives (every audio room today); in a member's own live inside the
    community, when those come, only the moderators that host names and the community owner may moderate. The design is in `lib/rooms.ts` ("Stage seats"): `stageMode` (rooms from
    before work as Approve), `mods` (uid → name, picture, permissions from `MOD_PERMS`; presets Basic and Full; `mayActOn`: never the
    host, and over another moderator only when their permissions are a strict part of yours), `invites` (they lapse after
    `ROOM_INVITE_MS`), `micMuted`, `pinned`, `consentAsk`; the server side in `lib/rooms-server.ts` (`takeSeat`, `inviteToStage`,
    `answerInvite`, `declineRequest`, `muteSpeaker`, `cameraOff`, `banFromLive`, `pinMessage`, `askConsent`, `setStageMode`,
    `setRoomMods`, `roomStaff`, `roomModLog`; `setSpeaker` approves a request and invites anyone else). **Mic off is enforced by the
    server on the relay** (unpublished, the track closed at Cloudflare, `canPush` refuses it, `pullsFor`/`canPull` skip it); **phone to
    phone** there is no server in the sound's path, so every phone obeys the room doc: the speaker's own track goes off and can't be
    turned back on, the host's mix leaves them out (listeners only hear the mix) and other speakers' phones mute them. A modified phone
    could still send to the other speakers (not to listeners); bring them down if that matters. Teen mode: an Open seat from a teen
    becomes a request, and a teen is invited only by someone they follow (`mayReach`). Removals from the live (`banFromLive`, or on the
    worker) live in `communityRooms/{id}/edge/state.banned` for every room now, checked by join, the stage and tokens. The community's
    own moderators (not named for the live) keep their chat powers (remove, mute in the chat, remove from the live). The moderators' log
    is `communityRooms/{id}/modLog` (server-only; kept after the live ends). **Not tried with real phones or a real worker:** check a
    relay room with two speakers (mic off and back on, Open seat, invitation) and a phone-to-phone room (mic off: the listeners stop
    hearing that speaker) before relying on it. Tests: `test:rooms`, `test:rooms-server` (new `tests/community/rooms-stage.emulator.ts`),
    `test:live-rooms`, `test:live-rooms-server`, `test:recording-server`, `test:community-server`, `test:help`, rules.

116. **Ended boosts and adverts refund themselves (v0.138.1, branch `push/promo-settle`):** nothing to deploy. The owner found adverts
    showing "Completed" with 258 of 5,000 impressions delivered and nothing refunded. The help, Terms and boost and advertise pages
    promise a pro-rata refund of whatever isn't delivered, but it only happened when an admin pressed "Refund undelivered". Now
    `lib/promo-settle-server.ts` settles every ended boost (window over, or completed) and advert (completed, or live past its end):
    refund of the undelivered share the way they paid (`refundPayment`), a negative `adRevenue` entry for adverts, a bell or email
    when money goes back, `settledAt` so it happens once. It runs in the 15-minute cron (`settlePromotions`) and behind the two admin
    buttons. A failed refund is retried up to 5 times, then left for an admin (`settleError`). The first run after deploy refunds
    every ended promotion that was never settled. Test: `npm run test:settle`.

118. **Gifting everywhere (v0.140.0, branch `push/gifting-everywhere`; plan `docs/LIVE_ECONOMY.md` phase 2):** deploy the new indexes
    (`giftWeekly` week+grossKobo, `gifterWeekly` week+toUid+kobo) and the rules (five new server-only collections: `giftWeekly`,
    `gifterWeekly`, `giftPoints`, `giftReceived`, `giftWithdrawals`). Numbered 116: 114 is on main (Anya) and the open sign-in
    (#280) and stage-seats (#281) branches hold 114/115 and v0.137.0/v0.138.0, so this skips to 116 and v0.140.0. What it does: Gift · Block · Report (`components/gifts/PersonActions.tsx`) beside names on
    journal comments, shop and course reviews, a live's stage (`components/gifts/StageGifts.tsx`, two lines in `AudioRoom.tsx`), Media posts
    and replays; `GET /api/gifts/can` (`giftGate` in `lib/gifts-server.ts`) decides the button and checkout checks it again (payouts, gifts
    off, blocks, teen mode = mutual followers only). Quantity: `giftQuantity` in `lib/gift-catalogue.ts`, premium gifts only, the server
    multiplies the price; `gifts/{ref}.quantity`, `giftShows` and the bell carry ×N. Wallet gifts never use Bonus Credits
    (`bonusAllowedFor`, `NEVER_BONUS_KINDS` in `lib/wallet.ts`). Received gifts, archive and withdraw: `lib/gift-earnings-server.ts`,
    `/api/gifts/received`, the profile's Gifts tab. Withdraw gathers every gift ledger entry past its 7-day review into ONE `gift_payout`
    ledger entry sent by `releaseLedgerEntry` (Paystack/Paylony and the payout OTP as before); the gathered entries become `withdrawn` with
    `withdrawalId` (never refunded or paid alone; the refund button refuses them). Under `gifts.economy.autoWithdrawMaxKobo` (Admin → Pricing
    → Gifts, default ₦20,000) it is sent at once and retried by `autoReleasePayouts`; from the line up it has `needsApproval` and waits
    for Release in Admin → Payments. Weekly boards and gift points are written in `fulfillPayment`'s transaction (`writeGiftTallies`).
    **Untested against real Paystack transfers** (tests use a stand-in transfer). **Owner to confirm:** the two settings live in Admin →
    Pricing → Gifts (the plan said Limits; Pricing is where the other gift numbers are and the gift sheet reads them live); anonymous gifts
    are left off Top gifters; individual gift entries are no longer released one by one, only through Withdraw (release by hand still works).
119. **Paid lives, phase 1a of the live economy (v0.141.0, branch `push/live-paid`):** deploy **`firebase deploy --only firestore`**
    (new rules for `liveEvents`, `liveTickets` and `liveEventReminders`, and a new index on `liveEvents` hostUid + status). Nothing else
    to deploy: no new environment variable, the live-rooms worker is unchanged (the server tells it `mod: false` for a paid live's
    tokens). Then, in Admin: check **Pricing → Gifts → Paid-live tickets: extra commission** (`liveTicketUpliftPct`, default 10% of the
    host's rate) and **Limits → Audio rooms → Paid lives** (`lateWindowMin` 20, `liveDiscountMaxPct` 50, `paidNoShowMin` 60); the help,
    the roadmap and the forms read these live. **The owner's open choice:** the spec says "0–100%, admin-capped" for the tier discount
    without a number; the cap ships at **50%** (change it in Limits). **How a member's live is hosted:** the same `communityRooms/{id}`
    doc and machinery (relay, worker, recording, Live mode), with `cid: ""` and `paid: { eventId, record }`; `mayEnter` in
    `lib/rooms-server.ts` lets in only ticket holders, the host and the moderators the host names (by @username, anyone on #NotesApp),
    and `isMemberLive` gives community moderators nothing there (owner, 5 Nov). The lobby (`/lives/<id>`) is the door (`enterPaidLive`
    marks the ticket checked); joining checks the ticket again, so the room can't be entered around it. Tickets are payment kind
    `live_ticket` (card or NotesApp Credit, never Bonus Credits, like event tickets), commission = the host's session rate plus the
    uplift, fixed on the payment; the ledger entry carries `awaitingLive` until the room ends (`markLiveEnded`), then pays out
    `PAYOUT_HOLD_HOURS` after the end. Host cancels, or doesn't open within `paidNoShowMin` → every ticket back to NotesApp Credit
    (card payments too: `refundCardToCredit`), in the cron (`paidLives` job). The host can reopen a dropped live within 30 minutes.
    "Safety only" recordings can't be published as replays; a paid live's "community" replay audience means its ticket holders.
    **Not tried with real payments or a real relay:** buy a ticket by card on staging, open the live, enter from a second phone, end it,
    and check the ledger entry gets its `releaseAfter`. Tests: `test:live-tickets`, `test:live-tickets-server`, `test:help`, rules.
120. **Pay-per-minute sessions, phase 1b of the live economy (v0.142.0, branch `push/live-ppm`, built on `push/live-paid`):** deploy
    **`firebase deploy --only firestore`** (rules for `ppmOffers`, `ppmSessions` and `walletHolds`, and two indexes on `ppmSessions`:
    viewerUid / hostUid + startsAt). No new environment variable; calls use the TURN set-up that exists. Then, in Admin: check **Pricing →
    Gifts → Pay-per-minute sessions: extra commission** (`ppmUpliftPct`, default 20% of the publisher's rate) and **Limits → Audio rooms →
    Pay-per-minute sessions** (`ppmMinMinutes` 10, `ppmMaxMinutes` 240, `ppmGraceSec` 60, `ppmTopUpWaitSec` 60, `ppmNoShowMin` 60); the help,
    the roadmap and the forms read them live. **How it works:** the publisher's offer (`ppmOffers/{uid}`: voice/video ₦ a minute, who may
    book: everyone or their Premium/VIP/VVIP subscribers from that tier up) is saved with Rates & payouts and uses their session times and
    `slotLocks`. Booking (`bookPpm`) locks the slot and **holds** minutes × price from NotesApp Credit in one transaction: credit moves out
    of `creditKobo` into `walletHolds/{sessionId}` (a "hold" statement line; Bonus Credits never), nothing is charged. The call is a normal
    one-to-one call doc with `ppm: <sessionId>` (no follow rule; phone to phone first, relay only when needed). **The meter is the
    server's:** each phone POSTs `beat` every 15 s while connected; the server stores its own clock time per side (`beats`), sets
    `startedAt` when it has heard both within 45 s, asks for a top-up (`topUpAskedAt`) when the held minutes are used, and ends the session
    itself when the wait passes or a phone has been silent 45 s (at the last moment both were there); the cron's `ppmSessions` job does
    the same for calls nobody is beating for, and expires sessions whose call never started. Billing: 0 within the grace, else
    ceil(elapsed / 60) counted from the start (12:41 → 13 min), never above the hold. At the end `settleHold` keeps the charge and puts the
    rest back ("release" line); the charge is a `payments/PPM_<id>` of kind `ppm` (payWith wallet, so Admin refunds go back to the wallet)
    and a held `ledger/PPM_<id>` (releaseAfter = the end, auto-released `PAYOUT_HOLD_HOURS` later; the viewer can report a problem in that
    window, which marks it disputed). **Owner to confirm (decisions where the spec was silent):** the 60 s wait after the hold runs out is
    not charged; a top-up during that wait bills the minutes talked as usual; either side may cancel before the call starts with
    everything back (the fixed-session cancellation policy doesn't apply, since nothing is charged); a dropped call ends the session (ICE
    recovery gets its 30 s first) and the viewer books again; prices ₦50–₦50,000 a minute; the call opens 10 minutes before the time;
    booking from tomorrow, like paid sessions. **Not done:** Nana minutes (the mockup's "Nana minutes on" line is phase 4). **Not tried
    with real phones:** book on staging, call between two phones, let the hold run out, add minutes, end, and check the wallet lines and
    the ledger entry. A call left ringing (app closed) or with nobody beating is closed when either side calls again. Tests: `test:ppm`,
    `test:ppm-server`, `test:help`, rules.
121. **The permanent NotesApp mark (v0.143.0, branch `push/permanent-watermark`; owner decisions 5 Nov 2026, approved mockups "Both" and
    the Anya photos):** deploy **`firebase deploy --only firestore`** (rules: `markedFiles` server-only; `mediaWatermarks` now holds a
    profile per frame shape). No new environment variable. **Owner steps:** once deployed, open **Admin → Limits → Re-mark existing
    pictures and videos** and press **Start re-marking** once; the cron carries it on a batch a tick (or press **Run a batch now**) and
    the table shows progress for each kind (Media pictures, Media videos, replays, shop items, services, journals). **When it shows
    Done:** Cloudflare dashboard → the media domain's zone (notesapp.name.ng) → **Caching → Purge Cache → Custom purge** of the media
    hostname (the `NEXT_PUBLIC_R2_PUBLIC_URL` host), or **Purge everything**, so the edge stops serving clean copies of pictures that were
    marked in place (they are rewritten with `Cache-Control: public, max-age=3600`; uploads never set a Cache-Control, so the edge may
    hold them for its default time). Check the Cloudflare
    Stream dashboard afterwards: every old Media video and video replay is copied once (Stream minutes, and twice the storage for a few
    minutes per video until the old one is deleted). Check the look in **Admin → Limits → Media watermark** (centre logo 16% and 60% of
    the width, corner na @username 88% with letters 3.6% of the width, 3% in, bottom right; new uploads only). **What is marked:** Media
    pictures (marked on our server after the browser's PUT, `markPicturePost`: written as `…-na.webp|jpg`, the post points at it, the
    clean key deleted, then the post shows; hidden as "processing" until then, the cron finishes a post cut short, a day later it is
    rejected and its bytes given back), Media videos (Stream `direct_upload` with `watermark.uid`: the creator's profile for the video's
    shape, from the width and height the browser reads; one full-frame transparent PNG with both marks, laid on at scale 1, centre,
    padding 0, opacity 1; seven shapes 9:16 … 21:9, `lib/media-mark.ts` MARK_SHAPES), video replays (`publishReplay` copies with the
    host's 16:10 profile; audio replays have no picture), shop item photos, site service pictures and journal pictures (new upload
    purposes `shop`/`service`/`note` put them in `shop|services|notes/{uid}/`, and `/api/upload/mark` marks them and deletes the clean
    file before the editor ever sees an address; journals carry the primary author, `authorUid`'s username). Not marked: profile
    pictures, site cover/banner/gallery, course videos and covers, community, chat, Notes Life, digital product files, outside links.
    **Downloads:** the per-post switch stays (it is the permission; teens never), renamed **Allow downloads**; pictures download as the
    stored file, videos as Stream's MP4 of the marked video itself (`download` on the post, `dlRendering` for the cron). The v0.134
    second "download copy" pipeline is gone (`lib/media-video-dl*.ts` deleted) and storage counts each file once. **The re-marking job**
    (`lib/media-mark-backfill.ts`, state `serverConfig/markBackfill`, one run at a time by a lease): phases Media posts → replays → shop
    items → sites → journals → storage recount; videos: MP4 of the old video → `POST /stream/copy` with the profile (signed for replays,
    a token in the MP4 link) → swap the uid → delete the old video and any v0.134 copy (nothing stores a Stream thumbnail or player
    address: Media posters are built from the post's uid when shown, replay share cards use the host's picture, journals made from
    replays link to /replays/{id}); pictures (coordinator's review): **written back over the same key, in the same format** (WebP, JPEG,
    PNG; same Content-Type, `max-age=3600`), so items keep their address and every copy of it (share cards, Moments, chat cards, journal
    drafts, emails, LinkedIn/WhatsApp previews) shows the marked picture; nothing is swapped or deleted. `markedFiles/{sha1(key)}`
    (`inPlace: true`, and the clean file's hash while writing, so a run cut off mid-write can tell whether it landed) makes a re-run count
    it "already". Only a picture still used unmarked (the owner's site cover/banner/gallery or profile picture) or a GIF/AVIF (can't be
    written back) gets a new `-na` key on the item, with the original kept. Media posts' `bytes` and the storage counter follow the
    marked size. Every step is stored on the item, so a run cut off anywhere carries on, and a second run only counts
    "already". **Decisions where unspecified (owner to confirm):** a replay's private recording in the bucket is kept under its own keep
    rules (it is never served to viewers and transcription reads it); the clean upload exists in the bucket for the seconds between the
    browser's PUT and the mark; a co-author's journal picture uploaded before the journal is first saved carries the uploader; journals
    under an admin-picked name with no account are left as they are. **Not tried against real Stream:** `watermark` on `direct_upload`
    and `/copy`, and whether scale 1.0 fills the frame exactly for every shape (it should: Stream's docs say 1.0 "fills the entire
    video"); try one upload of each shape on staging before running the job. Tests: `test:media` (geometry for square, 9:16, 4:1, 16:9,
    1:3 and a long name; no NotesApp word in the corner; real renders of the Anya photos), `test:media-server`, `test:marks-server`
    (new: shop/service/journal marks, the job resumable, idempotent and surviving a failed delete, storage recount),
    `test:recording-server` (a video replay copied with the host's profile), rules.
    **Moments (owner, 5 Nov, added after review):** a moment's picture is marked when the moment is created (`createMoment` →
    `momentDeps.markImage`: new `-na` key, clean upload deleted; this also covers a chat photo posted as a moment). A moment's **video now
    uploads to Cloudflare Stream** (`startMomentVideo`: signed direct upload with the creator's per-shape profile; the composer sends the
    width and height). It is stored in the moment as `videoKey: "stream:<uid>"`, so expiry, deleting, the parts of a long video (all parts
    share the one Stream video and play their own `clipStart`–`clipEnd`), reshares, reports (evidence keeps it; Admin → Reports shows its
    signed player) and account deletion all work unchanged: `momentDeps.remove` deletes a `stream:` key from Stream. Playback: signed,
    because a moment is only for its audience; the viewer asks `POST /api/moments/{id} { action: "play" }`, which runs the same audience
    check (followers or public setting, blocks, teen mutuals) and returns an iframe player link with a 6-hour token; the viewer drives
    Stream's player from its timeupdate/ended messages (start at the part's start, move on at its end). A chat video posted as a moment is
    copied to Stream with the mark (`/copy` from its public bucket address) and the bucket copy deleted by the cron once Stream has it
    (`sweepMomentCopies`). Expired and deleted moments delete their Stream video; a pinned part keeps it. Without Stream set up, video
    moments are switched off (pictures and text still work). **Existing moments (the re-marking job):** pictures are marked in place;
    a video that isn't pinned is left to expire (gone within 72 hours, no Stream minutes spent); a **pinned** moment's video is copied to
    Stream with the mark, its parts and reshares then point at it, and its bucket file is deleted. **Stream minutes:** each video moment
    is stored on Stream only for its 24–72 hours (pinned ones until unpinned), and every view is delivered minutes; small next to Media.
    **Not tried with real Stream:** the iframe player's `startTime` and its timeupdate messages for moving between parts (the same
    messages the course player already reads), autoplay with sound inside the moment viewer, and a 9:16 profile on a chat video whose
    size we don't know. Tests: `test:moments-server` (new), `test:marks-server` (moments in the job), `test:messages` (chat → moment).

122. **Marketing & user acquisition, its own department (team hub, no changelog entry; branch `push/marketing-dept`):** deploy
    `firebase deploy --only firestore` (rules: Marketing reads adStats, adPublisherStats, adCampaigns and boosts, and runs adCreatives).
    The department briefs have Marketing (the Marketing Brief, the Marketing and UA SOP) and Sales & partnerships (its own brief and
    SOP) as two departments; the code had one, "Growth & partnerships". Now `growth` keeps its key (staff already given it keep their
    access) and is labelled **Sales & partnerships** (advertisers and campaigns, Enterprise, organisations, leads), and **marketing**
    is new: discount codes, referrals, ads and traction. Team access, the team hub's departments, the staff library and Nana-HR all
    read the list, so it appears everywhere. The Marketing Brief and SOP move to Marketing (the library re-seeds when a document's
    department changes, without asking for a new read), and the seeded CMO and UA lead vacancies move to Marketing once. Tests:
    `test:access`, `test:hr`, rules 91/91. Editorial got its own brief too (`content/staff-library/brief-editorial.md`, the
    Editorial tab of the Department Briefs; scoped to the `content` department); its SOP is `sop-editorial` (the Editorial tab of the SOP Manuals). Customer care now covers the **Community
    Strategist** (communities: onboarding, giving safety with Trust & safety, admins' requests) in its brief and SOP.

123. **Community Strategist vacancy (v0.143.2, branch `push/community-strategist`):** nothing to deploy. A seeded role in Customer
    care (`support`), reporting to the Customer care team lead, salary, 20 hours a week, remote in Nigeria (`lib/careers.ts`).
    `seedRoles` now opens a vacancy added to the seed later on a site that was seeded before, once (the marker's `roles` list), and
    never brings back a seeded role someone deleted. **Deleting a vacancy** (the owner, the same day; team hub, no changelog entry):
    Nana-HR & hiring → a role → **Delete**. A super admin deletes any role, the Chief of Staff only a draft (`deleteRole`). Its
    applications go with it and applicants still in the running get a bell; hired applicants and those kept for future roles stay
    (the latter until 6 months on). Test: `test:hr`.
124. **Notes Jobs, the job board (v0.144.0, branch `push/notes-jobs`; owner decisions 5 Nov 2026):** deploy
    `firebase deploy --only firestore` (rules: jobs, jobApplications, jobSeekers, jobInvites and jobBells are server-only; TTL on
    jobApplications.purgeAt and jobBells.expireAt). Verified organisations only (`orgVerified`: CAC checked), the organisation account or
    an `orgMembers` admin (`actingFor` in `lib/jobs-server.ts`; writers can't). Posting is free and live at once; a job is open 7–60 days
    (30 by default) and can be reported (`contentReports` kind "job"; actioning it calls `removeJobAfterReport`: status "removed", the
    firm gets a bell). Members apply once per job (`jobApplications/{jobId}_{uid}`); no email is stored or shared, applications are
    deleted 6 months after the job closes (`purgeAt`). **Matching** (`matchScore` in `lib/jobs.ts`) runs only for jobs whose organisation
    was on Business or Enterprise when it posted (`orgTier`): industry 3, shared topics 2 each (max 4), job-title words 2 each (max 4),
    same city 2 or remote 1. "Jobs for you" on Explore shows scores of 3+; members who switched on **I need a job** (`jobSeekers/{uid}`
    with a private city) get a bell from 5+ (3 a day, 300 per job), and the firm sees them as suggested candidates (public info only, "Same
    city" rather than the city) and can invite each once. Teens and organisations can't switch it on and are never suggested. Account
    export and erase include jobs. Brand: **Notes Jobs** (`JOBS_BRAND`; footer, brand guidelines). **Phase 2, not built:** boosting a
    job through the boost payments (for now firms use banner adverts). **Nana:** a job question (`jobIntent`: job words plus a
    seeking phrase, not about the Notes Life game) gets the open Notes Jobs jobs and our own `/careers` roles that fit (`jobsForNana`,
    `jobsForQuestion`: customer service = support = care, remote and city count), the Notes Jobs article first, and those pages as
    allowed links; such answers aren't banked (the listings change). Her rules say real jobs are Notes Jobs unless the person means the
    game. Tests: `test:jobs` (new: pure + emulator + Nana), rules 92/92.

125. **Crypto and stablecoins: the shop and advert rules (v0.149.0, branch `push/stablecoin-angels`; owner, 6 Nov 2026):** deploy
    `firebase deploy --only firestore` (rules: `validStoreItem` calls `notCryptoListing` on the lower-cased title). After the CBN's
    stablecoin and virtual asset rules (5 Nov 2026), stores can't sell crypto, stablecoins or tokens themselves, P2P trades or exchange
    services; books, guides and courses about them stay allowed. `lib/money-rules.ts` holds the patterns (whole words, built without
    lookarounds because Firestore's RE2 has none: a coin word next to a trade word, unless an "about" word like guide or course is in
    the title); `LISTING_PATTERNS` must stay the same as the rules' copy. The store form says why before saving. Adverts: `AD_RULES`
    and the Terms add that crypto services need the advertiser's CBN licence or registration and that yield promises never run; the
    admin review shows a note from `adFlags` (a prompt, never a decision). Help: "Crypto and stablecoins on #NotesApp"; Nana folds
    USDT, USDC, Bitcoin, stablecoin and P2P into "crypto". FUNDING.md §11 has the CBN rules and what they mean for us; §5's
    dollar-balance idea is off for Nigeria. Tests: `test:money` (new), rules 93/93, `test:help`, `test:nana`.
126. **🔴 Go live and the media fixes (v0.151.0, branch `push/golive-media-fixes`; owner, 7 Nov 2026):** the Go live button (profile Media
    tab, Media studio, account menu) and `/lives/start` show only to team accounts while the **staff test pass** is on (Admin → Limits);
    `GET /api/lives?golive=1` answers `hasStaffPass`. Starting a live is the team's; joining a public live is anyone's. To try it: switch the
    pass on, open your profile → Media. The free profile live is planned with mockups in `docs/GO_LIVE.md` (awaiting approval). Same PR:
    the Moment window scrolls, the song list shows three songs, and Media videos not ready after a day are rejected with the slot back
    (the three stuck 5 Nov videos clear on the next sweep; re-post them).

127. **🔴 Go live from your profile (v0.152.0, branch `push/golive-profile`; mockups approved 7 Nov 2026):** see `docs/GO_LIVE.md`.
    Team accounts start one while the staff test pass is on; anyone the host allows joins (everyone, followers or subscribers). Deploy the
    Firestore indexes (`firebase deploy --only firestore:indexes`) so the summary can count new followers. To open it to everyone later,
    change `mayStartProfileLive` in `lib/profile-lives-server.ts` (and the Go live button's check, `GET /api/lives?golive=1`, which uses it).

128. **The Nana tutor (v0.156.0, branch `push/nana-tutor`; owner, 8 Nov 2026, for the USPF Changemaker education entry):** deploy
    `firebase deploy --only firestore` (rules: `courseTutor` is server-only). A small, intentional AI per course: the lead or an
    editing co-tutor switches it on (`courseTutor/{courseId}` holds the switch and the teacher's notes; the course carries `tutorOn`).
    Enrolled learners (paid: buyers) ask under each lesson (`TutorPanel`, POST /api/academy/tutor); the course's tutors may try it
    while it's off. It answers only from the course's material (`pickContext`: the current lesson first, then the best word matches,
    24,000 characters at most; text lessons and video notes in full, quiz questions without options, uploads by title only), never
    reads `quizKeys`, replies in English, Pidgin or Kiswahili (`TUTOR_LANGUAGES`; Igbo, Hausa and Yoruba listed as coming), and adds
    the school-appropriate line for teen learners. Pearl through `runAi` with the learner's meter (their own AI account first), 100 a day
    per person on our account; nothing is stored. Deleting a course deletes its `courseTutor`. Tests: `test:tutor` (new, pure +
    emulator with a stand-in AI), rules 94/94. The same pattern (a sector kit + a grounded Nana with sector rules) is the plan for
    healthcare, clean energy, agriculture and financial inclusion.

129. **Replies on applications, Nana-HR for firms, the HR area, and the Campus Ambassador (v0.157.0, branch `push/ambassador-replies`;
    owner, 9 Nov 2026):** deploy `firebase deploy --only firestore` (rules: `appReplies` and `interviews` server-only; TTL on
    `appReplies.expireAt`, 12 months; the interviews(status, startAt) index). **Replies** (`lib/app-replies.ts`, `lib/app-replies-server.ts`, `/api/applications/replies`, `ApplicationThread`): a
    reviewer sends as `hr` ("HR, <org>"), `nana` ("Nana-HR for <org>": Nana-HR drafts from the reviewer's instruction, a person sends) or
    `me` ("@username, <org>"); the applicant sees who pressed send only on `me` replies, and replies as `applicant`. Reviewers: #NotesApp's
    roles, `canManageTeam` staff; Notes Jobs, the organisation or a member with **`orgMembers.hr`** (`hiringTeamFor`; `actingFor` now
    uses the same HR flag instead of the admin role; the owner sets it on /organisation/team, `set_hr_access`). Nana-HR's screening
    summary for firms (`summariseJobApplication`, careers' SCREEN_SYSTEM) is stored on the application and stripped from the applicant's
    own list. Deleting a role, a job or an account deletes the conversations. Applicants see careers applications on /profile/applications
    too (GET /api/careers/apply). **Apply with NotesApp** (`Job.applyWithNotesApp`, default on; off needs `applyUrl`, refuses applications
    here). **Campus Ambassador**: seeded role, arrangement `affiliate_options` (a contract role: `isContractArrangement`, no employment
    offer letter, an option grant). jobs-server and careers-server import app-replies-server lazily (it imports both). Notes Jobs'
    Nana openings now need a title match or two body words (a single "support" in the Chief of Staff's requirements matched "customer
    service"). Tests: `test:replies` (new), `test:hr`, `test:jobs`, rules 95/95. Other areas the owner may assign (courses, journal,
    services, books, inventory) aren't per-member switches yet; only store and HR are.
    **Interviews** (`lib/interviews.ts`, `lib/interviews-server.ts`; the owner: "use the booking's schedule engine for the interview
    link, later for posts, moments and store items"): times are Lagos wall-clock through `booking-time.ts` (`sessionStart`); the room is a
    group conversation `interview_<id>` the server creates (no follow check: applying is consent; blocks and suspensions still refuse),
    with the group call as the meeting (3 interviewers on video, 5 on voice); the booking posts an HR reply with the link and moves the
    application to Interview; `sendInterviewReminders` runs in the 15-minute cron (a day and an hour before, once each; index
    interviews(status, startAt)); Nana-HR's drafts get the booked link and may use no other. Tests: `test:interviews` (new). Next on the
    same scheduling: scheduled posts, moments and store-item announcements (not built).
130. **Global subscriptions: pay and earn in any currency (v0.158.0, branch `claude/serene-cerf-lj67jf`; owner, 9 Nov 2026: "Stripe for
    global, Paystack for Nigeria, Flutterwave for the rest of Africa; a US reader can subscribe to a Kenyan publisher and vice versa;
    the system auto-balances"):** see `docs/PAYMENTS.md` §7. NotesApp is the seller; the creator's earning is fixed in their currency
    at the sale (`earningOf`, from their own price) and held 7 days; the reader pays the home price, or it converted at Finance's rates
    (`globalConfig/rates`, stale after 48 h) plus a margin, rounded up (`readerPrice`). One month per payment (no automatic charge;
    `sendRenewReminders` in the reminders cron). Pools per currency (`treasuryPools`), suggested conversions, recorded conversions,
    payouts (Flutterwave for African currencies other than the naira, decrypting `globalPayoutSecrets` with `ACCOUNT_DATA_KEY`;
    recorded by Finance otherwise) and refunds on Admin → Treasury (finance). Webhooks: `/api/stripe/webhook`,
    `/api/flutterwave/webhook`, and `gp_` references in the Paystack webhook. Deploy `firebase deploy --only firestore` (rules: nine
    server-only collections; the globalEarnings(publisherUid, status) index). Settings: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
    `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH`. Not yet: Stripe Connect payouts for US/UK/EU creators, automatic renewals,
    Stripe Tax, fan points on these payments, and the other payments (shop, courses, gifts) in other currencies. Before real money: the
    intercompany agreement and tax set-up (FUNDING.md §5a step 5). A Flutterwave payout whose outcome is unknown leaves the
    earnings `paying` and a `treasuryPayouts` record `unconfirmed`: check Flutterwave, then set them back to `held` or finish by hand
    (no button yet). Tests: `test:global` (new), rules 96/96.
131. **Nana Jobs: your own AI, a daily shortlist (v0.162.0, branch `push/nana-jobs`; owner, 12 Nov 2026, adopting Shortlist; the CV
    review added by the owner when approving):** see `docs/NANA_JOBS.md`. `/jobs/nana` (a third tab beside the job board and Applied,
    `components/jobs/JobsSubTabs.tsx`), public explainer `/nana-jobs` (footer), help article `nana-jobs`. Members 18+ with personal
    accounts only (`whyNotAllowed`), free on every plan. `lib/ai-connect.ts` now holds Gemini, Groq and OpenAI-compatible keys too
    (`aiProviderKeys/{uid}_{provider}`, encrypted with `ACCOUNT_DATA_KEY`); the Anthropic key stays in `aiConnections` and Nana's callers
    (`aiStatus`, `ownKey`) are unchanged. Calls, key checks and pacing: `lib/ai-providers.ts` (`pickProvider` never picks a paid one
    unless chosen). The funnel, link check, CV and cover-note guards: `lib/nana-jobs-funnel.ts`; sources: `lib/nana-jobs-sources.ts`;
    Firestore: `lib/nana-jobs-server.ts` (collections listed at its top, all server-only). The shared pool is collected once a day by
    `/api/cron/nana-jobs` (Vercel Cron, 03:20 UTC); members' runs at their own hour come from the `nanaJobs` job in the 15-minute
    reminders cron (3 a tick, within a time budget). Code adapted from Shortlist (MIT, © 2026 Victor Dickson) keeps the notice in its
    header; the full notice is in `THIRD_PARTY_NOTICES`. **Owner:** deploy the rules (`firebase deploy --only firestore:rules`; eight
    new server-only collections); `ACCOUNT_DATA_KEY` and `CRON_SECRET` must be set (they already are for other features). No new
    composite index. **Not built (phase 2):** forwarding LinkedIn job-alert emails to a personal Nana Jobs address (needs inbound email).
    Known limits: a free tier that's slow means the rest of a run keeps the keyword score; the cover note on the live site needs the
    member's AI to answer; the CV reader handles PDF with text and .docx (not scans or old .doc). Tests: `test:nana-jobs` (new, pure),
    `test:nana-jobs-server` (new, emulator), rules (one new test).
    **v0.174.1 fixes (branch `push/nana-jobs-fixes`):** an empty or never-filled profile no longer cuts everything (the account job
    title is only a suggestion; no roles = the CV review's roles or no title gate, `effectiveProfile`); the funnel says why openings were
    cut (`cutSummary`); **See all collected jobs** (`nanaJobsSeen/{uid}`, `GET /api/jobs/nana/seen`, own run only); Apply and Mark as
    applied on every card; the Claude CV review fixed (effort low, room for thinking, cut-offs and refusals named, timeouts inside the
    route's `maxDuration`) and the real reason shown in the browser (`apiErrorText`). Details in `docs/NANA_JOBS.md` "Fixes in
    v0.174.1". **Owner:** `firebase deploy --only firestore:rules` (one new server-only collection, `nanaJobsSeen`); no new index. Tests:
    `test:nana-jobs` now also runs `tests/nana-jobs/fixes.test.ts` (feed fixtures in `tests/nana-jobs/fixtures/`).
132. **My Cycle (v0.163.0, branch `push/my-cycle`; plan `docs/MY_CYCLE.md`):** a private cycle companion at `/cycle`, explainer
    `/my-cycle`. Owner steps: (a) `firebase deploy --only firestore:rules` (four new server-only collections: `cycleProfiles`,
    `cycleLogs`, `cycleNotes`, `cycleChats`); no new indexes. (b) `ACCOUNT_DATA_KEY` must be set in Vercel (it already protects bank
    details and AI keys); without it My Cycle shows "isn't switched on yet". Changing that key later makes My Cycle data unreadable and
    signs everyone out of My Cycle. (c) The cron job already in place (`/api/cron/reminders`) sends its bells. (d) Counsel: the Privacy
    Policy "My Cycle" section and the consent line (NDPA, sensitive data), and a My Cycle line for the coming "How we treat young
    members" page. Not built: the installed app's secure-window flag. Tests: `test:cycle` (new), rules 97/97.

133. **The Hotel kit (v0.164.0, branch `push/hotel-kit`; owner, 12 Nov 2026, plan and mockups `docs/HOTEL_KIT.md`):** a hotel's own
    site and its running, on Pro (Hotel Starter), Business (Standard) and Enterprise (Grand). Code: `lib/hotel.ts` (pure rules: tiers,
    roles, holds and availability, prices from the menu, the order lifecycle, cash-up, reports, Nana's price guard), `lib/hotel-server.ts`
    (every write but money: set-up, rooms, menus, bookings with holds, orders, check-in and out, tills and PINs, Housekeeping, branches,
    reports, Conversations, Set it up for me, `sweepHolds` in the reminders cron), `lib/hotel-pay-server.ts` (the only place anything turns
    paid: Paystack and Paylony through `lib/payments.ts` kind `hotel`, counter cash and card, late money, Business books entries
    `bookEntries/hotel_<id>`, Inventory stock, the ledger kind `hotel`), `lib/hotel-pos-server.ts` (Moniepoint card machines and WhatsApp,
    signed webhooks), `lib/hotel-nana-server.ts` (tool-using Nana; replies with a figure no tool returned are replaced). Routes: `/api/hotel`
    (staff), `/api/hotel/till` (PIN), `/api/public/hotel` (+ `/nana`), `/api/hotel/moniepoint`, `/api/hotel/whatsapp`; the Paylony webhook
    also settles hotel references. Pages: `/profile/hotel` (+ `/board`, `/kitchen`), `/till`, `/hotel/<code>` (guest link), the site's
    `/hotel` (`app/(site)/s/[username]/hotel`, own domain via middleware), `/hotels` (public). The `hotel` site kit and the Book a room /
    Order food buttons are in `lib/site-kits.ts`. Admin → Pricing → Hotel kit holds the add-on prices, the department and branch limits, the
    hold and late times (`lib/pricing.ts` hotel). Collections (server-only; `hotelPulse/{id}` is a counter staff screens may read):
    `hotels`, `hotelRooms`, `hotelBookings`, `hotelMenu`, `hotelOrders`, `hotelStays`, `hotelTills`, `hotelTillSessions`, `hotelCashups`,
    `hotelIssues`, `hotelChats`, `hotelPayments`, `hotelPosEvents`, `hotelWaMessages`. **Owner steps:** `firebase deploy --only
    firestore` (rules) and `firebase deploy --only firestore:indexes` (twelve new hotel indexes); set the Hotel kit figures in Admin →
    Pricing; for the WhatsApp add-on `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN` and the Meta webhook
    `https://<site>/api/hotel/whatsapp`; for the card-machine link `MONIEPOINT_WEBHOOK_SECRET`, `MONIEPOINT_CLIENT_ID`,
    `MONIEPOINT_CLIENT_SECRET`, `MONIEPOINT_API_URL` (and check `MONIEPOINT_AMOUNT_UNIT` against the first real receipt), webhook
    `https://<site>/api/hotel/moniepoint`. Until set, those two add-ons show "Not set up yet" and can't be bought. The account number per
    order needs Paylony live keys (item 5). Tests: `test:hotel`, `test:hotel-server` (new), rules. Not built: room extras (the mockup's
    airport pick-up line), and Nana chat from the hotel's own site on Standard (Grand only, as planned).

134. **My Calendar (v0.166.0, branch `push/my-calendar`; owner, 14 Nov 2026, "calendar approved build"; plan and mockups
    `docs/MY_CALENDAR.md`):** "📅 My Calendar" in both menus with today's count; `/calendar`, `/calendar/sync`, `/calendar/settings`,
    explainer `/my-calendar`, help "my-calendar". Code: `lib/my-calendar.ts` (pure: entries, agenda, dots, choices, bells, the `.ics`
    writer), `lib/my-calendar-server.ts` (every source read live, the private link, `calendarBells` and `weekAheadEmails` in the reminders
    cron), `app/api/calendar` (+ `[token]` for the feed), `components/calendar/*`, `lib/native-calendar.ts` (the app's calendar plugin,
    when present). Collections (server-only): `myCalendar`, `calendarFeeds`, `calendarBells`. **Owner steps:** `firebase deploy --only
    firestore:rules` (the three new collections; no new indexes); `ACCOUNT_DATA_KEY` (already set for My Cycle) lets members see their
    link again, otherwise it's shown once; for the apps, the calendar plugin and permission texts in `docs/MY_CALENDAR.md` "Not built",
    then an app release. Check after deploy: subscribe to a link from a real iPhone and from Google Calendar on a computer. Not built: My
    Cycle in the calendar (its dates are only kept encrypted), the app writing straight into the phone's calendar and keeping it in step,
    a time-zone setting, `.ics` in emails. Tests: `test:my-calendar`, `test:my-calendar-server` (new), rules.
135. **AI content checks (v0.174.0, branch `push/content-checks`; owner, 15 Nov 2026, plan and mockups `docs/CONTENT_CHECKS.md`):** every
    photo, video frame and text others can see is checked before it is published; private messages never. **Owner steps:** (a) `firebase
    deploy --only firestore:rules,firestore:indexes` (eight new server-only collections; check passes for journals, shop items and profiles;
    two TTL policies, no composite index). (b) `ANTHROPIC_API_KEY` is already set for Nana and is used here too (optional
    `CONTENT_CHECK_MODEL`); without a key nothing is blocked: posts are published and queued for the re-check. (c) Check the figures in
    Admin → Reports → Content checks (defaults: 3 strikes in 90 days, 14 days' pause). (d) Switch on Cloudflare's **CSAM Scanning Tool**
    for the zone serving the R2 bucket and the site. (e) Register with NCMEC's CyberTipline and agree the Nigerian reporting route
    (NPF-NCCC, NAPTIP) with counsel; give the Legal lead the Legal department in Admin → Access. (f) Counsel: Terms section 2e. Video:
    Media and Moments by poster and frames; journal videos by their poster only. Tests: `test:content-checks`, `test:content-checks-server`
    (new), rules (two new tests).
136. **Onboarding drafts for contract roles (v0.174.2, branch `push/admin-menus-drafts`; owner, 15 Nov 2026):** Nana-HR & hiring's
    terms form opens under the applicant, scrolled into view and focused; contract roles now get the Campus Ambassador Agreement or the
    Contractor (Consulting) Agreement (`lib/hr-drafts.ts`, kind `agreement`) plus the option grant and announcement; both are templates
    in the staff library (seeded on the next library load). **Owner steps:** nothing to deploy. Have Legal review the two agreements
    (each [Counsel: …] point: withholding tax, consideration for options-only work, the data clause, disputes). Test: `test:hr` (now in CI).
137. **Growth measurement, step 1 of the growth plan (v0.175.0, branch `push/growth-measure`; owner approved the mockups 15 Nov 2026,
    `docs/GROWTH.md`):** where members come from (first touch in the `na_src` cookie, set in `middleware.ts`), first value per kind of
    member, returns in weeks 1 to 4 with what brought them (`?r=` on bells, push, the digest, reminders, Nana Jobs), installs, and
    Admin → Growth (`/admin/growth`, Marketing, Sales & partnerships and Finance). Members get "Your invite link" on My account → Growth → Referrals.
    **Deploy:** `firebase deploy --only firestore:rules` (server-only `growthMembers`, `growthFirst`, `growthDaily`, `growthCreators`).
    No new indexes, settings or keys. Tests: `test:growth`, `test:growth-server` (new), rules. Not built: offline Exam Prep mocks
    don't count as first value (only ones submitted online); an iPhone install opened before signing in counts as Direct (its home-screen
    app has its own cookies).
138. **Nana Lite, a small exam tutor (v0.176.0; owner, 14 and 15 Nov 2026; `docs/NANA_LITE.md`):** "Still unsure? Ask Nana Lite"
    under a marked Exam Prep practice question explains it another way (English or Pidgin) and answers follow-ups. **Cloudflare only:**
    `workers/nana-lite` is a Worker in front of three Cloudflare Containers (llama.cpp, one model baked into each image): Phi-3.5-mini
    (default, MIT), Qwen2.5-1.5B and SmolLM2-1.7B (Apache-2.0); no Llama. On its workers.dev address (naapp.tech stays on Vercel nameservers for the wildcard);
    deployed by `.github/workflows/deploy-nana-lite.yml` (needs Workers Paid; token with Containers: Edit). App settings:
    `NANA_LITE_URL`, `NANA_LITE_MODEL`, `NANA_LITE_KEY` (the worker's secret). Grounded in the question's reviewed explanation; only
    published questions the student can see; 40 a day (`prepLiteDaily`, TTL two days); nothing typed is stored (`prepStats.liteAsks`
    counts). `scripts/nana-lite-eval.ts` compares the three models (accuracy without the answer). OpenRouter and AWS perks are reserved
    for other work. Deploy `firebase deploy --only firestore`. Tests: `test:nana-lite`. Phase 3 (on the phone, offline) is planned.
    **Also a cheaper fallback elsewhere (owner, 15 Nov):** Nana Jobs (top 10 read when the member has no AI), Business books Tell Nana
    (Lite first, Pearl when its JSON can't be used) and main Nana chat (choose "Nana Lite" in the picker, free; and it answers when the
    allowance is used up). Daily counts via `liteCount` (`books_<uid>`, `nana_<uid>`). Tests: `test:nana-jobs-server`,
    `test:books-server`, `test:nana-server`.
139. **🎬 Notes Live Studio (v0.177.0, branch `claude/festive-lovelace-r64np9`; owner, 15 Nov 2026; `docs/NOTES_LIVE_STUDIO.md`):** broadcast
    graphics over a live room: logo and LIVE badge, lower third, ticker, subtitle line, layouts and themes, viewers' comments on air
    (with a queue), clips (intro, outro, video, sound, picture), a sponsor spot, screen share. No server-side video mixing: the room
    document holds one `studio` object (`lib/studio.ts`) and every screen draws the programme from it
    (`components/studio/ProgramFrame.tsx`); changes go through `studioStep` (`lib/rooms-server.ts`, `{ action: "studio" }` on
    `/api/community/rooms`). Two new room permissions, `studio` and `onair`, and an **Editor** preset (`lib/rooms.ts`). Clips upload
    through `/api/studio/upload` to the member's `studio/` folder. **Gate:** only in a live on the staff test pass
    (`STUDIO_FOR_EVERYONE` in `lib/studio.ts` opens it). `/studio` is a public try-out page. **Owner steps:** none to deploy. **Not
    built:** LinkedIn Live at the same time (shown as coming soon; needs LinkedIn Live approval for the stream key), graphics in the
    recording, automatic subtitles, background blur, network ads. Home, About, the footer and Status were left as they are until the
    studio opens to everyone. Tests: `test:studio`, `test:rooms-server` (`studio.emulator.ts`).
140. **Notes Planner (v0.178.0, branch `claude/vigilant-franklin-xgf9ee`; owner, 15 Nov 2026, "planner approved build"; plan and
    mockups in `docs/NOTES_PLANNER.md`):** a Planner tab in My Calendar. Nana interviews the member one question at a time, sums up in
    five lines, then writes 12 months: one goal, three numbers, a project a month, daily moves, a Sunday review. Or the member writes it
    by hand. **Deploy:** `firebase deploy --only firestore` (three new server-only collections: `plannerPlans`, `plannerDays`,
    `plannerReviews`; no new indexes). **Needs `ACCOUNT_DATA_KEY`** (already set for My Cycle and payouts); without it the Planner says
    it isn't switched on. No new settings. The bells run in the existing 15-minute reminders job (`plannerBells`).
    **To check after deploy:** the cost of one interview on the real model. It is metered through the member's Nana allowance
    (`lib/nana-meter.ts`, Pearl, Quick) with a cap of 90 Planner calls a day per member, but the Naira cost of about 30 questions plus
    the plan hasn't been measured, so no price or separate limit is set. A Free Standard member's allowance may not cover a whole
    interview: their answers are kept and they can carry on after the reset or write the plan by hand.
    **Not built:** sharing a plan, team plans, templates, Nana changing a plan by herself, a public explainer page of its own (it
    is described on `/my-calendar`, About, the roadmap and in the help article `notes-planner`).
141. **Moments: tidy up and captions (v0.179.0, branch `claude/vigilant-franklin-xgf9ee`; owner, 16 Nov 2026, "moments approved
    build"; `docs/MOMENTS_TIDY.md`):** Trim the pauses and word-by-word captions for video moments and voice-overs. **Off by default:**
    nothing changes for members until `NEXT_PUBLIC_MOMENT_TIDY_LIVE=true` is set and the site redeployed. Captions also need
    `CLOUDFLARE_AI_TOKEN` (a Cloudflare API token with Workers AI: Read; the account is `CLOUDFLARE_ACCOUNT_ID` or `R2_ACCOUNT_ID`);
    without it only the trim is offered. `MOMENT_CAPTIONS_MODEL` changes the speech model. **Deploy:** `firebase deploy --only
    firestore` (one new server-only collection, `momentCaptionUse`; add a TTL policy on its `expireAt`).
    **Test on staging before switching on, because three things could not be tested in the build environment:**
    (1) **A trimmed video on Cloudflare Stream.** Moment videos play in Stream's iframe player. Skipping pauses there uses Stream's
    player SDK (`https://embed.cloudflarestream.com/embed/sdk.latest.js`, loaded only for a trimmed moment) to move the player. It was
    written from the SDK's documented `currentTime` setter but never run against Stream. If it doesn't skip, the video plays its
    pauses and still ends correctly. Skipping was verified only on a plain `<video>` and on voice-overs.
    (2) **The speech model's answer.** `lib/moments-captions-server.ts` calls Workers AI (`@cf/openai/whisper-large-v3-turbo`) from a
    web search's description of its input and output; the docs site was blocked. It accepts word times at the top level or inside
    segments, and falls back to segment times. Check one real recording, and Pidgin.
    (3) **Cost.** About $0.0005 a minute by Cloudflare's price list as reported by search; not measured.
    **Not built:** removing false starts and repeated lines, editing captions after sharing (they can be removed), captions on Media
    posts and lives, translation. The owner's choices (trim on, look, CC) are remembered on the device, not on the account.

142. **Admin settings everywhere (v0.181.1; owner, 16 Nov 2026: "everything should reflect whatever is set at admin/limits"):** an
    audit of every route for code that reads a value from Admin → Pricing or Admin → Limits without loading it first. A server that has
    just started holds the built-in values until `ensurePricing()` (or `getFanSettings()`) runs, so a route that skips it can use them.
    Pages are safe (the root layout applies the saved prices). Fixed: `lib/global-pay-server.ts` (a subscription paid in another
    currency recorded `commissionRate` from the built-in plan rate and the built-in VIP/VVIP share; it now loads both, as
    `lib/payments.ts` does), `/api/coupons/best` and `/api/discounts/check` (the plan price behind a preview),
    `lib/hotel-pos-server.ts` (the Moniepoint callback settles with the saved hold days and Inventory trial), `/api/replays?all=1`
    (admins' recordings list now gets the live keep days), the Teach dashboard's footnote (the plan's course limit, not 30) and the
    roadmap's gold badge prices (from `GOLD_PRICING`). Not changed: the built-in values themselves; they still differ from what is
    saved (commission 35/25/15% built in, 20/15/8% saved, for one) and show only if the settings can't be read. Nothing to deploy.
    Tests: `test:global` (new `tests/global/admin-rates.emulator.ts`).
143. **Nana Jobs: three more feeds (v0.182.0; owner, 17 Nov 2026, a list of 12 remote job sites):** `lib/nana-jobs-sources.ts` `FEEDS`
    gains We Work Remotely (RSS), Working Nomads (JSON) and Remote Woman (RSS, its job feed), read once a day with the others; a feed
    marked `rss` is read as text by `rssItems` (a small reader for flat job items, no new dependency). RemoteOK was already there. Not
    added: FlexJobs, Wellfound, Toptal, Hubstaff Talent, JustRemote, SkipTheDrive and JS Remotely publish no feed (or forbid automated
    reading), and workwave.com is a software company, not a job board. Members with Open job feeds on get the new ones at the next
    daily run. Nothing to deploy. Tests: `test:nana-jobs` (fixtures `weworkremotely.xml`, `workingnomads.json`, `remotewoman.xml`).
144. **Nana's avatar maker and the Nana on Claude copy (v0.183.0, branch `claude/beautiful-albattani-crgkzb-avatar`; owner, 17 Nov
    2026; `docs/AVATAR_MAKER.md`, `docs/NANA_ON_CLAUDE.md`):** (a) **Avatar maker:** Edit profile → ✨ Make an avatar with Nana: a
    photo in, an illustrated portrait out, marked "Made with Nana AI" by our server, kept under `avatars/{uid}/` and used like any
    uploaded picture. An image model draws it (Claude can't): OpenAI or Google, chosen by `AVATAR_IMAGE_PROVIDER` with
    `AVATAR_IMAGE_KEY` (`lib/avatar-providers.ts`). **Never run against a real key:** the owner asked for a provider-neutral build.
    **Gate:** the team on the staff test pass (`AVATAR_MAKER_FOR_EVERYONE` in `lib/avatar-maker.ts`), 10 a day each. **Owner steps:**
    `firebase deploy --only firestore:rules` (`avatarCounts`, server-only); to try it, set the two settings in Vercel and switch the
    staff pass on. Before opening it: a price or plan limit, safeguards for young members and other people's photos, screenshots
    (the doc's "Before it opens"). (b) **Nana on Claude:** the owner's page on claude.ai where Nana answers from a copy of the help
    centre on each visitor's own Claude plan. Admin → Help & Nana → **Nana on Claude** runs a dry run (what changed since the last
    copy) and downloads a fresh copy (`lib/nana-claude.ts`, `lib/nana-claude-server.ts`, `serverConfig/nanaClaudeCopy`); on the
    page the owner picks that file under **Update help articles** and the page republishes itself. The page's source and build
    script are in `scripts/nana-on-claude/`. Tests: `test:avatar`, `test:avatar-server`, `test:nana-claude`, `test:nana-claude-server`.
145. **Nana AI, the portrait studio, moved into the main app (v0.184.0; owner, 17 Nov 2026: "Option B"; `docs/NANA_PORTRAIT_STUDIO.md`):**
    `nana.<domain>` is a host role like `prep.` (`lib/host.ts`, `middleware.ts`): the studio at `/` (`app/nana-studio`,
    `components/nana/PortraitStudio.tsx`, the owner's v0 design ported and scoped under `.nana-app`), its own sign-in at `/signin`.
    `/api/portrait/access` and `/api/portrait/generate` run on the avatar maker's engine, gate and daily number (`makePortrait` in
    `lib/avatar-maker-server.ts`; looks and prompt in `lib/nana-portrait.ts`); free plans' portraits are marked by our server, paid plans'
    aren't; nothing is kept. **Owner steps:** move `nana.notesapp.name.ng` and `nana.naapp.tech` from the v0 Vercel project to this one;
    add both to Firebase Authorized domains. Same gate as the avatar maker (staff pass). Not ported: the v0 sample photo (on v0's
    storage). **Free image model:** `AVATAR_IMAGE_PROVIDER=cloudflare` + a Cloudflare API token (Workers AI permission) in
    `AVATAR_IMAGE_KEY`: FLUX.2 [klein] 4B on Workers AI within the free daily allowance; the photo is made 512 px first (`fitPhoto`);
    "used up for today" is a 429 with a plain message (`docs/AVATAR_MAKER.md` "The free option"). Not yet tried against Cloudflare.
    Tests: `test:nana-portrait`, `test:nana-portrait-server`, `test:avatar`.
146. **Notes Smart Devices at devices.<domain> (v0.187.0, branch `claude/beautiful-albattani-crgkzb-devices`; owner, 19 Nov 2026;
    `docs/DEVICES.md`):** the permanent home of #NotesApp's own devices, with one free reservation list: **NotesPhone** (a white-label
    phone partnership: E Pro first; E Ultra, E Ultra+ and E Prestige in 2027 after research and development) and **Anya** (its page moved
    to devices.<domain>/anya; its buttons now reserve instead of opening the contact form). `lib/devices.ts`, `/api/devices/reserve`, leads
    of category `device-reservation`, one per device per email. The factory's minimum order is 500 a phone: Admin → Leads → Smart devices
    shows each device's count and the phones against it. No price, date or payment until the partner confirms
    them; the partner isn't named until the agreement is signed (`PARTNER_NAMED`). **Owner steps:** Vercel → Domains `devices.naapp.tech`;
    `firebase deploy --only firestore:rules`. Tests: `test:devices`, `test:devices-server`, `test:host`, `test:rules`.
147. **Notes Arcade: a home and eight new games; more products in the footer (v0.188.0, branch `claude/beautiful-albattani-crgkzb-footer2`;
    owner, 20 Nov 2026: "add every feature or product we built, nana ai should be under for you… notes arcade should replace notesapp on
    arcade… I need to build more games even Ludo, what, ace of spades, monopoly, ncho, chess, draft, each game will have its description
    and screenshots"):** `lib/arcade/catalogue.ts` lists every game (name, description, how to play, players); `/arcade` is the home
    (`components/games/ArcadeHome.tsx`) and each game is at `/arcade/<slug>` in the shared frame `components/games/ArcadeShell.tsx`.
    Each game's rules and computer player are pure code in `lib/arcade/<slug>.ts` with a test in `tests/arcade/` (`test:arcade`); the board
    is `components/games/<Name>Game.tsx`. All play against the computer in the browser, nothing saved but a best score in the browser.
    **Monopoly is not copied:** its name, board and look are another company's, so the property game is our own, **Naija Landlord**
    (Nigerian cities, our own squares and cards). Whot and Ace of Spades use the folk rules; Ncho is the Igbo seed game (our version is
    written in the catalogue). arcade.<domain> now opens the Arcade home, with short paths (`arcade.naapp.tech/ludo`; `middleware.ts`,
    `ARCADE_SLUGS`). Screenshots: `node scripts/arcade-shots.mjs` against a running app writes `public/images/arcade/<slug>.png`.
    The footer gained Naija Exam Prep, Nana Tutor (Ask Nana Lite inside Exam Prep), NotesApp Sounds, Write a journal, Business books,
    the Nana AI portrait studio, Saved, Choose your interests, Kids corner and Install the app; Nana AI and Nana Jobs moved to For you.
    Later the same day (owner): every game page shows a screenshot gallery (`shots` in the catalogue: Easy/Medium/Hard, or the start,
    middle and later on of a game; `ArcadeGallery`), taken by tapping the game's own buttons (`node scripts/arcade-shots.mjs`, `--cards`
    for the home cards only). **Ncho Aka-Hausa** (`/arcade/akahausa`) is the second Ncho: clockwise sowing and a computer one level
    deeper (`NchoVariant`); add any further traditional Aka-Hausa rules when the owner gives them. **Naija Landlord** grew to 32 squares
    (9×9 ring) with Eastern markets (Ariaria Aba, Nkwo Nnewi, Eke Osumenyi), Lagos markets (Trade Fair, Alaba Int'l) and Upper Iweka
    Park; park rent is ₦30k per park owned. The Arcade home shows **Notes Life Abuja** (the city picker's "You are welcome" card with a
    real in-game shot inset) and Notes Life Lagos and Port Harcourt as coming soon, using `CITY_CARDS` pictures from `lib/life/catalog.ts`.
    **Arcade money and sign-in (owner, 20 Nov 2026, corrected the same day):** every game is free with no sign-in; a guest's progress is
    not saved and each fresh page load starts afresh (`lib/arcade/store.ts`, in memory). Signing in with #NotesApp is for saving
    progress, N$ sync, scores and referral bonus credit through the Notes Life wallet, "just to mention a few" (owner): also a referral
    leaderboard, friends (conversations, calls, playing groups), a leaderboard per game made of the top computer players and the top
    people, and the same Notesville rich list as Notes Life. One profile with Notes Life. **No game pays real
    naira.** Shown now: Naija Landlord counts in N$, and `ArcadeWalletNote` (Arcade home and every game page) says all this.
    **Next, not built yet:** the signed-in store (swap `arcadeStore` for one that saves to the account and syncs N$ through
    `lib/life/server.ts`), referral bonus credit and leaderboard, per-game leaderboards (top computer players + top people), the shared rich list, and player
    vs player: invite from a conversation or call in Messages and form playing groups.
148. **Advert spots in Notes Arcade and the partnership page (v0.189.0, branch `claude/beautiful-albattani-crgkzb-arcade-ads`; owner, 20 Nov
    2026: "we need to create advert spots in every game, for example the center of the ludo is a great advert spot... there should be
    partnership page too on arcade home"):** a new placement `arcade` in `lib/ads.ts` (so it shows in Admin → Ads, the campaign form
    and /advertise/specifications by itself). `components/games/ArcadeAdSpot.tsx` draws it as `board` (Ludo's centre), `tile` (Naija
    Landlord's middle, beside the dice) or `banner` (under every game, in `ArcadeShell` and Snake), with AdSlot's adverts, rotation and
    impression/click tracking; with nothing booked it shows "Your brand here" → `/arcade/partners` (`components/games/ArcadePartners.tsx`,
    arcade.<domain>/partners). The bigger partnerships on that page (a Landlord square, sponsored tournaments with the sponsor's own
    prizes, branded cards and boards, a made-for-you game) start with a conversation; none is built. No audience numbers are claimed.
    **Since v0.197.0 shapes never cross** (owner, 21 Nov 2026: "square can't fit in rectangle and vice versa"): the square spots
    (`board`, `tile`, `yard`) are their own placement `arcadesq` and show only adverts with a `square` picture (1080 × 1080,
    `SQUARE_IMAGE` in `lib/ad-config.ts`; the form, Admin → Ads and checkout require it when `arcadesq` is ticked); `banner` stays on
    `arcade` with the wide `image`; Naija Run's 16:9 boards use only `arcade` adverts with a `billboard` picture. The rule is
    `fitsSpot` / `spotPicture` in `lib/ads.ts` (tested in `test:ads`). Square spots also take a `pin` (`forSpot` in `lib/ads.ts`:
    an advert pinned to a spot shows only there; a spot with none rotates the unpinned): `ludo-yard-0`…`3` (green, red, yellow,
    blue), `ludo-centre`, `landlord-tile` (both tiles). A house campaign lives in code, `lib/house-ads.ts` (`HOUSE_ADS`, ids
    `house-davido34-*`, pictures in `public/ads/davido34/`), added by `loadActiveAds` while its window is open and gone after
    21 Dec 2026 (Lagos); it is shown read-only on Admin → Ads. It is never in the digest (`/api/digest/go` reads `adCreatives/{id}`).
149. **Plan: sponsored tournaments in Notes Arcade (docs only; owner, 20 Nov 2026: "plan tournaments on games that can be powered with
    sponsor[s] backed tournament and get tournament sponsors plus only logged in players can participate"):** `docs/ARCADE_TOURNAMENTS.md`.
    Signed-in members only, free entry always, sponsor prizes or N$ (never real naira from a game), "same deal" tournaments first: every
    entrant gets the same seed and the server replays their moves with `lib/arcade/<game>.ts` to work out the result. Needs the signed-in
    Arcade (Phase 0) first. Waiting on the owner's five decisions at the end of the doc.
150. **Ncho played the school way (v0.189.1; owner, 20 Nov 2026, the rules "the school rule igbos practice and play"; "the reverse is the
    aka hausa"):** capture only when the last seed makes exactly 4 in the opponent's hole, into your house (ulo); most seeds in the house
    wins; the loser starts the next game; no feeding or grand-slam rules (they were our guesses). Options: the 12-hole Nchokoroto board
    and chain capture (off by default: "ask your elders"). Aka-Hausa is the same rules sown clockwise. Not built, possible later: "take
    the house" (a captured hole becomes yours), the 3-seeds school stage rule, the 30-seconds formal timer (for tournaments).
151. **Signed-in Arcade saves progress (owner, 21 Nov 2026: "we need to fix the login saving progress"):** `lib/arcade/store.ts` follows
    Firebase sign-in: a guest's progress stays in the page (afresh on reload); a member's is loaded from `arcadeProgress/{uid}.kv`
    before the game shows (`arcadeReady()` in `ArcadeShell`) and saved 0.8 s after each change through `/api/arcade/progress`
    (server-only collection; keys and values cleaned by `lib/arcade/progress.ts`, max 120 keys of 2,000 characters). Guest play from
    the same page is kept when they sign in. The tournament decisions are in `docs/ARCADE_TOURNAMENTS.md` §8. **Owner step:**
    `firebase deploy --only firestore:rules`. Not yet: N$ sync, per-game leaderboards, referral credit (they come with tournaments).
152. **Three more Arcade games (v0.191.0; owner, 21 Nov 2026: the drawn board "players try to fix 3 straight paths", and "2 more popular
    engaging games like something run or something like Mario packman with a matching sound effect"):** `achi` (only the drawn lines:
    four edges and two diagonals, no centre cross; 3 pieces each; perfect play on hard by solving the game), `run` (Naija Run, canvas,
    three lanes, seeded spawner that always leaves a lane clear), `puffpuff` (Puff-Puff Rush, canvas maze chase, three original mazes,
    four goats with their own behaviour). Original characters, art and synthesised sounds; nothing copied from any named game. Their
    entries live in `lib/arcade/<slug>.entry.ts`, listed by `lib/arcade/catalogue.ts`; `scripts/arcade-shots.mjs` reads both.
153. **Ncho rounds and relay sowing (v0.191.1; owner, 21 Nov 2026, the full rules after #378):** sow from a hole you own; last seed in an
    empty hole ends the turn, making exactly 4 lets the mover take it, otherwise lift and keep sowing (either side; 300-lap cap). A 4 made
    mid-sowing goes at once to that hole's owner. A round ends when the mover owns no seeds: each takes the seeds in their holes, refills
    their holes with 4s from first hole of their row onwards; holes they can't fill are conquered; the one leftover hole goes to the bigger
    remainder (tie: the player who didn't start). Rounds 3/5/7/"all" (all capped at 50); more houses wins. 6 holes a side only. `endRound` in `lib/arcade/ncho.ts`.
    The chain option is gone, and so is the 12-hole board (owner: "there's no 12 hole ncho"; `HolesPerSide = 6`). Portrait phones get a
    "turn sideways" prompt. Aka-Hausa: the same, clockwise.
154. **Notes Arcade installs as its own app (v0.192.0; owner, 21 Nov 2026: "arcade… have /install so the app logo is the green [na]…
    Notes Arcade as app name", then "turn this exactly to green", "make it darker"):** `app/(arcade)/arcade/manifest.webmanifest`
    (scope and start "/" on arcade.<domain>, "/arcade" on the main site) linked from `app/(arcade)/layout.tsx`; the site's own manifest
    moved from `app/manifest.ts` to `app/manifest.webmanifest/route.ts` (same content, linked from the root layout) so a section can
    override it. Icons `public/images/brand/arcade-*.png` and `notesapp-icon-green.png` are the red [na] icon recoloured pixel by pixel
    (hue 96°, value ×0.62); re-make them from the red originals if the brand icon changes. `/arcade/install` (arcade.<domain>/install)
    reuses `InstallGuide` with an `app` prop and green accents; "Install app" sits in the Arcade top bar on every screen size.
155. **Ludo dice options and more Arcade advert spots (v0.194.0; owner, 21 Nov 2026):** Ludo `newGame({ dice: 1 | 2, sixFiveHome })`, 2 dice by
    default: each die used separately (`legalActions`/`applyAction`/`chooseAction`), a 6 on either die releases, a double 6 rolls again,
    three double 6s lose the turn; "6+5 home" (off by default) spends a 6 and a 5 (1 die: a 6 then a 5 on the bonus roll, with the seed
    the 6 brought out) to send a yard seed straight home. Adverts: `ArcadeAdSpot` variant `yard` fills each Ludo yard inside a band of
    the yard colour, see-through under a see-through seed holder, each yard starting on a different advert (`offset`); Landlord has a
    second `tile` on the left (offset 1). Impressions count per spot and offset. Still to come with player vs player: conversations and
    calls between players in the Arcade, and duel rules (Nana on/off, 6+5 home).
156. **Ludo banked rolls and unsafe start squares; African draughts (v0.194.0; owner, 21 Nov 2026):** a six roll (1 die: a 6; 2 dice: a
    double 6) is banked in `state.dice` and the player rolls again (phase stays "roll" with unspent dice, see `banked()`); a non-six roll
    ends the rolling and the whole bank is spent in any order (`legalActions` over every unspent die). A capture goes straight back to
    "roll" with the unspent dice still banked. Three six rolls in a row lose the turn and the bank. 6+5 home works off any banked 6 and 5
    (the old 1-die `released` seed tracking is gone). `SAFE` is the four stars only; a yard counts as threatening its colour's start
    square in `threatAt`. Option `hitHome` (on by default; "HIT → HOME"): a capturing seed is moved to HOME, the move event carries
    `hitHome: true` and `to` keeps the square it landed on. Draughts (`lib/arcade/draughts.ts`): `rules: "african" | "english"`, African the default on 10×10 (20 each;
    `size: 8` also offered), English always 8×8. African = men capture backwards, flying kings, compulsory most-pieces capture, a man
    crowns only if the move ends on the far row. The search deepens one ply at a time inside `NODE_BUDGET` positions so 10×10 stays
    quick on phones and plays the same on every device.
157. **Ludo modes, Ncho for 4, the last-8 rule, Achi on eight lines, Run billboards, canvas sizing (v0.195.0; owner, 21 Nov 2026):**
    Ludo `newGame(options, first, table)`: `table = { owner, active, playToLast }` (colour → controller, yards in play, play until one
    is left); same-owner colours never capture each other and don't count as threats; inactive yards are skipped and never captured;
    `state.order` is the finishing order, `loser` the last. Helpers `twoYardsTable`, `pairOwners`, `newKnockout`, `knockoutGame`,
    `advanceKnockout`, `finalYards`, `playOut`, `playOutKnockout`. UI MODE: 4 PLAYERS / 2 V 2 YARDS / KNOCKOUT; a colour with all four
    home leaves the turn order (its unspent dice are lost); green always moves first. Ncho (`lib/arcade/ncho.ts`): with 8 seeds left on
    the board (seeds in hand count) the next 4 taken takes all 8 and ends the round ("sweep"); `autoStartsNextRound` +
    `AUTO_NEXT_ROUND_MS` (2.5 s) start a computer-started round by itself. 4 players: 3 holes each, split end stores, turns in sowing
    order skipping players who are out; unfillable holes go to the player with the most spare seeds who can fill them; the player
    with the fewest houses starts the next round; 4-player wins kept apart (`arcade-*-wins-4p`). Achi `LINES` has 8 lines (middle row
    and column added); the first player now wins with perfect play. Naija Run draws roadside billboards every 4th block
    (`drawBillboard`, `BOARD_EVERY`) from the "arcade" adverts (`billboard` picture, else `image`), impressions once per advert per tab
    when a board is readable, clicks through the line under the game. `components/games/useCanvasFit.ts`: canvases are sized by a
    callback ref and re-fitted on resize and DPR change, because `ArcadeShell` mounts a game's board only after progress loads (a
    mount-only effect found no canvas and left it at 300×150).

158. **Promo campaigns: DAVIDO-at-34 (v0.196.0; owner, 21 Nov 2026, the journal post "Happy 34th birthday, Davido"):** `lib/promos.ts`
    (pure; the campaign config `DAVIDO_AT_34`, code matching ignores case/spaces/dashes, `claimCheck`) and `lib/promos-server.ts`. The owner's
    answers: anyone picks a plan while that pool lasts (34 Enterprise × 30 days, 34 Business × 30 days, 1,000 Pro × 365 days), one claim per
    account and per organisation RC number, live from launch until the slots run out; 4 venture slots open until all are picked; tournament
    sign-ups on 21 Nov (Lagos) only. A claim is one transaction on `promos/{id}` (counters), `promoClaims/{id}_{uid}`, `promoOrgClaims/{id}_{rc}`
    and the user's trial fields: `accountTier`, `trialTier`, `trialUntil` plus `trialSource: "promo:<id>"`, not added to `trials`, so it ends
    through the daily trial job (lib/tier-billing.ts, promo wording) and doesn't use up a free trial; paying for a plan or starting a trial
    clears `trialSource`. Ventures: a pitch with `promoCode` gets `campaign`, is accepted even while the call is paused, and picking it uses the
    campaign's slots in a transaction (`pickVentureSlot`), not the quarter's. Pages: /offers/[code], Admin → Promos; API /api/promos,
    /api/admin/promos. Tests: `test:promos`, `test:promos-server` (35 members racing for 34 Enterprise slots get exactly 34).
    The tournament (owner: "must run today, maybe 10pm; we will announce as people play"): `lib/tournament-server.ts`, "Same deal" from
    docs/ARCADE_TOURNAMENTS.md on Naija Run: 21 Nov 22:00–24:00 Lagos (`playFrom`/`playUntil`), one seed and speed for everyone, 3 tries
    (counted when a try starts, so an abandoned try is used), best score counts. `components/games/RunGame.tsx` takes a `tournament` prop:
    whole-millisecond steps, each recorded as dt×5+input (`lib/arcade/run-replay.ts`); the server replays the recording with the game's
    own `step` and keeps its own score, refuses a run that claims more time than passed since the try began, and takes runs up to 15 min after
    the close. `promoRuns/{runId}`; best on the entry. Page /arcade/tournament (arcade.<domain>/tournament), live leaderboard via
    `/api/promos?board=1` every 15 s. Prizes/payouts are not in code: winners are announced by the team.
    Where people arrive: the poster gives arcade.notesapp.name.ng and the code. The Arcade home had a banner with a code box until
    v0.379.1 (taken down on 2 Jan 2027: it still said the tournament was "tonight"); /DAVIDO-at-34, /davido-at-34 and /davido on any host redirect to /offers/DAVIDO-at-34
    (next.config.js `redirects`); the journal post (the campaign's `postPath`) gets `PromoPostBox` under it on #NotesApp (not members' own
    sites). Every campaign surface shows `DAVIDO_DISCLAIMER` (not affiliated with or endorsed by Davido or his team; collaboration welcome).
159. **Ludo: no bonus roll for a capture; Home, About and Roadmap brought up to date (v0.198.0; owner, 21 Nov 2026):** the owner: "hitting
    opponent seed doesn't grant a bonus roll, only a six for single dice or double six for 2 dice". `applyAction` in `lib/arcade/ludo.ts`
    no longer returns to the roll phase after a capture: the turn goes on with the dice still banked and passes as usual; the `bonus` field
    is gone from Ludo events. The owner also asked to "update about and home with new additions including ventures and arcade":
    `components/ArcadeVenturesCards.tsx` (Notes Arcade and Ventures cards, kept free of time-limited campaigns) sits under the Notes Life
    card on both pages; Home's features and About's "What you can do today" add lives, pay-per-minute, Naija Exam Prep, Notes Life, Notes
    Arcade, Ventures, Sounds, Hotel kit and Business books; `WHAT_YOU_CAN_DO` in lib/site.ts adds lives, Ventures and the Arcade; About no
    longer calls live streaming "to come"; the roadmap has Notes Arcade and Ventures entries. Exam Prep copy doesn't promise Nana there yet
    (the roadmap lists it as next).

160. **The account menu, Facebook-style (v0.199.0; owner, 21 Nov 2026: "see how clean and easily accessible Facebook is… borrow ideas"):**
    `lib/account-menu.ts` is the ONE list (pure) behind both the phone sheet (`components/shell/AccountSheet.tsx`) and the computer's menu
    (`components/AuthNav.tsx`), rendered by `components/shell/AccountMenu.tsx`: profile card with a switcher (store, organisation setup,
    communities you own or admin via `/api/community?run=1`), shortcuts (Edit pins any place, `notesapp-menu-pinned`, and × removes;
    pins first, then places opened lately, `notesapp-menu-recent`, never the tiles; both in this browser only), 8 tiles (`TILE_COUNT`) then See more, folding sections (Settings and privacy, Upgrades, Help and support, More from
    #NotesApp in the owner's order: Arcade, Notes Life, Academy, Exam Prep, Ventures, Notes Jobs, Nana, Notes Live, Media Live Studio PRO
    = /studio), Sign out. Icons: `components/shell/menuIcons.tsx`, no emoji. Add a page by adding it to `accountMenu()`; tests in
    tests/account/account-menu.test.ts (`test:menus`). Still to come (owner): the profile page tidy-up, Notes Live in a TikTok-style
    vertical feed (from the old live), and Media Live Studio PRO with a StreamYard-style studio.
161. **Nana in Notes Arcade (v0.200.0; owner, 21 Nov 2026: "a free Nana for arcade [that won't cost us nor the players] where Nana
    suggests moves or analyze opponent moves, it won't be available for tournaments, mostly friendly trainings and competing player to
    player can have it turned off in their duel rules"):** no AI service; each game's own engine in the browser. `lib/arcade/nana.ts`
    (pure: `nanaAvailability` for practice/tournament/duel, `DuelRules` with `nana` off by default, `NanaTip`, `NanaTake`, `rateMove`,
    `listText`, `nanaKey`), `components/games/ArcadeNana.tsx` (the strip: HINT, NANA ON/OFF kept in the Arcade store per game, hint
    count, the take). Per game `lib/arcade/nana-<slug>.ts` with `<slug>Tip` (the engine's strongest move for the player, a label and a
    why from before/after) and `<slug>Take` (the computer's last move). Card games build tips from a copy with opponents' hands blanked
    (tests reshuffle hidden cards and expect the same tip). Chess caps its search at 30,000 positions / 250 ms; draughts at 5,000 (10×10)
    or 8,000 (8×8). Action games (`nana-run`, `nana-puffpuff`, `nana-snake`) watch the run without touching state or RNG and coach
    after it; tips only while paused; RunGame in tournament mode shows "Nana sits out tournaments" and computes nothing
    (run-replay.ts unchanged). Hints highlight in gold #ffd166. Tests: tests/arcade/nana*.test.ts (in `test:arcade`).

162. **Profile, Notes Live feed and Media Live Studio PRO (v0.201.0; owner, 21 Nov 2026: Facebook's profile, "Notes Live… look like
    tiktok using old live", "Media Live studio PRO… look like streamyard"):** Profile (`components/profile/ProfileHeader.tsx`, `ProfileAbout.tsx`,
    `ProfileMenu.tsx`, `lib/profile-view.ts`, `components/ProfilePageClient.tsx`): band + overlapping picture, stats line (others see
    "Following" without a count: the lists are private by member choice), 2-line bio, facts from jobTitle/workplace and the first social link,
    Dashboard + Create (own) / Follow + Message (others), pill tabs All·Posts·Media·Gifts·Store·Courses·Events (empty ones dropped; Events
    from `/api/events?host=`), Details/Work/Links with pencils on your own profile; `?tab=` takes posts/all/events, `#book` opens All. No
    location/school/birthday/cover/"friends in common"/"current vibe": no data for them yet. Notes Live (`components/lives/LiveFeed.tsx`,
    `LivePlayer.tsx`): /lives is the snap-scrolling 9:16 feed of `GET /api/lives?live_now=1`; the visible live joins after 350 ms (only it
    plays sound); viewers get `RoomScreen` with `skin="feed"` (`FeedRoom`), anyone with a job in the room gets the classic room ("Full room
    view" in More switches); guests use `GuestLive`'s feed mode; /live/[id] opens the feed at that live; paid lives moved to /lives/paid
    (/lives/[id], the paid lobby, unchanged). Studio (`components/studio/StudioShell.tsx`, `StudioPanels.tsx` split from StudioControls):
    the host (and editors/on-air moderators while on) get the StreamYard-style view inside `RoomScreen`; "Go live with studio" switches the
    studio on, "End broadcast" ends the room; "Classic room view" in Settings goes back; /studio is the public try-out on the same layout.
    In `RoomScreen` the studio return comes before the feed return; all hooks sit above both. `components/NanaChat.tsx` hides the bubble on
    /studio, /lives and /live/*. Not yet tried in a real live: test one with a host, an editor and guests on phones after deploy.
163. **Arcade tournaments, Phase 1 (v0.202.0; owner, 21 Nov 2026: "start tournaments"; docs/ARCADE_TOURNAMENTS.md §6):** the contract is
    `lib/arcade/tournament-games.ts` (`TournamentGame.replay(seed, level, recording)` → rank tuple, summary, score, ms; `compareRank`,
    `rankKey` for Firestore ordering; `TourneyProps`, the `tourney` prop each game component takes). Replays: `replay-whot.ts` (human's
    moves, card index / m / shape letter; deal from mulberry32(seed), human leads), `replay-run.ts` (wraps run-replay.ts, unchanged for
    the DAVIDO page), `replay-snake.ts` (one char per tick; Snake's rules moved to `lib/arcade/snake.ts`, tested against the old
    component logic), `replay-chess.ts` (human is White, UCI moves + optional `resign`; computer replies with node budgets only, no
    clock, and a per-ply seed). Server: `lib/arcade/tournaments.ts` (pure: types, validateDraft, canEnter, openBlocker) and
    `lib/arcade/tournaments-server.ts` (tournaments/{id}, entries/{uid}, runs/{runId}; server-only rules; start abandons an open run,
    finish refuses expired (30 min), over-long, unfinished, tampered and time-cheating runs and keeps the best). API under
    /api/arcade/tournaments and /api/admin/arcade/tournaments; pages /arcade/tournaments and /arcade/tournaments/[id]; Admin → Arcade
    tournaments (Growth). Sponsor takeover in `ArcadeAdSpot` (counted on the tournament, never as a booked ad's impression). Tests:
    tests/arcade/tournaments.test.ts, replay-*.test.ts, `test:tournaments-server` (emulator, in CI). Not built yet: page-view counts in
    the sponsor report, share cards/sitemap per tournament, telling winners in Messages, per-game leaderboards; the other games' replays.

164. **Menu and profile fixes (v0.202.1; owner, 22 Nov 2026):** `TILE_COUNT` is 4 (eight pushed Sign out out of reach). The switcher in
    `components/shell/AccountMenu.tsx` also lists organisations and businesses you help run from `GET /api/account/managed` (orgMembers
    role "admin", and bookStaff manager/cashier, like `booksAccounts`), with links to books and inventory (`?owner=`) and, for organisation
    admins, team and jobs (`?org=`); each page checks the role itself. While the menu is mounted it sets `data-menu-open` on <html>, and
    `.nana-fab` (components/NanaChat.tsx, app/globals.css) slides off the screen. Profile: no repeats — the role stays under the name,
    the job and first link in the header facts; Details drops the role, Work drops the job line (keeps the industry), Links shows the
    other links as "More links"; a section with nothing new is hidden, with "+ Add" prompts on your own profile when something is missing. Both switcher lists fold (state `unrolled`, closed at first, with a count). The footer's round Menu button
    (components/shell/FooterActions.tsx) is gone, with `OPEN_MENU` and its listener in Masthead; the footer keeps Ask Nana only where
    Nana's floating button isn't on the page.

165. **More roles, a complete menu, shorter wallet activity, bulk admin actions (v0.203.0; owner, 22 Nov 2026):** Profiles take up to ten
    other roles, now and past (`experience` on users: `{ title, org, from, to, current }`, months "YYYY-MM"; `cleanExperience` in
    lib/profile-work.ts tidies and orders them; firestore.rules `experienceOk` checks shape and size; edited in components/RolesFields.tsx;
    shown by `workRows` in lib/profile-view.ts). The account menu now has every page of your own (tests/account/account-menu.test.ts checks
    each My account page is in it): My sounds, My media, Analytics under See more, and a "Business and jobs" section. Wallet activity pages
    by eight (Load more / See less). Admin → Users' bulk bar adds Change plan (Finance), Unsuspend, and Resend confirmation email
    (`verifyMany` → `resendVerificationMany`, up to 100, skips the confirmed).
166. **Tournaments for the other Arcade games (v0.204.0; owner, 21 Nov 2026: "add tournament versions of Ludo, Ncho, Landlord,
    Spades, Draughts, Achi and Puff-Puff"):** each has `lib/arcade/replay-<slug>.ts` (registered in tournament-games.ts; the page maps
    slugs to components in ArcadeTournament.tsx, akahausa renders NchoGame variant="akahausa") and a `tourney` mode in its component.
    Ludo: 4 players, 2 dice, 6+5 off, hit→home on; roll k = mulberry32(seed mixed with k) via a `rolls` counter on LudoState; recording
    two chars per move (seed, die value); cap 1,200 rolls. Landlord: rng per (round, turn, doubles) so dice and cards line up for everyone;
    ROUND_CAP 80; a try ends at game over or your bankruptcy; rank [won, standing, netWorth, ±rounds]. Spades: 5 hands, deals chained from
    the seed, no target score; records bids b0–b13 and cards S/H/D/C+rank. Ncho/Aka-Hausa: 3 rounds, records sown holes; rank result,
    houses, seeds. Achi: p4 / m3-4 / resign; default level medium (hard is the solved table: perfect play wins in 5 turns, so everyone
    good would tie). Draughts: level = "<board>-<difficulty>" (african10/african8/english × easy/medium/hard), 40-move draw rule on,
    standard numbering with every landing square ("28x19x10"); `TOURNEY_BUDGET` 5,000 (10×10) / 8,000 (8×8) positions so a replay takes
    under ~2 s; never change it while a tournament runs. Puff-Puff: two base-36 chars per frame (dt 1–100 ms × 5 + direction); ends at
    last life, 9 markets or 15 game minutes; maxRecording 500,000. Computer moves everywhere use a per-ply seeded rng (as chess), never
    Math.random or a clock. Tests: tests/arcade/replay-{ludo,landlord,spades,ncho,achi,draughts,puffpuff}.test.ts.
167. **Per-game leaderboards; tournament views, share cards, sitemap and telling winners (v0.205.0; owner, 24 Nov 2026: "build;
    page-view counts in the sponsor's report, share cards and sitemap entries for each tournament, telling winners in Messages, per-game
    leaderboards"):** Boards: `lib/arcade/boards.ts` (pure: per-game metric from the saved kv, caps per save/day/total, wins credited from
    the rise since the last save), `lib/arcade/boards-server.ts` (runs inside POST /api/arcade/progress via `saveProgress`; writes
    `arcadeBoards/{slug}` npcWins and `arcadeBoards/{slug}/people/{uid}`; names read at display time; kids/suspended/no-username never;
    teens and keepHidden follow lib/young.ts like the Billionaires List), `lib/arcade/boards-bots.ts` (autopilot scores for the action
    games, cached by `autopilotVersion`), `lib/arcade/record-loss.ts` (`arcade-<slug>-lost` = {computer: losses}, never in tournaments),
    GET /api/arcade/boards/[slug], `components/games/ArcadeBoard.tsx` under every game. Puff-Puff's best moved to `arcade-puffpuff-best`
    (the old key wasn't synced), Snake now saves `arcade-snake-best`; Run and Puff-Puff tournament tries don't set the practice best.
    Tournaments: views via POST /api/arcade/tournaments/[id]/view (adSeen dedupe, salted visitor hash, `isBot`), list views in
    `tournamentStats/list-YYYYMMDD`; titles/OG/Twitter cards (`lib/arcade/tournament-share-server.ts`, `tournament-card.tsx`; phase and
    listed moved to `tournament-phase.ts`); sitemap entries with a 4 s timeout. Tell winners: `lib/arcade/tournament-text.ts` (messages),
    `lib/official-messages-server.ts` + `sendSystemMessage` in messages-server (skips only the follow-only rule and the sender's plan;
    still refuses blocked/suspended/missing), sent from the account named in the setting `OFFICIAL_MESSAGES_USERNAME` (must be a real
    account the team signs in to; Send is refused until set). Winners are claimed in a transaction (`winners`, `winnersNotifiedAt`) and
    the claim is undone if the DM fails. Tests: boards.test.ts, `test:boards-server`, tournaments tests, tests/messages/official.emulator.ts.
    Not built: a results post on #NotesApp's account; "Mark prizes sent" doesn't require winners told first.
168. **@na-notesapp sends and answers; tournament results post; prizes gate (v0.206.0; owner, 24 Nov 2026: "Set
    OFFICIAL_MESSAGES_USERNAME is #NotesApp: naapp.tech/u/na-notesapp ... build the results post on #NotesApp's account naming the
    winners and the sponsor; making 'Mark prizes sent' wait until winners have been told"):** `officialSender` defaults to @na-notesapp
    (NA_UID, no users doc) when the setting is unset or any form of that name; a real member username still overrides.
    `lib/official-account.ts` gives Messages its profile (name, picture, ✔, team mark). Members reply only where it wrote first (text and
    stickers, `OFFICIAL_UNREAD_MAX` 10 unread, no bells/push/email to NA_UID); starting a conversation with it is a 403 pointing to Contact.
    Admin → #NotesApp inbox (`lib/official-inbox-server.ts`, /api/admin/official-inbox; dept `support`, OFFICIAL_INBOX_DEPTS); who
    answered is in server-only `officialReplies/{messageId}`. New index: conversations participants + lastMessageAt (falls back to an
    in-memory sort of 500). Results post: `lib/arcade/tournament-results.ts` (pure, Markdown-escaped; teens/keepHidden unnamed),
    `pickPlaces` shared with Tell winners, `resultsPostDraft` / `publishResultsPost` write a `notes/{id}` shaped like NoteForm's NotesApp
    author (authorUsername na-notesapp, no authorUid, featured_image = the tournament's share card) and `tournaments/{id}.resultsPost` in
    one transaction, then new-post and mention bells. Prizes gate: `prizesSentBlocker` (prize tournament, results checked, winners told
    for every place the board can fill). Not built: an unread badge for the inbox in the Admin menu.
169. **Notes Tasks (v0.207.0; owner, 25 Nov 2026: "a review and task platform… to upload the task and advertise the link, allowing for
    anonymous company profiles (paid feature)"):** /tasks (board), /tasks/new, /tasks/<id>, /profile/tasks; API /api/tasks (one route,
    actions); rules lib/tasks.ts, server lib/tasks-server.ts. Posters: CAC-verified organisations or members with the ✔ (`hasVerifiedBadge`),
    email confirmed. Escrow: publishing `placeHold`s reward × places (hold `walletHolds/task_<id>`), the anonymous fee (ANON_FEE_KOBO, free
    on Business/Enterprise) is taken out of that hold at once (`payments/task_anon_<id>`); each approval `chargeFromHold`s one reward (new
    in lib/wallet-server.ts) into `payments/` and `ledger/task_<id>_<uid>` (kind "task", 10% commission), paid by `autoReleasePayouts`
    after PAYOUT_HOLD_HOURS; closing `settleHold`s the rest back. Terms are public and agreed on applying; the brief and files are private
    (`tasks/<id>/private/brief`, files in the private bucket via `taskUploads`, handed out as short-lived links). `sweepTasks` (cron) approves
    work unreviewed for REVIEW_DAYS (5), ends workers past their time, closes tasks past their date or with every place approved. Ratings
    both ways (counters on users: taskWorkerRating*, taskPosterRating*, tasksDone). Admin → Tasks (/admin/tasks, /api/admin/tasks;
    Trust & safety, Legal and Customer care see it, Trust & safety removes): `adminTasks` lists every task with the real poster,
    `adminTaskApplications` one task's people (without the work itself), `removeTask` gives back what's held, ends active places, notes
    `removedBy`, and tells the poster the reason. All task collections are closed to browsers. Tests: test:tasks, test:tasks-server.
170. **Homepage doors and what a free trial kept you (v0.208.0; owner, 25 Nov 2026, after Victory Adugbo's GTM review: "he is okay with
    the 4-in-1 landing page"; `docs/GTM_DOORS_AND_TRIALS.md`):** Doors: `lib/home-doors.ts` (pure: DOORS, `doorFrom` for `/#for-<door>`
    campaign links, `QUOTES` (empty: add one only with written permission), `proofFigures` rounded down with floors) and
    `components/home/AudienceDoors.tsx` under the hero; the figures come from `storedTraction` (statCache, hourly). Trials:
    `lib/trial-earnings.ts` (pure: `compareTrial` scales each payment's real commission by the two plans' rates, so fan-tier uplifts carry
    across; kinds the plan doesn't change are left out; `outcome`, `breakEvenKobo`, `nudgeDue`, `trialStats`) and
    `lib/trial-earnings-server.ts` (`trialView`, `recordTrialEnd` called from `expireOrgTrials` before the account moves back, never for a
    promo plan; `trialResults/{uid}_{day}` server-only; `nudgesDue` reverses the comparison because those payments were charged at the
    member's current plan; `trialStatsFor`). Screens: `/profile/trial`, the card on My account (`components/trial/TrialEarnings.tsx`),
    Admin → Growth → Trials (`/api/admin/growth/trials`). The nudge runs from the reminders cron once a day (08:00 UTC). Not counted: a
    member who pays during the trial (the trial fields are cleared then), and ad share (paid monthly). Tests: `test:gtm`,
    `test:gtm-server`, the rules test. Deploy `firestore:rules` for `trialResults`.
171. **#Nana-HR inboxes and the People & HR privilege (v0.209.0; owner, 26 Nov 2026: "Admin → #Nana-HR inbox: HR reads and
    answers replies there"; "Notes Jobs: applications to other firms' jobs stay with those firms. Who sees it: ... owner or admin they
    appoint with hr privilege"; firms answer "as HR, as owner, or with a Nana-HR draft"):** `lib/hr-inbox.ts` (pure: rows, unread after
    hrReadAt, needs-reply, filters) and `lib/hr-inbox-server.ts` (no org → #NotesApp careers; an org → that firm's job threads only),
    `components/HrInbox.tsx` shared by /admin/hr-inbox and /profile/jobs/hr-inbox (per firm, `?org=`). Access: `canReviewHiring` in
    lib/admin-access.ts (super admins, Chief of Staff, new dept "hr" People & HR; page access "hiring") is the one rule for every
    #NotesApp careers check (app-replies context, careers-server, interviews, /api/admin/hr); firms use `hiringTeamFor` (org + members with
    hr: true). Send-as: careers hr | me | nana; firm jobs hr | owner (the firm's name) | nana, enforced on the server. hrReadAt/hrReadBy on
    careerApplications and jobApplications (server-only; kept out of the applicant's list and data export). Bells on an applicant's reply go
    to everyone with the hiring privilege for that thread. Tests: test:hr-inbox (hr-inbox and firm-hr-inbox emulator tests), replies, hr.
172. **Discover events, meetings, sessions in person or online, invitations (v0.210.0; owner, 26 Nov 2026: "Decisions approved, build
    with your recommendations", "should support physical and virtual"; `docs/EVENTS_DISCOVER.md`):** `lib/event-kit.ts` (categories,
    themes, where, Discover maths), `lib/events.ts`/`events-server.ts` (category, cover, theme, format, approval with `joinRequests`/
    `decideRequest`, capacity, `priceFromKobo`, links hidden for ticketed/approval events, `sendAnnouncements` to followers),
    `lib/events-discover-server.ts` (statCache `eventsDiscover`, 10 min), `lib/meetings*.ts` (payment kind `meeting`, `readForMeeting`/
    `writeMeetingSeat` in fulfillPayment, refunds by `refundFraction`), sessions' `where` with the private part in `sessionPlaces/{uid}`
    and `bookedSessionNow` in `lib/calls-server.ts`, `lib/event-invites*.ts` (pricing section `invites`, payment kind `invite_pack`,
    `inviteWeeks`/`inviteJobs`/`invitePacks`); meeting rooms are profile lives with `profile.meetingId` (`startMeetingRoom`, seat check in
    `mayWatchProfileLive`); discount targets `meeting`, `ticket`, `invite_pack`; packs earn referrals. Cron jobs: eventAnnouncements, meetingReminders, inviteJobs. New pages: /events (Discover),
    /events/new, /events/calendar/<u>, /meetings/new, /meetings/<id>; /booking and /pricing#events rewritten. Tests: test:events-discover,
    test:events-discover-server, rules. Deploy rules and indexes.
173. **NotesCube, our own long-form video platform (v0.211.0; owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not
    youtube shorts yet)", then "NotesCube should stand alone like arcade and life, it should be cube.naapp.tech"):** contract in
    `lib/cube/types.ts`; pure rules `lib/cube/rules.ts`; server `lib/cube/*-server.ts` (core, studio, feed, watch, comments, channels);
    18 routes under `app/api/cube/**`; pages `app/(cube)/cube/**` with `components/cube/**` (CubeShell, Home, Watch, Channel, Lists,
    Studio, Upload, EditVideo). Videos on Cloudflare Stream (`createCubeUpload` in `lib/stream.ts`: form post up to 200 MB, tus above,
    resumed in 50 MB pieces by `lib/cube/client.ts`). Firestore `cube*` collections are server-only (comments live in `cubeComments`, not
    `comments`, so the journals' open `comments` rule never reaches them). Its own address: `HostRole` "cube" (`lib/host.ts`), middleware
    serves short paths on cube.<domain> (/watch/x, /@handle, /studio…), sends the main site's and the app's /cube… there (308) and turns
    /cube/… on the cube host into the short path. Brand set in `public/images/brand/notescube-*` (icons 32/48/192/512, maskable, apple,
    wordmark lockups). Tests: test:cube, test:cube-ui, test:cube-server, rules. **Deploy rules and indexes** (incl. the TTL on
    `cubeViews.expireAt`); add cube.naapp.tech and cube.notesapp.name.ng to Vercel and to Firebase Auth's authorised domains, then set NEXT_PUBLIC_CUBE_OWN_ADDRESS=on and redeploy (v0.231.1; until then /cube opens NotesCube on every domain and nothing is sent to cube.<domain>). Still to
    do: deleting an account doesn't remove its NotesCube data; private and 18+ videos use public Stream playback (signed playback next);
    no Stream webhooks (status refreshes when the studio or publish asks); comment likes are shown but not clickable.
    Added on the same branch before merging: gifts and fans (`lib/cube/gifts*.ts`, `components/cube/CubeGift.tsx`, `CubeFans.tsx`;
    context "cube" in the gift flow, `checkCubeGift` at checkout, `cubeGifters`; fan points via `addFanPoints`), NotesCube Live
    through Notes Live Studio (outputs #NotesApp / NotesCube / LinkedIn, chat messages tagged by source, Live now, replays as
    private NotesCube videos; LinkedIn stays off until its stream key and Live Events API access are set), creator analytics
    (`lib/cube/analytics-server.ts`, `cubeStats`, `cubeVideoStats`), a NotesCube tab in Explore, audio uploads and audio-only lives,
    and Watch later in Saved. Tests: also test:cube-fans-server and the live suites. **Vercel:** `vercel.json` has `"main": false`
    under `git.deploymentEnabled` (owner, 3 Dec 2026: "merge, but make sure it only push to GitHub not vercel for now"), so pushes
    to main don't deploy. Remove that line to deploy again.


## 3. How the work is done (please keep these)

- **Never open a PR unless asked.** "Open the PR and merge" means: stop any running build → start the Firestore emulator
  (`npx firebase-tools@13 emulators:start --only firestore --project demo-notesapp`) → `rm -rf .next` → `next build` with the
  emulator env (Firebase demo project, a dummy service-account JSON, `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`) → confirm
  **"Compiled successfully"** and **`ƒ Middleware`** in the output → create the PR (no PR template in the repo) → **squash-merge** →
  reset the branch to main.
- **Settings only through `lib/config.ts`** (`setting("NAME")`), never `process.env`; CI checks it.
- **Comments and notifications are written by the server**, never by browsers (`lib/comments-server.ts`, `notifyBell`).
- **Journals are matched by account id or username** (`isNoteBy`), never by display name.
- **One build at a time.** Two `next build`s in parallel exhaust the container.
- **Commits and pull requests are the owner's** (his instruction, 17 Oct 2026): author `Emmanuel Adams <emmanuel@adams.com.ng>`
  (`git config user.name "Emmanuel Adams"`, `git config user.email emmanuel@adams.com.ng`), and every commit message and PR
  description ends with
  `Authored-By: Emmanuel Adams of Adams Consults (https://www.adams.com.ng) <emmanuel@adams.com.ng>.`
  No Claude or AI naming anywhere: no co-author line, no session link, no "generated with" footer, no model names or IDs in
  commits, PRs, code or docs.
- **Legal drafts are never committed.** The **Vision** page stays out of the changelog, the roadmap and public docs; it is served only to the
  people it concerns (`lib/vision-server.ts`, `VISION_PEOPLE`).
- **Screenshots before shipping:** every major UI build (a new page, a new email, a redesigned panel) is shown as phone and
  desktop screenshots for approval before it ships, rendered from the real code (Chromium is in the container:
  `/opt/pw-browsers/chromium`).
- **Game features: mockups first.** Show phone and desktop mockups of important Notes Life features for approval before building
  (they are rendered from the real `components/life/world.ts` scenes).
- **Every feature ships with its docs:** a `lib/changelog.ts` entry (Added / Changed / Fixed, version bump), the help article in
  `lib/kb-articles.ts` (Nana answers from these), the docs (`README.md` "Where things stand", `docs/ARCHITECTURE.md`; settings in
  `lib/config.ts` then `npm run docs:settings`), and tests where there is server logic.
- **Our own tools first.** Never suggest setting up something on an outside platform that #NotesApp already does (groups → Community,
  Spaces, Circles; calls → our calls and audio rooms; booking → Booking; selling → the Store; events and tickets → Events; courses →
  Notes Academy). Suggest ours with its link and help article (owner, 1 Nov 2026). Where ours can't do it yet (a video class bigger than
  an audio room), say so plainly and keep the outside link as the fallback.
- **Public pages ship with the feature.** Every new feature or change updates, in the same push: the changelog, and every public
  page that describes that area (home, About, pricing, the feature's own page, the roadmap's live and not-live lists, status, help
  articles, footer links), plus README and HANDOVER. A feature isn't done until its public pages say so (owner, 1 Nov 2026: "as a
  rule any new feature or update, should be updated on public pages as you push same with changelog").
- **Always update docs/BUILD_LOG.md** with every release, alongside the changelog (owner, 2 Nov 2026). One short entry per version in
  the file's style: `**Title (v0.x.y)** — what was built and where`, newest at the bottom.
- **No written-in domains.** Links to our own sites use `lib/host.ts` (`SITE_URL`, `MAIN_HOST`, `PREP_URL`, or `mainSiteUrl(host)` for
  the domain being viewed), never `notesapp.name.ng` or `naapp.tech` in code (owner, 2 Nov 2026). Text that is about the domain on
  purpose (legal pages, the brand page, help articles stating an address, changelog history, email addresses, tests) stays.
- Writing style for anything people read: short, plain sentences; British spelling; prices in N$ (game) or ₦ (real money).

## 4. Map of the code

| Area | Where |
|---|---|
| Pages | `app/(main)` (the site and app), `app/(site)`, `app/life` (Notes Life landing and partners), `app/api` (all server routes) |
| Hosts | `middleware.ts`: `app.notesapp.name.ng` (welcome screen, then the feed), `life.notesapp.name.ng` (the game), members' own domains |
| Firebase | client `lib/firebase.ts`; admin `lib/firebase-admin.ts` (`verifySignedInRequest`, `verifyAdminRequest`, departments) ; rules `firestore.rules`; TTLs `firestore.indexes.json` |
| Messaging | `components/messages/*`, `lib/messages-server.ts`, `lib/groups-server.ts`, calls `lib/calls-server.ts` + `components/calls/*` |
| Links and @mentions | `lib/linkify.ts` (tokenizer + `remarkLinkify`), `components/LinkedText.tsx`, `components/MentionPicker.tsx`, `components/LinkPreview.tsx`, `app/api/link-preview/route.ts` |
| Addresses | `lib/host.ts` (the primary address and every domain's family), `middleware.ts`, `lib/use-family-url.ts` + `components/FamilyLink.tsx`, `docs/DOMAIN_SWITCH.md` |
| Mention bells | `lib/mentions-server.ts`, `app/api/notify/mentions/route.ts` (comments, journals); reviews, recommendations and moments call it on the server |
| Settings | `lib/config.ts` (every setting), `docs/ENVIRONMENT.md` (made from it: `npm run docs:settings`) |
| Comments and bells | `lib/comments-server.ts`, `app/api/comments`, `app/api/notify/like`, `app/api/admin/notify`, `lib/moderation-messages.ts` |
| Shared store | `lib/shared-store.ts` (Upstash REST, memory fallback), `lib/rate-limit.ts` |
| Topics and interests | `lib/topics.ts` (the one list), `components/TopicPicker.tsx`, `app/(main)/interests`, `app/api/account/interests`, `lib/interests-client.ts`, `scripts/backfill-topics.ts` |
| Frame | `lib/chrome.ts` (which page gets which frame), `lib/member-client.tsx` (the signed-in member, once), `components/shell/` (Masthead, BottomTabs, AppSidebar, AccountSheet, Frame: AppFrame, ChromeGate, FooterGate) |
| Member sites | `/profile/site` (Your site), `lib/site-settings.ts` (sections, About/Contact), `lib/site-themes.ts` (Legacy, Aurora, Maroon), `app/api/site/{theme,sections,pages}`, `app/(site)/s/[username]/*`, `components/site/*` (SiteFeed for Maroon), `components/SiteReminder.tsx` |
| Profile pictures and links | past pictures: `lib/profile-pictures.ts` (server, `profilePictures`), `lib/profile-pictures-client.ts`, `app/api/account/pictures`, `components/PictureViewer.tsx` (opened from `MomentRing` and `OwnPictureMenu`); social links: `lib/social-links.ts` (`socialHref`, `cleanSocial`; `npm run test:social`) |
| Journal feed | `lib/feed-author.ts` (who wrote it, even for journals saved with only a name), `components/JournalsPageClient.tsx`, `components/feed/FeedPost.tsx`, `FeedModules.tsx`; Explore `components/ExplorePageClient.tsx`; saved journals `lib/saved-journals-*.ts`, `app/api/journals/save`; badge suggestion `BadgePitchCard` in `components/BadgeToast.tsx` |
| Calls (look) | `components/calls/CallViews.tsx` (`CallStage`, `IncomingCall`: plain props, handy for screenshots); the logic stays in `CallManager.tsx` |
| Discovery | `lib/discovery.ts` (the shelves: For you, Most viewed, Recent), `lib/discovery-server.ts` + `app/api/public/weekly-views` (this week's visits from `pageViews`), `components/DiscoveryHero.tsx`, `Shelf.tsx`, `RankedList.tsx`, `FollowCards.tsx`, `JournalsPageClient.tsx`, `app/(main)/trending` |
| Notes Market and Academy | `/shop`: `components/MarketPageClient.tsx`, `MarketCard.tsx`, `lib/shop-directory.ts` (`getMarket`), `app/api/public/market`; `/academy`: `app/(main)/academy`; profile tabs `components/ProfileTabs.tsx`, `BookSessionButton.tsx` |
| Badges by names | `lib/name-badges.ts`, `lib/badges-client.ts`, `app/api/public/badges`, `components/PersonName.tsx` (`NameBadgeIcons`) |
| Demo data | `scripts/seed-demo.ts` (emulators only; `NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST`, `NEXT_PUBLIC_AUTH_EMULATOR_HOST`), see `docs/STAGING.md` |
| Courses | `docs/COURSES.md`; free courses (v0.42.0): `lib/courses.ts` (shapes, limits, YouTube ids, `ACADEMY_LIVE`), `lib/courses-server.ts` (every write), `lib/courses-client.ts`, `app/api/academy/*`, `app/api/public/academy`, `components/academy/*`, pages `/academy`, `/academy/teach`, `/academy/[slug]`, `/academy/[slug]/[lessonId]`; tests `npm run test:courses`, `test:courses-server`; paid courses build on view-only lessons (`components/LessonsEditor.tsx`, `lib/stream.ts`, `lib/private-files.ts`); the Enterprise Courses and Academy API prices are `coursePackages` in `lib/pricing.ts` (Admin → Pricing) |
| Paid add-ons | The team hub, company finance tools, the investor data room and LinkedIn advertising: in internal testing, then paid add-ons for Business and Enterprise. Said the same way on `/pricing`, `/roadmap`, `/teams`, `/advertise`, `/organisations` and the help article `paid-add-ons` (`lib/kb-articles.ts`) |
| Monthly digest (weekly until 18 Dec 2026) | template `lib/digest.ts`, sending `lib/digest-server.ts`, cron job `monthlyDigest`, `app/api/digest/unsubscribe`, `app/api/account/email-prefs`, `app/api/admin/digest`, `app/(main)/admin/digest`, `components/EmailSettings.tsx` |
| Partner API | `app/api/v1/*` behind `v1()` in `lib/api-v1.ts` (key, API access, plan, rate limit), keys `lib/api-keys.ts`, docs `lib/api-docs.ts` (the /docs page), webhooks `lib/webhooks.ts`; image uploads `app/api/v1/uploads` (presigned R2, `api/<uid>/`, v0.125.0) |
| Hotel kit | `lib/hotel.ts` (rules), `lib/hotel-server.ts`, `lib/hotel-pay-server.ts` (money), `lib/hotel-pos-server.ts` (Moniepoint, WhatsApp), `lib/hotel-nana-server.ts`, `components/hotel/*`, `/api/hotel`, `/api/public/hotel`, pages `/profile/hotel`, `/till`, `/hotel/<code>`, `/hotels`, the site's `/hotel`; `docs/HOTEL_KIT.md` |
| Money | Paystack `app/api/paystack/*`, `lib/payments.ts`; wallet `lib/wallet*.ts`; Paylony (in progress) `lib/paylony.ts`; team ledger in the admin area |
| Nana AI | `lib/nana-*.ts`, `components/Nana*.tsx`, help articles `lib/kb-articles.ts` |
| Nana Jobs | `lib/ai-providers.ts`, `lib/ai-connect.ts`, `lib/nana-jobs*.ts`, `lib/cv-extract.ts`, `app/api/jobs/nana/*` (incl. `seen`), `app/api/cron/nana-jobs`, `components/jobs/NanaJobs.tsx`, `/jobs/nana`, `/nana-jobs`; `docs/NANA_JOBS.md`; `tests/nana-jobs/` (with `fixtures/`); `THIRD_PARTY_NOTICES` |
| My Calendar | pure rules `lib/my-calendar.ts` (entries, agenda, dots, choices, bells, the `.ics` writer), month grid `lib/month-calendar.ts`, server `lib/my-calendar-server.ts` (sources, private link, bells, Monday email), routes `app/api/calendar` and `app/api/calendar/[token]` (the feed), pages `app/(main)/calendar` (+ `sync`, `settings`) and `components/calendar/*`, explainer `app/(main)/my-calendar`, app bridge `lib/native-calendar.ts`, menu `useCalendarToday` |
| My Cycle | pure rules `lib/cycle.ts`, Nana's prompt `lib/cycle-nana.ts`, server `lib/cycle-server.ts` (encrypted store, unlock token, bells), routes `app/api/cycle` + `app/api/cycle/unlock` (`lib/cycle-api.ts`), passkey check `verifyUser` in `lib/passkeys-server.ts`, page `app/(main)/cycle` + `components/cycle/*`, explainer `app/(main)/my-cycle`, menu `lib/cycle-client.ts` (`useCycleMenu`) |
| Content checks | pure rules `lib/content-checks.ts`, the checker `lib/content-checks-ai.ts` (one structured call per post, pictures shrunk to WebP; never called against the emulators), the gate, strikes, appeals, reviews, re-check and passes `lib/content-checks-server.ts` (`gateContent` in every create path), `lib/content-checks-client.ts`, `lib/content-checks-reply.ts`, routes `/api/content-checks`, `/api/admin/content-checks`, `components/content-checks/*` (RulesCard, BlockedNotice, ContentStanding), `components/admin/ContentChecksAdmin.tsx` on `/admin/content-checks` (People & Trust in `ADMIN_SECTIONS`, a tab of Reports), page `/content-rules`, `docs/CONTENT_CHECKS.md` |
| Growth measurement | rules `lib/growth.ts` · server `lib/growth-server.ts` (sign-up source, `firstValue`, visits, installs, `markSeen`, `storedGrowth` hourly in `statCache/growth`, `inviteStats`) · first touch `middleware.ts` (`firstTouch`) · browser `components/GrowthBeat.tsx`, `lib/growth-client.ts` · `app/api/growth`, `app/api/admin/growth`, `/admin/growth`, `components/InviteLinkCard.tsx` · `docs/GROWTH.md` |
| Platform numbers | `lib/stat-cache.ts` (snapshots in `statCache/{key}`: traction hourly, revenue every 15 minutes), `lib/traction-server.ts` |
| Notes Life | rules and catalogue `lib/life/catalog.ts` · server economy `lib/life/server.ts` (`act`, `mutate`, `LifeError`) · needs, activities, saves `lib/life/play.ts`, `components/life/save.ts` · 3D scenes `components/life/world.ts` (three.js) · UI `components/life/LifeGame.tsx` · sound `components/life/sound.ts` (Web Audio, no files) · friend chat `components/life/FriendChat.tsx` · presence `components/life/presence.ts` · VIP bar view `components/life/VipPano.tsx` |
| Hiring drafts | `lib/hr-drafts.ts` (offer, Campus Ambassador Agreement, Contractor (Consulting) Agreement, option grant, announcement; `ROLE_PRESETS`), `lib/careers-server.ts` (`makeDrafts`), `app/(main)/admin/team/hr/page.tsx`; test `npm run test:hr` |
| Game time | a game day is 48 real minutes, a game hour 2 real minutes (`worldTime`, `WORLD_EPOCH`, `GAME_HOUR_MS`) |

- **Booking calendars (v0.164.1):** `components/MonthCalendar.tsx` (Monday-first month view in My Cycle's look; `isOpen` tints the
  open days, `min`/`max` limit the range) in `BookingCard`, `PpmBook` and the reschedule box on `/bookings`; v0.165.1 adds range mode
  (`rangeEnd`, `onRangeEnd`) for hotel stays in `components/hotel/HotelSite.tsx`, and `dayLabel` (dates written by hand so server and
  browser match). Test: `npm run test:calendar`.

## 5. Tests and checks

```
npx tsc --noEmit -p .          # types (there is no ESLint config in this repo)
npm run test:rules             # Firestore rules, 54 tests (needs Java)
npm run test:life              # Notes Life economy; prints "ALL OK"
npm run test:messages          # message edit/delete rules
npm run test:mentions          # @mention bells; prints "ALL OK"
npm run test:digest            # monthly digest (emulator); prints "ALL OK"
npm run test:digest-month      # monthly digest's schedule, place across months and new sections (no emulator)
npm run test:preview           # link-preview safety (no emulator; listens on port 80)
npm run test:authors           # journal author backfill
npm run test:shared            # shared rate limits and cache (a stand-in Upstash)
npm run test:topics            # topics, hashtags and the topic backfill
npm run test:discovery         # For you, Most viewed and Recent shelves
npm run test:host              # links to the main site follow the domain being viewed (mainSiteUrl)
npm run test:nana-jobs         # Nana Jobs: providers, pacing, sources, the funnel, link check, CV and cover-note guards, the v0.174.1 faults on feed fixtures (no network)
npm run test:nana-jobs-server  # Nana Jobs on the emulator: keys, CV, pool, runs, statuses, daily run
npm run test:cycle             # My Cycle: predictions, then unlock, passkey check, teen version, encryption, bells; prints "ALL OK" twice
npm run test:hotel             # the Hotel kit's rules (tiers, holds, lifecycle, cash-up, Nana's price guard); "ALL OK"
npm run test:content-checks    # AI content checks: thresholds, deciding, strikes, communities, words; "ALL OK"
npm run test:content-checks-server # the gate, holds, blocks, pauses, bans, appeals, re-check, passes, create paths (AI stubbed); "ALL OK"
npm run test:hotel-server      # the Hotel kit's money rules against the emulators (webhooks simulated, signed); "ALL OK"
npm run test:growth            # growth: channel mapping, return tags, first value, weeks, cohorts, the funnel; "GROWTH OK"
npm run test:growth-server     # growth on the emulator: sign-up source, first values, visits, installs, returns, snapshot; "GROWTH SERVER OK"
npm run test:my-calendar       # My Calendar: agenda, dots, choices, bells, the .ics writer and folding; "ALL OK"
npm run test:my-calendar-server # My Calendar on the emulator: every source, a failing one, teen and kids, the private link and feed, bells, Monday email
npm run test:hr                # careers and Nana-HR drafts (offer, the contract agreements, grant), then hiring on the emulators
npm run test:smoke             # Playwright, against a running site (SMOKE_BASE_URL)
```
The emulator-based tests start their own emulator on port 8080, so stop any emulator you started yourself first.

**Secret scanning:** the CI job `secrets` runs gitleaks (v8.30.1, the default rules) over the whole git history on every pull request
and push, with values redacted in the log. `.gitleaks.toml` lists the only three known non-secrets (an example key, a test value, a
storage key name). On 24 Oct 2026 the full history (446 commits, every branch) had nothing else. A real hit: rotate the key first
(`docs/DEPLOY.md`, "If a key leaks"), then remove it; never add a real key to the allowlist. Locally:
`go install github.com/zricethezav/gitleaks/v8@v8.30.1 && gitleaks git --config .gitleaks.toml --redact .`

## 6. Known gaps and things to check

- **v0.36.0 was not tried in the live game.** Check once deployed: check in to the suite, leave and come back before 11 AM,
  room service, the checkout message, the calm tune.
- **Link previews were tested on a local page only** (the build container has no direct internet). Check a few real addresses
  in Messages after deploy.
- The **VIP bar 360° view** was tested on its own in a browser, not inside the running game.
- Rate limits (`lib/rate-limit.ts`) and the link-preview cache are **in memory per server instance**, not global.
- **Mention bells** are built (v0.37.0) but only tested against the emulator; check a real comment with an @mention after deploy.
- **The weekly digest** was tested against the emulator and with sample stories in a browser, not yet sent through Resend.
  `getUsers` (emails) needs the real Auth, so the batch send itself is untested until the first `send_test`.
- **Interests:** the digest ranks by `users/{uid}.interests`, but nothing fills it yet: the hashtag picker is next.
- The `/life` landing screenshots still show the old rectangular pool and the old Chef Adams street board; re-capture them.
- The hotel suite has no interior 3D scene; time in the room plays at the hotel front.
- Vercel cost: keep public pages on ISR (`revalidate` + `generateStaticParams`), keep admin auto-refresh slow and only while
  the tab is visible, and keep whole-collection reads behind `lib/stat-cache.ts`.

## 7. Partners in Notes Life (real businesses)

Chef Adams (food, @chef_adams), itel Energy (through @clickam), Candellux Imperial Hotel & Suites (Garki; WhatsApp and
website in `CANDELLUX`), Digital Witch (Ekwutosi Cynthia Okeh; `DIGITAL_WITCH`). Their details live in `lib/life/catalog.ts`;
their pictures in `public/images/life/partners/` and `public/images/life/billboards/`. In-game prices are game prices;
Notesville Naira is never cashed out.

174. **Translate with Nana (v0.263.0; Adams, 19 Dec 2026: "add swahili and luganda via claude too and remove the translate to NKENNEAi
    and put up translate with nana in every place needed... oh also add French"):** nothing to deploy. One list of eight languages in
    `lib/translate.ts`; `POST /api/nana/translate` (journals, ClockIt-Na captions, NotesDrama lines; pieces kept in the server-only
    `nanaTranslations` collection by a hash of language and words, 120 days, so a public text costs once per language); chats keep
    `/api/nana/assist` (nothing kept); voice notes `GET|POST /api/nana/voice` (Workers AI speech model, `CLOUDFLARE_AI_TOKEN`, then Nana;
    kept on the message as `voiceText.{i}.{transcript|lang}`); NotesCube `POST /api/cube/videos/[id]/translate` (Stream's English track
    translated and uploaded as a caption track in that language, `cubeTranslations/{id}_{lang}` server-only; a language Stream refuses
    comes back as lines under the video). Paid like other Nana help (own AI key first, else Pearl from the member's allowance and credit);
    `NANA_TRANSLATE_DAILY` (default 80 calls a day on our key), `VOICE_NOTE_MODEL` optional. Removed: the Kiswahili journal and voice-note
    routes, Admin → Kiswahili (NKENNEAi), the editor's Offer this journal in Kiswahili. `NKENNE_API_KEY` is only for `REPLAY_TRANSCRIBE`
    now. Not checked live: whether Stream takes caption uploads tagged `pcm`, `lg`, `yo`, `ig` or `ha` (if not, those languages show as
    lines under the video). Optional: a TTL policy on `nanaTranslations.expireAt` in the Firebase console, so old translations are deleted.
    Tests: `test:translate`, `test:translate-server` (replace `test:kiswahili*`).
175. **Book a call link (v0.270.0; Adams, 19 Dec 2026: "creators … share their booking link on LinkedIn and it will appear like this in
    notesapp theme … book me for a short call … signin with LinkedIn or google … a tick option that says user agrees the system will
    create a notesapp account"):** nothing new to deploy beyond the app; LinkedIn sign-in needs the steps already in
    `docs/OWNER_SETUP.md` section 11 (the button stays hidden until a LinkedIn app is set). My account → Business and jobs → **Book a
    call link** (`/profile/book-a-call`) saves `bookingLinks/{uid}` (server only): title, a line, 15–60 minutes, voice or video, weekly
    times in Lagos time, notice and how far ahead. The public page `/book/<username>` (`app/(main)/book/[username]`) has
    its share card at `/book/<username>/card.png` (`card.png/route.ts`, named as og:image and twitter:image with `?v=` from the
    link's last change; v0.272.2 replaced the opengraph-image files, whose hashed address the settings page couldn't name) drawing `lib/book-card.tsx` (1200 × 630, crimson, gold kicker, title, the member's
    photo; WebP or AVIF avatars turned to JPEG in-process with Next's own codecs, `next/dist/server/lib/squoosh/impl`, since its
    main.js starts worker processes that never ran in the Vercel function, so v0.272.2 cards showed initials; `CARD_REV` in
    `lib/book-call.ts` goes into `?v=` so a redrawn card gets a new address that LinkedIn fetches again). Visitors not signed in tick an unticked box ("#NotesApp will create an
    account for me … 18 or older … Terms") before Continue with Google / LinkedIn; a first sign-in then gets an account made on the spot
    (`lib/quick-profile.ts`: name from Google/LinkedIn, a free @username from it, the mandatory journals), so `/book` is in
    `lib/member-client.tsx` FINISH_FREE. Booking (`POST /api/book-call` action book) holds `bookLocks/{uid}_{start}` in a transaction,
    then sends a scheduled-call card (`booked: true`, the member's rsvp yes) from the visitor to the member through `sendMessage`;
    reminders, Join and Add to calendar are the scheduled call's own. `lib/calls-server.ts` `bookedCallNow` lets the two call without
    following each other within 15 minutes of the booked time. One visitor holds at most 2 upcoming booked calls per member. Teen-mode
    accounts can't switch a link on. No rules or index changes (server-only collections; one-field queries). Tests: `test:book-call`
    (pure) and `tests/book-call/book-call.emulator.ts` in `test:messages`.
- **NotesChat button (v0.307.0):** chat button on sites, business and organisation pages and any website (`public/chat.js`), guests leave name and number, organisation admins answer as the organisation. See `docs/CHAT-BUTTON.md`.

- **Recaps (v0.306.0):** your month and year at `/profile/recap`, picture and video sharing with #NotesApp sounds, a bell two days before the month ends (v0.339.3; it was the 1st). See `docs/RECAP.md`.

- **Viewing centres (v0.354.0):** `/election/viewing` and Admin → Viewing centres. Merging opens nothing: sign-up is off, and Nigeria is off the country list. The steps to open it are in `docs/VIEWING_CENTRES.md` "Opening it".

- **Live Field Reporting (v0.351.0):** a free course by Emmanuel Adams (add it in Admin → Academy; it arrives as a draft), its certificate free for selected volunteers, and Admin → Live Field Reporting. Merging gives nobody anything: the volunteers' pack has its own switch, off. The steps are in `docs/FIELD_REPORTING.md` "Opening it".

- **Observers' check-ins and course (v0.348.0):** Admin → Observers → Check-ins shows who is late on election and rehearsal days, and a Notes Academy course can be the training. Before the day: add the rehearsal days, name who is warned, and rehearse it. See `docs/ELECTION_OBSERVERS.md` "Check-ins".

- **Election observers' portal (v0.345.0):** `/election/observers` and Admin → Observers. Merging opens nothing: enrolment and Dojah checks each have a switch, both off. The steps to open it are in `docs/ELECTION_OBSERVERS.md` "Opening it".

- **Safety, the election reporter's badge, standby guests and saved moments (v0.344.0):** see those parts of `docs/MEDIA_STUDIO_PRO.md`. Before the elections: put the host on Admin → Election coverage and switch it on (the badge needs it), check Dojah has balance for the volunteers' ID checks, publish the firestore rules, and rehearse I'm in danger and Keep me hidden on real phones.

- **Callers and reporters in Media Studio Pro (v0.340.0):** call-ins with a waiting line, reporters rung from the studio, private volunteer links, updates to the producers, WhatsApp, phone-line, computer-sound and drone feeds. See `docs/MEDIA_STUDIO_PRO.md` "Callers, the waiting line and reporters". Before a big show: rehearse on real phones, and check the live's video minutes.
