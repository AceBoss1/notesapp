# Switching to an organisation you help run (v0.305.0, 25 Dec 2026)

Owner, 24 Dec 2026: "Account switch should actually switch to the business or organisation selected and one can post with it but it
doesn't happen like that". Sample: `docs/mockups/owner-asks-24dec` (section 3). Then "that order right please build".

## How it works
- **Who:** an organisation's admins and writers (`orgMembers` role), when the organisation's plan has team publishing (Business or
  Enterprise, `canHaveTeam`), as `firestore.rules` already allow for journals. Staff and Business books cashiers can't switch. A child,
  teen or suspended member's own limits still apply.
- **Browser:** `lib/acting-as.ts`. Switch sets localStorage `notesapp:actingAs` and the `na_as` cookie, then reloads the page. Switch back
  clears both. Signing out, or a different account signing in, ends it (`components/shell/ActingBar.tsx`).
- **Server:** `lib/acting-as-server.ts` `actingFor(db, req, uid)` reads the cookie and checks the right to act on every request (`canActFor`).
  The cookie only says whose name to use; who is signed in still comes from the Bearer token, so a cookie alone grants nothing.
- **Where it applies:** journal comments (`/api/comments`; `asOrgUid`, `postedBy`, the comment's `authorUid` stays the member's for
  delete rights); ClickIt-Na posts, video uploads, edits, deletes and the studio list (`mediaCaller(req, write, true)`); ClickIt-Na
  comments; NotesCube Studio (`cubeStudioMember`: uploads to the organisation's channel, edits, publish, schedule, analytics) and
  NotesCube comments. New journal entries start as the organisation on /write/new (the existing team publishing, `writerUid`).
- **Writers vs admins:** a writer edits and deletes only the ClickIt-Na posts and NotesCube videos they posted (`postedBy`); admins, all.
- **UI:** the account menu lists organisations you're an admin or writer of with **Switch** (Open page beside it); the crimson
  **Posting as …** bar sits in the header on every page; the comment box shows the organisation and "Post as …".

## Not done (yet)
- **Messages as the organisation (v0.307.0):** admins only. `lib/moments-api.ts` `authed` answers as the organisation for every messages route when switched; `/messages` shows `components/messages/TeamInbox.tsx` (server-fed, refreshed every few seconds) instead of the live personal inbox; each message keeps `sentBy`. Writers get a clear refusal. See `docs/CHAT-BUTTON.md`.
- NotesCube lives, gifts, wallet, the store and Business books stay your own (Books already has its own owner switch).
- The header avatar stays yours; the bar says whose name you're posting in.

## Tests
`tests/acting/acting.emulator.ts` (in `test:team-server`): who may switch, refusals, and a comment posted as the organisation.
Screenshots from the real code on the emulators: `docs/mockups/account-switch-built/phone.webp`, `desktop.webp`.
