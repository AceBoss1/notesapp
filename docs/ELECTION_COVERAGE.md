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

## Not in this part

The viewer page for a large crowd, the full page and the backup page come next.
