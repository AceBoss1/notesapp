# 🗳 Election coverage

Owner, 30 Dec 2026: "Increase limits to unlimited for election coverage during the elections... all numbers that regards video coverage is
unlimited, views, waiting room, joining calls or group, anything needed for the election for those groups and lives and hosts submitted by me
in the admins dashboard". Samples approved the same day ("Build it").

## The list (Admin → Election coverage, super admins only)

- A switch, up to six sets of dates (each at most 14 days, in Lagos time) and a list of **hosts** (@username), **lives** (their link) and
  **NotesChat groups** (their link). It starts off, with the dates of the two 2027 votes filled in.
- `lib/election-coverage.ts` is the rules (pure), `lib/election-coverage-server.ts` the store: `serverConfig/electionCoverage`, read through a
  30-second cache, and `electionCoverageLog`, one line for every change. Both are closed to browsers in `firestore.rules`.
- Nothing is written on a live or a group: each check asks the list, so taking something off, or the dates ending, puts the usual limits
  back within half a minute.

| Limit | Usually | On the list |
|---|---|---|
| Video minutes | Admin → Limits | none (`settingsOnElection`) |
| Members and guests watching over the relay | Admin → Limits | `ROOM_LISTENERS_CEILING` (10,000) |
| A live whose host is away | ends after the minutes in Admin → Limits | goes on until the dates end |
| Longest recording | Admin → Limits (12 hours at most) | none: parts of 11 hours, one after another |
| People in the waiting line | 500 | none |
| Producers and moderators | 10 | 50 |
| People in a group | 50 | 500 |
| On screen | 9, and 12 backstage | the same: a phone can't show more |

Never lifted: teen rules, bans and suspensions, recording notices and consent, moderation, rate limits.

## A live that runs for days

- The recorder films one part for `ELECTION_PART_HOURS` (11, under the 12 hours YouTube saves). When it finalizes and the live is still on,
  `nextPart` (`lib/live-recording-server.ts`) gives the room a new recording and asks the recorder again. The same call sends the live on to
  YouTube, Facebook or another address, so those go on too, with a break of some seconds.
- If the recorder goes down without a word, no chunk arrives for three minutes. The host's or a moderator's next heartbeat, or the cron, closes
  that part with what came and starts the next (`keepElectionLive`).
- A part that stops within three minutes five times in a row isn't asked for again at once; the slower check keeps trying.
- Each part is its own recording in the host's list, and is kept or published like any other.

Tests: `npm run test:limits` (`tests/limits/election-coverage.test.ts`) and `tests/community/election-coverage.emulator.ts` in
`npm run test:rooms-server`.

## The page for a crowd (`/watch/{id}`)

