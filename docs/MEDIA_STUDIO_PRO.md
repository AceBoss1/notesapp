# 🎥 MLS PRO by NotesApp: the plan and the owner's decisions

**Name (owner, 1 Jan 2027):** "MLS PRO by NotesApp ... brand logo remains as it is.. so in full or explanation it is still Media Live
Studio PRO by NotesApp". Short name **MLS PRO by NotesApp** (or MLS PRO where space is tight), in full **Media Live Studio PRO by
NotesApp** the first time a page names it. The several-camera mode is **MLS PRO multi-camera mode** (option A; before, it was called
Media Studio Pro). The logo stays. Past changelog entries keep the name they had. In code: `PRODUCT` and `PRODUCT_FULL`
(`components/studio/StudioShell.tsx`) and `SHOW_PRODUCT` (`lib/live-shows.ts`).

Media Studio Pro (shown in the app as **Media Live Studio PRO**, `lib/studio.ts` `PRODUCT`) grows from the studio over a #NotesApp live
([NOTES_LIVE_STUDIO.md](NOTES_LIVE_STUDIO.md)) into a product anyone can subscribe to, NotesApp member or not. The owner asked on 27 Dec 2026
("i want media studio pro to become a product even non notesapp users can subscribe to and use frequently"), approved the Phase 1
mockups and then the wedding sample screens the same day ("approved build").

## What the owner decided (27 Dec 2026)

- **Facebook, YouTube and LinkedIn are built in, with each creator's own stream key.** A key takes a minute or two to copy (YouTube Studio →
  Go live → Stream key; Facebook Live Producer → Streaming software; LinkedIn Live → event → Custom stream, which may change per event).
  "Connect with Facebook/YouTube" buttons come later, once Google and Meta review our apps. Keys are encrypted (`lib/account-crypto.ts`,
  `streamKeys/{uid}`, never readable from a browser) and only the last four characters are ever shown.
- **Up to 9 cameras on stage and 12 waiting backstage.** The producer drops anyone from backstage onto the stage; when the 9 seats are
  full, someone comes off first.
- **Any phone is a camera.** Scan a QR code, or sign a guest account in and give it to one camera. A camera-only seat sends picture and
  sound and sees nothing else of the controls. Front or back camera on every phone (built in v0.329.0).
- **Phones can produce and edit too, with fewer controls**: Preview and Take, cut or fade, saved graphics, the sound sheet, backstage and team
  chat. Designing layouts, the run of show and the full mixer stay on a laptop or tablet.
- **Same-room sound.** When most cameras are in one hall, the producer's screen decides which microphones are open, so phones next to each
  other don't feed back. Talkback (the producer speaking to camera operators) lives in the green room / tech check.
- **Sync is automatic, with a slider kept as an override.** The studio measures each camera's delay and holds the others back to match.
  iPhones and Samsungs differ by about a tenth of a second; a Wi-Fi camera is 1 to 3 seconds late, so the show waits for it.
- **A separate recording of every camera, for editing later, kept 30 days** and then deleted.
- **Suites**: Events (weddings, church, conferences), Sports (football, boxing, basketball, wrestling, each with its own scoreboard), News and
  Podcast. A suite sets the graphics, the layouts and the run of show.
- **Instant replay highlights** for the bigger subscription tiers, later.
- **One #NotesApp account behind every brand's sign-up** (CLAUDE.md, owner, 27 Dec 2026): Media Studio Pro's own front door creates a
  #NotesApp account at the same time, says so, and lets an existing #NotesApp account sign straight in.

## Viewers

The same live on a TV (cast, or the page in a smart TV's browser: the picture fills the screen, comments float and fade, the well-wishes
ticker runs along the bottom, no buttons), on a laptop (the live with likes, Share, gifts and a chat that gathers #NotesApp, Facebook and
YouTube comments) and on a phone (upright with chat under the picture, or sideways full screen).

## Phases

