# NotesCube Live

Owner, 3 Dec 2026: "build the Live features on that branch". A NotesCube live is a Notes Live room. There is no second live system.

Going out to Facebook, YouTube or any stream address with the host's own key, and the Media Studio Pro plan: [MEDIA_STUDIO_PRO.md](MEDIA_STUDIO_PRO.md).

## Going live

- **Go live** in NotesCube Studio (`components/cube/CubeGoLive.tsx`) opens Notes Live's setup on the main site (`/lives/start?to=cube`). NotesCube is already ticked.
- **Where it goes out** in the setup (`components/lives/ProfileLive.tsx`):
  - **#NotesApp:** always.
  - **ClockIt-Na:** ticked by default; the creator can untick it (Adams, 19 Dec 2026). See "ClockIt-Na" below.
  - **NotesCube:** only for an Everyone live, because NotesCube is public. Choosing Followers or Subscribers unticks it. The server refuses it too (`lib/profile-lives-server.ts`).
  - **LinkedIn:** greyed out with "Not connected" until the settings below exist. The server ignores it until then (`cleanDestinations`, `linkedinLiveStatus`).
- The room keeps the choice in `room.profile.cube`, `room.profile.clockit` (false only when unticked; missing on older rooms, which count
  as on) and `room.profile.linkedin = { postUrn?, since? }`.

## On NotesCube

- `GET /api/cube/live` (`lib/cube/live-server.ts`) lists the lives sent to NotesCube that are on now, busiest first.
  - Each live must be Everyone. Hosts kept off lists or suspended are left out.
  - The list is cached for 15 seconds.
- `components/cube/CubeLive.tsx` provides:
  - the **Live now** row on Home (Home tab, no category);
  - the red **LIVE** ring on the channel picture on video cards and on the channel page, which opens the live;
  - **Watch live** on the channel;
  - the live page `/cube/live/<id>` (`cube.<domain>/live/<id>`, see `middleware.ts`).
- The live page uses Notes Live's own pieces:
  - Members get `StartSlide`, which gives the lobby checks, then `RoomScreen`.
  - Guests get `GuestLive`.

## One chat, marked by source

- `lib/live-destinations.ts`
  - A line typed on NotesCube is sent with `src: "cube"`.
  - The server keeps the mark only in a live that goes out to NotesCube (`acceptedSource`, used by `sendRoomChat` and the live-rooms batch ingest).
  - A browser can never send `src: "linkedin"`.
- `components/lives/SourceMark.tsx` draws the badge in the Studio chat and the feed player. Badges show only when a live goes out to more than #NotesApp.
- **LinkedIn comments**
  - The host's room calls `POST /api/lives { action: "linkedin_sync", id }` every 10 seconds.
  - `lib/linkedin-live-server.ts` then reads the LinkedIn post's comments with our token. It writes the new ones as chat lines with `src: "linkedin"` and `from: "linkedin:<id>"`. These lines have no gift or profile actions.

## ClockIt-Na

Adams, 19 Dec 2026: "Where it goes out should also include ClockIt-Na ... by default except a creator unchecked it ... that same live should
be seen on ClockIt-Na simultaneously as seen on Cube and notesapp. But when it ends, if recording and replay is enabled it would be saved on
Cube and every other place gets maybe a highlight and a view full live on Cube link at the end of the highlight playing."

- **Going live from ClockIt-Na:** the 🔴 Go live ring in ClockIt-Na's Live now row and LIVE in the ClockIt-Na studio open the same setup
  (`/lives/start?from=clockit`), with ClockIt-Na ticked.
- **Showing there:** ClockIt-Na's Live now row lists the Everyone lives on now whose host left ClockIt-Na ticked (`LiveCard.clockit`), and a
  creator's ClockIt-Na videos (`?u=`) show "Join the live" while they're live. It is the same live, at the same time.
- **Comments marked ClockIt-Na:** links from ClockIt-Na into a live are `/live/<id>?via=clockit` (`clockitLiveHref`). In that page the
  browser sends its lines with `src: "clockit"` (`clientChatSource`); the server keeps the mark only in a live on ClockIt-Na
  (`acceptedSource`), and the live-rooms worker passes it through. Marks show once a live chose ClockIt-Na (`profile.clockit: true`).
