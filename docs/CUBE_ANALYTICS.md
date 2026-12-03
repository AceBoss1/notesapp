# NotesCube Analytics

Owner, 3 Dec 2026: "both needs a comprehensive analytics". This is the creator's view of their NotesCube channel and of each video.

## Where it is

- **Analytics** link in NotesCube Studio → `/cube/studio/analytics` (on the cube host: `/studio/analytics`).
- One video: `/cube/studio/analytics?video=<id>`, opened from the videos table on the analytics page.
- Data: `GET /api/cube/studio/analytics?days=7|28|90|365&video=<id>` (signed in; your own channel only; another creator's video is a 404).
- Page: `components/cube/CubeAnalytics.tsx`. Server: `lib/cube/analytics-server.ts`.

## What's counted, and when

Running counts are kept as things happen. Nothing in them names a viewer.

| Doc | Fields |
|---|---|
| `cubeStats/{channelUid}` | `days.<YYYYMMDD Lagos>`: views, members, guests, watchSec, likes, comments, subs, unsubs, gifts, giftKobo. `sources.<source>`: views. |
| `cubeVideoStats/{videoId}` | `channelUid`; the same `days` (without subs/unsubs) and `sources`; `ret.<0..19>`: viewers who reached each 5% of the video. |

Both are server-only in `firestore.rules`.

The hooks:

- **Views:** `countView` (`lib/cube/watch-server.ts`), only when the view counts (once per visitor a day, never the creator, never bots). Member or guest. Source comes from the page that sent the viewer:
  - The player posts `ref` from `cubeReferrer()` (`lib/cube/nav-ref.ts`). `CubeShell` notes each NotesCube address because in-app moves don't change `document.referrer`.
  - `trafficSource()` maps the referrer to Home, Trending, Search, Channel pages, Subscriptions, Library and history, Up next (another watch page), Lives, or Links from outside NotesCube.
- **Watch time and retention:** `progress` (posted about every 15 s by the player, signed-in members only):
  - `watchDelta()` measures from the last saved place. It counts at most 2 minutes a report, so a jump isn't watching. Going back adds nothing. A place older than 6 hours starts a new sitting.
  - Each 5% mark passed for the first time in the sitting adds one to `ret`.
  - With history paused, no place is saved, so nothing is measured. The creator's own watching never counts.
- **Likes:** the change in likes inside the like transaction (a like taken back counts −1).
- **Comments:** `addComment`, except the creator's own.
- **Subscribers:** `subscribe`, inside its transaction (`subs` on a new subscription, `unsubs` when one ends).
- **Gifts:** `writeCubeGift` (`lib/cube/gifts-server.ts`), in the gift's payment transaction (count and gross value).

## The page

- **Channel:**
  - Headline tiles: views (vs the period before, and the last 48 hours), watch time (vs before, average view), net subscribers (gained and lost), gifts received.
  - **Each day:** one measure at a time (views, watch time, net subscribers, likes, comments, gifts), thin bars with a hover readout, and **Show as a table**.
  - **Where views come from:** one bar per source, with count and share.
  - **Audience:** members against guests, likes, comments.
  - **Your videos:** views, watch time, average view (and % of the video), likes, comments, all-time views. Each row opens the video's analytics.
  - **Lives on NotesCube:** the creator's lives sent to NotesCube, with date, minutes and peak watching.
- **One video:** headline tiles, the **retention** line (share still watching at each 5%, hover for the time, plus a note where half have left), each day, and sources.
- Periods: 7, 28, 90 days or a year. Anything else falls back to 28.

## Tests

`npm run test:cube-server` (section 10) covers the sources, the watch-time rules, every hook, the totals, the period, the video detail and that a creator sees only their own channel.