| Phase | What | Status |
|---|---|---|
| 1A | Front or back camera; Facebook, YouTube and any stream address with the creator's own key; the recorder sends one live to several places | v0.329.0 |
| 1A+ | **Go live with Media Studio Pro**: set a show up off air with a checklist (title, suite, graphics, camera check, where it goes out, team, sound check), preview it as a viewer, then Go on air | v0.330.0 |
| 1B | Phone cameras by QR and camera-only guest seats; 9 on stage and 12 backstage; Preview and Program for the producer, on a laptop and a phone | v0.332.0 |
| 1C | Same-room sound mode, the producer's mixer, automatic sync with a slider | v0.333.0 |
| 1D | Suites and scoreboards (Events, Sports, News, Podcast) | v0.334.0 |
| 2 | Camera names and labels (v0.335.0); comments from YouTube, ClockIt-Na, NotesCube and Facebook in one chat; talkback; per-camera recordings kept 30 days | In progress |
| 3 | Its own front door and subscriptions for people outside #NotesApp (with the one-account rule) | Later |
| 4 | Instant replay highlights for bigger tiers, "Connect with" buttons once the platforms approve | Later |

## How going out to Facebook, YouTube or a stream address works (1A)

- `lib/stream-destinations.ts` (pure): the kinds (`facebook`, `youtube`, `custom`), the platforms' ingest addresses, key and address checks
  (`cleanStreamKey`, `cleanStreamUrl`, which refuses anything but `rtmp://`/`rtmps://` on a public host), `maskKey`, `streamTarget`,
  `cleanChosenStreams` (only saved kinds, at most 3, none until ready).
- `lib/stream-destinations-server.ts`: `streamKeys/{uid}` with the key (and a custom address) encrypted, `streamsReady()` (the recorder and
  `ACCOUNT_DATA_KEY` must be set; otherwise the honest reason is shown), save, remove and `streamTargetsFor`.
- `app/api/lives/route.ts`: `GET ?streams=1`, `POST stream_key_save` / `stream_key_remove`.
- Go live (`components/lives/ProfileLive.tsx`, `components/lives/StreamChannels.tsx`): "Where it goes out" lists Facebook, YouTube and
  Custom. Choosing any turns recording on, because the recorder is what sends the live out.
- `lib/live-recording-server.ts` passes every target to the room recorder (`services/room-recorder/server.mjs`), which sends one target as
  FLV and several through ffmpeg's `tee` muxer with `onfail=ignore`, so one platform failing doesn't stop the others. **The recorder must be
  redeployed** for several targets.
- Tests: `npm run test:stream-destinations`.

## Go live with Media Studio Pro, off air (1A+)

Owner, 27 Dec 2026: "having a go live with MEDIA_STUDIO_PRO button from start will be good so one can setup important things before the
live, else many people will end up going live to see that there are lots of things to set". Sample approved the same day, with: "clockit-na
should still be able to switch to basic free version of this Media Studio Pro V2 and play their fan games or stream arcade or do solo".

- **Two ways in** at the top of Go live (`components/lives/GoLiveWays.tsx`): **Go live now**, the basic free live exactly as before (from
  ClockIt-Na it still offers Just me, Fan wars, Tap wars, a Gifting challenge and Stream a game), and **Go live with Media Studio Pro**.
- **A show** is `liveShows/{id}` (`lib/live-shows.ts`, `lib/live-shows-server.ts`), only through `/api/lives` (`show_create`, `show_save`,
  `show_delete`, `show_air`; `GET ?shows=1`, `?show=<id>`). It is the host's alone: anyone else gets "not found". Up to 10 getting ready.