- **Highlights** (`lib/live-highlights.ts`, `lib/live-highlights-server.ts`):
  1. When a recorded live on ClockIt-Na ends, `endRoom` keeps how busy its chat was per 10 seconds (`room.highlightMarks`: lines,
     gifts and bursts count, joins don't) before the chat is deleted.
  2. Its replay is saved to NotesCube as before (`replayToCube`: a NotesCube live, or a public replay the host publishes), marked
     `highlightDue`. Voice-only lives (NotesCube audio) get no highlight: there is no picture to clip.
  3. The cron (job `liveHighlights`) waits until that NotesCube video is **public and published** (the highlight links to it), then cuts
     45 seconds from it with Cloudflare Stream's clip API, starting 10 seconds before the busiest stretch (a stretch near the start when
     nothing was kept), and posts the clip as the host's own Media video with `fullLive`. A private replay not published within 14 days
     is let go.
  4. Media videos are what ClockIt-Na plays and what the feed shows under ClockIt-Na, so the highlight is in both after Media's usual
     steps (Stream ready, the AI content checks). It doesn't use the host's weekly Media videos. ClockIt-Na shows "🔴 Highlight from a live ·
     Watch the full live on NotesCube" under the caption, and when the clip ends that link stays up for 6 seconds before the next video.
  5. Removing the NotesCube video (studio Delete, or unpublishing a public replay) takes the highlight down too.
- **Approximate:** the busiest stretch is judged from chat times, and the recording starts a few seconds after the room, so the clip can
  be a few seconds off the moment people reacted to. Lives that ended before this release, and lives where ClockIt-Na was unticked, get no
  highlight.

## LinkedIn: switched off until it's set up

Nothing claims LinkedIn is connected until these settings exist (admin settings, group "Live recording"):

| Setting | What |
| --- | --- |
| `LINKEDIN_LIVE_STREAM_URL` | LinkedIn Live's RTMP(S) address for the page's live event |
| `LINKEDIN_LIVE_STREAM_KEY` | its stream key (secret) |
| `LINKEDIN_LIVE_COMMENTS_TOKEN` | a Community Management API token that can read the post's comments (secret); without it the picture goes out but comments don't come in |

The recorder must also be set up (`RECORDER_URL`, `RECORDER_SECRET`).

The recorder (`services/room-recorder`) films the room for the replay. It also sends the same picture to LinkedIn with ffmpeg. It logs the address only in redacted form. For that reason, a LinkedIn live is always recorded, and the setup says so.

## Replays become NotesCube videos

When a NotesCube live's recording is ready, `replayToCube` (`lib/live-recording-server.ts`) runs. It is called by the recorder's finalize and retried by the recordings cron for two days. It does three things:

1. Copies the stage video to Cloudflare Stream with **public** playback and the host's NotesApp mark.
2. Creates a **private** `cubeVideos` doc in the host's studio, with status `processing` and `fromLive: { roomId, rid }`.
3. Stores `cubeVideoId` on the recording. This is claimed in a transaction, so the replay is copied only once. A failed copy releases the claim.

A voice-only live (no camera was ever up, `hadVideo` false) is saved as NotesCube **audio** instead (owner, 3 Dec 2026: "save voice only replays as audio"):

- The recording's sound file is copied from the private bucket to the public one (`RecordingStore.copyToPublic`, an R2 server-side copy), at `cube/audio/<uid>/<id>.mp3`.
- It is an **MP3**, so it plays on every phone, older iPhones included ("convert voice on older iPhones to MP3"). For a live sent to NotesCube the app asks the recorder for `mp3: true`; the recorder pipes the sound-only WebM into a second ffmpeg as it records and uploads the MP3 as its own file (`mp3`, `recordings/<rid>/audio.mp3`), its last chunk before the recording is finalized. If the MP3 is missing (ffmpeg failed), the WebM sound is used instead, at `<id>.webm`.
- The doc has `kind: "audio"` and is `ready` at once, still private. Nothing goes to Stream.
- Its cover is the live's poster, else the host's picture, else the NotesCube icon. The host can change it in the studio.
- A voice-only recording with no sound file is skipped.

It never runs for:

- paid lives kept for safety only;
- a live with a teen on stage;
- a host who is in teen mode, kept off lists or suspended.

The host's live summary links to the video in the studio. The host publishes it there, and the usual content checks run at that point.

## Tests

- `npm run test:cube-live` covers the pure rules.
- `npm run test:cube-live-server` (emulator) covers:
  - destinations, including the honest LinkedIn off state;
  - the Live now list;
  - LinkedIn comment sync with a stand-in fetch;
  - replays to NotesCube, including the once-only rule, the refusals and retry after failure.