"Our pages hold say 100k views max at a time." A viewer on the relay costs a connection each; a hundred thousand can't. So a listed live that
is open to everyone (never a paid, followers', subscribers', community or teen's live) also goes out as an ordinary delayed stream:

1. The recorder (`services/room-recorder/hls.mjs`) cuts what it films into 4-second pieces: 720p, 480p, 240p and sound only. When its machine falls
   behind, or an admin or producer says so, people on 720p get the 480p pieces with no gap (docs/PICTURE_SIZE.md).
2. Each piece goes up signed to `/api/rooms/recorder?rid=&hls=1`. `lib/crowd-server.ts` puts it in the public bucket under `live/{id}/`, writes
   the playlists, and deletes pieces older than four minutes.
3. At most every 8 seconds it also writes `live/{id}/now.json`: on or ended, the title, how many watch, the last 30 comments (never a teen's),
   the links to the other channels, and what shows under the picture. `/watch/{id}` reads only that file and the video, from Cloudflare's cache.

- **Counting:** one page in 1, 10, 40 or 100 says "still watching" each minute and stands for that many, so 100,000 people make about 1,000 calls
  a minute. It is an estimate, and a script could push it up; it is never used for money or a challenge.
- **Full:** visitors stop getting in at 95,000 and members at 100,000. The page keeps this limit itself; someone already watching is never put out.
- **`/live/{id}`** sends people without an account to `/watch/{id}` once the first piece has arrived. Members still go into the live itself, over the
  relay, up to 10,000. Share the `/watch` link: it costs far less.
- **Under the picture** (`lib/crowd-promos.ts`): the invitation to join (no account, after two minutes, closed for a day with one tap) and our own
  programmes, ticked in Admin. They take turns in one box during a live; between lives the election's page gives each its own box, one below
  the other. The challenge and the Valentine challenge say "On now" or "Coming soon" from their own switches. No party's or candidate's message.
- **The address:** shared links use `ELECTION_SITE` (www.notesapp.name.ng) and `ELECTION_TAG` (#NigeriaDecides2027). People signed in on naapp.tech sign
  in once more there. The search engines' address and every other link stay on the primary domain.
- **The backup page** is one file, `live/watch.html`, in the public bucket: it opens when the app doesn't. It is written when the links are saved and
  when a live's first piece arrives. If the app is down the pieces stop too, so it points to the other channels, which the recorder feeds directly.

## The election's one address (`/NigeriaDecides2027`)

"Can we have a fixed page for both elections... any live link dedicated for it would be routed to this page" (owner, 30 Dec 2026; sample approved).

- `lib/election-page.ts` has the rules, `components/crowd/ElectionPage.tsx` the page. It works in any letters (`middleware.ts`), on every domain of ours,
  and keeps working after both votes.
- **A live on:** the crowd page. Each listed live keeps its line in `live/on.json` fresh and takes it off when it ends; the page reads that file every ten
  seconds. With more than one on, viewers choose, and `?live=<id>` opens one.
- **Nothing on:** both votes (the days come from the dates in Admin: each set starts the evening before its vote), when the live is back, the invitation to
  join and our programmes. "Watch it again" leads to the first listed host's page, where replays are.
- **Links that lead there:** `/watch/<id>`, and `/live/<id>` once the live's stream has started. Not for its host, moderators, people on stage, invited
  or in the waiting line, or the host's approved reporters; nor with `?in=1`, which the page's own buttons use. Volunteers' and callers' links
  (`/studio/…`) are never touched.
- The backup page keeps its own address: this one can't answer while the app is down.
- To retire it for another event, change `ELECTION_PATH`, `ELECTION_TITLE` and `ELECTION_TAG` together.

## The crowd on YouTube's player

"Can we stream YouTube to our #NigeriaDecides2027 page so everyone views the YouTube live from our page... and still maintain our views count on YouTube
and separate on notesapp"; "Allow the views to double count" (owner, 30 Dec 2026; samples approved the same day).

- **Admin → Election coverage → What the crowd watches** (`serverConfig/electionCoverage.tube`): YouTube's player or ours, and the YouTube live's own link.
  The page reads the choice from `live/on.json` (`yt`), so everyone moves in under a minute. It works with none of our own lives on, so a recorder that
  stops doesn't take the page down.
- **YouTube's rules** (developers.google.com/youtube/terms): its own player, at least 200 by 200, nothing in front of it, no copy of its video. Its numbers
  stand beside ours, marked, and are never added to them. A video that starts by itself isn't counted, so viewers tap play. Advertisers' video adverts
  and commercial breaks may not be in what goes to YouTube, in lives too (support.google.com/youtube/answer/154235); a still card of up to 5 seconds may.
- **Counts** (`tickTube`): ours from the pages while YouTube's player plays there (`liveCrowds/_election`), one page in up to 10,000 for a crowd of
  millions; YouTube's once a minute with `YOUTUBE_API_KEY` (1,440 of the 10,000 units a day). Without the key only ours shows.
- **The link is checked** when it's saved: a video YouTube won't play on other sites is refused, with what to change (Allow embedding). Admin plays it too.
- **If YouTube stops:** choose Our own player. It needs a live of ours that is being recorded. A viewer whose YouTube player refuses the video gets ours by
  itself when there is one, or a button to YouTube.
- **Each new YouTube live has a new link.** Paste it and press "Move everyone to this live": people watching go on with it. Keep each under 12 hours, or YouTube
  may not keep its replay (support.google.com/youtube/answer/6247592).

## Comments and views back in the original live, and the 4-hour saves

"Make comments available to be fed back to original live"; "Every 4hrs it saves in NotesCube, and drops a highlight on journal and ClockIt-Na" (owner, 30 Dec
2026; samples approved the same day).

- **Comments** (`lib/crowd-comments.ts`, `POST /api/lives/crowd` `{ action: "comment" }`): members only; one every 30 seconds each; about 60 a minute in all, and
  past that the page says it's busy. No links, email addresses or long numbers. They go into the live's own chat, marked NotesCube or ClockIt-Na when typed there,
  and show on the page with it. Someone removed from the live can't send any. An under-18's comment reaches the team only. Nothing goes on air until a producer picks it.
- **YouTube's comments** come in once a minute in a live on the list (`YOUTUBE_ALL_DAY_WAIT_MS`): 7,200 of the 10,000 units a day, beside 1,440 for the viewers.
- **NotesCube and ClockIt-Na** (`components/crowd/TubePlace.tsx`): `/cube/live/<id>` and `/clockit/live/<id>` show YouTube's player while the crowd is on it. On
  ClockIt-Na the buttons are under the video, because YouTube allows nothing in front of it. The host, the team and people with a place in the live get the live itself.
- **Watching now** (`components/studio/CrowdCard.tsx`): the numbers for each place, in the live's chat side, for the host and producers.
- **Saved every 4 hours** (`ELECTION_SAVE_HOURS`, `services/room-recorder/save.mjs`): the recorder joins the crowd's own 4-second pieces in their biggest size, so
  nothing is encoded again and what goes to YouTube never stops. Each part is a recording of its own (`<rid>_s1`, `_s2`…), saved public on the host's NotesCube once
  the content checks pass, with a highlight on ClockIt-Na and their journal where ClockIt-Na is ticked. Never with a teen on stage. The last part ends with the live.
  Admin → Election coverage → Saved every 4 hours switches it off. **The recorder must be put up again** (docs/RECORDER.md) before this works.

## What goes out (YouTube, Facebook, LinkedIn and the crowd page)

- For a live that goes out as it happens, the recorder adds `?ms=1000` and `RecorderPage` fills the tab, 1280×720, with the studio's own picture
  (`ProgramFrame`), or the cameras on a canvas while the studio is off. The page asks to capture its own tab, the service clicks once (a browser wants a
  click) and `services/room-recorder/browser.mjs` says yes to that one request. Clips' sound comes with the tab; microphones are mixed as before.
- If the tab can't be captured, the cameras alone go out, as they did before, and the log says `recording cameras only`.
- `tests/smoke/recorder.spec.ts` films it in the same browser in CI and counts the pictures.
- **Whose channels:** any YouTube, Facebook or LinkedIn link and stream key works, so the coverage can go to NotesApp's own pages or to the owner's own
  accounts (owner, 30 Dec 2026: "at worse we use my personal pages"). The stream keys belong to the host who goes live; the buttons are in Admin.

### Set up once, before the rehearsal (owner)

1. **Cloudflare → the domain of the media address → Caching → Cache Rules → Create rule.** When *Hostname* equals `media.notesapp.name.ng` and *URI Path*
   starts with `/live/`: **Eligible for cache**; Edge TTL **Use cache-control header if present**; Browser TTL **Respect origin TTL**. Without it every
   viewer reads the bucket itself, which costs money for each read.
2. **Rules → Transform Rules → Modify Response Header**, for the same two conditions: **Set static** `Access-Control-Allow-Origin` to `*`. The files are
   public, and one kept copy then serves every address of ours.
3. **Admin → Election coverage → Check it's ready for a crowd** shows three times Ready.
4. **Admin → Election coverage:** paste the YouTube and Facebook links that always open what's live now, save, and put the backup page's address in
   the YouTube and Facebook descriptions.
5. **GitHub → Actions → Deploy room recorder → Run workflow**, size **big**, and set the variable `RECORDER_SIZE` to `big` until the election is over. Never
   while a live is being recorded.
6. Rehearse for at least 12 hours, so a change of recording part happens while you watch.

Tests: `npm run test:crowd` (rules, and the recorder's stream with the real ffmpeg), `npm run test:crowd-server` (emulator), and the smoke test's
`/watch/sample`.