- **The checklist** (`components/lives/ShowSetup.tsx`, `/lives/show/[id]`), saved as you go: title and who can watch; suite (each starts the
  graphics in its own look and never wipes what was typed); graphics (the studio's own Banners and Brand panels, with the programme picture);
  camera check (front or back); where it goes out (ClockIt-Na, NotesCube, the host's own Facebook, YouTube or stream address); team (producer,
  editor or moderator by @username, as the live's moderators with those permissions); sound check (a level meter). What isn't ready simply
  isn't used. **Preview as a viewer** shows the programme as it will go out.
- **Go on air** starts an ordinary profile live (`startProfileLive`) with the show's settings and team, then switches the studio on with the
  show's graphics (when Admin → Limits lets every host use the studio; otherwise the live starts and says the graphics are saved). Pressing it
  twice never starts a second live. Followers are told only then.
- Tests: `npm run test:live-shows` and `tests/shows/live-shows.emulator.ts` (in `npm run test:rooms-server`).

## 9 on air, 12 backstage, phone cameras and TAKE (1B)

- **A Pro live** is one that went on air from a show (`airShow` sets `pro: true`, `program: [host]`, `stageVideo: true`). It has
  `PRO_SEATS_MAX` (20) camera seats besides the host: 9 on air (`PRO_ON_AIR_MAX`) and 12 backstage. Ordinary lives are unchanged (4 + host).
- **Who receives what** (`lib/rooms.ts` `onAirOf`, `backstageOf`, `hearsFrom`): producers (the host and editors, moderators holding
  "studio") pull every seat's sound and picture; viewers, chat moderators, backstage and the recording pull only `program`. So backstage is
  neither seen nor heard until taken, and 21 cameras cost a viewer no more than 9. `canPull`, `pullsFor`, `canPullVideo`, `videoPullsFor`
  and `anyVideo` all go through it; leaving the stage takes someone off air (and ends a camera seat).
- **TAKE** (`studioStep` op `take`, "studio" permission, Pro lives only): `cleanProgram` (seats only, each once, at most 9, in order) and an
  optional layout. The producer's Preview is on their screen only (`components/studio/ProgramDesk.tsx`); backstage tiles have Add to
  preview, Put on air now and Take off air now.
- **Phone cameras by QR** (`camCode`, `camJoin`; route actions `camcode` / `camjoin`): the producer shows a code (base64url, 2 hours; a new
  one ends the old one; `components/studio/PhoneCameras.tsx` `CameraCodeSheet`). The phone opens the live with `?cam=`, signs in to
  #NotesApp (the one-account rule), and takes a camera-only seat backstage whatever the stage mode, while a seat is free; bans and teen rules
  still apply. `CameraSeat` shows only its picture, ON AIR or BACKSTAGE, the mic, front or back camera and Leave, and plays no programme sound,
  so phones in one hall don't howl.
- **Try it**: `/studio?pro=1` (StudioDemo `pro`).
- Tests: `npm run test:on-air`; `tests/shows/live-shows.emulator.ts` (Take, camera codes).

## Sound: same room, mixer and sync (1C)

- `lib/studio-mix.ts` (pure): `MixState` {hall, open, gain, offset, auto, lat}, `cleanMixPatch` (seats only, clamped, people who left
  dropped), `micLive`, `holdBack` (with Automatic on, the latest on-air camera's delay minus this one's, plus the slider, 0 to 3 s),
  `latencyFrom` (half the round trip to the relay plus about 80 ms for the camera and encoder), `latencyChanged`.
- `room.mix`, written only by `mixStep` (route action `mix`): `set` is the producer's mixer ("studio" permission, Pro lives); `lat` is a
  seated camera's own report, written only when it changes by more than 40 ms.
- Same-room: `hearsMicFrom` in `lib/rooms.ts` leaves closed microphones out of `canPull` / `pullsFor` for everyone but producers, so the
  relay never sends them to viewers (or the recording). Pictures are unaffected.
- Every screen: `RemoteAudio` plays each person at their volume (a browser plays a received stream at 100% at most, so the mixer goes 0 to
  100%); sync sets each received track's `jitterBufferTarget` (Chromium; elsewhere tracks play as they come). Each seated device reports
  its delay from its own send statistics every 20 s.
- The desk: `components/studio/SoundPanel.tsx` (the Sound tab, laptop and phone); sliders send one change when let go.
- Tests: `npm run test:studio-mix`; `tests/shows/live-shows.emulator.ts` (mixer and delay reports).

## Suites: scoreboards and the running order (1D)

- `lib/studio-score.ts` (pure): `SPORTS` (football 1 a goal, 2 halves plus extra time and penalties, clock up; basketball 1/2/3, four 10-minute
  quarters plus overtime, clock down; boxing unscored, twelve 3-minute rounds, red and blue corners; wrestling 1 to 5, three periods),
  `applyScore` (a new sport is a new board; points only as the sport scores; a new period stops and resets the clock; the server stamps the
  clock, and every screen runs it from that time), `cleanRundown` (20 segments of 40 characters).
- Both live in the studio (`StudioState.score`, `.rundown`), so every screen draws them from the room. studioStep `score` and `rundown`
  ("studio" permission, Pro lives, allowed while the studio is off to get ready). Moving the running order puts the segment on the strap's
  kicker.
- `lib/live-shows.ts`: every suite has a running order, and the four sports a `sport`. `suiteStudio` fills them in, keeping a running order
  the host wrote, and a board of the same sport.
- The picture: `Scoreboard` in `components/studio/ProgramFrame.tsx` (the top bar), styled in `program.css`. The desk:
  `components/studio/ScorePanel.tsx` (the Score tab).
- Tests: `npm run test:studio-score`; `tests/shows/live-shows.emulator.ts` (score and running order steps).

## Phase 2: the owner's answers (27 Dec 2026)

- **Camera names** (with the samples): "not every camera input needs a name below it ... viewers see it as just a camera angle, then when name is
  needed, it must have been pre-saved in banners". Built first (v0.335.0, below).
- **Comments**: "start with YouTube and build them at once. #NotesApp #ClockIt-Na #NotesCube #YouTube #Facebook". One chat with every source's
  comments; Facebook is built at the same time and switches on once Meta approves the app.
- **Recordings for each camera**: both: on the phone and uploaded after, or on our server for creators without space. Files are limited per plan
  and can be downloaded any time in the 30 days; no paid extension for now.
- **Trimming**: download only for now. Trimming a part and sending it to a standby editor is worth it, as a paid service, later.
- **Talkback**: the host, producers, editors, and camera handlers and presenters who aren't on stage.

## Camera names and labels (Phase 2, v0.335.0)

- `StudioState.tileNames`: each camera's own name strap in the picture. `airShow` sets it off for every Media Studio Pro show; the basic studio
  keeps it on. A switch in Banners → Names changes it.
- `StudioState.straps` (20 at most) and `strapCam`: names saved ahead; `{ strap: id }` puts one on screen as a name strap, `{ strap: "" }` takes it
  off. A name tied to a camera comes off when a TAKE leaves that camera out (studioStep "take").
- `room.camLabels`: the team's own label for each camera (studioStep "label", the "studio" permission), shown with when it joined on the
  backstage tiles. Viewers' screens never draw it.
- Tests: `npm run test:camera-names`; `tests/shows/live-shows.emulator.ts`.

## Comments from every platform (Phase 2, v0.336.0)

Owner, 27 Dec 2026: "start with YouTube and build them at once. #NotesApp #ClockIt-Na #NotesCube #YouTube #Facebook".

- #NotesApp, ClockIt-Na and NotesCube comments were already in one chat, each marked (`lib/live-destinations.ts` ChatSource). YouTube and
  Facebook are added as sources `youtube` and `facebook`.
- The host or a team member with the "onair" permission pastes their own live's link in Comments → **Comments from other platforms**
  (`components/studio/PlatformComments.tsx`, route `/api/lives` actions `comments_status`, `comments_connect`, `comments_sync`). It is stored
  on the room as `profile.youtube { videoId, chatId, page, next }` / `profile.facebook { videoId, since, next }`.
- Their chats ask every 8 seconds; the server (`lib/platform-comments-server.ts`) takes a short lease on the room (`next`) so several
  producers never bring a comment in twice, reads the platform, and writes each comment as a chat line with a fixed id (a hash of the
  platform's comment id), `from: "youtube:<id>"`, `src: "youtube"`. Edge rooms are told too.
- **YouTube**: needs `YOUTUBE_API_KEY` (YouTube Data API v3) in Vercel. Quota: 10,000 units a day per Google project; a chat read costs
  about 5, so a room reads at most every 8 seconds (or as YouTube's `pollingIntervalMillis` asks): about 450 reads an hour, so roughly
  4 hours of one live a day on the default quota. Ask Google for more quota before many shows use it. The first read keeps only the last
  3 minutes of backlog.
- **Facebook**: needs `FACEBOOK_LIVE_COMMENTS_TOKEN` (a Page token from a Meta app approved for live comments). Until then the card says
  "Switches on once Meta approves #NotesApp" and never shows Facebook as connected.
- A comment put on air keeps its source (`StudioComment.src`), so the card on air says "on YouTube".
- Tests: `npm run test:platform-comments`, and `tests/shows/platform-comments.emulator.ts` in `npm run test:rooms-server`.

## Talkback (Phase 2, v0.337.0)

Owner, 27 Dec 2026, on who gets talkback: "host, producers, editors and camera handlers that are not on stage, even presenters that are
not on stage".

- The team (`lib/talkback.ts` teamOf): the host, everyone with a seat (on air or backstage) and everyone with a role, on stage or not.
  Producers: the host and the studio role (`producesShow`).
- **Voice**: each talker's own second relay track (`talkup`, stored as `talk` in their relay record, named `<uid>-talk-…`). It goes up
  once and carries silence until Talk is pressed. `room.talk[uid] = { to, at }` says who it is for while pressed (route action `talk`,
  ops `on` / `off`). Only those people may pull it (`pull { talk: true }`, `canPullTalk`), only while it's there (at most a minute if
  never let go). Viewers and the recorder pull microphones only, so it never reaches the programme, the recording or YouTube/Facebook.
  A producer talks to "all" or chosen people; anyone else in the team always reaches the producers ("Hold to answer"). While someone
  talks back, their own on-air microphone is muted on their device.
- **Cues** (ops `cue` / `ack`): `room.cues[uid] = { text, by, at, ack? }`. Big yellow text on the camera's screen until Got it, or 20
  seconds. They need no earphones (phones on speaker in a hall).
- Phone-to-phone lives: cues only; talking needs the relay.
- Screens: `components/studio/TalkbackPanel.tsx` (producers' Talkback tab), `components/studio/TalkbackOverlay.tsx` (everyone else in
  the team, including camera seats). The try-out (/studio?pro=1) has both.
- Tests: `npm run test:talkback`; `tests/shows/talkback.emulator.ts` in `npm run test:rooms-server`.

## Every camera's recording (Phase 2, v0.338.0)

Owner, 27 Dec 2026: both ways ("creators with not enough space can opt to use our server"), limited per plan, download within 30 days with
no extension for now, download only (trim-and-send to an editor later, as a paid service).

- **Switch:** `communityRooms/{id}.camRec = { on, where: "server" | "phone", at, by }`, set by producers (`producesShow`) in the Camera
  files tab (`components/studio/CameraFilesPanel.tsx`) through `POST /api/community/rooms { action: "camrec", op: "set" }`.
- **Phone:** `components/studio/useCameraRecorder.ts` runs MediaRecorder on the camera's own stream (6 Mbps, no graphics) while it's on.
  - `server`: pieces of 8 MiB or more; for each, `op: "part"` returns a 15-minute signed UploadPart address and the phone PUTs straight to
    the private bucket (nothing passes through our functions). `op: "done"` lists the parts the bucket holds and completes the upload.
  - `phone`: written to the browser's private storage (OPFS) where it can, else memory; "Save it to this phone" when it stops.
- **Records:** `cameraRecordings/{recId}` (`lib/camera-recordings.ts` CamRecDoc), key `camrecs/{roomId}/{recId}.webm|mp4` in
  R2_PRIVATE_BUCKET. Producers list them (`op: "list"`, no keys) and download with an hour-long signed address (`op: "url"`).
- **Space:** plan limit `studioCameraFilesGB` (Admin → Limits; 5 / 10 / 25 / 50 / 100 GB a show), checked at start and on every piece.
- **30 days:** `keepUntil = endedAt + 30 days`; the daily job (`app/api/cron/reminders`, job "camera-recordings") deletes due files and
  closes recordings left open for 12 hours (a phone that died).
- **After the show:** `/studio/recordings/{roomId}`.
- **Setup:** the private bucket needs a CORS rule allowing `PUT` from our site's origins, or phones'
  pieces are refused.
- **Tests:** `npm run test:camera-recordings`; `tests/shows/camera-recordings.emulator.ts` in `test:rooms-server`.

## Callers, the waiting line and reporters (Phase 2, v0.340.0)

Owner, 30 Dec 2026: "host need to be able to allow call ins", a reserve waiting line bigger than backstage, situation updates to the
producer, reporters called up from NotesChat groups, private links for chosen volunteers "with different access everywhere", and a drone's
picture without its marks. Samples approved the same day ("Build it"). First used for the elections of 16 January and 6 February 2027.

- **Rules** in `lib/studio-crew.ts` (pure, client-safe); **server** in `lib/studio-crew-server.ts`, only through `/api/studio/crew`.
  Browsers can't read or write any of it (firestore.rules): `studioCrewLinks/{code}`, `studioCrew/{hostUid}_{uid}`,
  `studioCrewGroups/{hostUid}`, `communityRooms/{id}/line/{uid}`, `communityRooms/{id}/updates/{id}` (the last two go with the live).
- **On the room doc:** `line { open, n, at }`, `callers[uid] { want, place, at }`, `inputs[seat] { owner, kind, label, at }`.
- **The line:** up to 500, longest waiting first; `line_up` gives a seat backstage (`moveStage`, why "line"). Nobody goes straight on air.
- **Call up** writes a `calls/{id}` with `show` (the live's id), so CallManager and the push notification ring as for a call. There is no
  phone-to-phone connection: answering opens `/live/{id}?up={callId}`. Only the host's team, or people in this line, can be rung.
- **Links:** Updates only, Reporter, State lead and Producer (these two for one person, always approved). People, days, approval, a NotesChat group to put them in.
  Withdrawing works at once. Linking a group posts a link in it that only its members can use, so nobody is rung who didn't agree.
  Approved producers become moderators with the studio role when the show goes on air (`airShow`).
- **Input feeds** are extra seats owned by an account (`<uid>-<hex>`), each with its own small relay connection
  (`components/studio/input-link.ts`), at most 6 a live; a feed whose device went quiet for 3 minutes gives its seat back. The crop is done
  on the producer's computer (MediaStreamTrackProcessor, or a canvas), so what's outside the frame never leaves it.
- **Phones:** Android and iPhone don't let a web page take a phone call's own sound, so a spare phone listens beside the loudspeaker.
- **WhatsApp** has no way to ring or read a WhatsApp group from here; a call is answered in WhatsApp Web and its tab shared.
- **Video minutes:** every feed and caller with video counts towards the live's video minutes, like a camera.
- **Screens:** `CallersPanel`, `CrewManager` (/studio/team, the Team step, a sheet in the studio), `CrewJoin` (/studio/join/{code}), `CallIn`,
  `CallPhone` (/studio/device/{id}), `InputFeeds`; to try with sample people: /studio/callers and /studio?pro=1.
- See also "Safety", "The election reporter's badge", "Standby guests" and "Saved moments" below (v0.344.0).
- **Tests:** `npm run test:studio-crew`, `npm run test:studio-crew-server`, and the smoke test opens the screens and keeps pictures.

## State leads (v0.347.0)

Owner, 30 Dec 2026: "Build ... state leads" (planned since "We just need to have a wide range of volunteers with different access everywhere").

- **Access** `lead`, with `leads` (one of `NIGERIAN_STATES`) on the link and on the member. One person to a link, always approved by the host;
  the host can also make a team member a lead under Change on /studio/team. A state can have more than one lead.
- **The desk** `/studio/state/{live}` (`components/studio/StateDesk.tsx`), opened from their link while the show is live; made for a phone.
  Server `lib/studio-lead-server.ts`, through `/api/studio/crew`: GET `view=lead`, POST `lead_call`, `lead_pick`, `lead_update`, `lead_quiet`.
  Every step reads the member again, so taking someone out closes the desk at once.
- **They see one state:** `line.region`, `updates.region` and `studioCrew.state` equal to theirs, and safety rows of that state without the
  hidden seat. `region` is what the person said with their safety answers, else the state they joined with. A viewer who calls in without the
  safety questions has no region, so only producers see them.
- **They bring people to the line, never backstage.** A lead's ring is `callUp(..., lead)`: the entry carries `viaLead`, so `calledUp` is false
  and answering puts them in the waiting line. It doesn't work while the line is closed. Near violence it stays silent, as a producer's does.
- **Put forward:** `line/{uid}.pick { by, name, state, note, at }` with `picked: true`, and `updates/{id}.pick`. Producers' lists sort by safety,
  then picks, then the longest waiting; a pick far down the line is still loaded.
- **Danger** also pushes to the state's leads (no name, no place). Only a producer can mark it Seen.
- **Tests:** `npm run test:studio-crew`, `npm run test:studio-leads-server`.

## A drone without a laptop (v0.349.0)

Owner, 30 Dec 2026: "Build ... drones without laptop" (asked first on 30 Dec: "just captured flight imagery, without drone screen marks").
A phone's browser can't share its screen, so a screen-sharing app on the flying phone does it. The one the page sets up is Larix Screencaster
(Android and iPhone; it sends WHIP; the free version stops after 5 minutes at a time, paid 9.99 US dollars a month in the App Store, seen
30 Dec 2026). Any app that sends WHIP works.

- **Adding it:** Add feed, "A drone or a phone's screen, no laptop" (`InputKind` "phone", host and producers only). It takes a seat backstage,
  with a key in `studioFeedKeys/{key}` `{ room, seat, at }` (server-only; no rule opens it, so nothing to deploy). The QR code opens
  `/studio/feed/{key}` (`components/studio/FeedPhone.tsx`), which needs no account.
- **Sending:** the app POSTs its offer to `/api/studio/whip` with the key as the Bearer token (or in the path). `lib/whip.ts` takes H.265 and
  AV1 out of the offer (not every phone plays them) and writes our camera limit into the answer; `lib/studio-feeds-server.ts` passes it to
  Cloudflare through `relayStep` "video", with every check a camera has. Sound that comes with it is accepted so the app connects, never
  recorded on the room, so nobody can receive it. Starting again with the same key takes the place of the last picture.
- **Is it still there?** The app sends us nothing after the start. Each producer's studio calls `feed_check` every 20 seconds; the server asks
  Cloudflare (`relayClient.alive`, GET session) at most every 15 seconds per feed, brings the picture down when it stopped, and keeps the seat.
  With no producer's studio open, the feed leaves the programme after a minute, like any device that goes quiet.
- **The frame:** the app can't trim, so `inputs.{seat}.crop` is applied wherever the feed is drawn (`components/studio/CutVideo.tsx`): viewers,
  guests without an account, Preview, the recorder (so also YouTube, Facebook and the recording) and saved moments. What reaches a viewer's
  phone is still the whole picture; only the part inside is shown. Don't use it to hide something private.
- **The end:** ending the live, removing the feed or making a new code ends the key and cuts the picture.
- **Cost:** as any camera: Cloudflare bills what goes out to viewers (first 1,000 GB a month free, then 0.05 US dollars a GB, seen 30 Dec 2026).
- **A DJI drone** (v0.350.0): `InputKind` "dji", the same feed with a key of 12 letters and an RTMP address on our own server, offered only while
  that server is on: docs/DRONE_FEED_SERVER.md.
- **Not tried:** a real drone, and Larix against the real Cloudflare. Rehearse with the phone that will fly.
- **Tests:** `npm run test:studio-feeds`, `npm run test:studio-feeds-server`.

## Picture sizes and the quarter inset (v0.352.0)

720p from every camera in an approved live, each camera's size backstage, the Quarter inset layout, and the switch that puts all viewers on 480p:
docs/PICTURE_SIZE.md.

## Screens and OBS (v0.353.0)

The finished picture by a private link, for an event's LED screen, a viewing centre or OBS: docs/EVENT_SCREEN.md.

## Safety (v0.344.0)

Owner, 30 Dec 2026: "Elections in Nigeria do have violence so easy prompt on the backstage and reserve to make producers know where is heavy
violence, whether they are safe to open camera openly or disguise, whether they can patch in audio". Sample approved the same day.

- **Rules** `lib/studio-safety.ts`, **server** `lib/studio-safety-server.ts` and the Safety part of `lib/studio-crew-server.ts`, **screens**
  `components/studio/Safety.tsx`. The host or a producer switches the questions on for a live (`room.line.safety`).
- **Answers are in `communityRooms/{id}/safety/{uid}`**, which no browser can read, and go with the live. The room's own document, which every
  viewer's app reads, never says who answered, who is in danger or whose a hidden seat is. `line.at` changes so producers look again.
- **Enforced on the server:** a camera or microphone someone said isn't safe is refused at the relay (`safeToSend`), and taken down if it's up.
- **Hidden:** an input seat `h-<12 hex>` of kind "hidden" with no owner and the name "Reporter in <state>". Someone already up under their own
  name comes off first. Their account stays among the viewers. Their voice isn't changed, and their screen says so.
- **I'm in danger:** off air on the phone first, then on the server, then a push to the producers with no name or place in it. The app keeps
  trying until it gets through. We never call the emergency services for anyone.
- **Silence:** near violence, with sound not safe, or in danger, `callUp` writes no call and sends no push; the person's screen says a producer
  wants them. Their phone plays none of the show's sound.

## The election reporter's badge (v0.344.0)

- **Rules** `lib/election-badge.ts`, **server** `lib/election-badge-server.ts`, `electionReporters/{uid}` (server-only: pass or fail, never an ID number).
- Needs both: an identity check that passed (Dojah's personal widget, the same one as the gold badge; the result comes to
  `app/api/dojah/webhook`) and approval as a reporter or producer by a host on Admin's election list (docs/ELECTION_COVERAGE.md), with the list
  switched on. People on standby (presenters, commentators, party representatives) never wear it.
- **Each check costs money**, so only approved people can start one, at most 3 times. Nobody starts one for them.
- `room.callers[uid].badge` shows it on the picture. From 7 February 2027 the person can show it on their profile (`users/{uid}.electionReporter`,
  server-written), if they took part (`tookPart`: put on air, or an update shown).
- Until then shows and volunteers' links use notesapp.name.ng (`showDomain`; owner: "Use notesapp.name.ng during the #NigeriaDecides2027 more").

## Standby guests (v0.344.0)

- **Rules** `lib/studio-standby.ts`, **server** `lib/studio-standby-server.ts`, **screen** `components/studio/StandbyPanel.tsx`. The part in the show is
  `studioCrew.standby { role, party, topic }`, set by the host on the team page.
- **Time on air** is in `studioAir/{hostUid}_{uid}`: seconds for each Lagos day, counted by `countAir` after every change to who is on air. It reads
  the room as it stands, so a repeated call counts nothing twice.
- The tab reminds producers to keep party guests off air on 15 and 16 January and 5 and 6 February 2027 (the 24 hours before voting, and voting day).

## Saved moments and quiet hours (v0.344.0)

- **Rules** `lib/studio-moments.ts`, **server** `lib/studio-moments-server.ts` (`studioMoments/{id}`, `studioQuiet/{hostUid}`), **screen**
  `components/studio/MomentsPanel.tsx`. The marker's own browser keeps the chosen camera rolling (`moment-roller.ts`: two recorders in turns) and
  cuts the kept part out without re-encoding (`lib/webm-cut.ts`, which also writes the length and index that browsers leave out).
- The file is the producer's own studio upload, at an address nobody can guess. A picture is kept only in a recorded live, from people who agreed.
  Deleted after 30 days by the daily job.
- **Quiet hours** put a `reel` on the studio object with its start time. Every screen works out what is playing (`reelAt`), so nobody has to stay
  at the desk. It never shows without "Recorded earlier". Taking a camera ends it.
- **What goes out** (YouTube, Facebook, the crowd page) is filmed from the same `ProgramFrame` (app/rooms/record), so the reel, our badge and the
  reporter's badge are there too, and the stage's microphones are off while a reel plays. Where the recorder can't film the page and sends
  the cameras alone, they aren't. Guests on `/live/{id}` without an account see the cameras only.
- **Tests:** `npm run test:studio-safety`, `test:studio-safety-server`, `test:studio-moments`, `test:studio-moments-server`.
