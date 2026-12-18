# Signed-out visitors on ClockIt-Na, NotesCube and NotesDrama

Adams, 18 Dec 2026: "non logged in members could be able to watch ClockIt-Na and NotesCube and NotesDrama and their views count, only
they won't watch any paid only one, but they can watch ad unlocked ones and they cant react or comment, but they can share".

| | Watch | Views count | Paid / members-only | Ad unlock | React, comment, save, follow | Share |
|---|---|---|---|---|---|---|
| ClockIt-Na | Public videos (For you, Trending, a creator's page, a shared link) | Yes: once per visitor per video per Lagos day | Followers-only and subscribers-only videos stay hidden | (none on ClockIt-Na) | Sends them to sign in | Share sheet and Copy link |
| NotesCube | Public and unlisted videos, channels, search, lives | Yes (already: lib/cube/api.ts visitorKey, once a day) | (NotesCube has no paid videos) | Sponsored breaks show as for members | Sends them to sign in | Share sheet and Copy link |
| NotesDrama | Part 1, then any episode they open with ads | Yes: once per visitor per series per Lagos day | Paying to unlock asks them to sign in | Yes, kept on this device | Shows a Sign in note | Share sheet and Copy link |

Share to Moments and Share to Journals post as a member, so they ask a visitor to sign in.

## How it works

- `lib/guest-viewers.ts` (pure): who counts as a crawler (`looksLikeBot`), the guest cookie, the keys.
- `lib/guest-viewers-server.ts`: `viewVisitor` (a member's uid, or a visitor's address and browser, hashed with `AD_HASH_SALT`; neither
  is stored), `isBotRequest`, and the NotesDrama guest cookie.
- `lib/view-once-server.ts`: `firstViewToday` writes `viewOnce/{scope}_{id}_{visitor}_{YYYYMMDD}` with `create()`; a second view that
  day fails the create and doesn't count. One small write per view, no reads. A Firestore TTL on `viewOnce.expireAt` clears the marks
  after 2 days.
- Crawlers, link previews, headless browsers and scripts never count, and can't unlock NotesDrama episodes.

### ClockIt-Na (and Media posts)
`POST /api/media/posts/[id] { action: "view" }` without a sign-in now counts the view once a day (`viewMediaPost(…, visitor)`), only on
a post anyone may see. Members still count once each, forever. A visitor's view isn't a NotesApp Sounds play, and a visitor's "watched
to the end" isn't counted (it ranks For you).

### NotesDrama
- `GET /api/drama?id=…&view=1` counts once per visitor per day (members too), crawlers skipped.
- A visitor's unlocks live in `dramaUnlocks/guest-{hash}_{seriesId}` (`guest: true`, `expireAt` a year after their last ad, cleared by a
  TTL on `dramaUnlocks.expireAt`; members' docs have no `expireAt`). `{hash}` comes from the `na_guest` cookie: a random id, httpOnly,
  sent only to `/api/drama`, made on the visitor's first unlock ad.
- The same rules as members: ads per part, parts in order, one new part a day, 5 seconds per ad, later seasons after earlier ones.
  Guest ad views count toward the creator's ad share. 300 guest unlock ads an hour per address.
- Paying (`unlock`) answers "Sign in to unlock episodes with NotesApp Credit."
- Clearing cookies starts a visitor's unlocks again. Unlocks made signed out don't carry over to an account when they sign in (not built).

## Deploy
`firebase deploy --only firestore:indexes` adds the two TTL policies. No rules change: `viewOnce` is server-only by default.
