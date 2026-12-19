# 🔴 Go live from your profile

A free live straight from a member's profile: no ticket and no community. It runs on the rooms that community lives and paid lives already
use (`lib/rooms-server.ts`): audio, video through the relay, the poster, chat, gifts, the stage (Solo / Approve / Open), recording and
replays. The owner approved the six mockups as drawn (7 Nov 2026) and it was built in v0.152.0 (branch `push/golive-profile`).

## Who can start one, and who can join

- **Starting a live** (the 🔴 Go live button, and the server when a live is opened): **every member** since v0.255.0 (owner, 18 Dec
  2026: "we need to enable going live for everyone"), from their profile, ClockIt-Na and NotesCube. The server checks `goLiveCheck`
  (`lib/profile-lives-server.ts`): never a suspended, teen-mode or child account, or one Trust & safety stopped from going live
  (`liveBlocks/{uid}`); a team account on the **staff test pass** always may (and skips the live limits, as before); everyone else may
  while Admin → Limits → Audio rooms → **Go live** (`goLiveEveryone`, on by default) is on. Off puts it back to the team on the pass.
  Members' lives keep the usual live limits (listener cap, video minutes per live, recording by plan). Before v0.255.0 only team accounts
  on the pass could start one (owner, 7 Nov 2026: "the gate is to stop non-team members from starting a live").
- **Joining:** anyone can join a live its host made public (Everyone). Followers-only and subscribers-only lives are for those people.
  Signed-out visitors can watch a public live and are asked to sign in to chat or send a gift (built in v0.193.0, `docs/GUEST_LIVES.md`).
- Paid lives (`/lives`) and community rooms are not changed by this gate.

## What already shipped (v0.151.0, PR #304)

