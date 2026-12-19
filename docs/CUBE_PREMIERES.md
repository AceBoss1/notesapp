# NotesCube premieres and scheduled lives

Asked for by Adams on 19 Dec 2026: "one should be able to schedule a live with a cover image and link is generated for the live so people
can start liking commenting sharing and subscribing to the live. Same also a movie or video, one can schedule a video drop date like a
premiere whereby they upload their movie or series or video with covers and links are generated so people can start engagement".

Code: `lib/cube/upcoming-server.ts` (server), `lib/cube/rules.ts` (`premiereWaiting`, `liveStateOf`, `comingUp`, `cleanStartsAt`),
`components/cube/CubeUpcoming.tsx` (the watch page's stage and the Coming up rows), `components/cube/CubeScheduleLive.tsx` (scheduling and
managing a live), `components/cube/CubeVideoDetails.tsx` (Premiere at a set time). Tests: `tests/cube/upcoming.emulator.ts`, and groups in
`tests/cube/cube.test.ts` and `tests/cube/cube-ui.test.ts`.

## How it works

Both are `cubeVideos` documents with `startsAt`, so the watch page and everything on it (like, comment, share, gift, Subscribe) works from
the moment one is scheduled.

- **Premiere.** A finished video or audio, published with a time (Publish → When it goes out → Premiere at a set time). The usual content
  checks run then. It needs its own cover (a Stream frame would give its player address away early) and is public or unlisted.
  `publishedAt` is set to `startsAt`, so it lands in Latest at its time. Until then its page shows the cover and a countdown, nothing
  plays (`toView` drops the player), and it stays out of the feeds, search and channel lists (`listable`). The creator can move it or
  Release now from the video's page in the Studio. A series is premiered one episode at a time.
- **Scheduled live.** Studio → Schedule a live (or Go live → Schedule a free live): a title, words, a cover, a time, public or unlisted.
  Whoever may go live on #NotesApp may schedule one (`goLiveCheck`). From 15 minutes before its time, Go live now opens Notes Live with
  `?to=cube&scheduled=<id>`; `startProfileLive` makes it an Everyone live sent to NotesCube, with the cover as its poster, and links the
  room to the page (`liveRoomId`). The page then shows Join the live, and after it ends Watch the replay when the replay is on NotesCube
  and the viewer may watch it. A live never started counts as missed 6 hours after its time.
- **Times.** 15 minutes to 180 days ahead, to the minute. Pages show the viewer's own clock; bells and share cards say WAT.

## Who hears what

| When | Who | How |
| --- | --- | --- |
| It is scheduled (public) | Subscribers with the bell on | Bell |
| About an hour before (only if scheduled more than 75 minutes ahead) | People who tapped Remind me | Bell |
| In the 15 minutes before (premiere) / until the host goes live (live) | Remind me, and for a public premiere bell subscribers | Bell and push |
| The host goes live | Their followers (as any live), and Remind me people who don't follow them | Bell and push |
| It is moved | Remind me | Bell |

The bells come from the 15-minute reminders job (`app/api/cron/reminders`, job `cubeUpcoming`), once each per time.

Signed-out visitors see the page, the countdown and can share; liking, commenting, Remind me and subscribing ask them to sign in.

## Data

- `cubeVideos/{id}`: `startsAt`, `scheduledAt`, `reminders`, `kind: "live"`, `liveRoomId`, `liveStartedAt`; internal `hourBelled`, `soonBelled`.
- `cubeReminders/{uid}_{videoId}`: `{ uid, videoId, at }`. Server only (firestore.rules).
- Index: `cubeVideos` `channelUid` + `startsAt` (a channel's and my subscriptions' Coming up; reads without it until it is deployed).
