# A live's picture on one screen: an event's LED screen, viewing centres and OBS (v0.353.0)

Owner, 30 Dec 2026: "set 1080 for streams that go only to a live led stream in event not to Internet viewers"; "the viewer centres we give 1080p";
"For 1080p we are sending 1 stream max via obs to YouTube or Facebook and LinkedIn if they accept... we are sending 720 while obs upscales it to
1080p". Who is approved, and what cameras send: docs/PICTURE_SIZE.md.

One page, `/rooms/screen/{key}` (`components/studio/ScreenPage.tsx`), draws the studio's programme at the size of the screen it's on, with its sound. Names,
titles and scores are drawn there, so they're sharp at 1080p; the cameras come over the relay. The key is the whole permission: whoever has the link
sees the programme and nothing else. It ends with the live, or when a new link is made.

| Use | Cameras | Approval | Who makes the link |
|---|---|---|---|
| `screen`: an event's LED screen | up to 1080p | 1080p screens, on the host's account | the host or a producer: **Screens** in the studio |
| `centre`: a viewing centre | up to 1080p | 1080p screens, on the centre's own account | the viewing centres' own code: `centreScreenLink` |
| `obs`: OBS, on the way to YouTube, Facebook or LinkedIn | 720p | none (480p cameras if the host has no 720p) | the host or a producer |

- `lib/screen-link.ts` is the rules (pure), `lib/screen-link-server.ts` the store (`screenLinks/{key}`, closed to browsers), `/api/rooms/screen` the page's calls
  (it only receives). `lib/program-feed-server.ts` is shared with the recorder.
- While a 1080p screen is open it writes `room.wideAt`, and only then do cameras on air send 1080p. Its hours count on the account it stands on.
- When an approval ends, a 1080p page stops with a line that says so. OBS's carries on.

## An LED screen at an event

The page is a control window on the event's computer; **Open the hall's picture** opens the hall's own window, to drag onto the LED screen and double-click.
Cameras plugged into that computer (USB, or HDMI through a capture card) are added there and take the first keys: 0 is what the producer has on air, 1 to
9 one camera. **When the internet drops they carry on**, and the first of them stands in for a camera that came over it. The page has to be opened while the
internet works. **Test picture** shows colour bars, the size and four white edges. The live's sound is off there until someone turns it on.

A show can be **Only a screen at an event** (audience `screen`): nobody watches on #NotesApp, nobody is told, and it isn't recorded or sent out.

## OBS

A Browser source with the link, 1920 by 1080; **Control audio via OBS** on, **Shutdown source when not visible** off; video 1920x1080 at 30 frames and
6,000 kbps. OBS advises three quarters of the upload, so one platform needs about 9 Mbps and three about 25 (`obsUpload`). OBS sends to one platform by
itself; for more, a free add-on made by someone outside OBS. It costs us one 720p viewer, about 5 to 15 cents an hour.

The picture fills a 1080p frame but its cameras are 720p, enlarged. LinkedIn ends a live at 4 hours.

**If that computer fails**, #NotesApp's own viewers don't notice. YouTube: save **Another stream address** as `rtmp://b.rtmp.youtube.com/live2?backup=1` with the same
key, and our recorder sends 720p to YouTube's backup all along. **Facebook and LinkedIn have no backup:** two senders can't share a key, and starting ours in the
middle of a live isn't built.

## For the viewing centres' code

    import { centreScreenLink } from "@/lib/screen-link-server";
    const { url } = await centreScreenLink(db, roomId, { uid: centre.uid, label: centre.name, by: reviewer });

It throws 403 unless the centre's account is approved for 1080p screens (Admin → Picture size), and ends that centre's older link. That code decides which
centre may watch which live, and when. A centre that goes on air should turn its sound down, or the hall is heard twice.

## Not tried

A real LED wall, real OBS, YouTube's backup with a 1080p and a 720p sender, and 1080p cameras over the real Cloudflare. Rehearse each before the day.
Tests: `npm run test:limits` (`tests/limits/screen-link.test.ts`), `npm run test:picture-server` (`tests/studio/screen.emulator.ts`), and in a
browser `tests/smoke/screen.spec.ts`.