- 🔴 Go live on the profile (Media tab), in the Media studio (Lives & replays) and in the account menu, for the team while the pass is on.
- `/lives/start`: a paid live (Schedule a paid live, and the host's scheduled ones), or a room in any community the member owns, runs or
  moderates (`?start=room` opens the community's Start a room form).

## The mockups

The six screens, also as one sheet: [all-screens.webp](mockups/go-live/all-screens.webp) (HTML source: [mockups.html](mockups/go-live/mockups.html)).

### 1. Tap 🔴 Go live on your profile
![Choose how to go live](mockups/go-live/1-choose.webp)

A choice sheet: **Go live now · free** (new), **Schedule a paid live**, or **A room in your community** (listing the ones they run).

### 2. Set up in one screen
![Set up](mockups/go-live/2-set-up.webp)

Camera preview behind. A title; **who can watch** (Everyone, Followers, Subscribers); the **stage** choice (Solo, Approve, Open); **Tell my
followers** (a bell); **Gifts** on or off; **Record for a replay** (everyone in the live is told). Then **Go live**. While the team test
runs, a line shows when the pass ends.

### 3. You're live (host)
![Host view](mockups/go-live/3-host-live.webp)

LIVE, the time and the viewer count at the top, **End** on the right. Stage seats down the side (+ invites someone). Gifts burst over the
video (the Cricova Champagne video plays for that gift). Raised hands show in the chat with **Let up**. Mic, camera, hand queue and settings
on the rail.

### 4. How people find it
![How people find it](mockups/go-live/4-how-people-find-it.webp)

Followers get a bell (if the host left it on). A red **LIVE** ring on the host's picture in the Moments strip and on their profile, with
**Join the live** and the number watching. Public lives also show under Explore → Live now.

### 5. Watching
![Viewer view](mockups/go-live/5-viewer.webp)

Follow from inside the live, chat, send a gift, ✋ ask to come on stage (or tap an empty seat if the host chose Open), share the link, or
report.

### 6. When the host ends it
![Summary](mockups/go-live/6-summary.webp)

A summary: people who joined, the peak, gifts (and the top gifters) and new followers. If it was recorded: **Publish replay** to the Media
(Lives & replays) or **Keep private**. Gifts reach earnings with the usual hold.

## Not in the first version

A live together with another creator (split screen), live shopping, and scheduling a free live ahead. Each can come later.

## Built (v0.152.0)

- Server: `lib/profile-lives-server.ts` (start, followers' bell, Live now, a profile's live, the lobby, the summary); rooms-server
  `mayEnter` and `startProfileRoom`; `GET/POST /api/lives`. Tests: `test:profile-lives-server`.
- Screens: the setup on `/lives/start` (screen 2, defaults Everyone and recording off, as drawn), the room (screen 3/5, with Follow), Live
  now on the feed and Explore and Join the live on profiles (screen 4), `/live/[id]` (the lobby), the summary (screen 6).
- Owner steps: deploy the Firestore indexes (`firebase deploy --only firestore:indexes`, for new followers in the summary); switch the staff
  test pass on to try it.
- Differences from the mockups: signed-out visitors were asked to sign in before joining (rooms are read by signed-in members only; since
  v0.193.0 they can watch as guests, `docs/GUEST_LIVES.md`); the
  LIVE ring sits in a Live now row just above the Moments strip rather than inside it.

## Notes Live Studio (v0.177.0)

Broadcast graphics over a live (logo, lower third, ticker, comments on air, clips): see [NOTES_LIVE_STUDIO.md](NOTES_LIVE_STUDIO.md).
The host switches it on from **🎬 Studio** in the room.

## Notes Live, TikTok style (owner, 21 Nov 2026: "I need it to look like tiktok using old live")

`/lives` is now a full-screen vertical feed of the public profile lives on now (`GET /api/lives?live_now=1`), one per screen, swiped
(or arrow keys / the wheel on a computer, where it's a centred 9:16 column). `/live/<id>` opens the same feed at that live. Paid lives
moved to `/lives/paid`; a paid live's own page is still `/lives/<id>`.

- `components/lives/LiveFeed.tsx`: the feed. Only the live in view is joined (after it has been in view for 350 ms), so only it plays
  sound; scrolling past leaves the room. The end of the feed (and the empty feed) lists paid lives coming up and 🔴 Go live for whoever
  may start one (`useGoLive`, the same check as before).
- `components/lives/LivePlayer.tsx`: the look only (host, LIVE and the count, Follow, the viewers, comments rising over the video,
  Add comment…, the action column, double-tap hearts, the gift and share buttons).
- The room is still the old live: `RoomScreen` (skin `"feed"`) draws the player for viewers; the host, speakers, moderators and anyone
  invited up get the classic room, and so does a viewer who taps **Full room view** (with **Back to Notes Live**). Studio lives show the
  programme inside the player. People without an account get `GuestLive` (feed), which starts watching as the live snaps into view, where
  the host allows guests.
- Your own live is never joined by scrolling past it: one tap (**Back to your live**) opens it.

## Open to everyone (v0.255.0, owner 18 Dec 2026)

"People can go live from profile, ClockIt-Na, NotesCube and it would be viewed from those places including feed, fyp, explore, NotesLive."

- **Going live from:** the profile (Media tab), the Media studio and the account menu (as before); **ClockIt-Na** (🔴 Go live first in the
  Live row under the tabs, and **LIVE** beside Record and Upload in the studio, both open `/lives/start?from=clockit`); **NotesCube**
  (Go live in the studio, `/lives/start?to=cube`, as before, now shown to every member).
- **Watching from:** the profile (Join the live), the Feed (Live now above the tabs, For you included), Explore (Live now), Notes Live
  (`/lives`), **ClockIt-Na** (the Live row under For you, Following and Trending; on one creator's videos, Join the live when they're
  live; `components/clockit/ClockitLive.tsx`) and **NotesCube** (Live now: lives sent to NotesCube first, then every other public live,
  `lib/cube/live-server.ts`).
- **Safety:** 🚩 **Report this live** in the Notes Live player's ⋯ menu (a person report on the host, into Admin → Reports); the host
  and moderators remove people as before; Admin → Content → Notes Live → **Lives on now** (Trust & safety, Product) lists every profile
  live on now with **End live** and **Stop going live**, and the members who can't go live with **Allow again**
  (`lib/live-safety-server.ts`, `GET/POST /api/admin/lives`; `liveBlocks` and `liveSafetyLog` are server-only: no rule, so clients
  can't touch them). Teen-mode and child accounts can watch but never go live. The setup shows a line on the content rules.
- Picture-in-picture and full screen for lives are their own build.

## Replays everywhere (v0.262.0, owner 18 Dec 2026: "Yes, add them")

Recording stays the host's choice (off unless they switch it on; everyone in the live is told). What changed is where published replays show:

- **Feed:** a Replays row under Live now (the newest listed replays, the Explore → Replays list), `components/replays/ReplaysStrip.tsx`.
- **ClockIt-Na:** the newest replays after the lives in the Live row under the tabs (`components/clockit/ClockitLive.tsx`).
- **NotesCube:** a **public** replay of a profile live open to Everyone is saved to the host's NotesCube channel as a public video
  (`replayToCube` with `replayId`, `lib/live-recording-server.ts`) and published by the cron as soon as Stream has it ready
  (`lib/cube/replays-server.ts`, job `cubeReplays`), through the studio's own publish, so the content checks and the subscribers' bell
  work as for any upload. Unpublishing the replay takes the NotesCube copy down. A live already sent to NotesCube keeps its own private
  NotesCube copy as before (not made twice). Subscribers-only, community and paid-live replays never go to NotesCube. A NotesCube video
  replay is a second Stream copy (public playback with the host's mark), so Stream minutes stored roughly double for those replays.
