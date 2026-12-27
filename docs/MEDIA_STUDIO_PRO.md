# 🎥 Media Studio Pro: the plan and the owner's decisions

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
| 1B | Phone cameras by QR and camera-only guest seats; 9 on stage and 12 backstage; Preview and Program for the producer, on a laptop and a phone | Next |
| 1C | Same-room sound mode, the producer's mixer, automatic sync with a slider | After 1B |
| 1D | Suites and scoreboards (Events, Sports, News, Podcast) | After 1C |
| 2 | Per-camera recordings kept 30 days, talkback, comments from Facebook and YouTube in the chat | Later |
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
