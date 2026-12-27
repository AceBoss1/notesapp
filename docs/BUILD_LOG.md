# Build log (history)

How #NotesApp was built, in the order it happened, moved here from the README in v0.38.0 so the README can stay short. It
explains *why* things are the way they are. Where an older passage says something is "not built", "demo" or "shared with
Precheks", the current truth is in the README ("Where things stand") and `HANDOVER.md`.

**⚠ Read "Independent infrastructure migration" before this
paragraph — it's the most recent, most important architectural
change, and it contradicts what's said immediately below.** Everything
from here through the rest of this file was written while NotesApp
deliberately shared Precheks' Firebase project. As of the migration
section further down, that's no longer true — NotesApp has its own
Firestore project and its own Cloudflare R2 bucket. Treat all
"shared with Precheks" language below as history explaining *why* the
architecture looks the way it does, not as the current state of
Firestore access.

## Independent infrastructure migration — separating from Precheks

**Read this before touching Firebase/R2 config in a future session —
the plan and the runbook are both here, not scattered across chat
history.** Everything above and below this section, wherever it says
"shared with Precheks" or "same Firestore project," describes the
architecture as it existed *before* this migration. NotesApp now runs
on its own independent Firebase project and its own Cloudflare R2
bucket. Precheks keeps its original project, completely untouched —
this migration only ever reads from it, never writes or deletes there.

### What changes, concretely

- **Firestore**: NotesApp gets a brand new Firebase project, created
  fresh in the Firebase Console. `lib/firebase.ts` needed **zero code
  changes** for this — it already reads every config value from env
  vars, so switching projects is purely a `.env.local` swap.
- **Media storage**: Cloudinary → Cloudflare R2. `lib/cloudinary.ts`
  is gone. `lib/upload.ts` (`uploadToR2`) replaces it, used from
  `NoteForm.tsx` exactly where `uploadToCloudinary` used to be called.
- **Going forward, NotesApp and Precheks no longer share live data.**
  This is the one architectural principle this whole project was built
  around until now — "no schema changes, NotesApp just reads Precheks'
  data" — and it's the thing actually changing today. After migration,
  a comment posted on NotesApp does *not* show up on Precheks, and
  vice versa. The two apps diverge from the migration snapshot onward.
  Worth being certain this is really the intent before running it,
  since there's no simple way back to live-shared data afterward.

### Why the upload flow works differently now

R2, unlike Cloudinary's unsigned-upload-preset pattern, has no concept
of a safe, publicly-writable upload endpoint — R2 credentials are
real AWS-style secret keys that must never reach the browser. So the
new flow is a **presigned URL**, not a direct client upload:

1. Browser calls `POST /api/upload` (a real Next.js server route now,
   `app/api/upload/route.ts`) with the file's name and content type,
   plus the signed-in user's Firebase ID token in the `Authorization`
   header.
2. The route verifies that token server-side via `firebase-admin`
   (`lib/firebase-admin.ts`) and checks the resulting email against
   the same 2-founder allowlist `isAdmin()` uses in
   `firestore.rules` — this is a **real, separate security boundary**
   now, not something Firestore rules alone can protect, since R2
   isn't Firestore and has no security-rules concept of its own.
3. If that passes, the route asks R2 for a one-time presigned `PUT`
   URL (`lib/r2.ts`, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`
   — R2 is S3-compatible, so the AWS SDK works against it unchanged,
   just pointed at Cloudflare's endpoint instead of AWS's).
4. The browser uploads the file **directly to R2** using that URL —
   the file's bytes never pass through the Next.js server at all. This
   matters most for video (see "Video on posts" further down): no server bandwidth or request-body-size limit involved.

`FIREBASE_SERVICE_ACCOUNT_KEY` (the new server-only env var this
requires) is the full service-account JSON, generated from Firebase
Console → Project settings → Service accounts, pasted as one line.
Never commit it, never prefix it `NEXT_PUBLIC_` — full details in
`.env.local.example`.

### Cloudflare R2 requires a card, even for the free tier

Worth stating plainly since it surprises people: unlike Workers, KV,
or D1, R2 requires a payment method on file to activate at all, even
though you won't be charged unless you exceed the free 10GB-month /
1M-write / 10M-read allowance. There's no way around this specific
step — set a Cloudflare billing alert (e.g. at $1) as a tripwire
rather than trying to avoid adding a card entirely.

### Running the migration

`scripts/migrate-to-own-infra.mjs` — full instructions in its own
header comment, summarized here:

1. **Create the new Firebase project** (Firebase Console → Add
   project) and **the new R2 bucket** (Cloudflare dashboard → R2 →
   Create bucket) — both manual, account-level steps only you can do.
2. Get a service account key for **both** projects: the existing
   `precheks-cms` one (source) and the new one (destination).
3. `npm install` — picks up `firebase-admin` and the AWS SDK packages.
4. **Dry run first**: `npm run migrate:dry-run` — logs exactly what
   would be copied and which images would be re-uploaded, writes and
   uploads nothing. Read this output before doing anything for real.
5. `npm run migrate` — the real run. Migrates, in order: every note
   (with its `comments`, nested `commentLikes`, and `likes`
   subcollections, same document IDs preserved), then `users`,
   `follows`, `subscriptions`, `leads`, and `notifications` as flat
   collections. Any `featured_image` or `author_avatar` field pointing
   at a Cloudinary URL gets downloaded and re-uploaded to the new R2
   bucket automatically, with the note written to the destination
   using the **new** URL — this is the "transfer existing images and
   journals" part specifically asked for.
6. Update `.env.local` to point at the new Firebase project and R2
   bucket (see `.env.local.example` — every var needed is listed
   there with where to find it).
7. **Redeploy `firestore.rules` to the new project.** The file in this
   repo needs no changes to work standalone — the only Precheks
   reference left in it is Chimdinma's real email address in the admin
   allowlist, which is correct to keep, not a dependency on Precheks'
   infrastructure. Deploy the same file, just to the new project.
8. Spot-check a handful of journals and profiles load correctly with
   images showing before treating the old shared project as retired
   for NotesApp's purposes. Precheks keeps using it exactly as before
   — nothing there was touched.

**What's covered vs. what isn't:** the explicit ask was user accounts,
journals, and profiles — all covered (`users`, `notes` +
subcollections). Also migrated, since leaving them behind would
orphan them for no reason: `follows`, `subscriptions`, `leads`,
`notifications` — all NotesApp-only collections that happened to live
in the shared project, never Precheks' data to begin with.

### Video uploads — built later (see "Video on posts")

This migration shipped image upload only; the 3-images/day and 7-videos/week idea from the planning doc was not followed
literally. Video on posts now exists: one MP4/WebM per post through the same presigned-PUT pattern (the file never passes through
the server), with size, length and weekly-quota limits instead of server-side compression. Details, rules and the verification
flow are under "Video on posts" further down.

## Suspension field reconciled with Precheks' own — this was the real finding

Precheks built its own suspend feature independently, on the same
shared `users` collection, using a flat `suspended: boolean` — not the
`status: "active" | "suspended"` enum this used to be. Two apps
writing incompatible shapes to the same shared field would have meant
a user suspended via Precheks' own admin tools was invisible to
NotesApp's checks, and vice versa — silently, with no error, just
wrong behavior. Caught from a code comment in Precheks' updated
`isSuspended()` helper flagging the real field name.

**Reconciled in NotesApp's favor of Precheks' shape**, since it's
already live there: `UserProfile.suspended: boolean` is now the
canonical field both apps read and write. NotesApp's richer appeal
data — reason, appeal status, timestamps, who resolved it — stays in
the `suspension` object alongside it, same pattern as `Note.premium`:
additive, NotesApp-only, Precheks never reads or writes it, doesn't
need to know it exists.

Every place that used to check `.status === "suspended"` now checks
`.suspended === true`: `lib/users.ts` (type + both default-value
writes), `lib/moderation.ts` (`suspendUser`/`unsuspendUser`/
`getSuspendedUids`'s query), `ProfilePageClient.tsx`, `app/admin/users/page.tsx`,
and the journal detail page's suspended-author banner. Also fixed an
internal inconsistency in the rules file itself that came from the
same edit — the `users/{uid}` update rule's appeal branch still
checked `resource.data.status` after `isSuspended()` had already
moved to `.suspended`, which would have silently broken the appeal
flow (the eligibility check and the actual write-permission check
would have disagreed with each other). Both now check `.suspended`
consistently.

**If anything else about a user gets built independently on Precheks'
side in the future** — another moderation flag, another role concept
— the same class of bug is possible again. Worth checking any future
Precheks rules upload against `lib/users.ts`'s `UserProfile` type
before assuming field names match.

## Rules audit — user-combined version, 3 findings

You asked me to check your hand-combined `firestore.rules` for gaps.
Two were live bugs, fixed directly; one is a real question, left for
you to decide:

1. **Fixed — the contact form was completely broken.** The `leads`
   create rule's `hasOnly([...])` field allowlist was missing
   `'category'` — but `lib/leads.ts`'s `submitLead()` always sends one
   (`ContactForm.tsx` defaults it to `"other"`, never omits it).
   `hasOnly()` is an exact allowlist; any write containing a key
   outside it gets rejected outright. Every real submission would have
   failed silently at the rules layer. Added `'category'` to the
   allowed keys and a matching `is string` check, consistent with the
   rest of that rule's validation style.
2. **Fixed — removed a stale `/journals` collection block.** Leftover
   from before this project consolidated everything onto the shared
   `notes` collection (see "The one rule this build follows," near the
   top of this file). Nothing in the app writes to a `journals`
   collection anymore — it was dead, not harmful, but it directly
   contradicted the documented single-source-of-truth architecture and
   would mislead anyone reading the rules file cold.
3. **Not touched — needs a decision, not a fix.** The combined file
   adds an `isWriter()` helper (checks `role == 'writer'`) and lets
   whoever passes it create/update/delete their own notes
   (`authorUid == request.auth.uid`). Two things don't line up with
   the actual app today: `UserRole` in `lib/users.ts` is
   `"admin" | "staff" | "volunteer" | "reader"` — there is no
   `"writer"` value anywhere, no UI ever sets one, so `isWriter()`
   never returns true right now. And `Note` in
   `lib/firestore-notes.ts` has no `authorUid` field at all — only a
   free-text `author` display name — so even a hypothetical writer
   role couldn't satisfy `authorUid == request.auth.uid`. As written,
   this branch is syntactically valid but currently unreachable, not a
   security hole. If the intent is to actually let staff/volunteer
   publish now: say so, and I'll add `authorUid` to `Note`, wire a
   real assignable role that matches (or rename this to check `staff`/
   `volunteer` instead of `writer`), and build the composer UI for it.
   If it was just forward-scaffolding, it's fine to leave as-is, but
   it's worth knowing it does nothing yet either way.

## SEO — sitemap, robots, per-page metadata, real OG cards

None of this existed. All of it does now:

- **`app/sitemap.ts`** — static routes, every published journal
  (`getAllNotes`), every real profile (`getAllUsers`) plus both
  synthetic channels (hardcoded — `getAllUsers()` never returns them),
  and all 5 of `@notesapp`'s hardcoded posts (also hardcoded — they're
  not in Firestore either). Wrapped Firestore calls in try/catch so a
  build-time outage still ships a sitemap with the static pages.
- **`app/robots.ts`** — allows everything except `/admin`, points at
  the sitemap.
- **A real OG image** (`public/images/brand/og-default.jpg`) — none
  existed, so I built one from scratch with PIL: crimson/ink brand
  background, logo, the actual homepage headline, domain. 1200×630,
  the standard size.
- **Root layout** — title template (`"%s — #NotesApp"`), full
  OpenGraph + Twitter card blocks pointing at that image.
- **Per-page `metadata`** on every static page (`/about`, `/contact`,
  `/brand`, `/roadmap`, `/advertise`, `/merchstore`, `/booking`), and
  `generateMetadata` on every dynamic one: journal entries (real
  featured image as OG image, falls back to the default), `@notesapp`
  posts (its pitch-deck image), and profiles (real avatar, real bio).

**The non-obvious part:** `/journals`, `/u/[username]`, and
`/u/[username]/store` were all `"use client"` — and Next.js flatly
won't let a client component export `metadata` or `generateMetadata`,
by design. Fixed by splitting each into a thin async **server**
`page.tsx` (handles `generateMetadata`, including a synthetic-profile
branch for both official channels) that renders a **client**
component holding all the original interactive logic unchanged:
`JournalsPageClient.tsx`, `ProfilePageClient.tsx`, `StorePageClient.tsx`
in `components/`. Nothing about how those pages *work* changed — only
where the file boundary sits.

## Verified badge — the 4 official accounts, plus where it's headed

`✔` next to a name, wherever a name is shown prominently: profile
headers, the two channel spotlights, the founders' card, and
People/Channels directory rows. `lib/journals-directory.ts`'s
`VERIFIED_USERNAMES` covers all 4 official accounts today (both
channels, both founders) — hardcoded, since none of them go through
the real verification flow that doesn't exist yet.

The forward path is already typed: `UserProfile.verified?: boolean`
in `lib/users.ts`, currently unset by every write path, documented
inline as "where the Pro/Business-tier verification feature lands."
Nothing writes to it yet — that's a real feature (some actual
verification check) to design later, not just flipping a flag.

## User suspension, roles, and appeals

The core of this session. Three linked pieces:

**Roles.** `UserProfile.role` widened from `"admin" | "reader"` to
`"admin" | "staff" | "volunteer" | "reader"` — "staff" mirrors
Precheks' in-house writers, "volunteer" mirrors external contributing
writers. **Publishing:** both roles grant publish permission over one's
own notes (`isPublisher()` in `firestore.rules`, mirrored by `canPublish()`
in `lib/users.ts`), as does any account tier other than "standard".
Admin rights are separate: the two founder emails or a custom `admin`
claim. A client can't grant itself any of this — the role field is only
writable through the admin routes. Admins assign it from `/admin/users`.

**Suspension.** `lib/moderation.ts`: `suspendUser()`,
`unsuspendUser()`, `rejectAppeal()`, `updateUserRole()`,
`getSuspendedUids()`. A suspended account:
- Shows the locked-profile avatar (`public/images/brand/suspended-avatar.png`)
  and a "⚠ Temporarily Suspended" badge in place of the normal role
  label, on their own profile page.
- Has its published notes hidden behind a "temporarily hidden" banner
  on the journal detail page (`authorProfile?.suspended === true`
  check) — dormant in practice today since only founders can publish,
  but built and ready for when staff/volunteer publishing exists.
- Has its comments replaced with "This comment is hidden — the
  account is temporarily suspended" wherever they appear
  (`Comments.tsx`, via one `getSuspendedUids()` query up front rather
  than a per-comment lookup) — this part is fully live today, since
  any signed-up reader can already comment.
- Can't post new comments — enforced in `firestore.rules` via a new
  `isSuspended()` helper (a `get()` call on their own `users` doc),
  not just hidden in the UI.

**Deliberately NOT suspension-gated:** likes. Adding the same `get()`
check there would mean an extra Firestore read on every like, for a
much lower-stakes action than a comment. Worth revisiting if likes
ever become a real spam vector; not assumed to be one today.

**Appeals.** A suspended member sees an appeal form on their own
profile (`isOwnProfile` check via the signed-in viewer's uid) — text
box, submits via `submitAppeal()`. An admin sees pending appeals
inline in `/admin/users` with "Uphold — Unsuspend" / "Reject — Stays
Suspended" buttons. Resubmission after a rejection is allowed; there's
no cap on appeal rounds in this version.

**The security-critical part — `firestore.rules`' `users/{uid}` update
rule.** This is why this needed a real rules rewrite, not just new
client functions. The old rule let a signed-in user update their own
doc with no field restrictions at all — meaning a suspended user could
trivially write `status: "active"` back and un-suspend themselves.
The new rule allows exactly three paths: admin (anything), the member
updating only `displayName/bio/avatar/social`, or a suspended member
updating only the `suspension` map — and even then, only to set
`appealStatus: "pending"`, with `status` itself and the
admin-authored fields (`reason`, `suspendedAt`, `suspendedByUid`)
required to stay unchanged. **Redeploy `firestore.rules`** — this one
is load-bearing, not cosmetic.

## Contact form → Firestore `leads` collection

Same pattern as Precheks' own leads tab, generalized per the brief —
"it could be used in notesapp for anything to reach admins faster."
`/contact` is a real form now (`components/ContactForm.tsx`), writes
to a new `leads` collection with a `category` field (partnership,
press, investment, support, bug report, other) rather than being
investment-enquiry-specific. `/admin/leads` lists them with
read/archive/delete and a status filter.

`firestore.rules`: `leads/{leadId}` allows `create: if true` —
genuinely public write, since a visitor filling out a contact form
isn't authenticated at all, there's no author identity to restrict
creation to. Read/update/delete are admin-only.

## Third-party review — addressed

A review of the whole project raised 5 points. Where each landed:

1. **Headline promise ahead of what's built.** Agreed, and acted on
   immediately — added a "What's actually true right now" section
   (now at the top of `/roadmap`, `app/roadmap/page.tsx`; it started on
   the homepage), explicitly separating what's live from what's roadmap. Extends the
   same "demo" honesty already used on the booking calendar and
   subscribe buttons to the page that matters most for a first
   impression.
2. **Admin allowlist won't survive multi-tenant.** Correct, and
   already the stated blocker for both "open publishing to any
   professional" and now "staff/volunteer can actually publish" above.
   Documented as needing Firebase custom claims via Admin SDK — not
   built now, since it's not this session's ask, but the boundary is
   written down everywhere it's relevant so nobody retrofits a
   Firestore-field-based permission system under pressure later.
3. **MCP: ship read tools before the write tool.** Incorporated
   directly into the AI/MCP roadmap section below — `search_my_notes`
   and `get_note` before `create_draft`, with token scoping, rate
   limits, and revocation named as day-one requirements for the write
   tool specifically, not nice-to-haves.
4. **Scope check — prioritize real payments.** Fair. Noted in
   `/roadmap` and here: if one roadmap item gets built next, it should
   be Paystack/Flutterwave — "get paid" is the third word in the
   headline, and it's the one piece most directly tied to the pitch
   actually being true.
5. **Don't over-attribute errors to ad-blockers reflexively.** Fair
   epistemic point. Softened the language everywhere the
   `getCountFromServer` "unavailable" error is discussed — framed as
   "one common cause, not a confirmed diagnosis," with an explicit
   note to actually investigate if it starts happening often with real
   users, rather than reaching for the same explanation by reflex.

## "Reply as the brand" — comments as @na-notesapp

Admins (Emmanuel, Chimdinma) can now post a comment or reply as
**@na-notesapp** instead of themselves — a checkbox next to the
comment box and each reply box in `components/Comments.tsx`, visible
only to admins. The comment's `authorUid` still ends up as the real
admin's Firebase uid either way (`firestore.rules`' comment-create
rule requires `authorUid == request.auth.uid`, so it genuinely can't
be spoofed to a different identity) — only the *display* fields
(`authorUsername`, `authorDisplayName`, `authorAvatar`) change to
@na-notesapp's. Brand-authored comments get a small "Official" badge.
Delete permission is unaffected — it already checks the real
`authorUid`, which never changes.

## Site activity fix — adopted from Precheks

Two files, both now match what's shipped and working on Precheks:

- `lib/engagement.ts` — added `getRecentCommentsOnNotes()`, which
  queries each note's own `comments` subcollection individually
  (simple `orderBy`, no `where`) rather than a
  `collectionGroup + where + orderBy` combo, then merges and sorts in
  JS. Needs no composite index, unlike a collectionGroup approach
  would.
- `app/u/[username]/page.tsx` — anyone with real authored notes (a
  founder, or @na-notesapp) now shows "Recent Comments on Their
  Notes"; an ordinary reader keeps "Recent Activity" (their own
  comments elsewhere) — that framing genuinely fits a reader's profile
  better. @notesapp shows neither section — no real Firestore data
  behind it to display.

## @na-notesapp, now visible by default on /journals

It was only reachable by clicking into the Channels tab — easy to
miss entirely if nothing's been posted under it yet. Added
`components/SocialChannelSpotlight.tsx`, shown unconditionally
between the @notesapp and founders' spotlights, same as the other
two — with its own follow/subscribe buttons, stats, and a preview of
its most recent real posts once any exist.

## AI drafting via MCP + AI notetaker → draft handoff — documented, not built

**Read this before starting AI drafting work in a future session — the
mechanism is worked out below, not just the feature name.** This
expands the "AI content drafting" roadmap item into something
buildable, and connects it back to steps 7–9 of the original Value
Loop pitch deck (Capture → Refine → Publish Again) — this *is* that
loop, automated.

**The idea in one line:** a session gets transcribed automatically,
and the user's own AI — already primed with their past writing — turns
that transcript (or just a dropped-in idea) into a draft that sounds
like them, not like generic AI output.

**Part 1 — connect an AI assistant via MCP.** A user connects Claude,
Gemini, or ChatGPT directly to their #NotesApp account using [MCP
(Model Context Protocol)](https://docs.claude.com/en/docs/mcp) — the
same mechanism Claude uses to connect to any external tool. #NotesApp
would need to expose its own MCP server with tools such as:
- `search_my_notes` / `get_note` — read access to a user's own past
  published and private entries, so the AI has real context: their
  topics, structure, phrasing, the way they actually write.
- `create_draft` / `update_draft` — write access to save AI output
  as a new private draft, not publish directly. Per how MCP tool
  permissions normally work, a write action like this should require
  the user's confirmation in their AI client, not fire silently.
- `get_recent_session` — pulls in a meeting transcript/summary (Part
  2 below), if the user wants to draft from a session rather than a
  dropped-in idea.

A user generates an access token from #NotesApp's own settings (not
built yet — this is the piece that doesn't exist), pastes it into
their AI client's MCP connector setup, and from then on that AI can
read their own notes as context whenever they ask it to write
something for #NotesApp.

**The actual drafting moment:** the user drops a rough idea into a new
draft. Their connected AI calls `search_my_notes`, reads a handful of
their most relevant past entries, and finishes the piece — matching
their tone and structure — as if they'd researched and written it
themselves. This is the differentiator: not "AI writes a generic post
for you," but "AI writes the post *you* would have written, because it
actually knows how you write."

**Part 2 — AI notetaker for booked sessions.** This needed a real
answer to "where does the meeting actually happen, and how do we
guarantee a notetaker shows up" — worked out below, not hand-waved.

*Where sessions happen:* Zoom or Google Meet. #NotesApp isn't building
its own video-calling product — that's out of scope entirely. Both
have mature, well-documented APIs for programmatically creating a
meeting, which is the part #NotesApp *can* control.

*Can #NotesApp generate the session itself?* Yes, once — a
professional connects their Zoom or Google account to #NotesApp (a
one-time OAuth step in settings, not built yet). After that, every
booking auto-creates a real meeting: a Zoom API call
(`POST /users/{userId}/meetings`), or a Google Calendar event with
`conferenceData.createRequest` set (which generates a Meet link as a
side effect of creating the event). Either way, the booking confirmation
and reminder carry a real, joinable link — not a placeholder.

*Can #NotesApp guarantee Otter/Fireflies/Read AI attends?* Honestly,
only partially, and it's worth being precise about the boundary:

- **The realistic mechanism — calendar auto-join.** Otter, Fireflies,
  Fathom, and Read AI all support connecting to a user's Google/Outlook
  calendar and auto-joining any meeting on it that has a Zoom/Meet
  link — no manual invite needed. If #NotesApp creates a proper
  calendar event with a real video link (the OAuth step above), and
  the professional has *separately* connected their calendar to
  whichever notetaker they already use — on the notetaker's own
  platform, outside #NotesApp's control — the bot joins automatically.
  #NotesApp's job is narrow and achievable: make sure a real,
  calendar-visible meeting exists. It cannot control whether the
  professional has done their half of the setup, or whether the
  notetaker's service is up.
- **The tighter alternative — direct API integration.** Fireflies has
  the most developer-friendly public API for this; Otter and Read AI's
  equivalents are more enterprise-gated. Direct integration would mean
  #NotesApp holding that vendor's API key per professional and calling
  "join this specific meeting URL" itself at booking time — real
  control, but a genuine per-vendor engineering commitment. Realistic
  path: build this for one vendor first (Fireflies), not all three at
  once.

*Getting the transcript back into a draft:* also needs a real answer.
Two paths, not mutually exclusive:
1. **Webhook / Zapier bridge** — Fireflies and some Read AI/Otter
   plans can fire a webhook (or a Zapier "new transcript" trigger) when
   a transcript is ready. #NotesApp would need an endpoint to receive
   that and hand it to the MCP-connected AI automatically. This is
   real automation, but depends on the vendor's webhook support and
   plan tier.
2. **Manual paste, as the honest first version.** A simple "paste your
   meeting summary here" box that hands whatever the user pastes to
   their connected AI for drafting. Zero third-party API partnerships
   required, works with literally any notetaker (or no notetaker —
   just their own notes from the call), and still delivers the actual
   value (AI drafting in their voice from real session content). The
   automated join + automated handoff are upgrades on top of this, not
   prerequisites for it.

**The handoff — where the two parts connect:** however the meeting
summary arrives (webhook or pasted), it hands off to whichever AI the
user already connected in Part 1, which turns it into a new,
ready-to-review draft — using the same "write in my voice" mechanism,
now fed by a real session instead of a typed-in idea.

**What none of this needs to touch:** the shared `notes` collection
schema doesn't change for this — drafts created this way are ordinary
`notes` docs with `status: "draft"`, same as any manually-written one.
The new surface area is entirely: (a) an MCP server #NotesApp would
need to build and host, (b) a settings page to connect Zoom/Google and
generate/revoke MCP access tokens, and (c) either a paste-box (v1) or
webhook receivers for a specific notetaker vendor (v2), to get a
transcript into a draft.

## Search — @na-notesapp was missing from both search surfaces

Two separate gaps, not one:

- **Header search** (`components/SearchBar.tsx`) hardcoded its people
  pool as `[OFFICIAL_NOTESAPP_PROFILE, ...getAllUsers()]` — built
  before @na-notesapp existed, never updated. Now pulls from
  `CHANNEL_JOURNALS`, which includes both.
- **`/journals`' default "All" tab** only ever searched note
  title/author/categories/tags — never the People/Channels directory,
  even though the Channels tab's own search worked fine. Typing
  "na-notesapp" while on "All" (the tab everyone lands on) found
  nothing unless it happened to have a matching real note. Fixed by
  showing matching people/channels above the note results whenever
  there's an active search query on "All," not just on their own tabs.

## Two company accounts — @notesapp and @na-notesapp

Deliberately different, both documented in `lib/journals-directory.ts`:

- **@notesapp** — unchanged from before. Fully synthetic, UI-only, 5
  hardcoded posts, no comments (there's nothing in Firestore to
  comment on).
- **@na-notesapp** — new. Mirrors everything published on the official
  social handles. Also has no real login of its own, but its entries
  are **real, published notes** in the shared `notes` collection — an
  admin picks "NotesApp" from the author toggle in `NoteForm.tsx`
  (third option, alongside Chimdinma and Emmanuel) exactly like
  choosing which founder wrote something. Full engagement — comments,
  likes, shares — works normally on its notes, same as any other
  journal, because they're regular note documents.

Both are `synthetic: true` in `SYNTHETIC_JOURNALS` — `app/u/[username]/page.tsx`
checks that list before ever calling `getUserByUsername()`, since
neither has a `users` doc. Only `notesapp` skips the `/notes` fetch
entirely (`isOfficial`); `na-notesapp` (`isSocialChannel`) still fetches
and filters real notes by `author === "NotesApp"`, same mechanism the
rest of the app already uses to key notes off a display name rather
than a stored `authorUsername` field.

Both show up in `/journals`' Channels tab (`CHANNEL_JOURNALS`) and on
`/about` under "Company Accounts."

**Reserved usernames.** Nobody can register a username containing
"notesapp" — enforced in `firestore.rules`
(`usernames/{username}`'s create rule now checks
`!username.lower().matches('.*notesapp.*')`) and mirrored client-side
in `/signup` (`lib/journals-directory.ts`'s `isReservedUsername()`) for
a friendly error instead of a raw permission-denied. This has nothing
to do with @notesapp or @na-notesapp themselves — neither ever goes
through the `usernames` reservation path, since both are hardcoded.

## Firestore rules — adopted your fix, added the username rule on top

The `firestore.rules` in this repo is now based on the version you
sent back (with the working comments-count fix — a
`match /{path=**}/comments/{commentId} { allow read: if true; }`
collection-group rule, needed because a `getCountFromServer(collectionGroup(...))`
query on the admin dashboard doesn't satisfy against a rule scoped to
one note's nested `comments` subcollection at a time). Only addition on
top of your file: the reserved-username create rule above.
**Redeploy this file** — it has both your fix and the new rule.

## Assets — a persistent problem worth flagging

The core app icon (`public/images/brand/notesapp-icon.webp`) had been
wrong — a stretched 800×533 crop instead of the real square mark —
across multiple earlier sessions, silently reappearing each time
files got repackaged from an older working copy. It's now the correct
891×891 square, replaced directly in this repo. If it goes wrong
again, the fix is exactly this: get the correct file from the person
and `cp` it over `public/images/brand/notesapp-icon.webp` — don't
regenerate or re-derive it from anything else.

## @notesapp's journal — 5 real posts, still no Firestore

`/u/notesapp` now has actual content instead of an empty state:
`lib/notesapp-posts.ts` hardcodes 5 explanatory posts (Summary, The
Value Loop, How #NotesApp Works, How It Connects to Your Business,
Life Without #NotesApp), each backed by one of the pitch-deck images
in `public/images/pitch/`. `components/NotesAppPostRow.tsx` renders
them in the same left-thumbnail style as `JournalRow`, and
`app/u/notesapp/posts/[slug]/page.tsx` is a real detail page for each
— full image, body copy, a "Next" link cycling through the other 4.

This is still entirely UI-level, per the original instruction: no
`notes` collection writes, no Firestore reads for this profile at
all. `ChannelSpotlight`'s journal count now reads
`NOTESAPP_POSTS.length` (5) instead of filtering `allNotes` for an
author that will never exist there.

## Run it locally

```bash
cd notesapp-site
npm install
cp .env.local.example .env.local  # paste in the same values
                                   # you use in precheks-site/.env.local
npm run dev
```

Open http://localhost:3000

## The one rule this build follows

**No new collections, no new fields, no rules changes.** Every data
file here is either an exact copy of precheks-site's own `lib/` files
(`firestore-notes.ts`, `engagement.ts`, `users.ts`, `admin.ts`,
`useAdminAuth.ts`) or a thin UI layer on top of them:

- `/journals` and `/journals/[slug]` call `getAllNotes()` /
  `getNoteBySlug()` — the same functions, same `notes` collection,
  Precheks' site already uses at `/notes`.
- Likes, comments, and shares on a journal page are Precheks' own
  `components/Comments.tsx` and `SocialBar.tsx`, copied over and only
  reskinned (crimson instead of gold) — the logic, the Firestore
  paths, and the security rules are untouched. A comment posted here
  shows up on precheks.com.ng and vice versa, live, because it's the
  same document.
- `/u/[username]` and `/u/[username]/store` call `getUserByUsername()`
  against the real `users` collection — the same reader/admin
  accounts work on both sites without signing in twice.
- `/admin/journals*` is Precheks' own Notes CMS (`NoteForm.tsx`,
  create/edit/delete), just mounted at a different URL. Publishing
  from here is the same as publishing from Precheks' `/admin/notes`.
- `firestore.rules` in this folder is **byte-identical** to Precheks'
  live rules file — provided only so you have a copy to diff against,
  not because anything needs to change or redeploy.

The two things that genuinely are #NotesApp-only, and don't touch
Firestore at all:

- **Brand store** (`lib/store.ts`) — a hardcoded product catalogue per
  username, real links, no database involved yet.
- **Booking calendar** on the profile page — a static UI demo today,
  not backed by real availability or payment.

## Who can publish, today

Same as Precheks: only `ezurukam@gmail.com` and
`precheks.info@gmail.com` (see `lib/admin.ts` / `firestore.rules`).
Any signed-up reader can already comment and like — that's Precheks'
existing behavior, inherited here for free. Opening *publishing* to
any professional is the next milestone, not this session.

## Avatars

`lib/admin.ts` points at real headshots, matching Precheks' own file
exactly:

- `/images/headshots/emmanuel-adams-1.jpeg`
- `/images/headshots/chimdinma-onwuegbu-2-professional.jpeg`
- `/images/headshots/default-avatar.png` (fallback)

Drop your headshot files into `public/images/headshots/` with those
exact names (`.jpeg` on the real photos, `.png` only on the default).
`components/Avatar.tsx` falls back to `default-avatar.png` at runtime
if a file is ever missing, so a typo'd filename degrades gracefully.

## Brand stores — real catalogues, not placeholders

`lib/store.ts` holds real products, keyed by username:

- **`/u/chimdinma/store`** — her three items from
  [precheks.com.ng/shop](https://www.precheks.com.ng/shop) (MS-Excel
  course, Career Planning and Development, 20 IT Niches — all via
  Selar). Cover images expected at `public/images/shop/*.jpg`.
- **`/u/emmanuel/store`** — his LWB Magazine feature (free), and his
  two Amazon titles (Future of Digital Money, Entrepreneurship 101).
  Images at `public/images/shop/Hero-Cover-June-2026.webp`,
  `Future-Digital-Money-Cryptocurrency.jpg`,
  `Entrepreneurship-101-Release-Inner-Entrepreneur.jpg`.

"Buy" buttons deep-link out to Selar / Amazon / the magazine as they
do today — inline Paystack/Flutterwave checkout for #NotesApp's own
products is a follow-up build, not this session's scope.

## Admin dashboard — ported from Precheks' expanded version

`app/admin/page.tsx` now matches Precheks' fuller dashboard build:
stats grid, Top Journals by Views, Best Engagement
((likes+shares+comments)÷views), Most Commented, Top Categories/Tags
by views, and a 6-month Journals Published bar chart. Same `notes`
collection, same numbers as Precheks' own dashboard — only the labels
say "journal." Per-note comment counts are fetched one
`getCountFromServer` call per note (fine at today's volume); if the
note count grows into the hundreds, denormalize a `commentCount`
field on write instead of querying per-note on every dashboard load.

## Merch store — `/merchstore`

Combines two things on one page:

1. **Official #NotesApp merch** — t-shirts, caps, mugs, a Stanley-style
   cup, mouse pad, coffee cup, laptop bag. Each item has a logo picker
   (`components/MerchCard.tsx`) pulling from the same core + seasonal
   marks on `/brand` (`lib/merch.ts`). No product photography exists
   yet, so items render as an icon placeholder with the chosen logo
   badged on top — swap in real mockup photos per logo/product
   combination when they exist. "Add to Cart" is disabled and labeled
   demo — no checkout or print-on-demand fulfillment wired up.
2. **The two individual shops**, below it, **Emmanuel's first, then
   Chimdinma's** (`lib/store.ts`'s existing real catalogues,
   unchanged) — each links out to its own `/u/[username]/store` page.

The footer's "Merch Store" link (Product column) now points here
instead of straight to Chimdinma's individual store.

## What's in this MVP

- `/` — landing page (product, the core loop, features, Precheks
  framed as first reference customer/partner — never as owner)
- `/journals`, `/journals/[slug]` — Precheks' published notes, read
  and interacted with (comment/like/share, live) through this UI
- `/u/[username]`, `/u/[username]/store` — a professional's profile:
  bio, native booking calendar (demo), their public writing, and
  their brand store
- `/login`, `/signup` — reader accounts (shared with Precheks)
- `/admin/login`, `/admin` (Dashboard: stats, top journals by views),
  `/admin/journals`, `/admin/journals/new`,
  `/admin/journals/[id]/edit`, `/admin/users` (read-only, shared
  `users` collection), `/admin/settings` (shared `settings/site` doc —
  see note in that page)
- `/booking` — a short explainer of the booking product
- `/brand` — the Company → Brand page: logo system, colors, and every
  seasonal/festival mark, with usage notes
- `/merchstore` — official branded merch (demo, logo picker, no
  checkout) plus links to the two individual creator stores
- `/advertise` — the ad-share program explainer (see below) — copy
  only, not a working feature
- `/roadmap` — social publishing, AI drafting, and enhanced booking —
  decided and documented, not built yet
- `/u/notesapp` — the synthetic official platform journal, auto-
  followed by every member

## Ad-share program — documented now, not built yet

**Read this before touching anything ad-related in a future session —
the plan is already decided, only the implementation is pending.**

`/advertise` is a static explainer page for this. No ad serving, no
payout logic, no database fields exist yet. When it's time to build:

- **Free-tier journals**: ads shown, no revenue share to the author.
- **Pro tier**: 25% ad revenue share, *if the professional opts in* to
  showing ads on their pages.
- **Business tier**: 45% ad revenue share, same opt-in condition.
- Both paid tiers get their share **from day one of opting in** — no
  follower/view threshold, no approval queue, unlike platforms that
  gate ad revenue behind qualification criteria. This "no gated
  conditions" framing is a deliberate differentiator, not a detail to
  drop when building it.
- **Anyone can buy an ad** — a #NotesApp user or not, free tier or
  paid. Advertising isn't restricted to members.
- Entry point is a single footer link ("Advertise") — that's the only
  UI surface that exists today.

## Follow & Subscribe — this DOES require a rules deploy

Unlike every earlier change in this repo, follow/subscribe genuinely
needed new Firestore collections — Precheks has no concept of
following an author, so there was no existing data to reuse. Two new
top-level collections, both #NotesApp-only:

- **`follows/{followerUid}_{username}`** — following a journal means
  its public entries show up for you; nothing paywalled unlocks from
  a follow alone.
- **`subscriptions/{subscriberUid}_{username}`** — subscribing to a
  journal unlocks that journal's `premium: true` entries (a new,
  additive, optional field on `Note` — Precheks' own note pages and
  `NoteForm` ignore it and just show the entry, so this doesn't touch
  Precheks' behavior at all).

**Redeploy `firestore.rules`** — the copy in this repo now includes
`match /follows/{followId}` and `match /subscriptions/{subId}` blocks
that don't exist in Precheks' live rules yet. Everything else in the
file is untouched. This is a real, necessary change, not a false
alarm like an earlier draft of this app — deploy it before testing
follow/subscribe locally or the dashboard's "Firestore rules likely
out of date" banner will fire.

**Mandatory follows.** `lib/journals-directory.ts` defines three
journals every member auto-follows the moment they sign up:
`@notesapp` (a synthetic platform account — no real Firebase Auth
user, hardcoded, rendered at `/u/notesapp`), and both founders. Free
accounts can't unfollow them — enforced both in `lib/follows.ts` and
in `firestore.rules` (a `mandatory: true` doc can't be deleted by
anyone). Letting a future paid tier unfollow these is a documented
gap, not implemented.

**Onboarding.** `/signup` now has a second step: the 3 mandatory
follows write immediately, then the member picks 2 more from a
search/browse list of real registered users (`getAllUsers()`) to
reach 5 total, same as any other person already in the `users`
collection — including someone who hasn't published anything yet,
since following is about their journal going forward, not what
already exists. If fewer than 2 other people have signed up yet, the
requirement gracefully drops to whatever's available, with copy
explaining why, rather than blocking signup on content that doesn't
exist yet.

**Subscribing is a demo, like the booking calendar.** No
Paystack/Flutterwave wiring — `subscribeToJournal()` writes a
`status: "demo"` doc and grants access immediately, same pattern as
the booking calendar's "Confirm & pay (demo)" button. Real billing is
a follow-up build.

**If a follower count shows nothing instead of a number:**
`getFollowerCount()` uses Firestore's `getCountFromServer()`
aggregation query, which occasionally fails with a `"unavailable"`
RPC error. A browser ad-blocker or privacy extension blocking the
request (`RunAggregationQuery` reads as a tracking call to some
blocklists) is one plausible, common cause — treat it as a starting
hypothesis, not a confirmed diagnosis, especially if this starts
happening often rather than occasionally once there are real users
beyond local testing. The profile page catches this and quietly hides
the follower count rather than spinning forever — check the browser
console for the underlying error if it happens consistently, rather
than assuming it's the same cause every time.

## `/journals` redesign — People, Channels, Topics

Same "official first" pattern as `/merchstore`, applied to the
journals directory:

1. **`ChannelSpotlight`** — @notesapp's card, first on the page. Bio
   copy explaining what the channel is, follower/subscriber counts, a
   Follow button, and — since there's no calendar to book for a brand
   account — a dedicated **Subscribe card** in the same visual slot a
   "Book a session" card occupies on a person's profile.
2. **`FoundersSpotlight`** — one big card holding both founders'
   journals, each with journal/follower/subscriber counts and their
   own Follow + Subscribe buttons.
3. Below both spotlights, a **hero search bar** (`JournalsHero`) sits
   at the top of the page as its own section, with **People / Channels
   / Topics / All** as tabs built into the same hero block, per how
   this was specced — filters live in the hero, not scattered
   elsewhere on the page.
   - **People** — every individual journal (both founders, plus any
     other registered member who isn't a brand account).
   - **Channels** — brand/company journals. Just @notesapp today;
     `lib/journals-directory.ts`'s `CHANNEL_JOURNALS` is where a
     second one would be added later.
   - **Topics** — categories aggregated from published notes as
     clickable pills with counts, filtering the list below.
   - **All** — every published journal, `JournalRow`-style, same as
     the old page.
   The search box filters whichever tab's data is currently showing.

`lib/useJournalStats.ts` bundles journal count (computed client-side
from already-fetched notes, not a separate query) with follower and
subscriber counts (one aggregation query each) for any given journal —
used by both spotlight cards and the People/Channels directory.

**Rules change:** `subscriptions` read went from "owner + admin only"
to fully public (`allow read: if true`), matching `follows`. Reason:
`getSubscriberCount()` runs an aggregation query across every
subscriber of a username, not just the current user's own doc — that
can't be expressed as "read your own record only." This doesn't
weaken the paywall: `PremiumGate` still only ever calls `isSubscribed()`
for the signed-in user's own doc, and no premium content lives in the
`subscriptions` collection itself, just the subscription record.
Redeploy `firestore.rules` for subscriber counts to work.

## The real domain, and search

`lib/site.ts` holds the actual production URL
(`https://www.notesapp.name.ng`) and the live company LinkedIn
(`linkedin.com/company/na-notesapp`) — used in metadata, the footer,
`/contact`, and `/about`. Update this one file if either ever
changes.

The header now has a real search bar (`components/SearchBar.tsx`) —
client-side filter over notes and people, since the dataset is small
enough that a proper search index isn't needed yet. Matches journals
by title/category/tag and people by name/username.

## Not built in this session (by design) — historical

> Written when payments were still a demo. Payments, rescheduling/reminders, subscriptions and non-admin publishing are live now.

Payment integration (Paystack/Flutterwave), WhatsApp reminders,
non-admin publishing, the partner API for Precheks to pull this
content onto precheks.com.ng, and subscription billing. All of these
are represented in the copy/UI so the story is complete for a pitch,
but none are wired to live services yet.

`/roadmap` documents three more, same "decided, not built" treatment
as the ad-share program — read it before starting any of these in a
future session, the product decisions are already made:

- **One-click social publishing** — LinkedIn, TikTok, Instagram,
  Facebook, WhatsApp, multiple platforms from one click in the
  composer, not a bolt-on scheduler.
- **AI content drafting** — two distinct jobs: session capture via
  Firefly/Read AI, and polishing raw notes into a publishable post via
  Claude/Gemini/ChatGPT (user's choice of model).
- **Client-driven session management** — the booking calendar is
  currently a static demo; the real version needs client-initiated
  rescheduling (not just booking), reminders on both sides, and an
  actual charge behind "Confirm & pay".

## Ops checklist — uploads, indexes, profiles (manual steps)

1. **R2 CORS (required for image uploads).** Cloudflare dashboard → R2 →
   `notesapp-media` → Settings → CORS policy → paste `scripts/r2-cors.json`.
   Without it the browser's preflight to the presigned URL fails and the
   form shows "Failed to fetch". The presign code also no longer adds the
   CRC32 checksum header (`lib/r2.ts`), which R2 rejects on preflight.
   Every site address must be in the list: `app.notesapp.name.ng`, `notesapp.ng` and `www.notesapp.ng` were added for the app address, so re-paste it into **both** buckets after any change.
2. **Firestore indexes.** `firestore.indexes.json` already defines the
   `notifications` (recipientUid + createdAt) and `comments` indexes, but
   they must be deployed to the new project:
   `firebase deploy --only firestore --project notesapp-a1402` (indexes + rules; `firebase.json` is now in the repo — run from the repo root).
3. **Founder profiles.** `/u/emmanuel` and `/u/chimdinma` now fall back to
   the static profile in `lib/admin.ts` if no `users` doc exists yet.
   Real docs are still created on the founder's first admin sign-in.
4. Inter-*.woff2 404s and "[Smart Unit Converter]" console lines come from
   a browser extension, not this app.

## Gap audit (README + /roadmap) — what's left

> **Historical (written in September 2026).** Since then: payments, rescheduling, custom-claims admin, rules tests, account
> deletion/export, consent, rate limiting, media domain, ad share, partner API (Enterprise API), video upload and error monitoring
> are all built. See "Where things stand" at the top for the current list.

Fixed in code: `.env.local.example` (referenced above but was gitignored and
missing) now exists; `/api/upload` accepts any account `firestore.rules`'
`isPublisher()` allows (was admin-only, so non-admin publishers got 401);
removed stray `lib/journals-directory_.ts` and `tsconfig.tsbuildinfo`.

Still not built (product decisions already made, see sections above):
1. Real payments (Paystack/Flutterwave) — booking "Confirm & pay (demo)",
   subscriptions, merch. Highest priority per /roadmap ("get paid").
2. Client-driven rescheduling + reminders (WhatsApp/email).
3. One-click social publishing; AI drafting via MCP + notetaker handoff.
4. Video upload + compression (image upload only today).
5. Ad-share program; subscription billing; partner API for Precheks.
6. Custom-claims migration replacing the hardcoded 2-email admin allowlist
   (duplicated in `firestore.rules`, `lib/admin.ts`, `lib/firebase-admin.ts`).
7. Leftover `NEXT_PUBLIC_CLOUDINARY_*` env references and `test-r2.mjs`
   (root-level dev script) can be cleaned up once R2 is confirmed working.

## Payments, payouts, rates, reminders (built)

**Media note:** images/avatars uploaded before the migration still serve
from Cloudinary (`next.config.js` keeps `res.cloudinary.com`); they were
never copied to R2. Everything uploaded from now on goes to R2.

### Publisher rates — `/profile/publishing`
Any publishing account (staff/volunteer/paid tier/admin) sets its own:
session price (₦5,000–₦500,000, enforced server-side), session length,
weekly availability (Lagos time), and monthly journal-subscription price
(₦1,000–₦100,000 — my chosen bounds, adjust in `LIMITS`,
`lib/booking-time.ts`). Stored in `publisherSettings/{uid}` (public
read, server-write only via `/api/publisher/settings`). Sessions and
subscriptions stay hidden on a profile until the publisher enables them
**and** has a verified payout account.

### Money flow
1. Buyer pays through Paystack (`/api/paystack/initialize` → hosted
   checkout → `/booking/confirm`; webhook is the backup). Price, slot,
   and plan come from the publisher's server-side settings.
2. **All money lands in the platform's Paystack balance — no split at
   charge time.** That's deliberate: a Paystack split settles to the
   publisher immediately, which contradicts "nobody is paid until the
   session has happened". Each payment writes a `ledger/{reference}` entry
   (gross, commission from `lib/tiers.ts` by the publisher's tier, net).
3. Sessions: releasable after the session ends. Subscriptions: releasable
   7 days after each charge (dispute window). Admin releases them in
   `/admin/payments` → Paystack Transfer to the publisher's verified bank
   account (`payoutAccounts/{uid}`, created via Paystack account
   resolution + transfer recipient). Admin can also **Dispute** (freeze:
   no-show/complaint) or **Refund**. Double-booked slots show up there
   for refund too.
4. Subscriptions use Paystack **plans** (monthly). Renewals arrive via
   webhook and extend `currentPeriodEnd`; cancellations keep access
   until that date. Legacy free "demo" subscriptions are grandfathered;
   clients can no longer create subscriptions (rules).
5. Enterprise commission is "custom" — until a per-account override
   exists it uses the 5% floor.

**Paystack setup:** `PAYSTACK_SECRET_KEY` (start with `sk_test_`);
webhook URL `https://www.notesapp.name.ng/api/paystack/webhook`
(events: charge.success, subscription.disable/not_renew,
transfer.success/failed/reversed). **Transfers must be enabled on the
Paystack account, and "Confirm transfers before sending" (OTP) turned
off** in Settings → Preferences, or releases will stall awaiting OTP.
Redeploy `firestore.rules`.

### Emails & reminders
Booking confirmation (both sides) is sent immediately via Resend
(`RESEND_API_KEY`, `EMAIL_FROM`; verify the sending domain in Resend).
24-hour and 1-hour reminders come from `GET /api/cron/reminders`, which
must be hit every ~15 min with `Authorization: Bearer $CRON_SECRET`.
Vercel Hobby only allows daily crons, so use Vercel Cron on Pro or a free
pinger such as cron-job.org. WhatsApp reminders: later (needs Meta
template approval).

### Suggested gaps — awaiting approval (historical — mostly built since; see "Where things stand")
Password reset + email verification · bookings dashboard for clients and
publishers · cancellation/refund policy + self-serve cancel · Terms &
Privacy consent before payment · account deletion + data export ·
rate-limiting on upload/payment endpoints + real image validation ·
admin allowlist → custom claims · Firestore rules tests (emulator) ·
error monitoring (Sentry) · custom media domain
`media.notesapp.name.ng`. Also: merch checkout, tier billing, ad-share,
auto-release of payouts, an in-app link to `/profile/edit` from the
header (it's only reachable from your own profile page today).

## Password reset + email verification (built)

- `/forgot-password` sends Firebase's reset email (same response whether
  or not the address has an account, to avoid leaking who's registered);
  the login page links to it and now distinguishes rate-limit and network
  errors from wrong credentials.
- Signup sends a verification email automatically. `VerifyEmailBanner`
  (site-wide) lets unverified users resend it (60 s cooldown) or refresh
  once verified.
- **Payments require a verified email** — enforced server-side in
  `/api/paystack/initialize` from the ID token's `email_verified` claim.
  Existing accounts that never verified will see the banner and must
  verify before paying.
- Firebase Console to-do: Authentication → Templates → customise the
  reset/verify emails (sender name, subject) and set the action URL/
  language; Authentication → Settings → Authorized domains must include
  `www.notesapp.name.ng`. The default `noreply@…firebaseapp.com` sender
  often lands in spam — configure a custom SMTP sender there if so.

### Build order for the remaining approved items (historical)
Each is its own session; nothing below is started except what is marked
built above: (1) bookings dashboard · (2) cancellation/refund policy +
self-serve cancel (needs your policy: e.g. full refund ≥48 h before, 50%
24–48 h, none <24 h?) · (3) terms/privacy consent · (4) rate-limiting +
image validation · (5) custom-claims admin migration · (6) rules tests ·
(7) Sentry · (8) media custom domain · (9) account deletion/export ·
(10) rich-text drafting · (11) video upload · (12) social publishing ·
(13) AI drafting/MCP · (14) ad-share · (15) Cloudinary/test-r2 cleanup
once R2 is confirmed.

## Session 5 — dashboard, cancellations, consent, hardening, admin claims, rules tests, editor

**Bookings dashboard** — `/bookings` (linked in the header): upcoming and
past sessions for both roles, with a cancel button.
**Cancellation policy (approved)** — `lib/cancellation.ts`: client cancels
≥48 h before → 100% refund, 24–48 h → 50%, <24 h → none; publisher cancels
→ always 100%. `POST /api/bookings/cancel` claims the booking, refunds via
Paystack (partial when needed), frees the slot, adjusts the ledger (a kept
portion becomes releasable to the publisher minus commission), emails both
sides. Bookings are now keyed by payment reference; `slotLocks/` holds
one doc per slot (deleting it frees the slot).
**Terms + Privacy** — `/terms`, `/privacy` (**drafts — have a Nigerian
lawyer review; NDPC registration may apply**), required checkbox at
signup, consent stored on the user doc; older accounts are asked once at
their first checkout. Bump `LEGAL_VERSION` (`lib/legal.ts`) to force
re-acceptance.
**Hardening** — `lib/rate-limit.ts` on upload, payment, verify, cancel,
payout, settings, consent, slots, banks (in-memory per server instance —
a speed bump, not a global cap; swap for Upstash if abuse appears).
Uploads: type allowlist, per-purpose size caps (avatar 5 MB, image 10 MB),
`Content-Length` signed into the presigned URL, and a magic-byte check so
a renamed non-image is rejected in the browser.
**Custom-claims admin** — admin = Firebase claim `admin: true`.
Migration (do in order, nothing breaks in between because the old email
list still works): (1) `FIREBASE_SERVICE_ACCOUNT_KEY='…' node scripts/set-admin-claims.mjs ezurukam@gmail.com precheks.info@gmail.com`;
(2) both founders sign out and in; (3) deploy rules + code; confirm
`/admin` works; (4) the legacy email fallback has been removed (done) — admin is the claim only. Add and remove staff later from
**Admin → Team access** (see *Staff roles* below).
**Staff roles** — `lib/admin-access.ts` (pure, shared by the browser, the API routes and the tests).
Claims: `admin: true` plus `adminRole: "super" | "admin"` and, for admins, `depts: [...]`.
A bare `admin: true` (accounts set up before roles existed) is a super admin. Departments:
`support` (Customer care), `moderation` (Trust & safety), `finance`, `growth` (Growth & partnerships),
`content` (Editorial), `product` (Product & tech). A super admin sees everything; an admin sees only the
pages and data of their departments (`ADMIN_SECTIONS` lists who can open what). The owner is whoever
`OWNER_EMAIL` names (defaults to the first founder in `lib/admin.ts`): only the owner appoints or removes
super admins; other super admins appoint and remove admins and choose departments; nobody changes the
owner or themselves. Manage it all at **Admin → Team access** (`/api/admin/access`; changes are logged in
`adminAccessLog`, the person gets a bell, and narrowing or removing access signs them out of old sessions).
The person must already have an account. Enforcement is in three places: `verifyAdminRequest(token, need)`
on every admin API route, `isSuper()/adminHas()/adminHasAny()` in `firestore.rules`, and the nav/page gate
in the browser. Note: a token already issued keeps its claims until it refreshes (up to an hour) for direct
database reads; API routes check revocation on every call. Deploy with `firebase deploy --only firestore`.
`POST /api/admin/set-admin` was removed.
**Store reviews and recommendations** — `lib/reviews.ts` (rules), `lib/reviews-server.ts`, `/api/store/reviews`, `/api/recommendations`, `components/ReviewsPanel.tsx` (item page and store page) and `components/RecommendationsPanel.tsx` (profile, people and organisations). Reviews: only a buyer with a delivered or confirmed physical order, or a digital purchase, can review; one per item (editable); the seller replies once; running totals live on `storeStats` (`ratingSum`, `ratingCount`). Recommendations: any signed-in member writes one per person; it is public only after the person approves it (`pending`, `approved`, `hidden`); max 10 waiting per author. Both collections (`storeReviews`, `recommendations`) are server-only in the rules, and included in account export and deletion. `/trending` has a third tab, Top store items (score = views + 5 × saves, from `storeStats`; padded to ten with the newest unviewed items, marked New).

**Granola in the team hub** — `lib/granola.ts`, `/api/admin/granola` (+ `/callback`), `components/GranolaPanel.tsx` on `/admin/team`. #NotesApp is an MCP client of Granola's hosted server (`GRANOLA_MCP_URL`, default `https://mcp.granola.ai/mcp`): discovery (protected-resource + authorization-server metadata), dynamic client registration (client id kept in `integrationClients/granola`), OAuth with PKCE, refresh, then streamable-HTTP JSON-RPC (`initialize`, `notifications/initialized`, `tools/call`). Per staff member; tokens encrypted with `ACCOUNT_DATA_KEY` in server-only `granolaConnections` (deleted with the account; one-time sign-in states in `granolaStates`, 10 min). Tools used: `list_meetings`, `query_granola_meetings` (and `get_account_info`); the transcript tool is not on our plan. Notes are never stored; ticked bullet lines of an answer become work items (this week, owner = the person). Needs `NEXT_PUBLIC_SITE_URL` right (the redirect is `<site>/api/admin/granola/callback`). Tested against a local mock server (OAuth, SSE and JSON replies, refresh, revoke); not yet against the live Granola server.

**Pricing & revenue rates** — Admin → Pricing (`/admin/pricing`, owner and super admins; `/api/admin/pricing`, `lib/pricing.ts` for the shape, checks and `applyPricing`, `lib/pricing-server.ts` for storage). One saved object in `platformSettings/pricing` (server-only; change log in `pricingLog`) covers Pro and Business monthly/yearly prices, Enterprise "from" prices and floor rates, session/subscription/gift, physical and digital commission per plan, publisher ad share, the verified-badge and gold prices, and the boost and ad packages. The code still reads `TIERS`, `GOLD_PRICING`, `BOOST_PACKAGES`, `AD_PACKAGES` and `BADGE_PRICE_KOBO`; `applyPricing` writes the saved values into them in place. Pages: the root layout reads the saved config (cached 60 s, `revalidatePath` on save) and `PricingHydrator` applies it in the browser before anything renders. Server money paths (checkout initialize, fulfilment, renewals, loadPublisher, plan codes, ad share) call `ensurePricing()` first (20 s cache per instance). Paystack plans are re-created when a price changes, so existing subscribers stay on the plan they bought. Not editable here: per-account Enterprise rates (those are on the Enterprise admin page), gift amounts, and the limits per plan.

**Expenses due** — shown on the team hub and the money ledger (`components/DuesPanel.tsx`, `/api/admin/dues`, `lib/dues.ts`, `lib/dues-server.ts`, server-only `financeDues`). Manual items (bill, renewal, date, optional amount) plus free plans that turn paid (derived from Grants & subscriptions, day after the free period ends). The `dueReminders` cron job messages owner, super admins and finance at 14, 7, 3, 1 and 0 days and once when overdue. "Mark paid" writes an expense entry into the ledger (normal ledger rules) and closes the item. Not on Traction on purpose: that page is for growth numbers. Grants can also be `pending` (applied for, not counted or reminded) until approved.

**Grants & subscriptions** — Admin → Team hub → Grants & subscriptions (`/admin/team/grants`, `/api/admin/grants`, rules in `lib/grants.ts`, server in `lib/grants-server.ts`, server-only `grants` collection). Tracks credits (usage is deducted) and free-period plans (seats, list rate, months, what they cost after), with templates for the Claude Startups credit, Claude Team, Moda Pro and Granola Business. Values are USD cents; the person enters the naira-per-dollar rate, and "Add to ledger" writes an in-kind `grant` income entry (counted separately from cash). The `grantReminders` cron job (in `/api/cron/reminders`) messages the owner, super admins and finance at 30, 14, 7, 3, 1 and 0 days, once per threshold, and closes grants past their end date. Finance edits, product reads. List prices in templates are prefilled from public pricing pages and must be checked against invoices.

**Money ledger** — Admin → Team hub → Money ledger (`/admin/team/finance`, `/api/admin/finance`, `lib/finance.ts` for the rules,
`lib/finance-server.ts` for the logic). Expenses, payroll and money in that isn't platform revenue (grants, sponsorships, direct
transfers), with receipts and invoices (private R2 bucket, short-lived links, same bucket and CORS as message files), next to
the platform's own revenue (shared with /admin/revenue through `lib/revenue-server.ts`). Month-by-month and by-category totals, CSV
export. Who: **finance** (and super admins) record entries dated today or up to 3 days back (`BACKDATE_DAYS`), add receipts to any
entry and void recent ones with a reason; **product** reads everything except payroll lines (payroll shows as a total); only the
**owner** (`OWNER_EMAIL`) enters older dates, edits, voids history and bulk-imports a CSV (up to 500 rows, checked first,
duplicates skipped). Nothing is deleted. Collections `financeEntries` and `financeLog` are server-only in `firestore.rules`.
**Profile work lines** — optional `industry` ("What do you do?", a fixed list in `lib/profile-work.ts`), `jobTitle` and `workplace` on the
public `users` document: asked at sign-up (organisations only get the industry), editable in Edit profile, shown as "CEO at Acme" under the
name (`headline()`), listed in `/api/public/users`, and counted on Admin → Users ("What our members do"). `firestore.rules` allows only
those keys with length limits (`workOk`). Privacy Policy mentions them; `LEGAL_VERSION` was not bumped (voluntary public profile info,
so no forced re-acceptance), bump it if you change that.
**Nana AI and the help centre** — one chat (`components/NanaPanel.tsx`) shown as the corner button (`NanaChat`), the conversation pinned at the top
of Messages (`/messages/nana`), her own page (`/nana`) and an Ask Nana panel in the team hub. `POST /api/nana` → `lib/nana-server.ts`:
the official `@anthropic-ai/sdk`, `claude-opus-5-5` by default at low effort, the knowledge base in a cached system block, server-side
fallbacks on. **Who pays, in order:** the member's own connected AI account (`lib/ai-connect.ts`, an Anthropic key checked at connect time and kept
AES-GCM encrypted in `aiConnections` with `ACCOUNT_DATA_KEY`), then #NotesApp's `ANTHROPIC_API_KEY` (limited by rate limits, `NANA_DAILY_LIMIT` for
the day and a per-person allowance), and with neither, or if the AI is out of credit, rejects the key or is down, **Nana answers from the knowledge
base alone** (`lib/nana-kb.ts`: searches the articles and replies in a friendly template with links, detects requests for a person), so the chat
never stops. The knowledge base is `lib/kb-articles.ts` (built-in articles that read the real prices and limits from code) plus articles staff write at
**Admin → Help & Nana** (`kbArticles`; a staff article with a built-in slug replaces it); readers see the same articles at `/help`. In the team
hub, `context: "hub"` (admin sign-in required) adds team-only articles (`internalArticles()`) and the person's open items (`lib/nana-hub.ts`).
Replies are checked before showing: links survive only if they point at a page of ours that exists (`sanitizeLinks`), and the `[[HANDOFF]]` /
`[[GAP]]` tags the model adds are removed. Visitors must give a name and email (members are recognised from their sign-in). Chats are saved in
`nanaChats` (server-only); a request for a person creates a lead in the Leads inbox; the Chats tab shows what Nana couldn't answer.
**Writing help** (`POST /api/nana/assist`, `lib/nana-assist.ts`, button `components/NanaAssist.tsx`): improve / shorten / expand / friendlier /
more professional / notes-to-draft in the journal composer, a post for LinkedIn or X in the share panel (limits enforced on the result), and
reply suggestions and polish in a conversation. Text is not stored. It needs an AI account (own key, or ours within `NANA_ASSIST_DAILY` per person
per day, default 20); the knowledge base cannot write. Variables: `ANTHROPIC_API_KEY` (optional, Sensitive: without it Nana still works from the
help centre and members can connect their own), `NANA_MODEL` (for example `claude-haiku-5-5` to spend less), `NANA_DAILY_LIMIT` (replies a day, default
1500), `NANA_CHAT_PER_USER_DAILY` (default 100), `NANA_ASSIST_DAILY` (default 20). No voice: Nana is text only.
**Site themes (v0.17):** Business and Enterprise members choose `legacy` or `aurora` (`lib/site-themes.ts`) under Edit profile (`components/SiteThemePicker.tsx` → `POST /api/site/theme`, plan checked on the server, stored as `siteTheme` on `users/{uid}`; client rules only restrict the keys a member *changes*, so the server-written field does not break profile edits). `data-site-theme` on the member-site layout carries it; Aurora styles `SiteHome`, `SiteShop` (category chips, featured item), `SiteNotes`, the header and the journal rail (`JournalDetail` `site.theme`). Default is legacy. **Moments viewer (v0.16):** one overlay player for phone and desktop (`components/moments/MomentViewer.tsx`): tap the left 30% to go back, elsewhere to go on; owners see stats, an auto-loaded Who-watched list and their other moments on `lg`+, and a 👁 pill sheet on phones. **Journal page (v0.16):** `components/JournalDetail.tsx` is a two-column grid on `lg`+ with an author rail (the Book/Gift cards stay inline under the article below `lg`; custom-domain note pages keep the single column). **Look and feel (v0.15):** `components/PageHero.tsx` (crimson hero band for About, Pricing, Help, Track), `components/FooterCta.tsx` (call to action opening the footer), crimson masthead in `app/(main)/layout.tsx` (`AuthNav onDark`), profile header card, two-pane Messages (`app/(main)/messages/layout.tsx`, the list shows left from `lg`), and a three-column Moments viewer (`components/moments/MomentViewer.tsx`, rail and side panels from `lg`/`xl`; quick reactions like the moment and reply with the emoji). Avatar rule: people are circles, organisations rounded squares (`accountKind === "organisation"`). **Store categories, saves, views, ships-from:** `lib/store-meta.ts` (categories, `shipsFrom`), `category`/`shipsFrom` on `storeItems` (rules validate both), saves in server-only-written `storeFavorites/{uid}_{itemId}` (a member reads only their own), public counters in `storeStats/{itemId}` = `{ownerUid, views, favs}` written only by `lib/store-stats-server.ts` via `POST /api/store/favorite` and `/api/store/look` (browser sends at most one view a day per item; the seller's own views are ignored). `StorePageClient` and `ShopItemView` are the redesigned storefront and item page; `/saved` lists a member's saves. **Store sizes:** sellers add sizes (and an optional second option such as Colour) one entry at a time with a ✔ in `components/StoreManager.tsx`; `variantStock` is sparse (only saved entries, at most 60) and each option has up to 20 choices (`MAX_CHOICES`, `MAX_VARIANTS` in `lib/store.ts`, mirrored in `firestore.rules`, which needs `firebase deploy --only firestore`). A combination that was never saved is simply not offered. **Limits only when we pay:** the per-person/per-day allowances and the hourly request limits (`/api/nana`, `/api/nana/assist`) apply only to #NotesApp's AI;
a member with their own key connected is never limited by us. **Booking in replies:** for a suggested reply in a conversation, `lib/nana-booking.ts` adds the
member's booking link and next open times (availability minus `slotLocks`) when they take paid sessions and have a payout account; otherwise Nana is told
not to mention booking. **Status and partners:** `/status` has a "Claude AI (Anthropic)" line (lists models with our key; "Not enabled yet" without one) and
`lib/partners.ts` has the Anthropic card (`public/images/partners/anthropic.png`). **Help article format:** `Markdownish` supports `## headings`; an
article page passes `external` so a Sources list can link to https sites (Nana's own replies never can). Example: the built-in "Who is Emmanuel Adams?"
(`who-is-emmanuel-adams`); a staff article with that slug replaces it.
**Rules tests** — `npm run test:rules` (needs Java; starts the Firestore
emulator): 11 tests covering profile-field lockdown, server-only money
collections, booking/ledger/payout read scopes, subscriptions, claims and
notes. Runs in CI (`.github/workflows/ci.yml`) with `tsc`.
**Editor** — journal composer now has a formatting toolbar (bold,
italic, headings, quote, lists, code, link, divider, inline image
upload), Ctrl+B/I/K, Write/Preview tabs, word count, and browser-local
draft autosave/restore. Content is still Markdown, so existing journals
and Precheks' shared notes render unchanged.

Still queued at the time (since done except social publishing and AI drafting/MCP): Sentry (built-in error monitoring
instead), account deletion/export, media domain verification, video, ad-share, partner API.

## Step-by-step: switch admin to custom claims

Do this from your own computer, in the repo folder, on the branch/main
that contains `scripts/set-admin-claims.mjs`. Nothing breaks midway —
the old email list keeps working until step 8.

1. **Get a service-account key.** Firebase Console → project
   `notesapp-a1402` → ⚙ Project settings → *Service accounts* → *Generate
   new private key* → download the JSON. Treat it like a password; never
   commit it.
2. **Install deps** (once): `npm install`.
3. **Run the script** (Git Bash on Windows shown; the key must be ONE line):
   ```bash
   export FIREBASE_SERVICE_ACCOUNT_KEY="$(cat ~/Downloads/notesapp-a1402-key.json | tr -d '\n')"
   node scripts/set-admin-claims.mjs ezurukam@gmail.com precheks.info@gmail.com
   ```
   (PowerShell: `$env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\key.json"` then the
   same `node …` line.) Expected output: `Granted admin: <email> (<uid>)` twice.
4. **Delete the key file** from Downloads when done.
5. **Sign out and back in** on the live site, as each founder (claims are
   read from the login token).
6. **Deploy** this branch's code + rules
   (`firebase deploy --only firestore --project notesapp-a1402`, and merge
   for Vercel).
7. **Verify:** `/admin` loads, you can open `/admin/payments` and publish a
   journal. If something is locked out, nothing is lost — the legacy email
   check is still active; re-run step 3.
8. **Legacy path removed.** The founder-email fallback is gone from
   `firestore.rules`, `lib/firebase-admin.ts` and `lib/admin-claims.ts`; admin is the
   `admin` claim only. Staff are managed from Admin → Team access (the script only bootstraps the first super admin).
   If an admin is ever locked out, re-run `scripts/set-admin-claims.mjs <email>` and have
   them sign out and in.

**Bell notifications for purchases and orders.** `sendEmail` takes an optional `bell`
(`{ uid, type, linkHref }`); the notification is written first, so it appears even when email
isn't configured. Every transactional email now carries one: merch (pre-order, printed, shipped,
delivered, hand-offs), store orders (new order, dispatched, delivered, hand-offs, dispute,
buyer-confirmed, payout), bookings (confirmed, new, reminders, cancelled), ads (in review, live,
declined, refund), plans/trials, boosts and subscriptions, gold/badge payments, and organisation
verification and team invites. New types: `order`, `merch`, `booking`, `ad`, `plan`, `org`.
Server writes bypass the client-create rules, so `firestore.rules` is unchanged.

**Booking policy: rescheduling, problem reports, automatic payouts.** One policy, one file
(`lib/cancellation.ts`, shown on the booking pages and Terms):
- *Cancel* (already existed): 48h+ → full refund, 24–48h → 50%, under 24h → none; publisher cancels → full refund.
- *Reschedule* (`POST /api/bookings/reschedule`, logic in `lib/bookings-server.ts`): the client can move
  their own session free, up to 2 times, while it is at least 24h away, to an open slot in the
  publisher's availability that is itself 24h–60 days ahead. One transaction swaps the slot lock, updates
  the booking (and resets the reminders) and moves the ledger's `releaseAfter`; price, refund rights and
  earnings are unchanged. Both sides get an email and a bell notification.
- *Report a problem* (`POST /api/bookings/report`): within 24h after the session ends the client can
  report a no-show etc. That freezes the payout (`ledger.status = "disputed"`), emails
  `SUPPORT_EMAIL` (default hello@notesapp.name.ng), the client and the publisher, and an admin decides
  on `/admin/payments` (release or refund).
- *Automatic payout* (`lib/payouts.ts`, run by `/api/cron/reminders`): booking earnings are transferred
  24h after the session ends, unless frozen. It skips publishers with no payout account (they get a
  bell notification), retries a failed transfer up to 3 times and then leaves it for a manual release
  (the reason shows on `/admin/payments`). Set `AUTO_PAYOUTS=off` in Vercel to pause it. The admin
  "Release" button uses the same code (`releaseLedgerEntry`). Gifts, subscriptions and store orders
  are not auto-released.

**Going live with Dojah.** No code change: (1) in Dojah, switch to live mode, create the personal and
corporate hosted widgets and top up the wallet; (2) Vercel: set `DOJAH_APP_ID`, both
`NEXT_PUBLIC_DOJAH_WIDGET_*` ids to the **live** widget ids, and **delete `DOJAH_API_BASE`** (that is what
selects the sandbox host and, for corporate checks, skips the registration-number match that production
enforces); (3) register the production webhook locally with the live secret key (command in the Dojah
section above, without `DOJAH_API_BASE`), copy that subscription's webhook secret into
`DOJAH_WEBHOOK_SECRET`; (4) redeploy, run one real check for a real corporate and personal account, and keep
`DOJAH_AUTO_APPROVE` off until a few real results look right.

**Digital downloads, store boosts, and the store layout.** A store item is `kind: "physical"` (default) or
`"digital"`, chosen on the add-item form and fixed afterwards (rules refuse switching).
- *Digital*: the seller uploads a file (≤ 200 MB; pdf, epub, zip, mp3/m4a/wav, mp4/mov, docx/xlsx/pptx, txt/csv, png/jpg/webp)
  straight to a **private** R2 bucket via `POST /api/store/file-upload` (signed PUT) and `POST /api/store/files` (server checks
  the object, writes `storeFiles/{itemId}` — never client-readable — and the public name/size). Buyers pay with checkout kind
  `digital` (they must tick that it is final); `digitalPurchases/{reference}` is created and the file is available at once through
  `GET /api/store/download` (one-minute signed link; the first download makes the sale final — the admin refund is then refused).
  No stock, no delivery, no tracking. The seller's money is held 7 days (`DIGITAL_HOLD_DAYS`), then released automatically by the
  cron (same retry rules as session payouts; `AUTO_PAYOUTS=off` pauses it).
  **Setup:** create a second R2 bucket that is *not* exposed on any public domain, set `R2_PRIVATE_BUCKET` in Vercel, and apply
  `scripts/r2-cors.json` to it too (the browser PUTs the file to it). Without `R2_PRIVATE_BUCKET`, digital items can't be uploaded or bought.
- *Commission* (`lib/tiers.ts`): digital 20 / 15 / 10 % (Basic / Pro / Business; Enterprise negotiated, 5% floor); physical stays 8 / 5 / 4 / 3 %.
  Both are on `/pricing` and `/store-selling`.
- *Store page*: a **Digital downloads** section first, **Physical items** below; a download without its file attached is hidden from buyers.
- *Boosting items*: `/boost/item/<itemId>` (a "Boost" link next to each item in the store manager) reuses the post-boost packages. A boost
  doc carries `itemId`; `/api/boosts/active` returns `href`/`kind` and takes `?kind=item|post` and `?owner=<uid>`; boosted items show in the
  Journals strip, the `/shop` page, and at the top of the owner's store page.
- *Where buyers/sellers look*: Orders → My purchases → **My downloads**; Orders → Sales from my store → **Download sales**.
- Terms 5g gained a digital-downloads paragraph and `LEGAL_VERSION` moved to 2026-10-03, so each member is asked to accept once at their next payment.

**Pitch-readiness: traction snapshot, Trust & security, data rights, error monitoring.**
- *Traction snapshot* — `/admin/traction` (`lib/traction.ts`, `GET /api/admin/traction`): registered users, publishers, sellers and items, organisations, gold-verified, store orders, digital sales, sessions, merch, boosts, total money processed (refunded, pending and slot-conflict payments excluded), paying customers, commission, payouts made, money held in escrow, by-type and six-month tables. "Copy summary for a deck" and CSV download. Counts only — no personal data. **Stored snapshots (`lib/stat-cache.ts`):** the traction numbers and the revenue report (`/admin/revenue`, every date range at once) read whole collections, so they are kept in `statCache/{traction|revenue}` and rebuilt at most once an hour (traction) or every 15 minutes (revenue) across all server instances; opening the page costs one read, and **Refresh now** (`?fresh=1`) rebuilds straight away. The team hub reads the same traction snapshot. Reads ask only for the fields used (`select()`). `statCache` has no client rule, so only the server reads it. The admin payments page loads every open ledger entry (held, disputed, transferring) plus the newest 300 others and the newest 300 boosts, not the whole collections.
- *Trust & security* — public `/security` (linked in the footer and sitemap): payments and held money, signed webhooks, private downloads, tested rules, identity checks, monitoring, data rights — and an honest "still building" box (no certifications, no independent pen test yet). Keep it true: only claim what the code does.
- *Data rights* (`lib/account-server.ts`, `/api/account/export`, `/api/account/delete`, `components/AccountData.tsx` on `/profile/account`): download a JSON copy of your data; delete your account after a fresh sign-in (≤ 10 minutes) and typing your username. Refused while money or obligations are open (unpaid earnings, open store/merch orders, upcoming sessions, active plans or subscriptions, running ads/boosts, co-authored posts, a team, or an admin account). Deletion removes the profile, posts (with their comments), your comments, store items and private files, follows, notifications, payout account and settings, frees the username and deletes the login; payments, bookings and orders are kept with email, name, address and phone replaced by `[deleted]`. Per-post likes aren't searched out.
- *Error monitoring* (`lib/monitoring.ts`, `/admin/errors`, `components/ErrorReporter.tsx`, `app/error.tsx`): unexpected server errors (caught where routes call `friendlyMessage`, filtered to real faults rather than deliberate messages) and browser errors (`/api/errors`, rate-limited, bots ignored) are grouped by fingerprint into `errorLogs` with a count, scrubbed of emails/tokens/ids, and expire after 30 days (the TTL policy is declared in `firestore.indexes.json`, so the next `firebase deploy` creates it). The first sighting of each new error emails `SUPPORT_EMAIL` (max 10 an hour). No third-party account is needed; Sentry can be added later if wanted.

**Scheduled-jobs status.** `/api/cron/reminders` writes `cronRuns/reminders`
(server-only, no client rules) after every run; `/status` shows it as
"Scheduled jobs": operational under 30 min old, slow at 30–60 min or after a
partly failed run, down beyond 60 min.

## Session 6 — ordering, trending, status (built) + boosts & gifts (proposal)

**Chronological order everywhere.** Root cause of "wrong order": `date` is
a string in mixed formats (ISO from the composer, RFC-2822 like
`Thu, 08 May 2025…` on seeded/Precheks notes), and Firestore orders strings
lexicographically — RFC dates sorted *ahead of* newer ISO ones (and notes
without a date vanished). `lib/dates.ts` now parses to timestamps and
`getAllNotes` / journals lists sort newest-first in code. Profiles, the
journals directory, search and "more notes" all derive from those, so they
follow. `@notesapp`'s 5 explainer posts are an intentional fixed series
(no dates), so they keep their reading order.

**Trending** — `/trending` (header nav): top publishers and top posts.
Visits are counted per page per day (`pageViews/`, server-only) via
`POST /api/views` (one count per visitor IP per page per 30 min, bots
ignored — a popularity signal, not audited analytics). `GET /api/trending`
ranks the last 7 days (falls back to lifetime `viewCount` until windowed
data exists) and is CDN-cached 5 min. Publisher score = profile visits +
visits to their posts. Existing lifetime `viewCount` still increments as before.

**Status page** — `/status` (footer → Company). `GET /api/status` checks
database, auth, R2 uploads, media domain, private download storage, the
Enterprise API, custom-domain connection (Vercel API — checks the token works),
Paystack, Resend (each "not enabled yet" if its key is missing), shows up/slow/down + latency,
cached 60 s, page auto-refreshes. It runs inside the app, so it can't
report the app itself being unreachable — add an external monitor
(UptimeRobot / Better Stack free tier) on `/api/status` for that, and
optionally point a `status.notesapp.name.ng` hosted page at it.

The page also shows **recent response times** (bars from your browser's last
24 checks, kept in localStorage), an **incident history** and **email
subscriptions**. An incident opens after two consecutive slow/down checks and
resolves on the first clean one (state in `settings/statusState`, incidents in
`statusIncidents`, subscribers in `statusSubscribers` — all server-only);
subscribers are emailed on open and resolve with a one-click unsubscribe link
(`GET /api/status/subscribe?id=&t=`). Checks run when someone loads /status or
an external monitor pings `/api/status`, so ping it every 5 min for reliable
incident detection.

### API, Console, Docs and custom domains (Enterprise)
**Access.** Members request it through the contact form (`/contact?topic=api` opens it on the "API access, Console & Enterprise" topic, which lands in `/admin/leads`). `users/{uid}.apiAccess` (admin-only field; users can't write it — rules-tested) is switched on per
account at `/admin/api-access`, which also lists/activates custom domains. Turning it off revokes the
account's keys and pauses its webhooks. Console (`/console`) shows keys/webhooks only with `apiAccess`; the domain
section needs a tier with `customDomain` (Enterprise).

**API (`/api/v1/*`, `lib/api-keys.ts`, `lib/api-v1.ts`).** Keys are `nak_<id>.<secret>`; only a SHA-256 of the secret is
stored (`apiKeys/{id}`, server-only), compared in constant time, shown once. Scopes: `read:posts`, `write:posts`,
`read:bookings`, `read:orders`, `read:earnings`. 120 req/min per key (in-memory limiter, like the rest of the app).
Endpoints: `GET /me`, `GET|POST /posts`, `GET|PATCH /posts/{id}`, `GET /bookings`, `GET /orders` (`?kind=digital`),
`GET /earnings`. `POST /posts` takes an `Idempotency-Key` (`apiIdempotency`, 24 h TTL). Buyer/client PII (email, phone,
street address) is never returned. The docs page renders from `lib/api-docs.ts` — edit endpoints there and in the route together.

**Webhooks (`lib/webhooks.ts`).** `webhookEndpoints` (server-only, with signing secret) and `webhookDeliveries` (30-day TTL).
Events: `booking.created`, `order.paid`, `digital.sold` (emitted from `lib/payments.ts` after settlement),
`payout.released` (from `lib/payouts.ts`), `post.published` (API). Signature header
`NotesApp-Signature: t=<unix>,v1=<HMAC-SHA256 of "t.body">`. Targets must be public HTTPS names (private/loopback/IP
literals refused, DNS-checked), 5 s timeout, no redirects. One attempt per event — failures are logged and can be resent
from the Console.

**Custom domains (`middleware.ts`, `lib/domains.ts`, `lib/host.ts`).** One domain per account (subdomain or root);
`customDomains/{host}` is server-only. With `VERCEL_API_TOKEN` + `VERCEL_PROJECT_ID` (+ `VERCEL_TEAM_ID` for a team project)
the domain is added to the Vercel project and checked through the Vercel API; without them it stays *pending* until an admin adds
it in Vercel and presses Activate. Middleware does nothing on our own hosts. On a member's domain `/` → their profile (or store, their
choice), `/store`, `/journals/<slug>` and `/shop/<id>` (only if they belong to that member) are served; everything else (login,
checkout, bookings…) 307s to `www.notesapp.name.ng`, because sign-in and Paystack live there. The shop page shows
"Continue to secure checkout" on a custom domain and a "← Back to the store" link when it arrives with `?from=<verified domain>`.
Known limits: full sign-in/like/comment on the custom domain isn't supported (those hop to the main site), and webhooks
are single-attempt.

**Deploy.** `firebase deploy --only firestore` (new server-only rules + TTL on `webhookDeliveries.expireAt` and
`apiIdempotency.expireAt`; answer `N` to deleting other field overrides).

### Changelog & Enterprise extras
`/changelog` renders `lib/changelog.ts` (newest first; each release has a version,
major/minor/patch, a date and Added/Changed/Fixed lines) — add an object at the top
to ship a note. `/pricing` has two new Enterprise-only rows, **Your own domain**
(notes.yourbrand.com or the root domain; `/u/username` stays the default home) and
**API & Console** (enabled per account by an admin, no self-serve). They are driven
by `customDomain` / `apiAccess` in `lib/tiers.ts`. The domain, API and Console
themselves are planned, not built.

### Video on posts
One optional video per post, stored in the public media bucket (`videos/<uid>/<id>.mp4|webm`) and played by our own
`components/VideoPlayer.tsx` (no autoload: `preload="none"`, shows length + data size before play, speed, fullscreen,
keyboard, resume position in localStorage). There is **no transcoding** — instead the rules are: MP4 (H.264 — QuickTime/HEVC
brands are refused) or WebM, ≤ 100 MB, ≤ 3 minutes, weekly uploads by plan (`VIDEO_WEEKLY_LIMIT` in `lib/video-rules.ts`:
Basic 2 · Pro 7 · Business 14 · Enterprise 30; ISO week), not on premium posts. All limits live in `lib/video-rules.ts`.

Flow (`app/api/video`, `lib/video-server.ts`, `lib/video-upload.ts`): the composer checks the file and its length in the
browser → `start` validates again, takes a quota slot and returns a signed PUT (the exact byte length is signed in) →
the browser PUTs straight to R2 with progress → `finish` HEADs the object, compares the size and reads the first bytes
(must really be MP4/WebM) and only then marks `videoUploads/{id}` verified; a failed check deletes the file and refunds the slot.
**`firestore.rules` refuse to save a post that points at a video that isn't a verified upload by the same member**
(`videoValid`/`videoOkOnEdit`; rules-tested). `/api/upload` is images-only now. Unverified upload records expire after
2 days (TTL on `videoUploads.expireAt`); account deletion removes the member's video files.

Cover image: a poster frame is made automatically; in the composer the member can pick any frame (read from the file just
uploaded, or from the media domain for a saved video — needs its CORS headers) or upload an image. The cover is saved as
`videoPoster` and, unless a featured image is set, as the post's `featured_image` (so cards, search and share previews use it).

Housekeeping: `node scripts/clean-orphan-videos.mjs [--apply]` lists/deletes video files no post references (files younger
than 2 days are kept) — run it monthly. Terms section 2a carries the content rules (legal version bumped to 2026-10-05, so
members re-accept before their next payment). Deploy: `firebase deploy --only firestore` (rules + TTL), and make sure the
media bucket's CORS (`scripts/r2-cors.json`) allows PUT from the site, as it already does for images.

### Share previews (Open Graph)
`lib/og.ts` builds each page's card: **posts** use featured image → video cover → first image in the body → default
(`journalMetadata`, shared with the legacy `/notes/<slug>` redirect, whose redirect response would otherwise carry only the
site default to scrapers that don't follow it); **store items** (`app/shop/[itemId]/layout.tsx`, since the page is a client
component) use the item's photo, title and price — or the seller's avatar, never a private file's name; **store pages** use the
first item photo and the real item count. The Share button and Copy link now point straight at `/journals/<slug>`. Platforms
cache previews: after deploy, re-scrape a link with Facebook's Sharing Debugger (WhatsApp/Telegram refresh on their own after a while).

### Company identity
`COMPANY_INFO` in `lib/site.ts` holds the legal entity — NOTESAPP TECHNOLOGIES
LTD, RC 9825642 (registered 2 Sep 2026), TIN 2623750527563 — taken from the CAC
certified extract and the tax ID letter. It shows in the footer, on `/security`
and in the Terms/Privacy contact line. The registered address is the director's
residence, so it is intentionally not published. **SMEDAN:** not registered yet —
`smedanId` is `null`; once you have the number, set it in `lib/site.ts` and it
appears in the footer automatically.

### Boosts & gifts (built — approved 2026-09-30)
**Boost nudge** — when an author opens their own post and it has no active
boost, `components/BoostNudge.tsx` shows a bottom sheet (3.5 s after load) with
an animated preview — hearts popping, counters racing up — and "Boost now"
(→ `/boost/<noteId>`) / "Maybe later". Once per post per session, and quiet
for 3 days after "Maybe later". The preview figures are an illustration and
are labelled as such; reduced-motion users get static end values.
The same sheet appears for sellers on their own store item (`/shop/<id>`, →
`/boost/item/<id>`), with a 🛒 counter instead of comments/reposts.
**Gifts** — 🎁 button on every publisher profile and every post
(`components/GiftButton.tsx`). Presets ₦200/500/1,000/2,000/5,000 or custom
up to ₦500,000 (server-enforced, `lib/boost-config.ts`), optional message,
optional anonymous. Paystack one-time charge → `gifts/{ref}` + a ledger
entry (`kind: gift`) at the recipient's **tier commission**, held 7 days
like subscriptions, paid out from `/admin/payments`. Recipient gets an
in-app notification + email. Needs the publisher to have a verified payout
account (`publisherSettings.payoutReady`); they can switch gifts off in
`/profile/publishing`. No self-gifting; refunds are admin-only. Public
supporter counts: not built (per decision).
**Boosts** — sold by **validated impressions**, delivered over days.
`/boost/[noteId]` (linked from the composer's "Boost this post after saving"
checkbox and from Admin → Notes). Suggested packages (edit in
`lib/boost-config.ts`; also shown on `/pricing`):
Starter ₦3,000 = 1,000 impressions (≥3 days, ≤7) · Growth ₦12,500 = 5,000
(≥5 days, ≤14) · Scale ₦45,000 = 20,000 (≥10 days, ≤30) — i.e. ₦3,000 /
₦2,500 / ₦2,250 per 1,000 impressions. A daily cap
(`impressions ÷ minDays`) forces delivery to spread over days. An impression
counts only after the boosted card was ≥50% visible for 1 s
(IntersectionObserver), once per visitor (hash of IP+UA) per boost per day,
bots and the publisher's own views excluded; clicks are tracked the same
way. Served in "Boosted posts" strips on the home and Journals pages
(`GET /api/boosts/active`, fair rotation by least-delivered). When a boost
ends with impressions left, admin clicks **Refund undelivered** in
`/admin/payments → Boosts` (partial Paystack refund, pro-rata). One active
boost per post; only the post's author or an admin can boost it. **Cancelling a running boost** (`lib/boost-cancel.ts`): the member does it from `/profile/boosts` (`POST /api/boosts/cancel`) and gets **half of the undelivered share** back, the other half is forfeited (`MEMBER_FORFEIT`); an admin does it from `/admin/payments → Boosts` (**Cancel and refund**, a reason is required and shown to the member) and the **whole** undelivered share is refunded. Delivered impressions are never refunded. The boost is claimed first (status `cancelling`, so impressions stop and a double click can't refund twice); if the Paystack refund fails it goes back to `active`; on success it is `closed` with `cancelledBy`, `refundedKobo` and, for members, `forfeitedKobo` (or the admin's `cancelReason`). The member gets a bell notice. The Terms, `/boost` page and the help article describe the 50% forfeit. Boost
revenue is 100% platform (no ledger entry). **Housekeeping:** add a
Firestore TTL policy on collection group `seen`, field `expireAt`, so
de-dup docs clean themselves up.
**Not built yet:** in-app "Sponsored" disclosure beyond the label,
per-boost analytics charts, public supporter counts.

### Boost as its own product page
`/boost` is now a standalone marketing + entry page (packages, how
validated impressions work, fairness/refund terms, and — when signed in —
a list of your published posts with a Boost button). Linked from the footer
(Product), the home hero, the pricing page and `/advertise`; `/boost/[noteId]`
remains the purchase step. `/pricing` now shows, for every publisher tier:
session price range, subscription price range, gifts, boost pricing and
payout timing, all read from `LIMITS` / `BOOST_PACKAGES` so one edit in
`lib/booking-time.ts` or `lib/boost-config.ts` updates the whole site.
Sitemap now includes `/pricing`, `/boost`, `/trending`, `/status`, `/terms`, `/privacy`.

### /gifts product page + Contact topics
`/gifts` is a standalone page (footer → Product, sitemap, pricing link):
presets, how it works, what a publisher keeps per tier on a ₦5,000 gift
(computed from `lib/tiers.ts`), payout timing, and how to switch gifts on.
`commissionRateFor()` now lives in `lib/tiers.ts` (pure) so client/server
pages can share it. The Contact form's "What's this about?" list is now one
source, `LEAD_CATEGORIES` in `lib/leads.ts` (support, bookings & sessions,
payments/payouts/refunds, boosts/gifts/advertising, publishing, account,
report a post or account, bug, partnership, press, investment, other) and
the admin Leads inbox reads the same list.

### Pro / Business plans — checkout built
Pricing table buttons (`components/UpgradeButton.tsx`, monthly/yearly toggle)
→ `POST /api/paystack/initialize {kind:"tier"}` → Paystack **plan** checkout
(plans are created lazily per tier+interval and cached in `platformPlans/`,
re-created if the price in `lib/tiers.ts` changes) → on payment the account's
`accountTier` is set and `tierSubscriptions/{uid}` is written (server-only;
owner can read). Renewals arrive via the webhook (`charge.success` on a
platform plan → extends `currentPeriodEnd`); `subscription.disable/not_renew`
marks it cancelled. **Cancel** = `POST /api/billing/cancel-tier` (finds the
subscription at Paystack and disables it); the plan runs to the end of the
paid period, no partial refunds. **Expiry**: the reminders cron
(`/api/cron/reminders`, every ~15 min) also runs `expireTiers()` — plans
lapsed more than 3 days become Free Basic *only if the account's tier is
still the one they paid for* (admin-set tiers are never touched). Plan
revenue is 100% platform (no ledger entry). You can't start a second plan
while one is running (cancel, wait for the end, then switch) — self-serve
upgrade/downgrade proration is not built. Prices: Pro ₦5,000/mo (₦50,000/yr),
Business ₦15,000/mo (₦150,000/yr) in `lib/tiers.ts`. The Terms gained a
"Paid plans, boosts and gifts" section and `LEGAL_VERSION` moved to
2026-09-30, so everyone re-accepts at their next checkout. The admin tier
dropdown in `/admin/users` still works for manual/Enterprise grants.
**Test it with a `sk_test_` key first**; Paystack's list-subscriptions API
is scanned (5 pages) to find the cancel token, fine at this scale.

### Navigation + legal pages
Admin pages now share a sub-header (`app/admin/layout.tsx` →
`AdminSubNav`): Back button + Dashboard / Journals / Notes / Users /
Payments / Leads / Settings, admins only, hidden on the login page.
Signed-in members get a matching "My account" sub-header on `/profile/*`
and `/bookings` (Edit profile · Rates & payouts · Bookings · Boost). The
"Draft for legal review" banners were removed from `/terms` and `/privacy`
at the owner's request — the underlying advice (have a Nigerian lawyer
review both; NDPC registration may apply) still stands.

### Verified badge (paid add-on)
Included free on **Business and Enterprise** (and for admin/staff/volunteer
roles and the official accounts); **Free Standard, Free Basic and Pro** can
add it for **₦999/month** (`BADGE_PRICE_KOBO` in `lib/tiers.ts`). Own
Paystack plan (`platformPlans/badge_monthly`), `badgeSubscriptions/{uid}`
(server-only), and the user doc's `badgeUntil` (server-written) drives the ✔:
`hasVerifiedBadge()` in `lib/users.ts` is the single check — used on
profiles, the people directory and the post byline; suspended accounts never
show it. Buy/cancel on **Edit profile** and the pricing page
(`components/BadgeCard.tsx`); renewals + cancellation flow through the same
webhook as plans; upgrading to Business best-effort cancels a running add-on
so nobody is double-billed. Terms gained §5b (a badge is *not* an identity
check or endorsement; removable without refund for impersonation/suspension).
Consider adding real identity verification later if the ✔ is to imply it.

### Paystack webhook — exact setup
URL: `https://www.notesapp.name.ng/api/paystack/webhook`. Paystack
Dashboard → Settings → API Keys & Webhooks → paste it in **Webhook URL**
(Test and Live modes each have their own URL field — set both). Paystack
sends every event type to that one URL; the route verifies the
`x-paystack-signature` header with your secret key, so it works with either
mode's key as long as `PAYSTACK_SECRET_KEY` matches the mode. Events the app
handles: `charge.success`, `subscription.disable`, `subscription.not_renew`,
`transfer.success`, `transfer.failed`, `transfer.reversed`.

### Gold badge — coming soon (groundwork built)
Two ✔ levels (`lib/badges.ts`, `badgeLevel()` in `lib/users.ts`): the
maroon **verified** badge (account in good standing — role, Business/
Enterprise, or the ₦999 add-on) and the **gold** badge (identity checked /
endorsed by #NotesApp). Built: the `goldBadge` field on `users/{uid}`
(admin-written only — clients can't set it), a gold `VerifiedBadge` variant,
gold-aware rendering on profiles, the people directory and post bylines, and
an admin "Gold" dropdown in `/admin/users`. **Hidden until launch**: nothing
gold renders while `GOLD_BADGE_LIVE = false`; the pricing page, roadmap,
about, terms (§5b), Edit-profile badge card and home all say "coming soon",
and Contact has a "Gold badge / identity verification" topic for interest.
To launch: build the application + review flow (ID / CAC / credential
upload to a private R2 prefix, admin review queue, decision emails), decide
criteria and any fee, publish them on `/pricing`, then set
`GOLD_BADGE_LIVE = true` and update the "coming soon" copy.

### #NotesApp team badge + /badges page + footer
`components/TeamBadge.tsx` (the #NotesApp icon) renders beside the ✔ for
staff, guest writers and admins (`isTeamMember()` = internal roles) and for
the official accounts/founders (`VERIFIED_USERNAMES`): profiles, the people
directory, post bylines and the channel/founder spotlights. Not purchasable.
`/badges` ("Verification badges", footer → Product, sitemap) explains the
team, verified and gold marks, tier table, FAQ, and embeds the buy card.
Footer changes: Terms of Service / Privacy Policy moved from Connect to
Company; Facebook (`SITE.facebook`) added under Connect; a blank line now
precedes the "Built in partnership with Precheks … Staff Login" line.

## Firestore quota (free tier) — what burned it and what changed
Symptom: `8 RESOURCE_EXHAUSTED: Quota exceeded` — the Spark (free) plan
allows 50,000 reads and 20,000 writes per day, then blocks everything
until the daily reset. Main cause: several public pages read WHOLE
collections on every visit (all notes on Home/Journals/Profile/"more
journals"; all users on Journals/Signup/Sitemap), so reads ≈ visitors ×
(notes + users), and crawlers multiply it. Changes: public list reads are
now cached (`lib/ttl-cache.ts`) — in the browser they call
`/api/public/notes` and `/api/public/users` (CDN-cached 5 min, no note
bodies, no emails), on the server they share a 5-minute in-process cache;
drafts are no longer read for public lists; trending reuses those caches
(CDN 15 min); active boosts cached 1 min; `/api/views` no longer reads
Firestore; the admin screens still read directly. Payment/booking routes now
answer quota errors with a friendly "at capacity, you haven't been
charged" message. **Real fix: upgrade the Firebase project to the Blaze
(pay-as-you-go) plan** — the same free allowance applies but there's no
hard daily stop; set a budget alert (Google Cloud Console → Billing →
Budgets). Watch Firebase Console → Firestore → Usage to see reads vs
writes. **Privacy note (not yet fixed):** `users/{uid}` documents include
`email` and are publicly readable by the rules, so anyone using the client
SDK could list emails — the public API strips them, but the rules and data
model should move email into a private doc (next task).

## Emails moved out of public user documents (privacy fix)
`users/{uid}` is publicly readable (profiles, directory), and it used to
contain each member's `email`. Emails now live **only in Firebase
Authentication**: nothing writes `email` to `users` any more, the rules
reject any create that includes one, server code that needs to email
someone (booking/gift notifications, reminders, cancellations) looks it up
with the Admin SDK (`getUserEmail`, Auth — no Firestore reads), and the admin
Users screen fetches emails through the admin-only `/api/admin/user-emails`.
**Migration steps (in this order):**
1. Merge + deploy this code and `firestore.rules`.
2. Dry run: `FIREBASE_SERVICE_ACCOUNT_KEY='<json one line>' node scripts/strip-user-emails.mjs`
   — prints how many user docs still carry an email; writes nothing.
3. Apply: same command with `--apply` (writes one small update per affected
   doc — **run it after the Firestore quota resets or once on Blaze**, since it
   needs writes).
4. Check a user doc in Firebase Console → Firestore → `users`: no `email` field.
`scripts/migrate-to-own-infra.mjs` copies the old shape and would re-add emails
if re-run (don't). `consent` on user docs is still public (version + timestamp only).

## Privacy round 2: drafts, suspensions, account changes, stores
- **Drafts are private.** `notes` reads are allowed only for `status ==
  'published'`, the author, or admins. Queries must therefore filter on
  `status == 'published'` (or the author's uid) — `getNoteBySlug` and
  `slugTaken` already do. An author can no longer open their own draft by URL on
  `/journals/<slug>` (server-rendered, unauthenticated); edit it from `/write`.
  **Redeploy `firestore.rules`.**
- **Suspension details are private.** Reason/appeal now live in
  `suspensions/{uid}` (member + admins only). `users/{uid}` keeps just the
  public `suspended` flag. **After deploying code + rules run** (dry run first):
  `FIREBASE_SERVICE_ACCOUNT_KEY='<json>' node scripts/move-suspensions.mjs [--apply]`
- **Account settings** (`/profile/account`, menu → "Account (email, username)"):
  change username (server route `/api/account/username`: once per 30 days, old
  name stays reserved and still resolves; notes/follows/subscriptions are
  updated; founders and `notesapp` names blocked), change email (re-enter
  password, confirmation link goes to the *new* address — enable the
  "email address change" template in Firebase Auth), change password.
- **Stores.** `/u/<username>/store` now has an owner-only "Manage your store"
  panel (add/edit/remove items, image upload) backed by `storeItems`
  (rules validate fields, https links only). Open to anyone who can publish —
  the `externalStoreAllowed` tier flag in `lib/tiers.ts` no longer gates listings
  (items are outbound links; NotesApp takes no payment). Founder catalogues in
  `lib/store.ts` still show first.
- **Gold badge — paid (same price on every plan tier).** `lib/gold.ts`:
  Personal ₦1,999/mo, Corporate ₦2,999/mo; identity check adds a
  **non-refundable** deposit (₦999 personal / ₦1,999 corporate) to cover the
  third-party check (Dojah: NIN + liveness / CAC lookup, roughly ₦550–₦900 /
  ₦550–₦700 per check). Flow (`badgeRequests/{uid}` status):
  endorsement `pending → approved → active`; identity `awaiting_deposit →
  pending → approved → active`. Members apply on `/badges` (text + links, **no ID
  documents**), admins Approve/Decline in `/admin/users`, approved members pay
  via Paystack (`gold` kind, monthly plan per track, renewals through the
  existing webhook, `goldUntil` lapses the badge, `goldSubscriptions/{uid}`).
  **Identity (Dojah hosted widgets):** turns on automatically when
  `NEXT_PUBLIC_DOJAH_WIDGET_PERSONAL` and `NEXT_PUBLIC_DOJAH_WIDGET_CORPORATE`
  are set (widget ids from the Dojah dashboard; set both in Vercel). Flow:
  apply → pay deposit → "Start identity check" opens
  `https://identity.dojah.io?widget_id=…&reference_id=na_<uid>` → an admin reads
  the result and Approves in `/admin/users`. **Results now arrive by webhook** (below);
  we store only a pass/fail summary, never ID data. Check Dojah's per-check price for
  the steps you enabled — the deposit must cover it (more steps ⇒ higher cost).
  Dojah's docs/sandbox keys are available. Admin dropdown grants still work as
  free comps. Redeploy `firestore.rules`.
- **Official merch (pre-order batches).** `/merchstore` items show a product
  mockup with the chosen logo superimposed (`components/MerchMockup.tsx`; drawn
  placeholder shapes until real photos exist — drop a plain photo at
  `public/images/merch/<id>.webp`, set `photo` on the item in `lib/merch.ts`, and
  tune its `print` box). Checkout is `kind: "merch"` (Paystack; price, flat
  delivery, quantity, batch and Nigerian address all validated server-side) →
  `merchOrders/{reference}` (owner/admin read, server write). Admin → **Merch**
  (`/admin/merch`) shows a "to print" tally and moves orders
  preordered → printed → shipped → delivered; the buyer is emailed at printed, shipped
  and delivered, and "Mark shipped" asks for an optional courier and tracking number
  that go into the email and onto the order. Every merch order also gets a **parcel ID** (NA-XXXXXXXX, created at
  checkout; older orders get one on their first status change) and so a public
  `/track/<id>` page with the same four stages — the pre-order, printed, shipped and
  delivered emails carry a "Track your order" button to it. On `/admin/merch`, "Mark
  shipped" takes an optional courier, tracking number and tracking link (shown on the
  tracking page), and "Record who holds it" logs a rider / bus / motor-park hand-off
  (optional phone, only with the holder's agreement) into the same custody log store
  parcels use. Buyers also see the status line under **Orders → My purchases**
  Each hand-off has a **"Get their update link"**: a private no-login `/p/<token>` page (same one store sellers
  use) where the rider/driver/agent updates the location, hands the parcel on, or marks it delivered —
  for merch that records the delivery on the order and emails the buyer (no escrow to release). Links
  expire when the next holder is recorded or after 14 days. (`components/MerchPreorders.tsx`, read straight from `merchOrders` via the owner rule). Refunds go
  through Payments and are blocked once an order is printed. **Edit in
  `lib/merch.ts` before launch:** `MERCH_BATCH.closesOn` (placeholder
  2026-11-15), `MERCH_DELIVERY_KOBO` (placeholder ₦3,000) and the item prices.
  Redeploy `firestore.rules`.
- **Co-authoring.** Lead authors invite members to a *draft* from the Co-authors
  panel in the composer (`components/CoAuthorsPanel.tsx`), proposing each person's
  % of the post's earnings (co-author ≥5%, lead keeps ≥10%, max 4). Invitees
  accept/decline on `/invites` (also a bell notification). All state changes go
  through `POST /api/coauthors` (`invite` / `respond` / `revoke`); clients can't
  write `coAuthors` / `coAuthorUids` (rules) or `coAuthorInvites` (server-only,
  lead + invitee + admin read). Accepting syncs `coAuthors` / `coAuthorUids` onto
  the note (byline "with …", profile listing via `isNoteBy`). The split is locked
  at publish: invites/accepts work only on drafts; pending invites then expire.
  **The agreed % live in `coAuthorInvites` (accepted ones) and are NOT used for
  money yet** — ad-share isn't built, and gifts on a post still go to the lead
  author. When building ad-share / per-post gift splits, read the accepted invites
  (lead = 100 − sum). Co-authors can't edit the post (lead only). Redeploy
  `firestore.rules`.
- **Ads scaffold (house banners only).** `lib/ads.ts` (providers, footer notes,
  placements, `publisherShowsAds`), `GET /api/ads?placement=` (active creatives,
  cached 5 min), `components/AdSlot.tsx` (weighted rotation every 15 s, renders
  nothing when there's no active ad), admin CRUD at `/admin/ads` (`adCreatives`,
  admin-only rules). Placements: home, journals, trending (site) and profile, post
  (publisher-scoped: free tiers always show; Pro/Business only if they ticked "Show
  ads on my journal" on `/profile/publishing` → `users.adsOptIn`, server-written).
  Every house ad shows "Sponsored: NotesApp Ads". **Not built:** impression/click
  tracking, ad-share accounting/payouts, and the Google/Meta/AdMob slots — those
  footers exist in `AD_FOOTER` but nothing third-party loads. Notes before adding
  them: AdMob is a mobile-app SDK (web would be AdSense / Ad Manager); each network
  needs its own approval; Google needs `ads.txt`; personalised ads need a consent
  banner first (our privacy page currently says we use only essential storage);
  update the Privacy Policy when a network goes live. Redeploy `firestore.rules`.
- **Revenue analytics (admin).** `/admin/revenue` (Revenue in the admin nav) ←
  `GET /api/admin/revenue?days=7|30|90|365|0`, built on `lib/revenue.ts`, which
  defines what counts as platform revenue: commission only for sessions,
  subscriptions and gifts (ledger `commissionKobo`); 100% for boosts (minus
  undelivered-impression refunds), Pro/Business plans, verified badges, gold
  (deposits + monthly), merch; refunded payments excluded; Paystack fees (customer-
  borne) and merch cost of goods NOT deducted. Plan/badge/gold **renewals** come
  from `tierCharges` (now stamped with `kind`; older records without it count as
  plans). Raw data is cached 2 min server-side. **Ads** has a row marked "not live
  yet" — there's no ad accounting until ad-share/tracking is built.
- **Boost performance (publishers).** `/profile/boosts` (menu: "Boost performance"):
  totals, active vs ended, delivered/purchased progress, clicks, click rate, 14-day
  impressions chart, days left, refunds. `/profile/publishing` shows a compact
  summary of the same.
- **Roadmap:** iOS and Android apps added (push notifications, in-app Paystack,
  offline drafts, AdMob and other app ad networks, PWA after the phone apps).
- **Co-authoring rules (updated).** Lead must be Pro/Business/Enterprise (or admin)
  — `canLeadCoAuthors` in `lib/coauthors.ts`, enforced in `/api/coauthors`; anyone
  can be invited but *accepting* needs `canAcceptCoAuthor` (publishing account).
  The composer shows a "Write this with co-authors" option on new posts (saves a
  draft, then opens the panel) and the panel on drafts; non-Pro leads see an
  upsell. **Gifts on a co-authored post are now split** in `lib/payments.ts`
  (`giftShares`): one ledger entry per author (`ledger/<ref>` for the lead,
  `ledger/<ref>_<uid>` for co-authors, with `paymentReference` + `sharePercent`),
  each at that author's own plan commission, lead keeps the rounding remainder,
  co-authors get a notification; admin refund returns the whole payment and needs
  every entry unpaid. Sessions are NOT split (personal; each author keeps their
  own calendar). Co-author gift splits go through the existing 7-day hold and
  payout flow, so co-authors need a payout account.
- **Ad tracking.** `POST /api/ads/track` (impression once per ad per tab-session
  when ≥50% visible; click on tap) → daily aggregates `adStats/{ad}_{YYYYMMDD}` and,
  on publisher-scoped slots, `adPublisherStats/{publisherUid}_{day}` (the base for
  ad-share; opted-in publishers see their last-30-day totals on
  `/profile/publishing`; admin sees per-ad views/clicks/CTR on `/admin/ads`).
  Bots are skipped by user-agent and the endpoint is rate-limited, but counts are
  NOT fraud-proof — add filtering before paying anyone from them. Ad-share
  payouts and the revenue ledger for ads are still to build.
- **Ad fraud controls (built) and what's still needed before paying ad-share.**
  Built: unique-per-visitor counting (`adSeen/{hash}`, salted hash of IP+UA — set
  `AD_HASH_SALT` in Vercel and a **Firestore TTL policy on `adSeen.expireAt`**), a
  click only counts after that visitor's view, bot user-agents skipped, rate limit,
  and an admin "Ad-share review" table on `/admin/ads` flagging more-clicks-than-
  views, >15% click rate, and one-day spikes. NOT built (do before any payout):
  hold ad-share ~30 days with manual approval, minimum payout, exclude the
  publisher's own traffic (needs verified viewer ids), Cloudflare Turnstile on
  suspicious traffic, and clawback terms in the Terms. Ad-share payouts and the ad
  revenue ledger are the remaining build.
- **Setup: `AD_HASH_SALT` and the `adSeen` TTL (step by step).**
  1. *Salt:* in Git Bash run `openssl rand -hex 32` and copy the output (or use a
     password manager's generator). Keep it secret; never `NEXT_PUBLIC_`.
  2. Vercel → project → Settings → Environment Variables → Add: Key `AD_HASH_SALT`,
     Value = the string, Environments = Production (and Preview if you like),
     tick **Sensitive** → Save.
  3. Vercel → Deployments → latest → ⋯ → **Redeploy** (new env vars only apply to
     new deployments). Changing the salt later just resets today's de-dup memory.
  4. *TTL:* Google Cloud Console (same account) → project `notesapp-a1402` →
     Firestore → **Time-to-live (TTL)** → Create policy → Collection group ID
     `adSeen`, Timestamp field `expireAt` → Create. Repeat for boosts with
     collection group `seen`, field `expireAt`. Or CLI: `gcloud firestore fields
     ttls update expireAt --collection-group=adSeen --enable-ttl
     --database='(default)' --project=notesapp-a1402`. Documents are removed
     within about a day of expiring; without a policy they just pile up (small).
- **Ad-share payouts + ad revenue accounting (built).** `lib/ad-share.ts`,
  `/api/admin/ad-share`, admin page **`/admin/ad-share`** (nav "Ad share").
  Monthly flow: (1) admin records ad revenue actually *received* (`adRevenue`:
  source, label, ₦, month); (2) **Compute statements**: RPM = revenue ÷ ALL valid
  impressions that month (`adStats`); each opted-in paid publisher (Pro 25% /
  Business 45% / Enterprise 75%, `users.adsOptIn`, not suspended) earns
  impressions-on-their-pages × RPM × share → `adShareStatements/{month}_{uid}`
  (`pending_review`, fraud flags attached; free journals earn nothing);
  (3) admin **Approves / Withholds** (or "Approve all unflagged"); approval adds a
  `ledger/adshare_<id>` entry (`kind: "adshare"`, no commission, held
  `AD_SHARE_HOLD_DAYS`=30) released via Payments → Paystack transfer (webhook marks
  the statement `paid`); (4) under `AD_SHARE_MIN_KOBO`=₦1,000 the statement
  `rolled_over` and is added to the next approval (older one → `rolled_forward`).
  Decided statements are locked and the month's revenue can't be removed.
  Publishers see their statements on `/profile/publishing`. **Revenue report:** the
  Ads row = revenue received − shares owed (pending/approved/rolled/paid), dated the
  28th of the month. Redeploy `firestore.rules` (`adRevenue`, `adShareStatements`).
  **Still manual / not built:** advertisers paying through the site (self-serve ad
  checkout) — revenue is recorded by an admin when money arrives; third-party ad
  networks; verified-viewer exclusion of a publisher's own traffic.
- **Admin Payments** now lists **all payments** (every product, latest 300,
  filterable; `pending` = started but never confirmed) above the payout ledger.
- Header now shows the member's avatar (links to their profile) after the bell.

## Member journey — what people see and where they change things
- **Header (signed in):** bell + an **@username ▾ account menu** — My profile,
  Edit profile, Rates & payouts (or "Start publishing" for non-publishers),
  Bookings, Boost a post, Verification badges, Sign out. Pages under
  `/profile/*` and `/bookings` also show a "My account" sub-header.
- **Edit profile** (`/profile/edit`): display name, bio, avatar upload (R2),
  social links, and the verified-badge card. Username can't be changed and
  email/password changes aren't self-serve yet (password reset is on the
  login page).
- **Rates & payouts** (`/profile/publishing`): for publishing accounts —
  verified bank account, session price/length/weekly availability,
  subscription price, gifts on/off, plan (cancel), boost results, earnings.
  Nothing (booking, subscribe, gift) shows on a profile until a payout account
  is verified. **Free Standard members** instead see "Start publishing":
  apply for **Free Basic** (a short note; an admin approves/rejects it in
  `/admin/users`, and the member is notified) or pick **Pro/Business** on
  `/pricing` (publishing starts on payment). The application goes through
  `POST /api/tier-request` (clients can't write `tierRequest` directly).
- **Admin dashboard errors** now say what Firestore actually reported
  (quota exhausted / permission denied / missing index) instead of always
  blaming the rules.

## Session — footer settings, profile visibility, publisher composer
- **#NotesApp footer is now editable.** `/admin/settings` writes
  `settings/notesapp-site` (email, WhatsApp, LinkedIn, Facebook, Instagram, X,
  website); the footer's Connect column, the Contact page and About read it
  (`getSiteSettingsCached`, 1-minute server cache, falls back to defaults so
  the footer never breaks). The old `settings/site` doc (Precheks' footer
  config) is no longer read. Blank fields are simply hidden.
- **Profile edits are visible to others.** Social links are now shown on the
  public profile (`SocialLinksRow`, http(s) only); note bylines use the
  author's *current* profile (name/avatar) via `authorUid`; a member's posts
  are matched by `authorUid`/`authorUsername` before display name, so
  renaming yourself no longer orphans your entries. The profile page itself
  reads Firestore directly (instant); directory/search lists update within a
  few minutes (cache).
- **Publishing for members (`/write`).** Approved/paid publishers get *My
  journal*: list (drafts + published), New entry, Edit, Boost, Delete, all via
  the rich-text composer with the byline taken from their own profile
  (`NoteForm self`). Slugs must be unique (`slugTaken`). Menu, account
  sub-header and the profile page link to it.
- **Known gap:** `notes` documents (drafts included) are publicly readable by
  the rules — a draft's text is visible to anyone using the client SDK. Fix by
  serving drafts only through an owner-only path (next task).

## Advertiser campaigns (self-serve banners)

Anyone with a verified account buys a banner campaign at `/advertise/new` (packages in `lib/ad-packages.ts` — **placeholder prices, edit there**). Flow:

1. Checkout (`kind: "ad"`) writes `adCampaigns/{reference}` (awaiting_payment) + `payments/{reference}`; the image must be uploaded via the `"ad"` upload purpose.
2. Paystack confirmation (webhook or verify) moves it to `in_review`.
3. `/admin/ads` → **Paid campaigns**: Approve (creates `adCreatives/{id}` with an impression budget + end date, and records `adRevenue/campaign_{id}`) or Reject (full Paystack refund + reason emailed).
4. Delivery stops automatically when the budget of validated impressions is reached or the window closes (`lib/ads-server.ts`). Admin then runs **Settle & refund undelivered** for a pro-rata refund (negative `adRevenue` entry keeps revenue accurate).
5. Advertisers track delivery at `/advertise/campaigns`. Terms 5e covers the rules.

Deploy `firestore.rules` (new `adCampaigns` rule). Not covered: Google/Meta/AdMob slots.

## Organisation accounts (phase 1)

Sign up as **Organisation** at `/signup` (name + CAC number), onboarding checklist at `/organisation`, public explainer at `/organisations`.

- Data (all server-written; `firestore.rules` lets an owner edit only name/bio/logo/links): `users/{uid}.accountKind = "organisation"`, `org { rcNumber, rcStatus: unverified|verified|rejected }`, `trialUntil/trialTier/trialUsedAt`. `orgRc/{number}` = one organisation per registration number; `orgTrials/{number}` = one free trial per number; `orgRequests/{uid}` = admin-approved conversion of an older personal account.
- `POST /api/org`: `register`, `resubmit`, `start_trial` (30-day Business, needs a verified email). The cron (`expireTiers`) emails 5 days before the end and drops to Free Basic unless a paid plan started (payment fulfilment clears the trial fields).
- `/admin/organisations`: check each number on search.cac.gov.ng, then verify/reject (`/api/admin/organisations`).
- Maroon ✔ for an organisation needs `rcStatus === "verified"` **and** a plan that includes the badge; until then the channel and each post show the "unverified organisation" notice (`components/OrgNotice.tsx`).
- Also fixed: the `users` create rule used to accept any fields (a client could self-assign a tier). It now allows only the ordinary starting fields as a Free Standard reader.
- Maroon ✔ confirmation is manual (`/admin/organisations`), or automatic when the organisation's **corporate identity-check** gold badge activates (`lib/payments.ts`).

## Organisation teams (phase 2)

- `orgMembers/{orgUid}_{uid}` (active members only; the owner is the org account itself) and `orgInvites/{orgUid}_{uid}` — server-written via `/api/org/team` (`invite` by @username or email, `revoke`, `remove`, `set_role`, `accept`, `decline`, `leave`). Owner can add admins; admins manage writers. Seats: Business 4 (owner + members + pending invites), Enterprise unlimited, others 1.
- Org posts: `authorUid` = the organisation, `writerUid/writerUsername` = the person. Money (gifts, subscriptions, ad share, sessions) therefore lands in the organisation's own payout account with no change to the money code; the owner sets it at Rates & payouts.
- `firestore.rules`: `orgRole()` / `orgCanPublish()` let writers create/edit/delete their own org posts and admins any, only while the org is on Business/Enterprise; `authorUid`/`writerUid` can't be changed. `verifyPublisherRequest` lets members upload for an org on a team plan.
- UI: `/organisation/team` (manage), "Post as" selector in `/write/new`, team invitations at `/invites`, byline "Written by @person for #Org".
- Limits: co-authoring isn't offered on org posts; Boost is owner-only.

Redeploy `firestore.rules`.

## Seller checkout and parcel tracking

- **Listing:** a publisher marks a store item "sell through #NotesApp checkout" (`storeItems` gets `sellable`, `priceKobo`, `deliveryKobo`, optional `stock`; validated in `firestore.rules`). `/shop/[itemId]` is the buy page → `POST /api/paystack/initialize` `kind: "store"` (seller must have a payout account; amount comes from the item doc, never the client).
- **Commission** (`lib/tiers.ts` `physicalCommission`): Free Basic 8%, Pro 5%, Business 4%, Enterprise 3%+ — on the item price only; the delivery fee is the seller's. Shown on `/pricing` and `/store-selling`. Revenue stream "Store sales" (commission) on `/admin/revenue`.
- **Escrow:** `lib/payments.ts` creates `storeOrders/{ref}`, `parcels/{NA-XXXXXXXX}` and a `ledger` entry (kind `order`) held with a far-future `releaseAfter`. It becomes payable when the buyer confirms, when the cron auto-confirms 7 days after "delivered" (`releaseDueOrders`, in `/api/cron/reminders`), or when an admin clicks **Confirm delivery** on `/admin/payments`. A buyer dispute freezes the entry; an admin can refund or confirm.
- **Tracking:** seller records either courier details (name, number, https link → "Open tracking" opens in a new tab; no iframe because most couriers forbid embedding) or hand-off entries (bike/bus/park, name, location, phone with the holder's consent). Holders use no-login links (`/p/[token]`, stored hashed in `parcelLinks`) that die when the next holder confirms or after 14 days. `/track/[id]` shows status and the current holder; phone numbers only for buyer/seller/admin or with the receiver's last 4 digits (lockout after 8 wrong guesses/hour).
- **Pages/APIs:** `/orders` (buying + selling), `/track`, `/track/[id]`, `/p/[token]`, `/store-selling`; `/api/store/orders`, `/api/track`, `/api/track/holder`. Terms 5g.
- **Managed stock:** every listing needs a stock count. Starting a checkout reserves the quantity in a transaction (`reserveStock`); an unpaid reservation (30 min) is returned by `releaseExpiredReservations` (run before each checkout for that item and by the cron). A very late payment re-takes stock or, if it's gone, becomes `paid_slot_conflict` for an admin refund. At 0 nobody can order; "Notify me when it's back" (`stockWatches`, `/api/store/watch`) sends a bell notification (type `stock`) when the seller restocks (`/api/store/restock`) or an unshipped order is refunded.
- **No link-outs:** stores sell through #NotesApp checkout only. The form no longer offers link-out items, rules require `sellable` + stock, legacy link-outs are hidden and can only be removed, and the pricing row/`externalStoreAllowed` were removed. The founders' hard-coded catalogues in `lib/store.ts` and the old `/shop` page deliberately stay as link-outs (decision: they stay).
- **Organisation stores:** the org's own store page works as before; the owner can tick "runs the store" per team member (`orgMembers.store`, `set_store_access`). Those members can add/edit/remove the org's items (rules: `orgStoreFlag`) and run its orders/parcels (`canActForSeller`) while the org is on a team plan. Items, orders and payouts stay on the organisation's account, so funds and liability do too.
- **Not built:** partial refunds, courier-API auto tracking, iframe tracking (scrapped on purpose).
- Redeploy `firestore.rules` (new `storeOrders`/`parcels`/`parcelLinks` rules, `storeItems` sale fields).

## Moving founders' journals into organisations (admin tooling)

`/admin/organisations` → **Move posts into an organisation**: choose the organisation and the person (`@chimdinma`, `@emmanuel`), load their posts, tick the ones to move. Each post keeps its slug/URL; `authorUid/authorUsername/author/author_role/author_avatar` become the organisation's, `writerUid/writerUsername` become the person (byline "Written by @person for #Org"), and the original byline is saved in `movedFrom` so **Undo** restores it (load the org's own @username to find them). Gifts and ad share from moved posts go to the organisation.
Each organisation row also has **Give gold ✔ (endorsed)** and **Verify** (CAC). Setting up a founder org: sign up as Organisation with its own email → verify the email → Verify the CAC number here → set the plan in `/admin/users` (Business/Enterprise, or start the free trial) → invite the founder under `/organisation/team` → give gold → move the posts.

## Dojah webhook (identity-check results)

`POST /api/dojah/webhook` receives Dojah's `kyc_widget` events. It verifies `x-dojah-signature` (HMAC-SHA256 of the **raw body** with `DOJAH_WEBHOOK_SECRET`, compared in constant time; 401 otherwise), maps `reference_id` (`na_<uid>`) to `badgeRequests/{uid}`, and writes `dojah: { verificationStatus, overall, steps{name: bool}, passed, terminal }` there — no ID numbers, images or PDFs. `passed` means status `Completed` **and** top-level `status` true **and** every step true (a "Completed" session can still have failed steps). `/admin/users` shows the result next to Approve; the member sees a plain-language status on `/badges`. Nothing is approved automatically unless **`DOJAH_AUTO_APPROVE=true`** (then only a fully-passed application that is waiting for review).

Setup, per environment (sandbox first, then production):
1. Vercel env: `DOJAH_APP_ID` (your app ID, not secret), `DOJAH_SECRET_KEY` (only needed by the subscribe script, so run that locally rather than storing it), `DOJAH_WEBHOOK_SECRET` (below), optional `DOJAH_AUTO_APPROVE`, and for sandbox keys `DOJAH_API_BASE` (Dojah's sandbox host).
2. Register the URL: `DOJAH_SECRET_KEY=… DOJAH_APP_ID=… node scripts/dojah-subscribe.mjs https://www.notesapp.name.ng/api/dojah/webhook` (POSTs `{webhook, service: "kyc_widget"}` to `/api/v1/webhook/subscribe`).
3. Dojah dashboard → Developers → Webhooks → reveal the subscription's **Secret** (not your API secret) → set it as `DOJAH_WEBHOOK_SECRET` in Vercel → redeploy. Until it is set the endpoint rejects every event.
4. Sandbox and production use different keys, app IDs, widget IDs and secrets; switch them together.
Dojah's file links expire after about an hour and we ignore them. Duplicate or out-of-order events are safe (a late "Ongoing" never overwrites a finished result).

Gold-badge decisions: `POST /api/admin/badge-request` (used by Approve/Decline in `/admin/users`) records the decision, sends the applicant a bell notification (type `badge`) and an email, and stores an optional decline reason.

Testing the webhook without a real check: `DOJAH_WEBHOOK_SECRET=… node scripts/dojah-test-event.mjs <uid> [pass|fail|abandoned]` sends a correctly signed fake event for a member who has a paid identity application, so you can confirm the signature check and the `/admin/users` display independently of Dojah's sandbox. Dojah sandbox values (only against `https://sandbox.dojah.io`): NIN 70123456789, BVN 22222222222, phone 09011111111, RC/CAC 1261103 or 14320749, TIN 18609323-0001.

## Planned: team operations and data room (scaffold — online status and follow lists are built, see section 4)

Internal planning notes (12 October 2026). Section 1 and 3 are not built, section 2 is built apart from the items listed at its end, and section 4 is built; the public `/roadmap` lists the member-facing parts in plain words. Open questions are marked **(ask)**.

### 1. Nana: suggested replies to posts
- Extend the writing help (drafts, sharing, messages are live) to **suggest replies**: to comments on your own posts, and a response to a post you are reading, in your voice (from your past notes). Always a suggestion you edit and send yourself; nothing posts on its own.
- Same rules as today: knowledge base first, your own connected AI account or the platform key with the daily limit, and the person's text sent to the AI only when they press the button.

### 2. Team hub: work, payments, payroll, library, messages
- **Work still to do, who has it, by when:** the work board already has owner and due date, morning summary and overdue handling. Gaps: a per-person view ("assigned to me / to Chimdinma"), a deadline reminder to the assignee (bell and email) before and on the date, and a company-wide "overdue" strip. **No new data model needed.**
- **Payments to be made, assigned, with a deadline — BUILT (13 October 2026):** **Expenses due** (`lib/dues.ts`, `lib/dues-server.ts`, `components/DuesPanel.tsx`) now has an **assignee** (`assigneeUid/Name/Email`, chosen from the team) and a **pay-by date** (`payBy`, on or before the due date, not in the past). Finance sets or changes them (**Assign** on each item; `assign` action on `/api/admin/dues`); the assignee gets a bell when assigned, and reminders (14, 7, 3, 1, 0 days, then overdue) count down to the pay-by date when there is one and go to finance **and** the assignee. Any staff member can open the panel on the team hub: finance and product see everything, anyone else sees only what is assigned to them, and an **Assigned to me** filter is there for the rest. "Mark paid" is still finance's (it writes the ledger expense). Optional approver for large amounts: still **(ask)**, not built.
- **Payroll under Accounts — BUILT:** `/admin/team/payroll` (menu: Money; finance and super admins only; `lib/payroll.ts`, `lib/payroll-server.ts`, `/api/admin/payroll`). **Staff** (name, role, monthly pay, pay day 1–28, start date, bank, account name, account number), a **monthly run** (`payrollRuns/{YYYY-MM}`, one per month, built from active staff who started on or before that month; a month that hasn't begun is refused), a per-line **Adjust** (a deduction or extra, never more than the monthly pay, with a reason) and **Remove**, and **Mark paid** one person at a time, which writes a **Payroll / Salary entry into the money ledger** (dated today, `period` = the month) — the line is claimed in a transaction first so a double click can't record it twice, and un-claimed if the ledger write fails. Full account numbers are encrypted with `ACCOUNT_DATA_KEY` (same key as publisher payouts) into `payrollSecrets/{staffId}`, the page only gets the last four digits, **Show account** decrypts on request and is logged in `financeLog`. Without `ACCOUNT_DATA_KEY` everything works except saving account numbers (the page says so). Transfers are still made by hand; Paylony payouts later **(ask)**. Collections `payrollStaff`, `payrollRuns`, `payrollSecrets` are server-only in `firestore.rules`.
- **Staff library — BUILT:** `/admin/team/library` (`lib/staff-ops.ts`, `lib/staff-ops-server.ts`, `/api/admin/staff-library`, collection `staffDocs`). Documents of kind **SOP, handbook, policy, template, other**, each with a version, up to 10 files (private bucket, `staff/<doc id>/…`, 25 MB each, pdf/docx/xlsx/pptx/png/jpg/txt/csv/md, opened through 1-minute links) and an optional **"I have read this"** confirmation. Visible to **everyone on staff**, **one department** (super admins always), or **named people (personal)**, where only the receivers and whoever added it can open it (not even a super admin). **New version** bumps the number, clears the confirmations and tells the audience; maintainers see **who has read it and who hasn't**. Super admins, customer care (support) and product maintain the library; everyone on staff reads. Archive instead of delete.
- **Message hub — BUILT:** `/admin/team/messages` (`/api/admin/hub`, collection `hubMessages`). **To**, optional **Cc**, subject, message, up to 10 files, and **Also send by email** (everyone gets a bell either way; the hub copy always stays; emails say the files are in the hub). **Personal material = To, not Cc:** files open only for the sender and the people in To; people in Cc get the message and are told the files went to To. Inbox / Copied to me / Sent, unread dots, per-person read state, Reply. Sending is two steps (`prepare` gives an id and upload addresses, `send` checks each file arrived under `hub/<id>/`). Group conversations stay in the Team room.
- **Work board — BUILT:** a **Show** filter (everyone, assigned to me, a named person, not assigned) replaces "Only mine", and a strip counts overdue items across the team per person (tap to filter). Assigning an item (create or change of owner) sends the new owner a bell (not when you assign yourself). `sendWorkReminders` (cron `workReminders`, `lib/team-server.ts`; thresholds in `lib/team.ts` `workReminders`) reminds each owner 3 days and 1 day before the due date, on the day, and once when overdue: one bell per person per run listing their items, plus an email when anything is due tomorrow, today or overdue. Sent thresholds are kept in `remindedDays` on the item and cleared when the date or owner changes. Unassigned items are left to the morning summary. Reads items with a due date from 60 days ago on.
- **Not built from this list:** an approver on payments, and bank transfers from the app. Files need the private bucket (`R2_PRIVATE_BUCKET` etc.); without it the library and hub work as text and the pages say so.
- Storage: private bucket with short-lived links (as for receipts and message files), collections server-only, access by role and department.

### 3. Investor and partner data room
- **Separate logins by category** (for example Investors, Partners, Advisers, Legal); each category has its own set of folders and files. Own sign-in (email code), not a #NotesApp member account.
- **View only, never download:** files open in a viewer that draws pages in the browser (no file download link, print and save disabled, short-lived tokens, device limit like our view-only courses in `lib/view-access.ts`). Every page carries a **watermark with the viewer's name and email**. Honest limit: nothing stops a photo of the screen, so the watermark, the access log and a click-through NDA are the real deterrents.
- **Access page in admin** (owner and super admins): **add** a person directly, or **approve / decline applications** from a public "Request access" form (name, email, organisation, category wanted, reason); set category, expiry, revoke; see who opened what and when (audit log).
- **Live numbers:** traction, revenue and other key figures flow from the team hub and the admin pages into the data room as live pages, with a "figures as of" stamp (no copying by hand). Choose per figure whether it appears and for which category **(ask)**.
- Needs counsel's wording for the NDA and data-protection notice; first build on the stack we already have (Firestore server-only collections, private bucket, email sender).

### 4. Online status, last seen and follow lists — BUILT (13 October 2026)
What shipped, and how it works:
- **Followers and Following** under the follower count on every profile (`components/FollowLists.tsx`), a dialog with two tabs, 30 per page by document id (`GET /api/follows?username=&list=followers|following&after=`, `lib/follows-server.ts`). Signed-in members only. Rules in `lib/social-graph.ts`: you see someone's lists only if they have lists public **and** you do (your own lists always). The official channels (@notesapp, @na-notesapp) have no switch and are public. The reason is returned (`viewer-off` / `target-off`) so the dialog can say what to change.
- **Online now / last seen** on the profile header, the conversation header and the inbox rows (`components/PresenceText.tsx`, `lib/presence-client.ts`, `POST /api/presence`). Shown only when you and they **follow each other** and both have **online visibility on**; otherwise the person is simply left out of the answer, so "hidden" and "doesn't follow back" look the same. Groups, @notesapp and @na-notesapp never show a status.
- **Heartbeat:** `components/PresenceBeat.tsx` (mounted in the main layout) writes `presence/{uid}` = `{ lastSeen: serverTimestamp }` about every **3 minutes** while a tab is visible; online = a beat in the last **7 minutes**. This follows the cost note above (writes at most every few minutes, on Firestore, no realtime service). Switching online visibility off stops the beat and deletes the record. Rules: `presence/{uid}` is write-your-own, never readable from the client; `/api/presence` reads it, applies the rules and caches each viewer/person pair for 60 seconds, so a new follow or a switch can take up to a minute to show. At most 25 people per request. Reads per lookup: user + two follow docs + presence per person.
- **Switches:** `users/{uid}.showOnline` and `.showLists` (booleans, absent = on), editable only by the member (`firestore.rules`), in `components/VisibilitySettings.tsx` on **Profile, Account** and under the message settings on `/messages`.
- **@na-notesapp follows (owner only):** follows made in its name are stored as `follows/na-notesapp_{username}` (`followerUid: "na-notesapp"`, `official: true`), written only by the server (`POST /api/follows/official` `{ username, follow }`, owner = `OWNER_EMAIL` with a verified email). Every profile shows **Follow as @na-notesapp / Unfollow as @na-notesapp** to the owner only (`components/OfficialFollowControl.tsx`, it asks the server before showing anything), and the owner can also remove accounts from the Following tab on `/u/na-notesapp`. Works for members, organisations and the founders' channels; not for @notesapp or @na-notesapp itself. Clients cannot create or delete these (rules test).
- Account deletion also removes the `presence` record.
- **Follow records are private to the database rules:** a browser may read only its own follows (`get` on its own id, `list` where `followerUid` is itself). Counts come from `/api/public/journal-stats` and the lists from `/api/follows`, which apply the privacy switches. The new-post notification fan-out moved to the server (`lib/new-post-notify.ts`, `POST /api/notify/new-post`, admins only, sends once per post via `newPostNotifiedAt`, batches of 400). `subscriptions` is still publicly readable.
- Tests: `npm run test:rules` (49, includes the new switches, presence and @na-notesapp cases). The list, @na-notesapp and presence logic was also run against the emulator (mutual follow, either side's switch off, stale heartbeat, one-way follow, own list, owner follow and unfollow).

### Suggested order
1. ~~Follow lists, the @na-notesapp control and online status~~ (built). 2. Staff library and message hub, assignee and deadline on payments, Payroll page. 3. Data room (access page first, then viewer and watermark, then live figures). 4. Nana suggested replies. Also next week: trim the whole-collection Firestore reads.

## Planned: runway calculator, burn and revenue analytics, vesting and cap table (scaffold — not built)

Internal planning notes (12 October 2026). Nothing here is built. Only the owner and super admins (and finance for the runway and analytics) would see these pages; the cap table is owner and super admins only. Open questions are marked **(ask)**.

### 1. Burn and revenue analytics (build first: it uses data we already have)
- One admin page under Money, built from the **money ledger** (expenses, payroll, in-kind grants kept apart from cash), **Revenue** (what the platform really earns: commissions, plans, ad revenue, **not** the gross amount processed) and **Expenses due**.
- Shows, by month: revenue by source, **gross burn** (all spending), **net burn** (spending minus cash revenue and other cash income), payroll share, cost by category, month-on-month growth, **burn multiple** once there is enough revenue, and a trend of runway. Export as CSV. Every figure carries an "as of" time.
- Needs an **opening cash balance** (amount and date, set once by the owner, changed only with a logged reason) because the ledger starts late. **(ask: the balance and its date)**.

### 2. Dynamic runway calculator
- **Question it answers:** with the C-suite expansion, on what date does cash run out, and what changes it?
- **Cash today** = opening balance + cash income − expenses − payroll (from the ledger), in naira.
- **Monthly burn** = the trailing average of real spending, **plus the headcount plan**, **plus known payments coming up** (Expenses due), **plus planned items** such as the Live (Daily) bill.
- **Software grants:** read straight from Grants & subscriptions. While a grant is running its software cost is **not** in the burn; on its end date a plan that becomes paid adds its monthly cost (so the chart shows a **step up on 12 January** for Moda, and so on). In-kind credits and USD values use the naira rate entered on each grant. API credits (Claude) are used up by usage, so they are modelled as a pool that runs out at the current spend rate or on the expiry date, whichever is first.
- **Headcount plan:** a list of planned hires (role, start month, monthly cost, employer overhead % for pension and tax), with the C-suite roles; each can be switched on or off to see its effect. Founders' and executives' current pay comes from the Payroll page once that exists.
- **Revenue assumption:** pick one: flat at the trailing average, a monthly growth rate, or a hand-entered line. Show **three scenarios** (cautious, base, ambitious) side by side.
- **Outputs:** runway in months, **zero-cash date**, a chart of cash by month with markers for each hire and each grant cliff, gross and net burn, and the largest levers ("cutting X adds N months"). Sliders change everything live; **named scenarios can be saved and compared**, and "as of" and who saved them are recorded.
- Vesting is **not cash**, so it does not change runway; it matters for the cap table.
- Needs a **People plan** record and a saved-scenario record, both server-only; no change to the ledger.

### 3. Vesting schedule (to be uploaded later)
- A **3-year structure** (as stated). Import from CSV or Excel: holder, role, grant date, shares or percent, cliff, vesting period (36 months), frequency, and any acceleration terms. **(ask: cliff length, monthly or quarterly vesting after the cliff, acceleration on exit)**.
- Computes per holder: vested to date, unvested, next vest dates and the fully-vested date, and a company timeline; feeds the cap table's fully-diluted view. Imports are checked row by row and nothing is saved if a row is wrong.

### 4. Cap table
- **Holders** (founders, option pool, investors, advisers) and **instruments** (common shares, options, preferred shares, SAFEs, convertible notes) as an **append-only list of events** (issue, transfer, cancel, exercise, convert); the table is always computed from the events, so history and a change log come free and past states can be shown "as of" a date.
- Shows ownership %, **fully diluted** (including the option pool and unvested grants), and holdings by holder and class.
- **Round modelling:** pre- and post-money, new money, price per share, option-pool top-up and SAFE or note conversion, with dilution per holder, before anything is agreed.
- A **working record, not the legal register**: the company's register of members (and CAC filings) stays with the company secretary or counsel; this should be reconciled with it. **(ask: current share count, classes, any SAFEs or notes, the option pool size)**.
- Access owner and super admins only; the data room can show an investor a **read-only view as of a date** with their name and email watermarked (see the data room plan above).

### Suggested order
1. Opening balance and the burn and revenue page. 2. People plan and the runway calculator with grant cliffs and saved scenarios. 3. Cap table (events and fully-diluted view). 4. Vesting import and its timeline. 5. Feeding these into the data room. Also next week: trim the whole-collection Firestore reads.

## Planned: CAC and MRR calculator (scaffold — not built; sits beside the runway calculator)

Internal planning notes (12 October 2026). The inputs become sliders; the defaults below are the **planning case with the least downside** (cautious on everything except cost per signup, which we keep at ₦100 because acquisition is by a gamified concept). Prices are read from the admin Pricing page, not typed in.

### Inputs (sliders, saved as named scenarios shared with the runway calculator)
Acquisition spend (₦10,000,000) · target registered users (100,000) · **badge incentive cost** (badges given × ₦999 × months; planning case 2,000 × 1 month = ₦1,998,000) · naira per dollar (₦1,333) · **conversion to premium tiers** (planning 1%) · Pro to Business mix (4 : 1) · badge payers per premium user (0.4) · share on yearly plans and the yearly discount · **monthly churn** (planning 8%) · **average monthly earnings through the platform per paid member** (planning ₦10,000, used for commission given up) · payment fees (Paystack, about 1.5% plus ₦100 on charges of ₦2,500 and over; check the real rate) · horizon (12 months).

### Outputs
- **Blended CAC** = (spend + badge cost) ÷ users: ₦119.98 ($0.09). **Cost per paying user** at the chosen conversion.
- **MRR bridge:** gross subscription MRR → minus payment fees → minus **commission given up** (a member who moves up a tier pays us a lower cut on what they earn: Free Basic 35% to Pro 25% to Business 15% on sessions, subscriptions and gifts) → **net MRR**. Pro pays for itself for the member above about ₦50,000 a month earned (Business ₦75,000), so for the heaviest earners a Pro upgrade *loses* us money; the calculator shows it.
- **Cohort revenue** month by month with churn, **12-month cumulative revenue against spend**, **payback month**, **break-even conversion**, LTV (net per payer ÷ churn) and LTV:CAC. **ARR is shown only as "if nobody leaves"**, never as a headline.
- **Floor / planning / upside** side by side, and a one-line "what would have to be true" (break-even conversion, break-even CAC).

### Planning case worked out (the calculator's starting defaults; a shareable copy with the logo is the Google-style doc "CAC Efficiency Analysis")
Prices as set on the admin Pricing page on 12 October 2026: Pro ₦5,000, Business ₦25,000, badge ₦999 a month; commission Free Basic 35%, Pro 25%, Business 15%. Premium conversion **1%** = 1,000 users (800 Pro, 200 Business) plus 400 badge payers; the challenge badge is free for **1 month only** (2,000 × ₦999 = ₦1,998,000); a **₦2,000,000 marketing execution fund**; members earn **₦10,000 a month** through the platform on average; monthly churn 8%; payment fees about 1.5% plus ₦100 on charges of ₦2,500 and over.
- **CAC** ₦119.98 per registered user before the execution fund, **₦139.98 ($0.105) all-in** (total outlay ₦13,998,000); about ₦9,999 per paying user.
- Gross MRR ₦9,399,600 (Pro ₦4,000,000, Business ₦5,000,000, badges ₦399,600) → payment fees about ₦241,000 → commission given up about ₦1,200,000 → **net ₦7,958,600 a month** (about $5,970).
- With churn the cohort earns about **₦62.9 million over 12 months** against ₦13,998,000 spent (+₦48.9M, 4.5×); **payback in month 2**.
- **Break-even is about 0.22% conversion** over 12 months (about 0.38% if the real cost per signup were double). At 0.5% the cohort returns about ₦31.5 million; at 3% about ₦188.7 million; at 5% about ₦314.5 million.
- Pro costs us money only for a member earning over about ₦50,000 a month through us; Business over about ₦125,000 at the ₦25,000 price.
- The 5% case is the upside, not the plan: free-to-paid is usually a few percent at best, and sign-ups won through a game may convert and stay less well, which is why we measure by cohort.

### Cash survival (re-budgeted; also the runway calculator's starting defaults)
- **Cash bridge** ₦14,663,000 ($11,000 at ₦1,333) − campaign outlay ₦13,998,000 (acquisition ₦10,000,000 + badge incentive ₦1,998,000 + execution fund ₦2,000,000) = **₦665,000 reserve**.
- **Post-launch monthly cash burn ₦1,142,600** = 30% of infrastructure after software grants (₦342,600) + local team admin ₦800,000. **Standalone runway 0.58 months** (about 18 days) with no revenue.
- Software grants ($9,820 = ₦13,090,060 at ₦1,333, "70% cover") are **non-cash**: they lower the infrastructure bill, they are not part of the cash above. They are the **ceiling** of the stated offers, not invoiced savings, and they lapse from January 2027 (Granola 9 Jan, Moda 12 Jan; Claude Team and credits later), when burn would rise to about ₦1,942,000 a month (₦342,600 is 30% of about ₦1,142,000).
- Net MRR in the planning case is about seven times the monthly burn, so the thin reserve matters mainly for the weeks before the first members pay.

### Wiring
- **Actual vs projected:** real registered users, paid plans and badges from the traction snapshot, and acquisition spend from the ledger's *marketing* category, shown next to the projection so the sliders are calibrated by real data as it arrives.
- **Into the runway calculator:** planned acquisition spend as burn and net MRR (not gross) as the revenue line.
- Access: finance and super admins; CSV export; "as of" stamps. Data room feed later.

## Planned: public Live and private group sessions (decisions so far — not built)

Internal planning notes (October 2026). Nothing here is built. The public `/roadmap` and `/challenge` pages only say live video is coming.

> **Superseded (24 Dec 2026):** Daily was never used. Calls, group calls, meeting rooms, audio rooms and lives run on our own code, phone to
> phone or through the Cloudflare relay (`lib/calls.ts`, `lib/group-calls.ts`, `lib/rooms-relay-server.ts`). The notes below are kept as they were.

**Product split**
- **Public Live** (one to many): professional and educational, not entertainment. **Private group sessions** (booked, paid): Zoom-like, no public audience.
- Provider: Daily (see the calls section below); price LiveKit as the fallback if the cost of many on stage worries us. Confirm Daily's stage and audience limits before promising numbers.

**Public Live: decided**
- Stage: the host plus up to **10 co-hosts**. The screen shows **4 live video tiles**; everyone else on stage is an avatar with audio. Viewers press **Request**, host or a moderator approves; the host can also invite; mute, remove and "back to audience" are one tap.
- The host **appoints moderators** (remove comments, mute or remove people, approve requests, pin, slow mode; a moderator log).
- The host's **last-used setup carries over** to the next Live (title, topic, chat rules, who may request, moderators, stage seats, recording consent), and named presets can be saved.
- A **Book a session** button for the host's private sessions is visible **from the first second to the last**, not only at the end. Other tools: audience-upvoted Q&A, polls, pinned links (journal, store item), Nana notes, replay turned into a journal post with transcript and summary, audio-only low-data mode.
- **Who may host:** verified publishers (confirmed). The challenge's 100k views and 10k new followers stay the condition for the ₦1,000,000 giveaway only. For now we don't want Live used heavily except as a user-acquisition tool, so allowances stay small.
- **Who pays:** #NotesApp pays for Live at the start (confirmed): gamified Live and leaderboards are the cheapest user acquisition. A host who wins the challenge may get a different allowance (wording to confirm: higher, or the caps lifted). Needs guard rails: a free minutes allowance per host per month, a stage-seat limit, an audience cap and a global monthly cap, set on the admin Pricing page, and each month's Daily bill entered as an expense in the money ledger.
- **Audience is always free. No tickets.** Hosts use Live to promote their private sessions.
- **Gifts exist** in Live (confirmed). Gifts, subscriptions, engagement, purchases and reviews all count towards fan and follower ranking site-wide, **with no cap on gifts** (confirmed).
- **Leaderboards:** collect the real data from day one (attendance, watch time, questions, ratings, gifts, subscriptions, purchases, reviews as server-written stats, like `storeStats`); decide what to show once there is data.
- **Participants** (not "learners"): an optional "top participants" board from attendance streaks and good questions.
- **Recording** for safety review, with the host's consent (accepted when the host enables Live); everyone is told. Kept **30 days**, then deleted unless the host publishes the replay (confirmed). Check wording with counsel (NDPA).
- **Platforms:** web and mobile together. Web is built mobile-first now; the native apps (on the roadmap) reuse the same backend. Digital gifts inside the iOS and Android apps probably need the stores' in-app purchase, so gifts there would be bought with credit topped up on the web (as the top-up button already is).

**Ranking (decided)**
- Two boards: **Hosts** (quality: unique viewers who stay, watch time, ratings, return rate, questions answered, reviews, subscriber growth) and **Fans and participants** (attendance, questions, reviews, plus support: gifts, subscriptions, purchases).
- Money counts and **gifts are not capped** (decided). Because uncapped money can let a big spender outrank an active participant, keep self-gifting and linked-account checks so rank cannot be faked with extra accounts, and look at the real numbers before the boards go public.
- Showing on a public board is **opt-in** or anonymous (confirmed), for NDPA reasons and to avoid pressure to spend.

**Private group sessions: decided**
- **No guests:** everyone has an account, so account setup gets easier with **passwordless sign-in**: an **email code first** (confirmed); a phone code later, since SMS in Nigeria costs money and can be unreliable. Join link opens a short "enter your email, type the code" step, creates the account if new, and lands in the waiting room.
- Zoom-like: gallery and speaker views, waiting room, mute all, screen share, chat, hand raise, breakout rooms later, recording only with consent, transcript with Nana's summary.
- Room is made when the booking is made; the host pays the per-minute call rate from NotesApp Credit (see below), to revisit for groups of ten or more.

**Suggested order:** (1) passwordless sign-in, (2) private group sessions, (3) public Live with presets and moderators, (4) stats collection running from the first Live, (5) leaderboards when there is data, (6) replay to journal, (7) ten co-hosts and low-data mode. Also next week: trim the whole-collection Firestore reads.

## Planned: meetings, calls and direct messages (decisions so far — not built)

Internal planning notes; the public `/roadmap` only says these are under team discussion.

> **Superseded (24 Dec 2026):** Daily was never used. Calls, group calls, meeting rooms, audio rooms and lives run on our own code, phone to
> phone or through the Cloudflare relay (`lib/calls.ts`, `lib/group-calls.ts`, `lib/rooms-relay-server.ts`). The notes below are kept as they were.

- **Provider:** Daily (daily.co) for audio and video rooms, screen sharing, in-call chat and optional transcription. Confirm each capability on the plan we buy before building.
- **Who pays for calls:**
  - A plain audio call (a one-to-one call in a direct message) is free; #NotesApp absorbs the cost because it is cheap.
  - Everything else is charged at the video rate, **₦15 per minute**, whatever the call type or how many people join: video calls, booked-session meetings (even if audio only), group calls, and any call where screen sharing or a presentation is available.
  - The person who starts or schedules the meeting pays, in advance.
  - Billing rounds up to whole minutes: every started minute counts (61 seconds is billed as 2 minutes).
  - Unused call credit stays on the account and can be used for later calls.
  - NotesApp Credit: the minimum top-up is ₦1,000. The caller must hold credit with us before a paid call, or the video-call button, goes live.
- **Who gets which button:**
  - The direct-message button is live on every registered account.
  - The audio-call button goes live from Pro; the video-call button from Business.
  - Anyone, including Free Standard, can *receive* audio calls. Receiving video calls needs Free Basic or above, so a Free Standard member is asked to move up first.
- **Blocking, reporting and moderation:** the same tools other social apps give — block, mute, report a message or account, admin review and suspension — with rate limits on new conversations.
- **Recording and transcription (Nigeria Data Protection Act):**
  - The meeting owner chooses where a recording or transcript is kept (their own device, or cloud storage) and has to give permission for it before it starts.
  - Every participant sees an on-screen flash notice and hears an audio announcement, before they join, that the meeting is recorded or transcribed.
  - How long files are kept depends on the storage and transcript options we offer; the owner can delete a recording or transcript at any time.
- **AI note-taker:** to explore next — Daily's own transcription service and its rates (what it costs per minute, which languages and accents it handles well, such as Nigerian English and Pidgin, where the transcript is stored, and whether it can be deleted on request). What we can and can't guarantee about accuracy, who sees a transcript and deletion follows from that.
- **Still to decide:** how recordings and shared files are stored and retained in practice (follows the options above), the refund and expiry rules for NotesApp Credit, and the exact build order.

### NotesApp Credit and Bonus Credits (planned): rules and how to make them safe

Names: the prepaid balance is **NotesApp Credit**; promotional extras are **Bonus Credits**. ("Wallet" is only a technical word in the notes below.)

**Product rules so far** (draft copy; rates and percentages are settings, not code):
- Premium video calls are billed from the member's NotesApp Credit; audio calls stay free. The rate is **₦15 per minute** (decided; every started minute counts) and is shown live before a call starts. It is a setting and can change.
- Top-up bonus, web only, for a top-up of ₦10,000 or more: Tuesday–Friday +5%, Saturday and Sunday +7.5%, Monday +10% (all in WAT). The top-up button is turned off inside the mobile apps.
- **Bonus Credits** are spent first, and only on calls, advert banner payments, boosts and badges. It can't be combined with other offers, sent to another member, or cashed out.
- **NotesApp Credit (topped-up funds)** can pay for anything on the platform: calls, boosts, badges, plans, and items and sessions in other members' shops (see below). They can't be sent to another member, and NotesApp Credit can't be cashed out. **There are no member-to-member transfers** (decided).

**Licensing: counsel's view (October 2026).** Nigerian legal counsel advised that (1) a prepaid balance usable only on our platform, including paying other members' shops and sessions, needs no licence; (2) the existing "held until delivery, then paid to the seller" flow needs nothing beyond what the payment provider holds; (3) holding the money with a licensed partner means the platform needs no approval of its own; and (4) we should **prepare for data-protection registration** (NDPC). This holds only while the controls stay true: no member-to-member transfers, no cash-out, seller earnings paid to bank accounts only, and bonus credit that can't be moved or cashed. The register is shown on `/admin/traction` (source: `lib/compliance.ts`) so investors can see it in the deck summary; update it whenever counsel's advice changes.

**Paying other members' shops and sessions with NotesApp Credit (no transfers).**
- NotesApp Credit is just another way to fund checkout, like a card. The buyer's balance is debited into the platform's escrow (the same held-until-delivery or after-the-session flow used today), and the seller or publisher is later paid by **bank payout** from the platform, minus our commission. The seller never receives wallet money, so no balance moves from one member to another.
- Seller earnings stay a payout ledger paid to a bank account; they are not credited to the seller's NotesApp Credit. (If we later let people spend earnings on calls, boosts or badges, that is a conversion on our own services, not a transfer.)
- At checkout: "Pay with NotesApp Credit" shows only when the balance covers the price (cash balance only: Bonus Credits never pay for shop items or sessions). If it falls short, show "Top up ₦X more" and then pay. Refunds on wallet-paid orders go back to the buyer's wallet as cash balance.
- Build: a NotesApp Credit option in the existing checkout (`/api/paystack/initialize` and its siblings) that debits the balance in one transaction, writes the payment as paid and runs the same confirmation, ledger and payout steps as a card payment. The idempotency key is the payment reference.

**Never spend twice (ten devices, one balance).**
1. A balance only changes on the server. Browsers and apps can ask for a spend; they can never write a balance (Firestore rules: no client writes to wallet data).
2. Every spend, transfer and top-up is one Firestore *transaction*: read the balance record, check `balance >= amount`, subtract, and append a ledger entry, all together. Firestore makes concurrent transactions on the same wallet take turns, each re-reading the latest balance. With ₦2.5m and ten devices each spending ₦1m at once, two succeed and the other eight fail with "insufficient funds".
3. Money is whole kobo integers, the ledger is append-only, and the balance is derived from it. Refunds are new reversing entries, never edits. A nightly job re-adds the ledger and flags any wallet whose balance doesn't match.
4. Bonus Credits and NotesApp Credit are separate buckets; the server decides which to spend from and enforces what each can pay for.

**Never charge twice (the connection drops after paying).**
1. Every spend carries an idempotency key made when the member taps Pay and saved on the device before the request is sent. The server stores the key with the result inside the same transaction as the debit. A retry with the same key gets the original result back and is never charged again; the same key with a different amount or target is rejected.
2. When the app reopens or the network returns, it first asks "what happened to key X?" and shows "checking your payment…", never an enabled Pay button that would make a new key.
3. The strongest guard is on the business action itself: a unique reference per thing being bought (the call id and minute number, the boost id, the order reference). The server refuses a second charge for the same reference even if a client invents a new key.
4. Calls reserve a small block of credit up front (a hold), bill each minute once (call id + minute number), and release what is unused. Holds expire on their own if the app crashes.
5. Top-ups only credit NotesApp Credit from the payment provider's verified confirmation, keyed by the payment reference, using the same "pending to paid exactly once" step the payments code already uses for orders and plans.
6. There are no transfers between members. Every debit sends a notification, so an unexpected one is noticed quickly, and larger payments from NotesApp Credit can ask for a PIN or code.

## Paylony integration (in progress)

Paylony is being added for **bank payouts** and **virtual accounts** first; Paystack stays the main provider for card checkout, refunds, plans and subscriptions until Paylony offers them. Code: `lib/paylony.ts` (client), `/api/paylony/webhook`, `/admin/paylony` (connection test and the events received).

**Environment variables** (Vercel; never commit or paste them): `PAYLONY_SECRET_KEY` (`sk_test_…` or `sk_live_…`), `PAYLONY_WEBHOOK_KEY` (the Bearer token Paylony sends us on webhooks), `PAYLONY_ENCRYPTION_KEY` (signs payouts).

**From Paylony's public API pages:** base URL `https://api.paylony.com/api/v1`; every request carries `Authorization: Bearer <secret key>`. Collections, BVN checks and queries are on by default; bank transfer (payout) access is enabled by Paylony support per business. Payouts must be signed: arrange the payload parameters alphabetically, compute an HMAC-512 with the encryption key, and send the result in a `Signature` header. Endpoints we have documentation for: `GET /wallet_balance`, `GET /fetch_transfer_details/{reference}`, `POST /account_bvn_match`, `POST /bvn_verification`, `GET /bvn_history`. Webhooks (up to 10 retries): `collection` (money paid into a reserved account: `receiving_account`, `amount`, `fee`, `sender_*`, `trx`, `reference`, `customer_reference`) and `payout` (a transfer we sent changed state: `account_number`, `bank_code`, `trx`, `reference`, `statusMessage`). We must answer the plain text `success`; for instant settlement Paylony settles only after that answer, so we answer it only after the event is stored. Status codes are in `PAYLONY_CODES` (`00` success, `10` insufficient wallet balance, `13` bank transfer access denied, `22` invalid signature, `96` refunded, `99` possible duplicate).

**Endpoints now known (from Paylony's exported collection):** `POST /bank_transfer` (`account_number`, `amount`, `bank_code`, `narration`, `reference`, `sender_name`; `Signature` header; `reference` is chosen by us and unique per transaction, so it is our idempotency key), `GET /fetch_transfer_details/{reference}`, `GET /fetch_all_transfers`, `GET /bank_list`, `POST /account_name` (`bank_code`, `account_number`), `POST /create_checkout_account` (a one-time virtual account for one payment: `name`, `email`, `amount`, `currency`, `reference`, `phone`, optional `title`, `description`), `POST /create_account` (a permanent dedicated virtual account for a customer, with a provider choice and BVN/NIN limits), `GET /fetch_account_details/{id}` and `/reference/{reference}`, `GET /transaction_verify/{trx}`, `POST /refund` (`trx`, `note`; sends the money back to the account that paid), `GET /refund_status/{reference}`, `GET /check_fees`, `GET /resend_hook/{reference}`.

**Built so far:** the client for all of the above except the permanent-account and refund calls, the webhook, and an admin page (`/admin/paylony`) with a connection test and test-key-only tools: bank list, account-name check, a *signature test* (sends ₦100 test transfers using each candidate signing format until Paylony stops answering "22 invalid signature", then saves that format in `paylonyConfig/main`), and a test virtual account to show Paylony's reply.

**Decisions made, and how each is built:**
1. **Full account numbers are stored, encrypted** (decided). AES-256-GCM with `ACCOUNT_DATA_KEY` (base64 of 32 random bytes: `openssl rand -base64 32`; only in Vercel's environment; losing it means publishers re-enter their numbers). The ciphertext is in `payoutSecrets/{uid}`, which no client can read. Saved when a publisher adds or changes a payout account; accounts added before this have no stored number until the publisher saves the account again. The Privacy Policy and the compliance register (`lib/compliance.ts`) say so.
2. **Two bank codes per account** (decided). `bankCode` is Paystack's; `paylonyBankCode` is found by matching the bank's name against Paylony's `/bank_list` when the account is saved (`lib/paylony-banks.ts`). No clear match means no Paylony code, and that account is paid through Paystack.
3. **A switch chooses the provider** (decided): admin → Paylony → "Pay publishers through" (default Paystack, kept in `paylonyConfig/main`). Switching to Paylony is refused until the signing format has been verified and `PAYLONY_ENCRYPTION_KEY`, `ACCOUNT_DATA_KEY` and the secret key are set. Paylony is used only for an account that has the encrypted number and a Paylony code.
4. **Failure handling** (built and tested). Our payout reference (`payout_<ledger id>`, then `_r1`, `_r2` after a failed attempt, since Paylony won't reuse a failed reference) is Paylony's idempotency key. A definite refusal (codes 07, 10, 11, 13, 15–25 except as noted) falls back to Paystack. An accepted answer, an "09 already exists", or any unclear answer or network failure is never retried elsewhere: the payout stays "transferring" and is settled by asking Paylony about that reference (`reconcilePaylonyPayouts`: on every payout webhook, every scheduled run, and the admin's "Check waiting payouts now").
5. **Still to verify with real Paylony replies:** the shape of `fetch_transfer_details` (the code looks for `statusMessage`, as in the payout webhook, and leaves anything it can't read untouched), the shape of `/bank_list`, and the signing format (admin Signature test). Run the test tools with the test key before switching.

**Build order from here:** (1) run the bank list, name check and signature test with the test key and confirm the reply shapes; (2) a test payout end to end with the test key; (3) switch real payouts to Paylony in the admin; (4) bank-transfer checkout and NotesApp Credit top-ups with checkout virtual accounts, matched by `receiving_account` and confirmed with `transaction_verify`.

## Planned: #1MillionNairaNotesAppChallenge (influencers) — not built

Public page: `/challenge`. Rules as decided so far:
- Unlock: 100k views and 10k followers turns on the LIVE video button (live video itself is not built; it depends on the Daily work above).
- Trigger: 2,000 *registered member* viewers in one live (not cumulative across lives).
- Giveaway of ₦1,000,000: ₦250,000 Bonus Credits shared among followers watching live, chosen by the influencer; ₦250,000 NotesApp Credit to the influencer; ₦500,000 withdrawable cash to the influencer's bank.

Decided: all views, followers and live audiences are counted and checked for fake accounts, bots and self-viewing; each influencer can win once; the founder funds it from personal funds (not stated publicly); identity and tax checks are required before the ₦500,000 payout; Bonus Credits for followers are ₦5,000 minimum and ₦25,000 maximum each (so the ₦250,000 reaches 10 to 50 followers) and carry the usual Bonus Credits limits (calls, advert banner payments, boosts and badges only).

Opening is automatic: when a live started by an unlocked influencer reaches 2,000 counted viewers (rules below), the giveaway for that live opens by itself, with no admin step. "First 10 to qualify each month" is decided by the time the live reached 2,000 counted viewers. Also decided: first 10 influencers to qualify each month are paid (cap of 10 per month, one win per influencer ever); a viewer counts after 5 minutes of watching; identity check through Dojah (NIN plus face match, the same check as the gold identity badge, `lib/dojah.ts` and the personal widget) before the ₦500,000 payout. Every winner also gets 1 month of the identity-checked gold ✔ badge free (gold is ₦1,999/month, and its identity check is the same Dojah NIN and face match, so the payout check also satisfies the badge). The one-off identity deposit is waived for the influencer. Followers get the maroon ✔ instead (below).

Follower picks: the influencer chooses from a ranked list of followers who watched at least 5 minutes, ordered by their activity in the last 5 minutes of the live: most shares first, then most likes, then most comments. The influencer cannot pick their own accounts or accounts linked to them (see below).

Counting and fraud checks (recommended method; confirm before building):
- A counted viewer is a signed-in member with a verified email, an account at least 7 days old when the live starts, and a followed or unfollowed state recorded before the live (no follow-then-vanish). New accounts that appear right before a live do not count.
- Watch time comes from the server, not the app: the player sends a heartbeat every 15 seconds, and 5 minutes means 5 minutes of heartbeats, with the tab or app in the foreground and the video playing. One active session per account; a second session pauses the first.
- One counted viewer per device and per household network: a device fingerprint (the same one used for view-only items) and an IP range may count for at most 3 accounts, and the rest are not counted.
- Self-viewing and linked accounts: excluded if the account shares a device, payout bank account, phone number, recovery email or card with the influencer, or was created through the influencer's own invite link within 24 hours of the live (invite signups count, but are flagged for review rather than excluded).
- Bot signals: each account gets a score from the points below. 0 to 2 counts. 3 to 4 counts but is flagged in the admin queue. 5 or more is held out (not counted, listed in the queue). Points: disposable or temporary email domain 5; unverified email 5; same device as more than 3 accounts 3 (the fourth and later are held out); more than 5 accounts from one network range (/24) signed up within 24 hours 2; part of a burst of 20 or more signups from the influencer's link within 10 minutes 3; no name or photo and no activity other than following and watching 2; watch times identical to within a second across 50 or more accounts 3; more than 5 likes, shares or comments within 10 seconds 2; the same comment text posted 3 or more times in one live 2. Only accounts scoring 0 to 2 can appear in the influencer's follower pick list. Live-level safeguard: if more than 25% of an influencer's counted viewers or new followers are flagged or held out, the live goes to manual review and every payout waits; if more than 50% are held out, the influencer is paused pending review and may be disqualified. All of these numbers are config values (one file), not code, so they can be tuned from real data without a release.
- New followers only (decided): the 10,000 followers must be new registrations to #NotesApp, not existing members. How: the influencer enrols and gets a personal sign-up link (the existing invite mechanism); a follower counts only if their account was created after the enrolment date, through that link or by following the influencer within 24 hours of signing up, and it still passes the viewer test (verified email, at least 7 days old when counted, not a bot or duplicate). Existing members who follow later are not counted towards the 10,000, though they can still watch lives and be picked for the giveaway. Decided: the 100,000 views count all-time, including views from before enrolment (there is no after-enrolment rule for views), and there is no deadline: it is first come, first served, with the first 10 influencers to qualify each month paid.
- Followers: counted only when the account passes the viewer test above; the 10,000 follower and 100,000 view bars use the same rules, counted once per account.
- Review after the fact (decided): the giveaway opens automatically, and every winning live is also written to an admin review queue with the counts, flags and removed accounts. Payout timing: each chosen follower's Bonus Credits share (₦5,000 to ₦25,000) and a free 1-month personal maroon ✔ are granted automatically once that follower is Dojah NIN and face match verified: at once if they already are, otherwise as soon as they pass it. They can later upgrade to gold with their Bonus Credits (badges are an allowed spend). Eligibility does not require being Dojah verified beforehand: every follower who watched 5 minutes and passes the bot and fraud checks can be picked; verification only gates the grant, within the 30-day window. Only the influencer gets the free gold ✔ month. Every prize has a 30-day claim window from the day it is awarded; an unclaimed prize expires and the amount returns to us; the influencer's ₦250,000 NotesApp Credit and free identity-checked gold ✔ month are granted automatically once the influencer passes the Dojah check, within the same 30-day window; the ₦500,000 cash waits for the Dojah check and a 7-day hold so late fraud flags can still stop it. An admin can cancel any unpaid prize.
- Disqualification: attempts at fake accounts, bots or self-viewing disqualify the influencer, with the reason recorded.

Challenge dashboard (decided): an influencer's public followers list stays exactly as it is for everyone. Separately, each enrolled influencer gets a private challenge dashboard (their eyes only) showing: qualified new followers against the 10,000 bar; all-time views against the 100,000 bar; whether LIVE video is unlocked; for each live, counted viewers (5 minutes or more) against the 2,000 bar and the best single live so far; this month's slots ("3 of 10 taken") and their position in the queue; prizes with status and the days left in each 30-day claim window; the Dojah check status; and a count of accounts "not counted" (a number only). The dashboard never shows individual fraud scores, signals or the reason an account was not counted, so it can't be used to learn how to get around the checks. Admins see everything in the review queue.

Still open: VAT and tax treatment of the prizes (see the VAT and tax entry in the compliance register; waiting for the accountant). Nothing in the challenge is built yet; it all depends on live video.

**Built in v0.275.0 (20 Dec 2026), switched off until a super admin opens it:** see `docs/CHALLENGE.md` for how each rule is built, what isn't checked yet and the open decisions.

## Scaffold: Moments and direct messages (built, switched off)

Moments are short-lived pictures, videos or text that sit on top of a member's profile picture (like WhatsApp Status). Replies go to a direct-message inbox, so both were built together. Nothing shows until you switch them on.

**Switches (Vercel env vars, then redeploy):** `NEXT_PUBLIC_MOMENTS_LIVE=true` turns on Moments and messaging; `NEXT_PUBLIC_MESSAGES_LIVE=true` turns on messaging alone. Also run `firebase deploy --only firestore` once (new rules).

**Decided (from the founder):**
- Name: **Moments**. Hint text in the box: "Share your moment with your followers".
- Duration: 24 hours by default; the member can choose 48 or 72 hours.
- Content: a picture, a video up to 90 seconds, or text only. Voice-over on top is wanted (see "not built yet").
- Viewers can like, reply or reshare. Everything disappears when the time is up.
- A reply goes to the owner's inbox as a direct message and stays there, with a note ("Replied to a moment that has expired") once the moment is gone. The moment itself can no longer be opened. The message keeps only the moment's id and expiry, never its content.
- A reshare lands on the resharer's own ring for the rest of the original's time, never longer.

**What was built:**
- `lib/moments-rules.ts` (constants, flags), `lib/moments-server.ts` (create, feed, ring, like, view, reshare, reply, delete, expiry sweep), `lib/messages-server.ts` (send, inbox, thread), API routes under `app/api/moments` and `app/api/messages`, picture upload through `/api/upload` (purpose `moment`), video through `/api/video` (purpose `moment`).
- Audience: the owner and members who follow the owner's journal. Expired, missing and not-allowed all answer "not available". Moments, likes, views, usage and blocks are server-only in `firestore.rules`; conversations and their messages can be read by the two members only and are never written from a browser.
- Limits: 10 new moments per member a day (Lagos time), email verified to post or send, suspended accounts can't post or send, 2,000 characters a message, 20 messages a minute, a block (`dmBlocks/{recipient}_{sender}`) looks like "member not found".
- Clean-up: the scheduler (`/api/cron/reminders`) deletes expired moments, their likes and views, and their files. Reads already refuse expired ones, so a late run only costs storage. Optional belt and braces: turn on Firestore TTL for the `expireAt` field on `moments` and its `likes` and `views`.
- UI, only when switched on: a ring and an add button on profile pictures, a viewer (like, reshare, reply, delete), a composer (text, picture, video, 24/48/72 hours), a Message button on profiles, `/messages`, `/messages/[id]` and `/messages/new?to=username`, and a Messages link in the account menu.
- Tests: rules tests (41 pass) and a server test against the Firestore emulator that covered create, limits, audience, expiry, likes, views, reshare, replies and expired references, blocks, suspension, deletion and the sweep.

**Built since (founder, 8 October):**
- Voice-over: record in the browser (up to 90 seconds, WebM or MP4 audio), uploaded through `/api/moments/audio` (type, size, length checked, first bytes verified), played over the picture, video or text. Unused recordings are removed after two days.
- Reply and message notifications: a bell for a new message or a reply to a moment, one per burst (nothing new while the last is still unread), and an unread count beside "Messages" in the menu.
- Block: from a conversation. A block works both ways: neither of you sees the other's moments or can message the other; the person blocked sees "member not found", and a blocker must unblock before messaging.
- Report: on a moment (in the viewer) and on a conversation. A report keeps a copy of what was reported (a moment's details and files, or the last 20 messages) until someone looks at it; `/admin/reports` lists open reports with that copy. Dismiss clears it; Actioned also removes a live reported moment. Resolving deletes the copy and the kept files (unless another open report still needs them). Reported moments are not deleted at expiry until their report is resolved.
- A reshare of a reshare is allowed. It points at the original, ends when the original ends, and deleting the original removes the whole chain. You can't reshare something that began as your own moment.
- A moment is visible to followers and the owner only (no public option).

**Not built yet (next steps):**
- Live updates (the inbox polls every 10 seconds today), typing and read receipts, deleting a single message.
- Who has seen a moment (viewers list for the owner; view counts are stored).
- Email for messages (bell only for now), push notifications on mobile.
- Audio and video calls inside conversations (separate decisions in the calls section above).

**Decided (founder, 7 October):**
- Video moments are limited by plan, like post video, but counted separately: Free Standard 0, Basic 2, Pro 7, Business 14, Enterprise 30 a week (pictures and text are free for every verified member). A rejected upload gives its slot back to the moment counter, never the post-video one.
- Moment files stay in the public media bucket under a hard-to-guess path until they are deleted. Accepted for 24 to 72 hours.
- Privacy text drafted: the Privacy Policy has a "Moments and direct messages" section, the "What we collect" paragraph mentions them, and the data-protection register entry lists the controls and the to-do (add them to the record of processing before launch). Account deletion now removes a member's moments and files and the messages they wrote (a thread nobody else wrote in goes entirely); the data download includes live moments and sent messages. LEGAL_VERSION was not bumped because the features are off: bump it on the day Moments or messages go live so everyone re-accepts.

**Still open:**
1. Counsel reading the new Privacy Policy section before launch (founder: OK).
2. Who handles `/admin/reports` day to day, and how fast we promise to look (suggest: within 24 hours for anything flagged nudity or violence).
3. Each open report has a length picker and a "Suspend @user" button: after a confirm it suspends the reported member (your note, or the report reason, is what they are told), notifies them, and marks the report actioned (removing a live moment and the kept copy). Admins can't be suspended this way. To warn or to unsuspend, use the Users page.

## Messaging, notifications and review: how they run (founder decisions, 7 October)

- **Live inbox:** the inbox, the conversation and the unread count beside "Messages" now update live (they listen to the member's own conversations, which `firestore.rules` let only the two people in each one read). No more polling.
- **Notifications for a new message or a reply to a moment:** a bell, an email (**off by default; Business and Enterprise only** (`messageEmails` in `lib/tiers.ts`); a member must switch it on under Messages; at most one an hour per member across all conversations, so it can't eat the email quota) and a device notification (web push, opt-in per device). None carries what was written, only who it's from. One of each per burst (nothing new while the last message is unread).
- **Switch on device notifications:** run `npx web-push generate-vapid-keys`, then set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address) in Vercel and redeploy. Without them the button doesn't appear and /status shows "Device notifications" as not enabled. Works on Android Chrome and desktop browsers; on iPhone the site has to be added to the home screen first.
- **Moment viewers:** the owner can see who viewed a moment (each person once, newest first) by tapping the view count.
- **Reports are reviewed by the founder's team.** Promise: anything marked nudity or violence within 24 hours. `/admin/reports` shows those first, with an "URGENT / OVERDUE" badge, and one digest email a day (about 8am Lagos, sent by the reminders cron, only when reports are open; subject starts URGENT when nudity/violence is waiting) goes to `REPORTS_EMAIL` instead of one email per report, to save the free email quota. Nudity and violence reports are the exception: those email `REPORTS_EMAIL` straight away (subject `URGENT: ...`), because of the 24-hour promise. The admin dashboard has an "Open reports" card (open count, urgent, overdue; amber when something is urgent, red when something is past 24 hours). The Terms (2b) say we aim to review those within 24 hours.
- **Suspension length.** Admins pick 1 day, 3 days, 1 week, 2 weeks, 1 month, 3 months, 6 months, 1 year, or until they lift it (Users page and the report button). The end is stored as `suspensions/{uid}.until`; the reminders cron job `liftExpiredSuspensions` reactivates the account and notifies the member (so it can lag by up to one cron interval). The member's profile and notification say when it ends. Appeals work as before.
- **Suspend from this report: done.** See point 3 above. The audit trail is `suspensions/{uid}.suspendedByUid` plus the report's `resolvedBy` and `resolutionNote`.

## Enterprise full white label: sign-in and sign-up (built)

On an Enterprise member's own domain, `/login`, `/signup` and `/forgot-password` no longer go to the #NotesApp page. Middleware rewrites them to the member's home page with a branded window (`components/site/SiteAuth.tsx`): their logo and name, headed "Sign in with a NotesApp account" or "Sign up with a NotesApp account". Business domains keep the main-site page and hand-off.
- Sign-up creates the NotesApp account on the domain itself (same profile, consent version and starting follows as the main page, plus a follow of the site's owner); no five-journals step.
- Password reset and email confirmation go out through `/api/auth/branded` in the member's name and logo (the sender name is theirs; the address is still ours), and their links open `/auth/action` on the member's domain, so nobody lands on a #NotesApp or Firebase page.
- Not done yet (listed on the roadmap): Google sign-in in the window (needs each domain added to Firebase's authorised domains; a Google-only member sets a password with "Forgot your password"), checkout and bookings still open on #NotesApp (the visitor has to sign in there once more; the fix is the Paystack popup plus a session hand-off the other way), a sending address on the member's own domain (SPF and DKIM through Resend), and a sweep of error pages. Do these as one piece of work before promising "nothing says #NotesApp".
- Env: none new. Firebase's web API key must allow the member domains (the existing hand-off already depends on this).

## Longer videos in Moments (built, 7 October)

A moment's video is up to 90 seconds. A longer video (up to 10 minutes and 100 MB) is no longer refused: the composer reads its length, asks how many video moments the plan has left this week (`POST /api/video {action:"quota", purpose:"moment"}`) and tells the member what will happen before they press Share.
- Room for every part: the video is cut into equal parts (none over 90 seconds), shared as separate moments in order ("Part 1 of 3" or the caption with "(1/3)"), each using one of the weekly video moments. A voice-over goes on the first part.
- Room for fewer parts: only the first 90 seconds of each part there is room for is used; the rest is left out, and the member is told. No room at all: nothing is shared (as before).
- No trimming or re-encoding happens: the file is uploaded once and each moment plays its own stretch (`clipStart` to `clipEnd`); the viewer seeks to the start and moves on at the end. So there is no load on the phone and no server video processing. The cost is that the whole file is stored (up to 100 MB) until the last part expires.
- The parts share one file: the first owns it; deleting or expiring a part passes ownership on, and the file goes with the last part. A rejected upload gives back every part it was granted.
- Weekly allowance by plan stays 0 / 2 / 7 / 14 / 30 (Free Standard / Basic / Pro / Business / Enterprise). Open: should the allowance count parts or uploads? (Today: parts, one per moment, so a 3-part video uses 3.)


## Messages: formatting, read receipts, files (v0.8.0) and plan limits

- **Formatting.** Typed as plain text so it can't carry HTML: `**bold**`, `_italic_`, `__underline__` (they combine). The B / I / U buttons and Ctrl/Cmd+B/I/U add the marks around the selection; Enter sends, Shift+Enter is a new line. Parsed in `lib/message-format.ts`, rendered as React text by `components/messages/FormattedText.tsx`; the inbox preview strips the marks.
- **Sent and read times.** Every message shows its sent time with a single tick; the sender also sees a double tick and the time the other person opened it (`readAt`, stamped by `stampRead` in `lib/messages-server.ts` when the recipient opens the conversation; `conversations.readMarker.<uid>` makes each message get its time once). Live, because the thread listens to the messages.
- **Files.** Pictures, videos, PDFs, Word/Excel/PowerPoint, text, CSV and zip (`ATTACHMENT_EXTENSIONS` in `lib/messages-rules.ts`; nothing that can run). Flow: `POST /api/messages/attachments` checks the type and the plan's limits and returns a presigned PUT to the **private** bucket (`R2_PRIVATE_BUCKET`, the same one the digital store uses; needs its CORS to allow PUT from the site); the message is then sent with `attachmentIds`, and the server HEADs each file to confirm it arrived and matches. Files are shown through `GET /api/messages/file`, which only hands a short-lived signed link to the two people in the conversation. Uploads never sent are removed after a day (`sweepMessageUploads`, in the reminders cron); an account deletion removes the files that member sent.
- **Limits by plan, set by admins.** `/admin/limits` (a button on the admin dashboard) edits the numbers for each plan: largest file in a message, files per message, video moments a week and new moments a day. They are stored in `serverConfig/limits` (server-only) and read through a 30-second cache, so a change is live sitewide within about half a minute. The defaults and ranges are the `LIMITS` list in `lib/limits.ts`; to put another number under admin control, add a row there and read it with `limit(db, key, tier)` where it is enforced. `GET /api/limits` returns the current table for showing limits in the app.
- **Moments viewer.** One bar per moment; the maroon part is what has played (video: its playback position within its clip; pictures and text: time on screen). Fixed along the way: the bars' timer no longer carries one moment's progress into the next.

- **Device notification keys are checked (v0.8.4).** `NEXT_PUBLIC_VAPID_PUBLIC_KEY` must be the 87-character **Public Key** that `npx web-push generate-vapid-keys` prints (not the Private Key, no quotes, spaces or line breaks), `VAPID_PRIVATE_KEY` the 43-character Private Key, and `VAPID_SUBJECT` a `mailto:` address. A wrong public key makes the browser fail with "The provided applicationServerKey is not valid". The server now trims stray quotes and whitespace and checks the shapes (`vapidPublicKey`, `vapidPrivateKey`, `pushProblem` in `lib/push-server.ts`); if they are set but wrong, `/status` shows Device notifications as down and says which setting to fix, and the button stays hidden.

## Voice notes, stickers and the challenge graphic (v0.9.0)

- **Voice notes.** A microphone (dictate) button sits just before Send in a conversation. Tap to record, ■ Stop to attach (or × to cancel); it stops by itself at the limit, **5 minutes** by default, and is attached like any file (so it counts toward "files in one message" and the plan's file size). Recorded in the browser (WebM in Chrome/Firefox, MP4 in Safari, `.weba` / `.m4a`), uploaded to the private bucket through the same flow as other files, and played with an audio player in the thread. The longest voice note is a row in `/admin/limits` ("Longest voice note", 10 to 900 seconds, per plan). Known limit: a WebM voice note may not play in an older Safari/iPhone; MP4 notes recorded by Safari play everywhere.
- **Stickers.** A Stickers button opens the #NotesApp icon marks from `/brand` (`lib/brand-marks.ts`: the two icon versions the eight seasonal marks and the #1MillionNairaNotesAppChallenge artwork, so a new mark added there is a sticker too). Tapping one sends it as a message of its own: only its id is stored (`sticker`), the server refuses any id not in `lib/stickers.ts`, and nothing is uploaded.
- **Brand page.** The #1MillionNairaNotesAppChallenge artwork is shown (and downloadable) on `/brand` under "Campaign graphic": `public/images/brand/challenge-graphic.webp`.

## Notifications on by default, public pages brought up to date (v0.9.2)

- **Device notifications default to on.** A browser lets a site turn notifications on only with the person's permission, so "on by default" works like this (`components/messages/PushPrompt.tsx`, mounted in the main layout): a device that has already allowed notifications is subscribed automatically; one that hasn't been asked sees a one-line offer (Turn on / Not now; "Not now" asks again after a week). A person who turns them off in Messages is never re-subscribed on that device (the choice is kept in that browser: `lib/push-client.ts`). Needs the three VAPID settings; without them nothing is offered.
- **Rates & payouts page:** Earnings now sits directly under "Your plan".
- **Stickers:** the #1MillionNairaNotesAppChallenge artwork is in the pack (shown larger in the thread).
- **Public pages updated:** Privacy (who can see moments and how to change it, voice notes and files, stickers, read times, device notifications), Terms 2b (visibility choice, files, voice notes, stickers, limits as shown on Pricing), Trust & security (private message files, moments audience, timed suspensions and the 24-hour report promise), Pricing (live per-plan rows: files in messages, voice notes, moments; read from the admin-set limits every minute), home page and roadmap. LEGAL_VERSION was **not** bumped; bump it if you want everyone to re-accept the updated Privacy Policy and Terms.
## Moments card on /journals and Moments privacy (v0.9.1)

- **The card.** `components/moments/MomentsStrip.tsx` sits on `/journals` between the boosted posts and the sponsored ad card, laid out like WhatsApp's Status row: your own tile first (your rounded-square picture with a + to add a moment; tapping it plays your moments), then a tile for each member you follow who has a moment up (gradient ring, name, and a preview of their newest picture or text). Data comes from `GET /api/moments`, which now also returns `me` and each group's `displayName` and `avatar`. Signed-out visitors and sites with Moments switched off see nothing. **Live video:** when live video is built, live streams should be added to this row (a tile with a LIVE mark) and to the profile ring; nothing for it exists yet.
- **Who can see moments.** Followers only by default. Each member can choose **Everyone** in `/profile/edit` ("Moments privacy", `userPrefs/{uid}.momentsPublic`, `GET/POST /api/moments/prefs`): any signed-in member who isn't blocked can then open their profile ring, like, reply and re-share. The strip itself still lists only people you follow. A block always wins.
- **Channels on /journals.** The first channel card is labelled "NotesApp Premium channel" and the second "Public Channels"; the organisation channels (as on the Channels tab) are listed directly under the second card (the two official channels are the cards above, so they aren't repeated).

## Hero artwork, wordmark sticker, legal version (v0.9.3)

- The challenge artwork sits on the right of the home-page challenge banner (`components/ChallengeHero.tsx`) and links to `/challenge`; the full wordmark (`notesapp-logo-full.webp`) is a sticker (`WORDMARK_MARKS` in `lib/brand-marks.ts`); the roadmap's challenge item links to `/challenge`.
- **LEGAL_VERSION is now `2026-10-08.2`** (it is compared as a plain string): everyone has to accept the updated Privacy Policy and Terms before their next payment.

## Conversation look: avatars, badges, day dividers, replies, avatar menu (v0.9.5)

- **Thread layout** (`components/messages/Thread.tsx`): the other person's messages on the left, yours on the right, as before, now with a rounded-square picture beside every bubble, the name and badge (maroon or gold ✔, via `getUserByUid`, `badgeLevel`, `goldKindOf`) above the first message of each run (same person within five minutes), and a TODAY / YESTERDAY / date divider whenever the day changes. Received bubbles are white cards with a hairline (they used to vanish into the page colour).
- **Reply to a message:** "↩ Reply" in each bubble's footer puts a quote bar above the box; the reply shows "Name: the start of the message" with a bar, and tapping it scrolls to the original. Stored as `replyTo: { id, from, text }` (a 140-character copy, formatting stripped; attachments and stickers are named, e.g. "🎙 Voice note"); the server checks the quoted message exists in that conversation (`replyToId` in `POST /api/messages`).
- **Badges in the inbox** now show beside names too.
- **Picture menu** (`components/ProfileAvatar.tsx`): tapping someone's picture in a chat, a journal (author, directory cards) or a comment asks what to do: View profile; View moments (only when they have one up that you may see); and, away from a chat, Send a message. Signed out, it goes to the profile.
- Also fixed: `Avatar` kept the "failed" fallback after an empty first `src`; it now retries when `src` changes.

- **Emoji button (v0.9.8):** a 😊 button before B / I / U in the message toolbar (`components/messages/EmojiPicker.tsx`, 64 everyday emojis, no flags or skin tones because those draw badly on some devices). Picking one inserts it at the cursor.

## Vercel deployment storage

Every deployment (a production build for each merge to `main`, and a preview for each push to a branch) keeps its own copy of the build in Vercel until deleted, and the Hobby plan caps Functions Storage at 10 GB. `vercel.json` therefore turns off automatic deployments for branches named `claude/*` (the working branch used for pull requests), so pushes there no longer build a preview; merging to `main` still deploys to production as before. Consequences: pull requests from those branches have no Vercel preview link (CI, the `checks` job, still runs on every push), and fewer, bigger pull requests mean fewer production deployments too. Also set **Deployment Retention** (project Settings, Security) and delete old preview deployments from the Deployments page.

## Planned: domain sales and DNS management via Whogohost (go54) — not built

Decisions (founder, 8 October): the member is the registrant and owns the domain; no extra `.ng` or `.com.ng` documents beyond the four standard contact blocks; Business and Enterprise only. The registration flow suggests profile data for each of the four blocks (registrant, admin, technical, billing), asks before using it, requests missing fields, and offers to copy a finished block into the next. `/domains` is the public page (with the Whogohost gold partner badge in `public/images/partners/`), and the roadmap lists it.

Built so far: `lib/whogohost.ts`, a server-only client for the reseller API (signing, form encoding, typed calls for pricing, TLD list, DNS, nameservers, contact, lock, EPP code, register, renew), and `GET /api/admin/domains`, an admin check that returns the service version, the reseller credit balance and the TLD list. The token is `base64(hex(HMAC-SHA256(data = api key, key = "<email>:<UTC yy-mm-dd HH>")))`, as their sample shows; it changes every UTC hour and a failed call is retried once. Whogohost confirmed (9 October) that they have **no domain-lookup API**: availability has to come from a third-party source (`lib/domain-lookup.ts`: RDAP, which answers 200 for a registered name and 404 for none; `.ng` names go to `https://rdap.nic.net.ng`, other extensions through the IANA RDAP bootstrap; "unknown" when the registry can't be reached; the registration call is the final word, with an automatic refund if it refuses). The admin page has a "Check a name" box to compare its answers with names you know. Still to confirm with Whogohost: whether a test mode exists. Known now: a DNS record is `{ hostname, type, address, priority, recid }`; a contact block uses `postcode` (we also send `zipcode`) and every field but `address2`, including `companyname`, is required; the Whogohost API settings page has an **IP restrictions** list (single IPs only, no ranges) — leave it empty unless calls come from a fixed IP. Not built yet: the forms, payment, the DNS editor and the page for members.

Decisions (9 October): members pay us in Naira through Paystack, then we register from our Whogohost credit; our price is Whogohost's price plus **20%**; no IP restriction is set on the Whogohost side (Vercel Hobby has no fixed outgoing address; the hourly token and the key protect the calls). **Fixed address (9 October):** Whogohost limits some actions to listed IPs (single addresses, no ranges), and Vercel's outgoing address changes. Set `WHOGOHOST_PROXY_URL` (`http://user:pass@host:port`, Sensitive, Production) to send every Whogohost call, and only those, through an HTTP proxy with a fixed address (a static-IP proxy service such as QuotaGuard Static or Fixie, or your own small server running a proxy); `lib/whogohost.ts` uses `undici`'s `ProxyAgent`. `/admin/domains` shows the address the calls leave from — give exactly that to Whogohost under IP restrictions. Providers that give two addresses need both listed. The key and the hourly token still never leave Vercel.

The connection is scanned at `/admin/domains` (admin: connected or not, which settings exist, version, credit, extensions, with a Scan now button), and shows on `/status` as "Domain registration" once both settings exist (it reads our credit, which costs nothing; `/version` was refused with "Action is not allowed … Your IP is …" while credit and the TLD list worked, so some actions seem to be limited by IP — ask Whogohost which, before building register, renew and DNS).

Originally waiting on: the availability and price call, the DNS record read and save calls, and the HMAC `token` order. The reseller email and API key will go in new Vercel environment variables; never paste them into chat or commit them. The client will attach to `lib/domains.ts`.

## Team hub (`/admin/team`, admin only)

Where the team sees what is moving, what is stuck and what needs a decision, plans the day and the week, and tracks milestones against the real platform numbers. Built 9 October as version one.

- **Work items** (`teamItems`): title, details, owner, status (To do, Doing, Blocked, Needs a decision, Done), when (Today, This week, Later) and an optional due date (Lagos date). Blocking needs "what is it blocked on"; asking for a decision needs "what has to be decided", and "Decided" records the answer. Today shows what is set for today, due today or overdue; This week the rest of the week and anything due in seven days; Done keeps seven days of history (items done more than 30 days ago stop loading). Rules in `lib/team.ts` (pure, tested), storage in `lib/team-server.ts`.
- **Needs you:** open decisions, blocked work, overdue work, plus the queues that already exist, read live: reports (with urgent and overdue), gold badge applications, organisations to verify, new contact messages and leads, disputed payouts and errors in the last 24 hours. Each links to its own page.
- **Milestones** (`teamMilestones`): a target on one traction number (members, paid plans, gold badges, publishers, sellers, organisations, sessions booked, store orders, paying customers, money processed) as growth since the start date or the running total, over any dates. Progress comes from the same figures as `/admin/traction` (`lib/traction-server.ts`, cached 60 s); the state is Hit, On track, Behind (never in the first fifth of the period), Missed or Starts soon.
- Everyone with the `admin` claim is "the team" (names come from their profile). Both collections are server-only in `firestore.rules` (covered by the rules tests); everything goes through `/api/admin/team`.
- **Meetings and the Team room (built):** `/admin/team` has a Meetings section. Scheduling a meeting (title, date and time in Lagos, agenda) creates the meeting's own room in the group chat with the whole team in it (the agenda is the first message, which rings everyone's bell). `/admin/team/meetings/<id>` shows the room beside the agenda, **decisions** (recorded, removable), **actions** (each becomes a work item on the board with the meeting's id), notes, Start/End and "Copy the summary" (plain text). The standing **Team room** (`conversations/team_room`) and every upcoming meeting room are kept in step with whoever has the admin claim, each time the hub loads. Collection: `teamMeetings`; code in `lib/team.ts` (`cleanMeeting`, `meetingSummary`) and `lib/team-server.ts`.
- **Comments (built):** every item has a Comments button (`teamItems/<id>/discussion`, a count on the item; not called `comments` because a subcollection with that name is world-readable through the collection-group rule for journal comments). The owner and the person who created the item get a bell (type `team`) unless they wrote the comment; you can delete only your own.
- **Morning summary (built):** the reminders cron (`/api/cron/reminders`, job `teamMorningSummary`) sends, from 07:00 Lagos time and once a day (`teamDigests/<date>` makes it safe to run every 15 minutes), each team member their day (their own items, overdue first), today's meetings, decisions and blockers waiting on the team, the review queues, running milestones and what the team finished yesterday. By email and/or the bell; each person chooses on the hub (both on by default, `userPrefs.teamMorningEmail` / `teamMorningBell`). Nothing is sent to someone with nothing to read. Built by `buildMorningSummary` in `lib/team.ts`.
- **Weekly review (built):** `/admin/team/review` (weeks run Monday to Sunday, Lagos dates; earlier and later weeks). It shows new members, payments and money processed against last week with six-week bars (counted from `users.createdAt` and `payments.paidAt`), the week's work (done, added, carried over, overdue, still blocked or waiting for a decision), the milestones that ran and the meetings held, and a form for what went well, what was learnt and next week's focus (`teamReviews/<Monday>`). "Add the focus lines to the board" turns each line into a work item for the week; "Copy the review" gives plain text; "Hold the review as a meeting" creates a meeting with the review as its agenda. Rules in `lib/team.ts`, storage in `lib/team-server.ts`.
- **Vision model (built):** `/admin/team/vision` (`lib/vision.ts` for the maths, `lib/vision-server.ts`, `/api/admin/vision`). A slider model of rounds, the staff pool, an optional dual-class vote, paper value and runway, with Worst case, Baseline and Vision presets. It opens **focused on whoever is signed in**: Emmanuel (the owner) sees his stake, vote and the founders' control; his co-founders Emmanuela and Pearl see their own stake, value and vote with their row highlighted. Nobody else gets it (403). The starting split is the real cap table: the owner types the share counts from Carta into the page, they are kept in `visionCapTable/current` (server only) and served by the API to the founders, never written in this repository. The owner has a "View as" switch to check each person's view. Who is who: the owner is Emmanuel; a co-founder is known only by the sign-in email the owner enters on the page, or `VISION_PEOPLE="emmanuela=a@x.com,pearl=b@y.com"`, never by an account's name. **New users arriving:** a slider adds a share of today's users each month as new payers (at the paying conversion) who churn like everyone else; growth equal to churn holds net revenue steady, and burn follows the growing user count. **User gates:** a round opens only when the users slider reaches its gate: Seed 1,000,000, Series A 10,000,000, Series B 50,000,000 (cross-country), Series C 200,000,000 (cross-continent: Africa, South America and Asia); locked rounds drop out of the cap table until then (a checkbox turns this off). The users slider is logarithmic (1,000 to 250 million) with one-click gate buttons, and each round shows value per user and its multiple of the net revenue those users bring. Monthly burn grows with users, but slower than users: ₦1,142,600 at 100,000 users, of which 70% (the team and operations part) grows as users^0.75 above that, never below it (about ₦4.8M at 1M users, ₦85M at 50M, ₦240M, about US$180,000, at 200M); the share and the exponent are sliders, and one-time expansion spend is a separate field taken once from the 12-month cash. Rounds link raise, share sold and post-money; a pool target after each round replaces a manual top-up. Nothing is saved; it is a planning tool, not a forecast. Paper value = stake × last post-money, with no liquidation preferences or tax.
- **Meetings for a team (built):** scheduling a meeting asks for a team (Everyone, a department such as Growth & partnerships or Finance, or Choose people) and ticks that team's people; the person scheduling then ticks or unticks anyone. Only the people invited are in the meeting's chat room, and only they (and the owner) see the meeting on the hub, in the weekly review and in the morning summary; older meetings with no list stay open to the whole team. The standing Team room is still everyone.
- **Decisions and actions picked out for you (built):** on a meeting page, "Nana: from the chat" reads the meeting room's recent messages and suggests decisions and actions (owners matched to team members, due dates only if stated), and "From my Granola notes" asks the person's own Granola account for that meeting's decisions and actions after it ends. Nothing is saved until the person ticks what is right. "Keep looking while the meeting is live" re-reads the chat every four minutes. Nana uses the person's own AI account, else #NotesApp's with its daily allowance. Code: `lib/meeting-extract.ts`, actions `suggestFromChat` and `suggestFromGranola` in `/api/admin/team`.
- **Drag and drop and paste (built):** `lib/useFileDrop.ts` lets a part of a page take files by drag and drop and by paste (a screenshot or files copied from the desktop). It is on the message composer (so DMs, groups, the Team room and every meeting chat), the money ledger's receipts, the store item photos and file, the journal and note editors (images dropped or pasted go in at the cursor; the featured image takes a dropped picture), the profile picture (drop or paste on the edit page) and both ad forms (the admin ad and an advertiser's new ad). Not on moments (kept off for now). **Passwords:** every password field (sign up, log in, admin log in, changing a password, member-site sign in, deleting an account, and the Nana API key) has an eye button to show or hide what was typed (`components/PasswordInput.tsx`).
- **Not built yet:** per-person views of work items, @mentions in comments, a Monday-morning weekly digest by email.

## Group chats (built 9 October; the team room first)

Groups are `conversations` documents with `kind: "group"`: `title`, `participants` (the members, so the same live listeners and security rules as direct messages apply), `adminUids`, `createdBy`, `scope` and, for a meeting, `meetingId`. Ids are `g_<hex>`, `team_room` or `meeting_<id>` (`isGroupId` in `lib/messages-rules.ts`), never the two-uids id of a direct conversation. Everything goes through `lib/groups-server.ts`; the browser never writes.

- **Messages** use the same composer as direct messages (bold, italic, underline, emoji, stickers, files, voice notes, replies) and the same plan limits. Each sender shows with their picture, name and badges. There are no read ticks in a group (it only clears your own unread count). A bell and a push (never carrying the text: "Name in Group title") go to each member who had nothing unread; no emails.
- **Scopes:** `team` (rooms and meetings: only people with the admin claim, created from the team hub, kept in step automatically; members can't be added or removed by hand) and `public` (any member's group, below).
- **Public groups (built):** any signed-in member with a verified email starts one from **+ New group** in the inbox (`/messages/new-group`: a name and usernames; `POST /api/messages/groups`, 5 an hour). In a group, the members panel (the "N members" link) lets an admin rename it, add people by username, remove people and make others admin; anyone can leave (`POST /api/messages/groups/<id>`). You can add only people you follow or who follow you, who haven't blocked you and aren't suspended; up to 50 members (`GROUP_MEMBERS_MAX`). A group always keeps an admin (the next member takes over), and the last person leaving deletes it. **Reporting:** each message from someone else has a Report link; the report names that message's author, keeps the last 20 messages as evidence (`reportedMessageId`, `group`) and goes to `/admin/reports` like any other. (A direct conversation is still reported as a whole.)
- **Inbox:** groups show with their initials, a TEAM tag for team rooms, the member count and "Name: last message". The Messages menu count already includes them.
- **Rules:** members read the group and its messages; strangers, signed-out visitors and even group admins can't write from the browser (rules tests cover it).

## Publishing a post to LinkedIn and X (built 9 October, off until the apps are set up)

On their own post (`/journals/<slug>`, only for the author), "Share this post to your networks" posts an **excerpt with a link back to the full journal** to the member's own LinkedIn and/or X. They connect once, press **Write the post**, read and edit the words (counters show the limits: X 280 with a link counted as 23, LinkedIn 3,000) and press **Post**. Nothing goes out without that last press. It is hidden while no network is configured.

- **Words** (`lib/social-text.ts`, no AI): title, then the opening of the post as plain words (Markdown marks, images and HTML removed), cut at a word to fit; X always ends with the link, LinkedIn ends "Read the full journal on #NotesApp:" and the post carries a link card.
- **Connecting** (`lib/social-server.ts`): OAuth 2.0 with a one-use `state` kept for 10 minutes (`socialStates`), PKCE for X, and a return to the page the member started from (our own hosts only). Tokens are stored AES-GCM encrypted (`ACCOUNT_DATA_KEY`) in `socialConnections/<uid>_<provider>`, server-only, and never sent to the browser. LinkedIn tokens last about 60 days and can't be renewed, so the member is asked to reconnect; X tokens renew themselves with the refresh token (which X rotates).
- **LinkedIn:** scopes `openid profile w_member_social` (products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn"). Posts through the Posts API (`/rest/posts`, header `LinkedIn-Version`, default `202606`, override with `LINKEDIN_API_VERSION` if LinkedIn retires it) as `urn:li:person:<sub>`, an article card (source, title, description) with the post's picture uploaded through the Images API when it can be fetched (without it the post still goes). The text is escaped for LinkedIn's markup characters.
- **X:** scopes `tweet.read tweet.write users.read offline.access` through OAuth 2.0 with PKCE; posts `POST /2/tweets` with the text and link (X builds the card from the post's share image). Check X's current API access and limits before relying on it: posting from a free developer app is capped across *all* members, not per member.
- **Safety:** only the author (or a co-author) of a published post can share it; each network answers separately; a post already shared to a network is refused unless the member confirms "Post it again" (`socialPosts`); refusals come back in plain words (expired, not allowed, rate limit, duplicate).
- **Set up (once):** create a LinkedIn app (add the two products) and an X app (OAuth 2.0, read and write), register the redirect URIs `https://www.notesapp.name.ng/api/social/callback/linkedin` and `.../x`, and set the four variables. Tested here against a stand-in for the networks (request shapes, OAuth state and PKCE, refresh, refusals, duplicates), not against LinkedIn or X themselves: the first real post is the real test.
- **Share window (no connection needed):** the share menu on every post (WhatsApp, X, Facebook, LinkedIn, copy link) is unchanged except that X now carries the title *and* an excerpt. LinkedIn and Facebook build their cards from the page's share tags, whose description is the excerpt.
- **Excerpts** everywhere (cards, search, share previews) are now plain words rather than the raw first 180 characters of Markdown.
- **Not built:** Facebook (only Pages can be posted to by an app, and it needs a review), Instagram (professional accounts with a linked Page), TikTok (video, and posts stay private until TikTok audits the app), WhatsApp (no posting API).

## App address (app.notesapp.name.ng, notesapp.ng)

- **Welcome screen** (`components/Splash.tsx`, middleware rewrites `/` to `/welcome`): challenge panel on the left, and on the right the **sign-in and sign-up forms themselves** (`components/LoginForm.tsx`, `components/SignupFlow.tsx`, the same forms the `/login` and `/signup` pages use, with an `embedded` mode). No pop-up and no trip to the main site: signing in goes to the journal (or the page in `?next=`), and the sign-up's follow-5-journals step runs in the card. `/login`, `/signup` and `/forgot-password` on this address land on the welcome screen (`?auth=signin|signup|forgot`); a visitor being handed over from a member's own domain (`?from=`) still uses the main login page.
- **Download button that knows the device** (`lib/visitor-device.ts`, `lib/use-device.ts`): on the left of the welcome screen it says *Download on mobile* on a phone or tablet, *Download on PC* on Windows, *Download on Mac* on a Mac and *Download on desktop* otherwise (a link on the card on phones). It opens `/install` (`components/InstallGuide.tsx`), which opens on the visitor's own device and browser: iPhone and iPad (Safari: Share, Add to Home Screen), Android (Chrome, Samsung Internet, Firefox), and Windows, Mac and Linux (Chrome and Edge install icon, Safari Add to Dock; Firefox on a computer can't install), a warning when inside another app's browser, what to do after installing, and a one-click Install button when the browser offers it.
- **Stays on the app address:** Explore, Help, Terms and Privacy open on the app address (only the marketing pages still go to the main site), and the bottom left carries © and the company registration line. `app/manifest.ts` and the icons in `public/images/brand` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`) make the site installable; `app/layout.tsx` adds the Apple home-screen tags and the theme colour.
- **Team badge:** adding someone at Team access gives them the staff role at once (so the ✔ and #NotesApp team mark show), flagged `roleFromAccess`; removing their access takes it back; people already on the team are fixed the next time the staff list loads. **Organisation admins and the store:** a team member the owner makes **admin** can add and edit the organisation's store items (and attach files, lessons and restock) without the separate "runs orders & money too" switch (`orgItemsRole` in `firestore.rules`, `canManageItems` in `lib/orders-server.ts`). Deleting items, orders, boosts and money still need the owner or a member given store access. The organisation must be on a team plan (Business or Enterprise).

## Messages: conversation header, mute, and group admin controls (built 13 October 2026)
- **Header** (`components/messages/ThreadHeader.tsx`, used by `Thread.tsx`): the picture, the name with the verified/gold/team badge beside it, the online status (or `@username`) below, and a chevron that opens a menu. **Direct:** View profile, **View moments** (opens the moments viewer; hidden when Moments is off; says so when there is nothing you may see), Create group, Mute/Unmute, Block/Unblock, Report. No theme, nicknames or emoji items. **Group:** Members, Group settings (public-group admins), Create group, Mute/Unmute, Leave group. Under a group's name: "Group · 12 members" (team rooms: "Team room"), plus "only admins can send" when locked.
- **Mute** (`POST /api/messages/{id} {action:"mute", muted}`, `convMutes/{uid}_{cid}`, server-only): no bell, push or email for new messages in that conversation, for that person. Checked in `sendMessage` and `sendGroupMessage`.
- **Group picture:** an admin uploads an image with the usual avatar upload (`uploadToR2(file, "avatar")`) and `POST /api/messages/groups/{id} {action:"avatar", url}` saves it; the server only accepts an address inside that admin's own `avatars/<uid>/` folder (empty clears it). Shown in the inbox and header; team rooms keep the #NotesApp look.
- **Only admins can send** (`{action:"lock", locked}`, `conversations/{id}.sendLocked`): enforced in `sendGroupMessage` (before and inside the transaction). Members see "Only group admins can send messages in this group" instead of the composer and can still read; admins see a note that the lock is on.
- **Ban** (`{action:"ban", uid, ban}`, `bannedUids`): removes the member, stops them being added back (`addGroupMembers` refuses) until an admin unbans them (unban lifts the ban only; they have to be added again). Admins can't be banned (remove the admin role first) and nobody can ban themselves. The Members panel lists banned people (admins only get that list from the API).
- Team rooms and meeting rooms are excluded from picture, lock and ban (they follow the team automatically).
- Tested against the Firestore emulator: lock allowed/blocked, admin writes while locked, picture address checks, ban/unban and re-add, mute.

## Messages: free one-to-one voice and video calls (built 13 October 2026)
- **Who:** two people who **follow each other** and haven't blocked each other (`startCall`, `lib/calls-server.ts`; a block reads as "member not found", like Messages). Free. Groups, sessions and meetings are not affected (sessions keep the existing calls provider).
- **How:** phone to phone with **WebRTC**. The server creates `calls/{id}` (ringing), pushes "Incoming call" to the other person, and records the end. The browsers exchange the offer/answer on the call document and connection candidates in `callerCandidates` / `calleeCandidates` (rules: only the two people read; the caller writes only the offer while it rings; the person called writes only the answer, `status: accepted` and `acceptedAt`; candidates only while live; starting and ending only through the server). No audio or video passes through or is stored by us.
- **Screens:** phone and camera buttons in the conversation header (`ThreadHeader` actions); `components/calls/CallManager.tsx` is mounted in the main layout, rings anywhere on the site (soft ringtone, Answer/Decline card), and runs the call screen (mute, camera on/off, end, timer). Unanswered after 45 s → missed; a ringing call older than 60 s is ignored (caller closed the app); a connection lost for 10 s ends the call.
- **Call log:** every call leaves a line in the conversation ("📞 Voice call · 3:12", "Missed video call", "Declined voice call") and updates the inbox preview; a missed call also gives the other person a bell and a push. **Call back:** in a one-to-one chat each call line is a button that starts the same kind of call again (`Thread.tsx`; not in groups or when you've blocked them).
- **Clean-up:** when a call ends, `endCall` deletes the `offer`/`answer` (they hold network addresses) and both candidate sub-collections (`clearCandidates`); the call record (who, kind, times, seconds, outcome) stays until either person deletes their account (`eraseAccount` removes `calls` where they are caller or callee).
- **Status:** `/status` has a "Calls (voice and video)" row (`lib/status.ts`): it asks Cloudflare for TURN credentials (`cloudflareTurn`) and names the problem (wrong key ID, refused token, unreachable, not set up); relay problems show as slow, not down. Call screen: a `permission-denied` from Firestore says the call rules aren't deployed.
- **Group moderation (14 October 2026):** admins get a visible ⚙️ Manage button (members, admins, ban/unban, send lock, picture) and **Remove** under any message → `POST /api/messages/groups/[id] {action:"remove_message", messageId}` → `removeGroupMessage` → `wipeMessage` (`lib/groups-server.ts`): text, files (private bucket), sticker, moment ref and quote go, `removed: {by: "admin"|"notesapp", at}` stays; replies quoting it and the inbox preview are rewritten. Staff "Actioned" on a group-message report calls `wipeMessage(..., "notesapp")` (`resolveReport`). Non-admins see who the admins are. **Duplicate groups:** `createGroup` keeps `groupCreates/{uid}` (last title+members key, id, time) and returns the same group for a repeat within 2 minutes (transaction, so parallel taps also dedupe); `NewGroup` also guards with a ref. Tested on the emulator.
- **Where calls are described:** home and About (Messages card), Pricing ("Voice and video calls" row), Roadmap (live list), Privacy ("Voice and video calls"), Terms (2b-i), Security, help article `voice-and-video-calls` (Nana reads it).
- **Relay (TURN) — set this up for reliability:** without it, calls connect on most networks but fail on strict ones (some offices and mobile carriers). Set either `TURN_URLS` (comma-separated), `TURN_USERNAME`, `TURN_CREDENTIAL` for any TURN service, or `CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN` for short-lived Cloudflare relay credentials (endpoint `rtc.live.cloudflare.com/v1/turn/keys/<id>/credentials/generate`; confirm against Cloudflare's current docs). Public STUN (Cloudflare, Google) is always included.
- **Switch:** `CALLS_LIVE` in `lib/moments-rules.ts` = on wherever Messages is, unless `NEXT_PUBLIC_CALLS_LIVE=false`.
- **Tested:** `npm run test:rules` (50, incl. the call rules) and the start/end logic against the emulator (follow-each-other check, blocks, missed/declined/ended, duration, the conversation line, bells). **Tested between two real phones on 13 October 2026 (voice and video, after the rules were deployed).** Still to do: one call between mobile data and Wi-Fi to prove the relay.
- **Later (decided, not built):** the NotesApp Credit wallet, then paid calls in Notes Life at ₦5/min voice and ₦10/min video over this same direct-call route (paid calls would go through the relay so the minutes can be metered and stopped when credit runs out).

## NotesApp Credit wallet (built 14 October 2026)
- **Rules** (`lib/wallet.ts`): top-up ₦1,000–₦500,000 (`TOPUP_MIN_KOBO`/`TOPUP_MAX_KOBO`), Bonus Credits by step (`BONUS_STEPS`: ₦5k→₦250, ₦10k→₦700, ₦20k→₦2,000, ₦50k+→₦6,000), bonus lasts `BONUS_DAYS` = 90, spent first (soonest-ending lot first) and only on `BONUS_KINDS` (boost, ad, badge; calls later). Payable from the wallet: `WALLET_KINDS` = boost, ad, badge, gift, store, digital, booking (gifts/shop/sessions use credit only). Not yet: tier plans, journal subscriptions, gold, merch (Paystack plans or platform goods). Switch: `NEXT_PUBLIC_WALLET_LIVE=false` hides it.
- **Data** (server-only writes; `firestore.rules`: a member may `get` their own `wallets/{uid}` and read their own `walletTx`): `wallets/{uid}` = `{creditKobo, bonusLots[{id, kobo, expiresAt, source}]}`; `walletTx/{id}` = statement lines `{uid, type: topup|spend|refund|bonus_expired|topup_refund, creditKobo, bonusKobo (signed), label, reference, kind, held, at}` (index `uid` + `at desc` in `firestore.indexes.json`, **deploy indexes**). Expired lots are dropped (with a `bonus_expired` line) whenever the wallet is next written.
- **Top-up:** `POST /api/paystack/initialize {kind:"wallet_topup", amountNaira}` → Paystack → `fulfillPayment` branch `wallet_topup` → `creditTopup` (credit + a bonus lot with id = reference). Bell + `/booking/confirm` "Added to your wallet".
- **Pay from the wallet:** `startCheckout(user, body, {amountKobo})` (`lib/checkout.ts`) asks **Wallet or Card** (`components/PayChooser.tsx`, mounted in the main layout) when the member has a balance and the kind is payable; it then sends `payWith:"wallet"`. In `/api/paystack/initialize` every check runs unchanged; `initTx` skips Paystack and `savePayment` calls `payFromWallet` (takes the money and writes the payment record with `payWith`/`walletDebit` in one transaction; refuses with 402 if it doesn't cover it) and then `fulfillPayment`, which skips `verifyTransaction` for wallet payments. So bookings, orders (held until delivery), downloads, gifts (co-author shares), boosts, ads and badges are fulfilled by the same code as card payments. A wallet badge is one month, stored as `status: "cancelled"` (no renewal, no Paystack cancel).
- **Refunds:** every refund goes through `refundPayment` (`lib/refunds.ts`; used by boost cancel, admin payments, ad campaigns, booking cancel): wallet payment → `refundToWallet` (proportional; the bonus share returns as a new 90-day lot); a top-up refunded to the card → `reverseTopup` (only unspent credit, plus its bonus from what is left) then Paystack, with `restoreTopup` if Paystack refuses; otherwise Paystack as before.
- **Screens:** `/profile/wallet` (balance card, top-up with presets and bonus preview, where to use it, activity with filters, bonus lots with end dates); "💳 Wallet" in the account menu and sub-nav; cards on home and About; Pricing note; Roadmap live; help article `notesapp-credit-wallet`; Terms 5a-i; Privacy "Your wallet". Account deletion is blocked while credit is left; erase removes the wallet and statement; the data download includes them.
- **Tested:** pure rules (bonus steps, split order, expiry, proportional refunds) and, on the emulator, top-up → pay a boost (bonus first) → fulfil without Paystack → duplicate refused → not-enough refused → partial and full refunds → top-up reversal leaving 0; rules tests (51). **Not yet tested with real Paystack money**: do one ₦1,000 top-up and one wallet payment on production before announcing.

## Notes Life (first playable built 14 October 2026; plan decided 13 October 2026)
A browser life game at **life.notesapp.name.ng**, its own look, **NotesApp sign-in**. **The landing page is live** at `/life` (`app/life/page.tsx`, real game screenshots in `public/images/life/shots/`; the partner page is `app/life/partners/page.tsx`, at life.notesapp.name.ng/partners), served at the root of `life.notesapp.name.ng` by `middleware.ts` once that domain is added in Vercel (add `life.notesapp.name.ng` to the project's domains and a CNAME `life` → `cname.vercel-dns.com`). The same card (`components/NotesLifeCard.tsx`) is on the home, About and Roadmap pages. The top-left slot of the game bar shows the **difficulty level**. Every screen is shown to the founder as phone and desktop **mockup screenshots before it is built**.
- **Start:** a face-me-I-face-you room in your own city; your NotesApp profile picture is your portrait (corner badge and name tag), with a customisable low-poly character. Needs bars (food, energy, fun, social, hygiene), jobs, a phone, a map.
- **Look and tech:** low-poly **3D** in plain three.js (built: `components/life/world.ts`, pinned three 0.160), camera that rotates. Game state on the phone with compact saves to Firestore (built; see below); credits, rewards and purchases server-side only (Firestore).
- **Two currencies, no cash-out:** **NotesApp Credit** (real money, topped up, spent across NotesApp and Notes Life, never withdrawn) and **Notesville Naira** (game money from jobs, quests and events; can be bought with NotesApp Credit; never converts back). Players can buy cars, skyscrapers, private jets and yachts, host events and charge other players entry in Notesville Naira. **Hosts never cash out** real money.
- **Bonus Credits:** quests can award the same Bonus Credits used on app.notesapp.name.ng, with a **monthly cap** on the total the game may hand out. No cash prizes and no prize budget: **shareable result cards** and **leaderboards** (by city and week).
- **Rich list:** named **"Billionaires List"**, sub-title **"NotesVille Fat Wallet Index"**; the first time a player opens it a tutorial pop-up says: *"Welcome to the official [REDACTED BY LAWYERS] Rich List!"* A **brag button** makes a share card (asset bought, rank) with the player's referral link.
- **Calls in the game:** to friends (people who follow each other), ₦5/min voice and ₦10/min video, paid from NotesApp Credit, over our own direct calls (above).
- **Real NotesApp inside:** daily quests that are real actions (follow, read, complete profile, invite a friend who verifies); a **market street** where stalls are real NotesApp stores and items (Buy on NotesApp opens the real checkout; boosted items get the best stalls); **billboards** running our real ad campaigns with **Visit** and **Ask about this promotion** (a message or enquiry to the advertiser), counted like site impressions; a newsstand (trending journals), an office (bookings), a stage (live video and the #1MillionNaira challenge, when live).
- **Cities (decided 13 October 2026):** the player chooses a city at the start. **Launch with three: Abuja (first, NotesApp's home), Lagos and Port Harcourt.** Later: Kano, Ibadan, Enugu, Benin City, Kaduna, Jos, Calabar, then Accra and Nairobi. Each city has its own neighbourhoods (inspired by real ones, e.g. Wuse, Garki, Maitama), rents, prices, market and city leaderboard; travel by bus, train or flight in Notesville Naira; property in several cities. The top-left slot of the game bar is the **difficulty level**. (Times in code are "Lagos time" = Africa/Lagos, WAT, which is the whole country's time zone, not the city.)
- **Work mirrors NotesApp:** choose any profession (writer/creator, coach, consultant, therapist, fashion or food seller, tech freelancer, business owner) and do what members do on NotesApp: publish posts for readers and followers, take bookings, run a storefront, start a company and hire players, get paid at the Central Bank of Notesville. Quests point to real NotesApp actions.
- **NEPA power cuts (Notesville Electric Power Authority):** server-wide, the same second for every player in every city, a few times a day at unpredictable times. Ordinary houses go dark; estates with dedicated power, 24/7 high-rises and homes with solar are never affected. Neighbourhood murmur ("NEPA don take light again o!"), then a prompt: **"I Better Pass My Neighbour" 950W** (bulb, fan, charging; loud; petrol), a bigger generator (TV and fridge too), **solar + inverter** (silent, never affected again), or **stay in darkness till light returns**. Generators start one by one with different sounds by size and distance; only powered windows light up. Without power: energy drops faster, fridge food spoils, the in-game phone battery runs down, unpowered shops lose customers; generators need fuel (filling-station queue) and lower neighbours' mood. When light returns: the "nwiiiiiii" appliance chorus, children shouting "UP NEPA!", an adult "Shhhh! Before dem hear and take am again!", generators going off one by one, quiet. Spatial sound with its own volume, mute and captions.
- **Crime and the police (founder's decisions; content needs counsel and founder sign-off before build):** players can rob others, but the chance of being caught is high (about 85–90%), then court, prison time (real-time hours; no work or trade; prison chores, call a lawyer, pay bail), a fine and a criminal record. The police unit is **NARS** (a fictional squad). Satire scenes asked for: roadside officers demanding receipts for phones, cameras and laptops; young men in flashy cars labelled "yahoo boys" and taken in; the station banner "BAIL IS FREE" with small print "never pay for bail bond", while officers charge for "photocopying" the bail bond or send people back to detention "till HQ sends the next batch"; a few good police. In prison a player can also **negotiate with a bigger syndicate** to secure bail in exchange for **underground jobs for an agreed period**. **Assets bought with NotesApp Credit can be stolen but the thief is always caught on, before or immediately after the act** and the item goes back. Banked money, new players (first 7 days) and offline players are protected. **Also decided (founder, repeated three times):** under interrogation NARS officers always tell suspects they are "licensed to shoot anyone in custody"; if a suspect dies in custody, officers place a gun in the dead person's hand and take a picture, claiming the person tried to escape or shot at an officer. Some players in prison negotiate with a bigger syndicate to secure bail and then work for it for an agreed period. Build notes: it is satire of real abuses, so it stays clearly fictional (fictional force, no real officers, places or cases); the game is 18+; the scene is shown once with a content note and can be skipped; a player's character can lose progress or "restart from the village", but nothing real is taken. Counsel to look over NARS (close to SARS), the police satire and the syndicate mechanic before launch.
- **Money lessons built in:** insurance (home, shop, car, health) with premiums in Notesville Naira and payouts after robbery, fire or flood, so players learn what insurance is worth; savings at the Central Bank with interest; ajo/esusu savings circles with friends; loans and their cost; starting and growing a business. **Hospitality trap events:** helping a stranger who claims to be family, lending to "my brother", housing a friend who brings trouble; good choices and bad ones both have consequences, so players learn when kindness needs care.
- **Decided 14 October 2026 (first playable):**
  - **Start:** day 1 with **N$ 100,000**, a room in Wuse, Abuja, a bicycle and public transport (bus N$ 200, keke N$ 400, taxi N$ 1,500). Suggestions to buy an e-bike (N$ 450,000) or an EV appear along the way; the player can save up, top up NotesApp Credit, or keep cycling. Most things sold in the game are eco-friendly (🌿 tags: recycled, refurbished, low power, inverter, induction).
  - **Exchange rate:** ₦1 of NotesApp Credit buys **N$ 100** (Notesville Naira never converts back).
  - **Time:** 24 game hours = **48 real minutes**, so 30 game days (a game month, when rent is due) = 24 real hours, and a game year = 12 days 4 hours real.
  - **Room:** sage walls, a window above the reading desk, the **maroon NotesApp rug with the na icon** in the middle (better rugs to buy, including unbranded ones), bed with a lamp on one bedside table and the **deal phone** on the other (deal calls ring there), wardrobe (change outfit), WC and bath, the old big desktop (upgrade to a refurbished laptop and an all-in-one display PC: faster work), a standing fan (upgrade to an inverter AC: deeper sleep), and a **small cooker** as an upgrade (cook at home: cheaper, takes time, builds a cooking skill).
  - **Needs:** hunger, energy, fun, social, hygiene, bladder; low needs cut work pay.
  - **Food:** **@chef_adams** is the food brand in the game: **takeaway** from the Chef Adams kiosk, **delivery** to your room (e-bike riders with the red bag), and **dine-in** at the Mini Dine-In Shop (more fun and social, invite a friend). Menu from the brand sheet (jollof, fried, native rice, noodles; chicken, beef, turkey, fish; plantain, coleslaw, salad, moi moi); in-game prices in N$ to confirm with @chef_adams, with a link to the real @chef_adams store on NotesApp. Brand: coral #FF8F83, tomato red #E53935, charcoal #292929, cream #FFF9F0, warm gold #F2B544; Montserrat ExtraBold and Poppins; the chef emblem and the lockup.
  - **Jobs:** writer, delivery rider, tutor, fashion seller, tech freelancer (needs a laptop), and **Chef Adams jobs** (kiosk attendant, line cook, delivery rider, outlet supervisor), plus **Become a Partner**: own a Chef Adams Takeaway Kiosk or Mini Dine-In Shop in the game ("One brand. Standardised recipes, training and quality control in every outlet").
  - **Saving:** on the device every 5 s (localStorage, works offline) and in the player's NotesApp account every 30 s and when the tab closes (Firestore `lifeSaves`); **restore points** (hourly for a day, daily for a week) in Settings. **Server-side only, never in the save:** Notesville Naira, NotesApp Credit, anything bought with real money, rank (a save on the device can be edited, so anything of value is checked by the server; a restore never removes or doubles it).
  - **Partner brands (paid placements, labelled "Partner" in the game):** **Candellux Imperial Hotel & Suites**, Garki, Abuja ("…We Strive for the Best"; Area 1, No. 5 Sir Anebo Okekenta Street; WhatsApp +234 916 004 9435) is the luxury tier for rich players: luxury suites (energy to 100%), 24-hour restaurant, swimming pool, VIP bar (meet top players), gym, barbing saloon (deal bonus), laundry, conference hall (host events and sell tickets) and business centre (faster work), with an **Imperial Club** membership for Billionaires List players, and a "Stay at the real Candellux" link to book for real. In-game prices are placeholders (suite N$ 180,000 a night, day pass N$ 25,000, club N$ 2m a game month). The game shows the hotel from the founder's photos: dark stone-grey storeys, stone perimeter wall with lamp pillars, the lit pylon sign and the rooftop sign, and the blue mosaic pool on green turf. **@chef_adams** is the everyday food brand (above). A **Lagos partner brand** will be supplied when Lagos is built.
  - **Mockups shown for approval** (phone and desktop, 20 screens, including 4 for Candellux): room, upgraded room, shop, needs, deal call, phone, jobs, friends, getting around, e-bike suggestion, saves and restore, Chef Adams street, delivery, dine-in, cook at home, Chef Adams jobs and partner.
- **Built (first playable, 14 October 2026):**
  - **Play:** `/life/play` on www (`app/life/play/page.tsx` → `components/life/LifeGame.tsx`, client only). On the life host, `/` shows the landing page (keeping `?ref=`) and `/play` redirects to `https://www.notesapp.name.ng/life/play`, so the NotesApp sign-in is the usual one. The landing page's **Play now** button passes an invite's `ref` on.
  - **Rules and catalogue:** `lib/life/catalog.ts` (prices, jobs, food, hotel, deals, transport, time, rent, invite bonus). Client-side needs, activities and saves: `lib/life/play.ts`, `components/life/save.ts`. 3D scenes (room built from what you own, street, Chef Adams, Candellux, pool): `components/life/world.ts`; scene tags are HTML buttons projected each frame.
  - **Server (never trusted from the device):** `lib/life/server.ts` keeps `lifePlayers/{uid}` (N$, owned items, job, shift, deal, rent, reputation, invites) and the statement `lifeTx`, all in transactions; shifts are timed on the server (8 real minutes), deal calls are generated there, rent is taken when due (or recorded as owed). API: `app/api/life/route.ts` (GET me / `?view=rich|friends|tx`, POST `{action}`).
  - **Buying N$:** payment kind `life_naira` (₦100–₦100,000, wallet or card through the usual checkout); fulfilment adds `amountKobo` N$ (1 kobo = N$ 1) and is never refundable to cash.
  - **Invites:** a new player who opens the game with `?ref=username` gets `referredBy`. Their first finished shift calls `lib/life/referral.ts`, which (if their email is verified, they were not paid before, the inviter is under 20 this month and the game's monthly cap `lifeBonus/{YYYY-MM}` allows) gives each of them ₦250 Bonus Credit (`grantBonus` in `lib/wallet-server.ts`, a 90-day lot) and a bell. Monthly cap: env `LIFE_BONUS_MONTHLY_CAP_NAIRA` (default ₦500,000). Invite panel: Contact Picker (Chrome on Android), WhatsApp and SMS per contact, share, copy. Achievements offer a WhatsApp share.
  - **Sound:** `components/life/sound.ts`, all Web Audio synthesis (no files): effects bus (tap, coin/pay on N$ changes, ring loop while a deal waits at home, water, eat, sizzle, travel bell/horn/whoosh, done, success, bonus, warn) and surroundings bus (room birds or crickets, street traffic and horns, Candellux lounge chords, pool water). Mute in the HUD, master/effects/surroundings sliders in Settings, kept in localStorage `notesLife:sound`; unlocked on the first tap, paused when the tab is hidden.
  - **Invites list:** GET `/api/life?view=invites` (lifePlayers where `referredBy` = you): paid, needs a first shift, needs a verified email, over the monthly limit. The bonus is retried on every finished shift until paid.
  - **Card payments in the game** pass `payWith: "card"` to `startCheckout`, because the Wallet-or-card chooser (`components/PayChooser.tsx`) isn't mounted on `/life/play`. **Back to NotesApp** goes to `https://app.notesapp.name.ng/journals` after saving.
  - **Partners:** Chef Adams (food, jobs, partner card) and Candellux Imperial (hotel services, real booking on WhatsApp); logos in `public/images/life/partners/`.
  - **Tests:** `npm run test:life` (economy, rent, deals, hotel, buying N$, rich list, friends, invites) and the Notes Life rules in `npm run test:rules`. Deploy the rules and indexes (`firebase deploy --only firestore:rules,firestore:indexes`) before opening it. Switch the game off with `NEXT_PUBLIC_LIFE_LIVE=false`.
  - **Partner outlets, jobs, kitchen and billboards (built 14 October 2026, v0.32.0):** `OUTLETS` in the catalogue (Chef Adams Takeaway Kiosk N$ 2.5m / Mini Dine-In N$ 8.0m, itel Home Store N$ 1.5m / Mall Store N$ 7.0m; Wuse or Garki ×1.12). `lifePlayers.outlets[]` holds kind, area, openedAt, lastCollectAt, earned, backup. `outletTakings()` (shared by server and screen) counts day by day since the last collection, capped at 30 game days: sales × quality (88%, 96% with backup, −2 a day after 3 uncollected), half in blackout hours without backup, less the 8% Chef Adams fee or the itel stock rate, less resident wages. Actions `outlet_open`, `outlet_collect`, `outlet_backup` (N$ 620k, collects first). Staff are residents only; real players work at the brands' own outlets. New itel and Candellux jobs with `extra` (bonus/tips), `meal`, `needFitness`, `needBrandShifts` (`chefShifts`, `itelShifts`, `hotelShifts`); `STAFF_PERKS` (20% off itel, half price pool/gym/VIP bar). Fridge, microwave, Power Tank 1000 (1000 Wh, fridge 200 W, 650W panels ~300 W each by day) and spoilage after `FOOD_SPOIL_HOURS` = 8 without a cold fridge live in `lib/life/play.ts` (`tank`, `plateWarm`, `spoiledAt` in the save). Billboards (`public/images/life/billboards/`) on the street, Chef Adams and itel scenes; owned outlets drawn with the owner's name. Real partner links: `REAL_PARTNER`.
  - **Cities, the new Candellux, swimming and VIPs (built 15 October 2026, v0.33.0):** new players pick a city from `CITY_CARDS` (our own landmark drawings in `public/images/life/cities/`: Abuja City Gate, the National Theatre for Lagos, Isaac Boro Park for Port Harcourt). Only Abuja is open; action `city_notify` stores `lifePlayers.cityNotify[]` for cities in `COMING_CITY_IDS`. The `hotel` scene in `components/life/world.ts` has `night` and `view` (`front`, `pool`, `aerial`), `swim` and `vips`; the old `pool` scene is gone. `solar()` puts panels on the Candellux, gym, itel and Chef Adams roofs. `HOTEL` services carry `tab: "pool"` for the Pool tab: day pass, `lesson` (N$ 15,000), gym, `poolbar` (N$ 10,000), `vipbar` (N$ 11,500). The server counts `swimLessons`, `swims` and `gymSessions`; `swimSkill()` = lessons × 2 + swims ÷ 2, max 10; the deep end opens after `SWIM_DEEP_LESSONS` = 3. Jobs `hotel_swim` (`needSwim` 5) and `hotel_gym` (`needGymSessions` 10); the lifeguard gets a rescue bonus. `vipsAt()` rotates the four richest residents through the VIP bar, two at a time, every `VIP_EVERY_HOURS` = 4 game hours. Chef Adams food groups `fast` (shawarma, pizza) and `fresh` (Sum Ting Fresh), with billboards `bb:chef2`–`bb:chef4`.
  - **Friend chat in the game (built 15 October 2026, v0.34.0):** `components/life/FriendChat.tsx` is a chat sheet (phone) or right-hand dock (desktop) over the game for players who follow each other (the `friends` view). It reads `conversations/{conversationId(a,b)}/messages` live (firestore.rules: only the two participants) and sends through `POST /api/messages`, so it is the same conversation as Messages; new messages from the friend mark it read like the Messages thread does. `LifeGame` listens to the player's conversations (`participants array-contains`) for unread counts per friend (badges on the Phone button and the Friends tile); a friend's unread going up adds the reply Social. Social comes from `chatSocial()` in `lib/life/play.ts` (`CHAT_SOCIAL`: send +8, same place +12, reply +4, at most 40 per real hour, tracked in the save as `chatHour`/`chatGained`). A real player at the same place who is a friend gets "Chat here"; others still open NotesApp Messages.
  - **Digital Witch partner (built 16 October 2026, v0.35.0):** place `dw` (Digital Witch hub, CBD) with the `dw` scene in `components/life/world.ts` (glass Skyscraper Plaza towers with solar roofs, the hub's open glass front and classrooms, a fountain plaza, the billboard `billboards/digitalwitch.webp`; the same advert is a lightbox at the Wuse bus stand in the street scene). Resident `cynthia` (Ekwutosi Cynthia Okeh, `photo` and `partner` fields; N$ 7.5bn, #1) is at the hub 9 AM to 5 PM and the VIP bar 7 PM to 11 PM (`cynthiaAt`; `vipsAt` puts her first in the evening and leaves her out of the rotation). `DW_COURSES` (price, classes, the job each opens); server actions `dw_enroll`, `dw_class` (opening hours `dwOpen`, one class per `DW_CLASS_MS` = 2 game hours, certificate on the last class), `dw_giveaway` (Saturday 7 PM to 11 PM, `giveawayEligible` = a certificate and 10 `techShifts`, once per `giveawayWeek`, `giveawayPrize`: 5% N$ 1m, 10% N$ 500k). `lifePlayers` gains `certs`, `dwCourses`, `dwClassAt`, `techShifts`, `giveawayWeek`. Jobs carry `needCert` (a course id or `"any"`) and `tech`; `jobBlocker` checks certificates at apply time only, so existing tech workers keep their jobs. Presence allows `dw` (firestore.rules: run `firebase deploy --only firestore`). Partner card on `/life/partners`.
  - **Hotel stays and calm sound (built 16 October 2026, v0.36.0):** the suite is a stay: `hotel` action `suite` sets `lifePlayers.hotelUntil = hotelCheckout(now)` (`lib/life/catalog.ts`: the next 11 AM game time, or tomorrow's from 6 AM; one stay at a time). While `lodged(hotelUntil)`, the hotel panel shows *Your Imperial Suite* (rest an hour, sleep up to 8 hours, capped at checkout), each setting `SUITE_SET` (energy, hygiene, bladder, fun 100) when it ends, and the `restaurant` returns `set: { hunger: 100 }` as room service. The game says when you've checked out. `components/life/sound.ts` has a `calm` surroundings (a soft music-box tune) used in the suite, at the VIP bar (panel or drink) and in class; generators and the NEPA off/on sounds are skipped there. The VIP bar panel opens with a 360° view (`components/life/VipPano.tsx`, `partners/candellux-vip-360.webp`).
  - **NEPA, power and itel Energy (built 14 October 2026):** `nepaAt()`/`outagesOfDay()` in `lib/life/catalog.ts` give the same blackouts to everyone from the world clock (seeded per game day: 2 or 3 outages, 2 to 6 game hours). Items in the `power` category: `power_go` (N$ 150k, itel), `solar_panel` (N$ 55k, needs the Power GO), `home_kit` (N$ 2.4m, soon), `gen_small` "I Better Pass My Neighbour" (N$ 65k, 0.4 L/h, 5 L tank), `gen_big` 3.5kVA (N$ 420k, 1.1 L/h, 12 L). Server: action `fuel` (N$ 1,100/L), `buy` checks `needs` and `soon`, and `shift_start` refuses desk work on the old desktop during a blackout without a Power GO or generator. Client (`powerStep` in `lib/life/play.ts`): battery Wh and petrol in the save; the prompt "NEPA has taken light" once per outage; generator hum and neighbours' generators in `sound.ts`; UP NEPA when light returns. itel Energy scene in `world.ts` (place `itel`, Wuse); partner via @clickam (`ITEL.sellerUrl`). Logo and product images in `public/images/life/partners/itel-*`.
  - **Residents (computer players, always 🤖):** `RESIDENTS` and `RESIDENTS_AT` in the catalogue (look, role, lines on greet/food/work/NEPA/money, some with a net worth). They stand in each scene; chats are scripted and kept in localStorage only (`components/life/chats.ts`). `richList` merges the rich ones in (`npc` rows), with `?real=1` for real players only and `realRank`.
  - **Players at the same place:** `lifePresence/{uid}` holds only `place`, `outfit`, `at` (rules: own doc, those keys); names and pictures come from the public `users` doc so nobody can pose as someone else (`components/life/presence.ts`). Refreshed every 45 s; others shown if seen in the last 10 minutes; tap → real NotesApp message. Settings: "Show me to other players" (deletes the doc). Index: lifePresence (place, at desc). Erased with the account.
  - **Not yet:** Lagos and Port Harcourt, market street and billboards, calls from the game phone, fashion stall, Chef Adams outlets, Candellux conference hall, Imperial Club, crime and money lessons.
- **Calls and the regulators (founder, 14 October 2026):** calls in Messages and in Notes Life are pure VoIP over the player's own data, so no NCC telecom licence or tariff approval is needed; the obligation is data privacy under the NDPC (Nigeria Data Protection Act). The Terms (2b-i), the calls help article and the Privacy Policy say calls use the member's data and their network charges its usual data rates.
- **Open (ask counsel):** consumer-protection wording for NotesApp Credit, the Billionaires List naming. **Order:** free calls in Messages (done) → NotesApp Credit wallet → Notes Life mockups → Notes Life first playable (room, needs, jobs, phone, friends) → market and billboards → economy, assets, events, Billionaires List → paid calls.

**Team hub: several people per item, monthly items, BIMI reminders (v0.43.0)** — `teamItems` gain `ownerUids` (everyone on it; `ownerUid` is kept as the first, so older readers and items work) and `repeat` (`""` or `"monthly"`, with `lastDoneAt`). `lib/team.ts`: `ownersOf`, `isOwner`, `ownerNames`, `addMonths`, `nextMonthly`; `cleanItem` takes `ownerUids` (deduplicated, at most 50) or a single `ownerUid`. `lib/team-server.ts`: new people get a bell ("with 2 others"), only the ones just added; comments and deadline reminders go to everyone on the item; a monthly item marked done goes back to To do with the due date a month on (never today or earlier) and fresh reminders. The hub page has a people picker with Select all (edit form, the add form as a menu, meeting invites); cards show each person and "↻ every month". `BIMI_BACKLOG` (`lib/team-seed.ts`): the monthly check that the logo's public record is kept (archive snapshots) while we wait for a Common Mark Certificate (logo public since August 2026, so from late August 2027), DMARC to quarantine, the SVG Tiny P/S logo, and the CMC application with the `default._bimi` record. Tests: `npm run test:team`, `npm run test:team-server`.

**Chat essentials (v0.44.0)** — Reactions: `reactions.<uid>` on the message doc, written only by the server (`reactToMessage` in `lib/message-edits.ts`, POST `/api/messages/[id]` `{ action: "react", messageId, emoji }`, `""` to remove). The list is `REACTIONS` in `lib/messages-rules.ts`; refused on deleted, removed and call lines and in blocked one-to-one chats; the sender gets a bell unless they muted the chat; deleting a message removes its reactions. One message menu (`components/messages/MessageMenu.tsx`): right-click, long press (450 ms) or ⋯; a bottom sheet on phones. Message info: direct chats show the read time; groups show who has read it from each member's `readMarker` (no per-person time is kept). Select mode: Copy (with names and times) and Delete for your own. Search: `lib/chat-tools.ts` (`filterInbox`, `tabCounts`, `searchThread`, accent-insensitive); in-chat search covers the loaded messages (the newest 100). Bookings and Orders filters: GET `/api/messages/contexts` (`chatContexts`: four single-field queries on `bookings` and `storeOrders`, either side, 500 each). File cards in `MessageAttachments.tsx`; PDFs now open in the browser (`/api/messages/file` serves them inline), other documents download. Swipe right on a phone (over 60 px) to reply. Tests: `npm run test:chat`, reactions in `npm run test:messages`.

**Chat superpowers (v0.45.0)** — Forward: `lib/message-forward.ts` `forwardMessage` (POST `/api/messages/[id]` `{ action: "forward", messageId, to }`, up to `FORWARD_MAX` = 5 chats, rate-limited with sending). Each target goes through the normal `sendMessage` / `sendGroupMessage` (blocks, locked groups, plan file limits, bells), with `forwarded: true` on the new message; files are copied in the private bucket (`copyObject`) and registered as the forwarder's `messageUploads`, so each message owns its files. Journal draft: your own message is handed to `/write/new?from=chat` through `sessionStorage` (`notesapp:chatDraft`) and prefills `NoteForm`; someone else's words can't start a draft. Keep: `keptMessages/{uid}_{messageId}` (owner reads, server writes; `firestore.rules`), shown in `components/messages/KeptMessages.tsx` on /saved; `dropKept` (`lib/message-kept.ts`) runs when a message is deleted (`lib/message-edits.ts`) or removed (`wipeMessage`). Cards: `lib/chat-cards.ts` `parseCardLink` (our domains only: journals, shop items, courses, profiles), `lib/chat-cards-server.ts` `cardFor` (public things only), GET `/api/messages/card` (cached 10 min), `components/messages/NotesAppCard.tsx` in place of the web preview. Nana: tasks `summarise` (up to 8,000 characters of chat) and `translate` (`LANGUAGES`: English, Nigerian Pidgin, Yorùbá, Igbo, Hausa) in `lib/nana-assist.ts`; `components/messages/ChatNana.tsx`; the "N new messages · Summarise" bar counts messages from others that arrived before you opened the chat. Tests: `forward.emulator.ts` in `npm run test:messages`, card links in `npm run test:chat`, the keptMessages rule in `npm run test:rules`.

**Changelog to Discord** — `lib/discord.ts` `announceReleases`, run by the cron job (`/api/cron/reminders`, job `discordChangelog`): each new `CHANGELOG` release is posted once to the Discord #announcements channel through `DISCORD_CHANGELOG_WEBHOOK_URL` (secret; only Discord webhook addresses are accepted). `announcements/discord` holds the last version posted; `announcements/discord_<version>` is created before posting so two runs can't both post, and removed if Discord fails so the next run retries. The first run posts only the newest release; after that, up to three a run, oldest first. Messages never ping anyone. Test: `tests/digest/discord.emulator.ts` (in `npm run test:digest`).

**MCP server, phase 1 (v0.46.0)** — `POST /api/mcp` (`app/api/mcp/route.ts`), also `https://mcp.<domain>/` through `middleware.ts` (other paths there go to `/docs#mcp`). Streamable HTTP, stateless, plain JSON answers (no SSE: GET is 405), protocol versions 2025-06-18 / 2025-03-26 / 2024-11-05 (`lib/mcp/protocol.ts`, pure). CORS is open because no cookies are used. Tools (`lib/mcp/catalog.ts`, all read-only): `search_creators`, `get_creator`, `get_open_slots`, `get_booking_link`, `search_store`, `search_journals`, `search_courses`, and with the member's own API key `my_profile`, `my_posts`, `my_bookings`, `my_orders`, `my_earnings`, which call the `/api/v1` handlers in-process (same auth, scopes, rate limits and answer shapes). Public data is cached 10 minutes per server (`lib/mcp/tools.ts`: users, who takes paid sessions = session on + payout account, published journals; the store and academy listings reuse `getMarket` / `getAcademy`). Members' text is labelled as data in every answer and in the server instructions. Every tool call goes to `agentActions` (`lib/mcp/log.ts`: tool, ok, shortened args, API key id, client name, `expireAt` + 365 days; set a Firestore TTL policy on `expireAt`). 120 calls a minute per IP. Booking links carry `?date=&time=` and `BookingCard` opens on that slot. Tests: `npm run test:mcp`, `npm run test:mcp-server`. Phase 2 (not built): OAuth 2.1 sign-in with consent, write tools with approval, the agent scopes.

**Admin → Maintenance** — `/admin/maintenance` (owner and super admins; `lib/admin-access.ts`) runs the journal backfills from the browser: "Journal authors by account" and "File journals under topics". The plans moved from the scripts into `lib/backfills.ts` (`planBackfill`, `planTopics`, `firestoreLookups`, `runBackfill`), so the page and `scripts/backfill-*.ts` share one implementation. POST `/api/admin/maintenance` `{ job, apply }`: a dry run lists every change and the journals to check by hand and writes nothing; Apply (enabled only after a dry run that found something) writes the same list in batches of 400 with merge. `maintenance/<job>` keeps when it was last checked and applied, how many, and by whom. Both jobs only fill what's missing, so running them again is harmless. Test: `npm run test:maintenance`.

**Pricing: certificate late claim fee and Nana allowances** — `lib/pricing.ts` gains `certificateLate` (grace 7 days, +1% of the starting price per full week, not compounding, capped at +50%; `certificatePrice()` works it out) and `nana` (monthly AI allowance per plan in kobo of AI cost: Basic ₦50, Pro ₦750, Business ₦3,000, Enterprise ₦10,000; top-up packs Starter ₦1,000→₦800, Plus ₦2,500→₦2,100, Max ₦5,000→₦4,400 of credit; a ₦500,000 site-wide monthly ceiling). Editable in Admin → Pricing; older saved configs keep the defaults. Not yet enforced: certificates (step 2) and the Nana allowance metering come with their builds. Test: `npm run test:pricing`.

**Nana's gems, allowances, credit and answer bank (v0.47.0)** — `lib/nana-gems.ts` (pure, shared with the page): the gems Pearl → `NANA_MODEL` (default claude-haiku-5-5), Emerald → `NANA_MODEL_EMERALD` (claude-sonnet-5-5), Ruby → `NANA_MODEL_RUBY` (claude-opus-5-5), named so the dearest gem is the dearest model; efforts Quick/Balanced/Thorough (`output_config.effort` low/medium/high; chat max tokens 2,000/4,000/8,000). `gemsFor`/`effortsFor`: Pearl and Quick for every plan, Emerald and Balanced from Business, Ruby and Thorough on Enterprise; `pickGem`/`pickEffort` bring a request down to the plan rather than refuse. Metering (`lib/nana-meter.ts`): after every call on our key, `res.usage` (input, output, cache reads at 0.1×, cache writes at 1.25×) × the gem's dollar prices × the naira rate (Admin → Pricing → Nana AI) is taken from the member's allowance for the period, then their Nana credit (`nanaAccounts/{uid}`: `period`, `usedKobo`, `creditKobo`); a call that runs over is still answered and credit never goes negative. The monthly budget per plan (`nana.budgets`, now with Free/Standard) is shared out over the reset period (`nana.resetEvery`: day, week from Monday 00:00 Lagos, or month); `nana.allowanceGems` "pearl" makes Emerald and Ruby credit-only. `nanaSpend/{YYYY-MM}` adds up what allowances cost; over `siteCeilingKobo` allowances pause for the month and credit still works. Visitors use Pearl, count toward the month, and keep the daily caps; the team hub isn't metered; members with their own key are never metered. Writing help (`lib/nana-assist.ts`) is metered on Pearl. Credit packs: payment kind `nana_credit` (`nanaPack`), card or wallet, `addNanaCredit` in `fulfillPayment`. GET `/api/nana/account` for the page; `components/NanaGems.tsx` (header picker in `NanaPanel`, allowance card on /nana#credit). Answer bank (`lib/nana-bank.ts`, `nanaBank/{key}`): a first, short, non-personal question outside the hub is answered without the person's name or page and stored for `NANA_BANK_DAYS` (default 7; 0 = off), keyed by the normalised question, member or visitor, and a hash of the help centre's text (an edited article retires old answers). A hit costs nothing and works even when the allowance is gone. A dearer gem's answer is never replaced by a cheaper one, and a cheaper one is never served to someone who chose a dearer gem. Rules: `nanaAccounts`, `nanaSpend`, `nanaBank` server-only. Tests: `npm run test:nana`, `npm run test:nana-server`, `npm run test:pricing`.

**Nana's costs (v0.47.1)** — Each answer used to send the whole help centre (49 articles, about 19,000 tokens) as a cached system block with the 5-minute cache, so on a quiet site almost every question paid a cache write. Now `buildSystem` holds only the instructions, the pages Nana may link to and every article's title (about 2,300 tokens), cached for an hour (`ttl: "1h"`; the caching minimum on these models is 512 tokens); `pickArticles` (lib/nana-prompt.ts) adds the articles that match the conversation in full after it, uncached: up to 4 for the latest question (a short follow-up leans on the one before), up to 2 for each of the three before, at most 6 and 24,000 characters. The answer bank's fingerprint is now every article's text. Metering: 1-hour cache writes at 2× (`usage.cache_creation.ephemeral_1h_input_tokens`), cache reads at 0.1× (0.05× on Ruby, `CACHE_READ`). The default model prices were wrong (Pearl was ten times too high): now Haiku 5.5 $0.10/$0.50, Sonnet 5.5 $2/$10, Opus 5.5 $4/$20 per million tokens. A Pearl answer went from about ₦42 to ₦0.66 (₦1.37 the first in an hour). Help article `mcp-ai-assistants`. Tests: `tests/nana/prompt.test.ts` (in `npm run test:nana`).

**Admin → Credits** — `/admin/credits` (super admins; `lib/admin-credits.ts`, `/api/admin/credits`): add Nana credit (`nanaAccounts/{uid}.creditKobo`) or NotesApp Credit (`wallets/{uid}.creditKobo`, with a `walletTx` line of kind `admin_credit`) to a member by hand. Only the owner (`OWNER_EMAIL`) can add, plus the super admins the owner switches on there for emergencies (`platformSettings/creditTopups.uids`, owner-only to change, super admins only). Members are found by email (exact), username (exact) or the start of their display name, with their Nana and wallet balances. Each top-up needs a reason (5+ characters; the member doesn't see it), is at most ₦500,000, rings the member's bell and is logged for good in `creditTopups` (server-only rules), shown on the page. Test: `npm run test:credits`.

**Notes Academy certificates (v0.48.0)** — Pure rules in `lib/certificates.ts` (IDs `NA-C-` + 8 Crockford characters, `normaliseCertificateId`, `cleanSetup`, `faceFor`, `teacherGross`, `linkedInAddUrl`, `faceOnly`); server in `lib/certificates-server.ts`. `academies/{ownerUid}`: the teacher's one-time setup (`/academy/teach/setup`, `components/academy/AcademySetup.tsx`; images through `/api/upload` purpose `academy` → `academy/<uid>/…`; signatures are whitened in the browser; without one the signer's name is set in Mrs Saint Delafield). An accrediting institution starts `pending` and only prints once approved in Admin → Academy; changing it sends it back. `certificates/{id}`: a snapshot of everything printed, so later edits never change an issued certificate; `enrolments/{courseId}_{uid}.certificateId` links it. Price (`quote`): the certificate minimum (Admin → Pricing) + the teacher's margin, plus `certificatePrice`'s late claim fee after the grace days; teachers can't claim their own course. Payment kind `certificate` (card or wallet): `checkoutFor` fixes the price and name at checkout; `fulfillPayment` calls `issueInTransaction` (one per enrolment) and holds the teacher's share (`teacherGross`: margin + the same share of any late fee) in the ledger for `DIGITAL_HOLD_DAYS` at their digital commission rate; bells to learner and teacher; `refundPayment` revokes it. Pages: `/academy/<slug>/certificate` (claim), `/certificates` (lookup), `/certificates/<id>` (public, only printed fields reach the browser; LinkedIn "Add to profile", X, WhatsApp, copy; Download PDF for the owner), `/certificate-print/<id>` (landscape A4, opens the print dialog: "Save as PDF"). `components/academy/Certificate.tsx` draws it everywhere with container-query units; QR via `qrcode` (`lib/certificate-qr.ts`, error correction H, the "na" mark in the middle). Admin → Academy (`/api/admin/academy`): accreditations, the Certified seal per course (`courses.certified = {at, by}`), find and revoke. Course FAQ: `lib/academy-faq.ts` on every course page and as help article `notes-academy-faq`. Tests: `npm run test:certificates`, `npm run test:certificates-server`.

**Certificate layout (v0.48.1)** — `components/academy/Certificate.tsx`: the academy name and subtext stay fixed under the logo; "Certificate of completion" (extra bold, larger) through the "offered by … completed" line is one flex column centred on the certificate (`top: 50%` + `-translate-y-1/2`), keeping the faded gold line under the name; the logo watermark is centred too. `public/demo-cert/` (the screenshot set-up's demo logo) is gitignored.

**Chat reactions, Forward and Delete for me (v0.49.0)** — Our own emojis: `NOTESAPP_EMOJI` in `lib/messages-rules.ts` (`:na:` → `/images/emoji/na.png`, `:academy:` → `/images/emoji/academy.svg`, the Academy line icon in crimson), drawn by `components/NotesAppEmoji.tsx` (`Emoji`, `EmojiText`: used by `LinkedText` with `format`, the reaction chips and the inbox preview); `emojiAsText` for text-only places (the reaction bell). Reactions: `isReaction` now takes any single emoji (one grapheme starting with a pictograph, flag or keycap) or one of ours; `reactionSummary` sorts by count, then the default order. Quick reactions: `REACTIONS` (7, ending with `:na:`) is the default; a member's own set is `userPrefs/{uid}.quickReactions` (`cleanQuickReactions`, `getPrefs`/`setPrefs`, POST `/api/messages/prefs { quickReactions }`, `null` resets), read in the browser by `lib/quick-reactions-client.ts` (one copy per page, cached in localStorage). `MessageMenu` adds ⇄ at the end of the row, which opens `SwapReactions` (pick a place, then an emoji from ours, the grid or typed; one already in the row swaps places). Delete for me: `hideMessages` (`lib/message-edits.ts`, action `hide` on `/api/messages/[id]`, up to 100 ids) adds to `chatHidden/{uid}/chats/{cid}.ids` (owner read only); `Thread` filters them out. `DeleteChoice` (for everyone only when all are yours, otherwise for me) serves both the menu's Delete and the selection bar. The selection bar adds Forward (`ForwardDialog` takes `messageIds`, sent oldest first, up to `FORWARD_MANY` = 10). Tests: `tests/messages/chat-tools.test.ts`, `tests/messages/reactions.emulator.ts`.

**Academy in the navigation; Market and Academy on Explore (v0.50.0)** — `BottomTabs` adds Academy (`AcademyIcon` in `components/shell/icons.tsx`, a mortarboard with a hanging tassel like 🎓; the same drawing, in crimson, is the `:academy:` emoji) between Market and Messages; the header (`NAV`, `APP_NAV` in `app/(main)/layout.tsx`), sidebar and footer say plain "Academy". `NavLinks` and `AuthNav` don't wrap. `ExplorePageClient` adds tabs Market (fetches `/api/public/market` when first opened) and Academy (`useAcademy(undefined, tab === "academy")`), each searchable with its own placeholder, in `xl:grid-cols-4` / `xl:grid-cols-3` grids.

**The certificate as a picture (v0.51.0)** — `lib/certificate-image.tsx` draws a certificate with `next/og` (`ImageResponse`, Node runtime) in the same layout as `components/academy/Certificate.tsx`, in pixels (every size a share of the width): 2000 × 1414, or `og` 1200 × 630 with the certificate on our crimson for link previews. Served at `/certificates/<id>/image.png` (`app/(main)/certificates/[id]/image.png/route.ts`; `?size=og`, `?download=1`; cached an hour; "REVOKED" across a revoked one). Fonts are bundled TTFs in `assets/fonts` (Inter, Newsreader, Mrs Saint Delafield, JetBrains Mono; OFL), included in the function by `experimental.outputFileTracingIncludes` in `next.config.js`, with `assets/certificate-logo.png` (the Notes Academy logo, 640 px) and PNG copies of the two WebP badges. The renderer reads PNG, JPEG and SVG only: academy logos are now converted to PNG on upload (`asPng` in `AcademySetup`), and a picture it can't read is left out. `certificateMetadata` (`lib/og.ts`) uses the `og` picture, so pasting the link anywhere shows the certificate. The certificate page (`CertificateActions`) adds Download image and Copy image link for its owner, with the LinkedIn steps. The 🎓 on the certificate links (course page, lesson player, Teach) is now `AcademyIcon`.

**Course likes, saves and reviews; recommendation stars (v0.52.0)** — `lib/course-social-server.ts`: `courseLikes/{uid}_{courseId}` (`courses/{id}.likeCount`), `savedCourses/{uid}_{courseId}` (owner-read; `useSavedCourses` in `lib/course-social-client.ts`, one shared listener) and `courseReviews/{uid}_{courseId}` (one each, editable; `ratingSum`/`ratingCount` on the course, kept in the same transaction; `finished` marks reviewers who completed it). Reviewing needs half the lessons (`reviewProgress` in `lib/courses.ts`); the teacher replies once. APIs: `/api/academy/social` (GET state, POST like/save) and `/api/academy/reviews` (GET list with `breakdown` and the viewer's `progress`; POST review/delete/reply). Stars show from `RATING_SHOWN_FROM` = 2 (`showsRating`): the course header, cards (`CourseCard`, with a save bookmark on the cover) and the review panel's average. `components/ReviewsPanel.tsx` is now one panel for store items (`itemId`, `ownerUid`) and courses (`courseId`): `RatingBreakdown` (average and the 5→1 split), a "Your review" card, a badge per review ("Bought it" / "Finished the course") and the seller's or teacher's reply. Store `listReviews` returns `breakdown` too. Recommendations: `rating` (1–5, required for new and edited ones; `recommendationSummary` averages those that have one) in `lib/reviews.ts`; `RecommendationsPanel` takes and shows stars; `components/RecommendationsCard.tsx` (stars, count, latest two) sits in the journal sidebar (and in the article on phones) and on the site About page (`SitePageView`); `/api/recommendations` is allowed on members' own domains (middleware `PASS`). Tests: `tests/courses/courses.test.ts`, `tests/courses/social.emulator.ts` (in `test:courses-server`).

**Nana's suggestions; subtopics and subcategories (v0.53.0)** — `lib/subtopics.ts` (pure): a subtopic sits under one of our topics, a subcategory under a Market category; labels 2–30 characters, up to four words (`cleanSubtopicLabel`), slug `normaliseTag`, hashtag `subtopicHashtag` ("IT Support" → #ITSupport); `parseTopicSuggestion` / `parseCategorySuggestion` check a model's JSON against our lists, `fallbackTopicSuggestion` / `fallbackCategorySuggestion` match words. `lib/subtopics-server.ts`: public-read, server-written `subtopics/{parent}__{slug}` and `storeSubcategories/{categoryKey}__{slug}` (`uses`, `createdByUid`); `ensureSubtopic` creates or counts one in a transaction (new ones go live straight away, the owner's decision); `suggestFor` asks Pearl (`gemModel("pearl")`, the platform key only, never charged to the writer, cached an hour per title) with the topic or category list and the existing subtopics, falling back to words. APIs: `POST /api/nana/suggest` (signed in, 60 an hour), `POST /api/topics/subtopics` (ensure, 60 an hour), `/api/admin/topics` (list, rename, remove; content and moderation staff) for **Admin → Topics**. `components/NanaSuggest.tsx`: `TopicSuggestions` (1.2 s after typing stops, title of 6+ characters; chips, NEW badge, Add all, Not now, Refresh), `SubtopicChips`, `CategorySuggestions`. Journals keep subtopics as hashtags in `tags` (`NoteForm` ensures them on save); courses keep `subtopics` (`updateCourse` ensures them and drops those whose topic was removed; shown on `CourseView`); store items keep `subcategory` (`StoreManager`, rules `validStoreItem`; shown as Category › Subcategory on `ShopItemView`). Tests: `tests/topics/subtopics.test.ts` (in `test:topics`), `tests/topics/subtopics.emulator.ts` (in `test:nana-server`, with a fake model).

**Paid courses; co-tutors and organisations; course details (v0.55.0)** — `lib/courses.ts`: `Course` gains `priceKobo`/`free`, `certificateIncluded`, `level`, `language`, `format` (self or live), `outcomes`, `requirements`, `runsFor`, `schedule`, `modules`, `outline` (the public list of lessons: title, kind, minutes, preview, module), `hasClassLink`/`hasCommunityLink`/`communityKind`, `tutors`/`tutorUids`, `isOrg`/`createdByUid`; lessons gain kinds `video` (Cloudflare Stream `streamUid`) and `pdf` (`fileKey` in the private bucket), `preview` and `moduleId`; `orderedLessons`/`groupByModule` (by module, then order), `includesOf` (This course includes), `cleanPrice`, `cleanLink`, `canSellCourses` (Pro and up) and `canUploadVideo` (Business, Enterprise). `lib/courses-server.ts`: `accessTo` (lead: the owner, an organisation's admins and the writer who made it; tutor: an accepted co-tutor), `createCourse` with `orgUid`, `myCourses` (own, made for an organisation, the organisation's as admin, co-taught), `courseForOwner` (with the private links, invitations and the owner's plan), `updateCourse` (price and certificate: the lead, within the plan; links to `courseLinks/{id}`; modules reorder the lessons in a transaction), uploads checked by `checkUpload` (paid courses only, the plan, and that the Stream video or PDF really is the course's), co-tutors (`inviteTutor`, `respondTutor`, `removeTutor`, `courseTutorInvites/{courseId}_{uid}`, the lead keeps at least 10%), `linksFor`, and paid courses can't be enrolled in for free or deleted once bought. `lib/course-sales-server.ts`: `courseCheckout` (kind `course` in `app/api/paystack/initialize`, card or wallet), `courseShares` + `fulfilCourseInTransaction` (in `fulfillPayment`: `coursePurchases/{ref}`, the enrolment with `purchaseRef`, one more learner, ledger entries split like a co-authored gift, each share at its own plan's digital rate, held 7 days and paid out automatically), `openLesson` (free courses and previews for anyone; otherwise tutors, or a buyer on at most two devices through `viewAccess/{ref}`; the first paid lesson opened sets `startedAt`), `claimIncludedCertificate`, `refundable` (7 days, not started) and `undoCoursePurchase`. `lib/course-uploads-server.ts` wires Stream and the bucket. APIs: `/api/academy/courses/[id]/upload`, `/api/academy/courses/[id]/tutors`, `/api/academy/lesson` (content, PDF bytes, removeDevice), `/api/academy/links`, `/api/academy/purchase` (the learner's refund), POST `/api/academy/certificate` (included). Rules: a paid course's lessons are never readable from browsers. UI: `CourseView` (tabs Overview, Curriculum, Tutors, Reviews; price card, This course includes, `ShareRow`, Course details; a price bar on phones; Review opens the Reviews tab and scrolls to it), `LessonPlayer` (`RemoteLesson`, `StreamLesson` with the drifting watermark and our own full-screen button, `PdfViewer`), `CourseEditor` (About the course, Price, Tutors, Modules, uploads with progress, Free preview), `TeachDashboard` (Teach as, invitations), `AcademyPageClient` (Topics list with counts, Level and Price filters), `CourseCard` (level, filed under, price). Webhook `course.sold`. Tests: `tests/courses/paid.emulator.ts` (in `test:courses-server`), a rules test.

**Sitewide update (v0.57.3)** — Every page, help article and Nana's knowledge brought up to v0.55.0: `lib/site.ts` (`WHAT_YOU_CAN_DO`: free and paid courses, co-tutors, organisations, certificates; a Nana line), the home page (Explore's tabs, the Academy tab, Notes Academy, Nana, a new MCP card), About (Notes Academy, a Certificates card, Nana, an MCP card, what's still to come, the paid-course fee), the roadmap (metadata, Courses, Notes Life with CardTap, Paylony, the live and not-live lists, last updated), Pricing (buying paid courses, Nana's allowance, gems and credit), Academy and Explore metadata, Trending, profile and site course empty states, Store selling, Organisations (Teach as your organisation), the Nana page (Summarise and Translate, suggestions, gems), Notes Life (the CardTap billboard), `NotesLifeCard`, `lib/kb-articles.ts` (the tab bar, Explore, Saved, organisations, digital courses, the roadmap article), `NANA_PAGES` in `lib/nana-prompt.ts` (adds `/certificates`, `/academy/teach`, `/academy/teach/setup`, `/nana`, `/life`, `/life/play`, `/life/partners`, `/install`, which `sanitizeLinks` would otherwise strip), the MCP instructions and `search_courses` description, the sitemap (`/certificates`), the footer (Check a certificate, Notes Life), the README and `docs/ARCHITECTURE.md` (a paid courses, co-tutors and certificates section). Fix: `weekCourses` in `lib/digest-server.ts` labelled every course Free; it now uses `priceLabel`. Logistics is left out: it brings its own pages and help.
**Adverts and boosts; the digest's new layout (v0.58.0)** — `lib/ad-config.ts` (pure): `AdConfig` (boostsWide 3, boostsPhone 1, boostRotateSec 45, adRotateSec 30, feedPromoted 2, digestSlots 3, spotsOff) with `cleanAdConfig` limits, and the creative spec (`AD_IMAGE` 1200 × 628, sharp 2400 × 1256, min 600 × 314, 500 KB best, 1 MB max, safe 960 × 502; `BILLBOARD_IMAGE` 1600 × 900; `AD_TITLE_MAX` 60, `AD_TEXT_MAX` 120; `cropFor`, `imageProblem`). `lib/ad-config-server.ts`: `adConfig/main` (server-only rule), cached a minute; `/api/admin/ad-config` (growth) and `components/admin/AdSettings.tsx` on Admin → Ads. `AD_PLACEMENTS` gains market, academy, explore, search, course, digest and life, each with a `where` for the spec page. `/api/ads` drops spots switched off and returns `rotateSec`; `AdSlot` is a fixed 1.91:1 frame, rotates only while half on screen, `offset` and `stacked` props. `/api/boosts/active` returns `show` and takes `limit=feed`; `BoostedStrip` shows `wide`/`phone` per set, rotates every `rotateSec` (paused on hover and off screen), with dots; the journal feed places promoted posts after posts 3, 8, 13 and 18. New spots in `MarketPageClient`, `AcademyPageClient`, `ExplorePageClient`, the journal feed when searching, and `CourseView` (free courses only). The campaign form and the admin form crop with `components/advertise/ImageCrop.tsx` (JPEG under 500 KB where possible); checkout enforces the limits and a billboard picture for life; approval copies `billboard` into `adCreatives`. `/advertise/specifications` reads the live numbers; `/api/ads/template` draws the PNG templates. Notes Life: the street has an advertisers' billboard (`bb:ad`, a house "Your advert here" board when none), loaded through `/_next/image` so WebGL can draw it, with an impression per visit and a click to the advertiser. Digest (`lib/digest.ts`, `lib/digest-server.ts`): `pickStories` 10, interests first; `weekMarket`/`weekCourses` return pools of 40 with tags and `pickItems` chooses 4 per reader; `weekSponsors` + `fillSlots` fill 3 slots (boosted journal, advert, boosted item, each falling back), never past a boost's daily cap or what was bought; `countSends` adds each email sent to the boost's impressions and the advert's `adStats` (digest spot); clicks go through `/api/digest/go` (destination looked up server-side). Tests: `npm run test:ads` (pure), `test:digest` (sponsors and counting on the emulator).
**The football emoji (v0.58.1)** — `public/images/emoji/football.png` (128 × 128, the ball cut out of the owner's badge with the outer blue ring removed, transparent around it) and `:football:` in `NOTESAPP_EMOJI` / `NOTESAPP_EMOJI_RE` (`lib/messages-rules.ts`); the picker, reactions, `LinkedText` and `emojiAsText` pick it up from the list. Test in `tests/messages/chat-tools.test.ts`.
**CardTap wallet top-ups (v0.59.0)** — `lib/cardtap-topup.ts` (pure): Paylony's fee at cost (`cardtapFeeKobo`: 1%, capped at ₦1,000; `cardtapQuote` with the launch offer), and strict readers of Paylony's replies (`readStart` for the app code; `readVerify` credits only on a payment-level status of paid for at least the amount asked, never on the reply's own "00"). `lib/paylony.ts`: `payWithCardtap` (POST /pay_with_cardtap with `PAYLONY_CARDTAP_TERMINAL_ID`) and `verifyCheckoutPayment`. `lib/cardtap-topup-server.ts`: `startCardtap` writes a pending `payments/{reference}` (kind `wallet_topup`, `payWith: "cardtap"`, `cardtap: { feeKobo, waived, payKobo, initiationRef }`; the wallet gets the top-up, not the fee); `checkCardtap` runs `fulfillPayment`, which for CardTap calls `confirmCardtap` (Paylony instead of Paystack; keeps the last reply on the payment; `CardtapNotPaid` while waiting or refused, `cardtapFailed` when refused) and then the usual `creditTopup` ("Top-up via CardTap"), once. Asked by `/api/wallet/cardtap` (GET ?ref=, every 4 s from `components/wallet/CardtapTopUp.tsx` for up to 15 minutes, and on Paylony's redirect back) and by the Paylony webhook, which now stores any event and checks a CardTap top-up by its reference (it credits nothing on its own word). The launch offer: `walletConfig/main.cardtapFeeWaived`, switched in Admin → Credits (`action: "cardtap_fee"`). Refunds: `refundPayment` takes the credit back and marks `cardtapRefund.status = "ask_paylony"`; Paylony returns the money. Tests: `test:cardtap` (pure) and `test:cardtap-server` (emulator, Paylony stubbed).

**Footer arrangement and the calls page (v0.61.1)** — `app/(main)/layout.tsx`: the owner's order. Column one: the logo, the line, the reference customers and Staff Login, then the email, LinkedIn, Facebook and the #NotesApp channel (and any other social links set in Admin → Settings), then Terms | Privacy. Then `PRODUCT`, `COMPANY` and `CONNECT` arrays, one map for the three columns. Spaces and Circles link to their anchors on `/community`; "Encrypted 1-on-1 calls" and "Encrypted group calls" to the two sections of the new `/calls` page (`app/(main)/calls/page.tsx`: 1-on-1, group calls with `GROUP_CALL_MAX`, the safety code, privacy; linked from the sitemap and Nana's pages).

**Our story on Home and About (v0.61.2)** — `WHAT_IS_INTRO` (`lib/site.ts`, so also the meta description, the manifest, the help centre's "What is #NotesApp?" and Nana's answer) now says one home for creators, professionals and businesses and the people they serve, welcome as family. The home hero paragraph tells the start: our own pain, one family, one home. `app/(main)/about/page.tsx` replaces the three prose paragraphs with pitch sections (the pain, what we saw, what we built, why Nigeria and why now, who's already here: Precheks, ApexGlitz and LWB with its founder @emmanuela, linked to their profiles; where we're going with a Talk to us link to `/contact`); the market figures are the `MARKET` list, each with its source as the owner supplied it, and the "what we built" line follows `WALLET_LIVE`, `MESSAGES_LIVE` and `CALLS_LIVE`. Facts were checked against sources before the PR: the Spotify figure is Spotify Wrapped 2025's 1.3 billion hours (it had said 1.4); the DataReportal (103.0M internet users, 36.75M social media identities, 12.40M Instagram users, January 2024), TechCabal (OPay 13M + Moniepoint about 4M Verve cards, June 2024) and World Population Review (about 150.8K Netflix subscribers, 2024) figures hold. The Substack and Calendly lines on the home page and About now say what is checkable (payment only through Stripe or PayPal; Stripe reaches Nigeria only through Paystack). The digest copy on the home page, About, `components/EmailSettings.tsx` and Admin → Digest matches `pickStories` (10) and `pickItems` (4 each).

**Terms and Privacy on the copyright line (v0.61.3)** — `app/(main)/layout.tsx`: the owner asked for the legal links on the copyright line, so "Terms | Privacy" left the first footer column and the bottom bar now reads "© year #NotesApp. All rights reserved. · Terms of Service | Privacy Policy" (the pages' own titles), above the company line. The column comment says so.

**Chat photos and videos open in the app (v0.62.0)** — `components/messages/MessageAttachments.tsx` no longer shows the name, size and Save under a photo or video, and a photo is a button, not a link to its signed URL. Tapping it (or the corner full-screen button on a video) opens `components/messages/MediaViewer.tsx`: full screen on `document.body`, "Photo" or "Video", Save and ×, Escape or a tap outside closes. Save fetches the `download=1` link (sent with `Content-Disposition: attachment`) and follows it with a hidden anchor, so the file downloads and the page stays put; videos play with `controlsList="nodownload"`. Pictures' alt text is "Photo" rather than the file name, and loading errors no longer show the name. Documents keep their card with the name, Open and Save. The viewer swipes through `gallery`, every photo and video still in the chat (deleted and removed messages left out), built in `Thread.tsx` and passed to `MessageAttachments`; it fetches a file's link only for the one on screen and its neighbours, mounts only the current video, and takes ‹ › and the arrow keys on a computer. Then the options (same release): Thread provides `ChatMediaContext` (`MediaViewer.tsx`: `cid`, `meUid`, `myAvatar`, `messages`, `kept`, `toast`, `nameOf`, `keep`, `forward`, `hide`, `goTo`, `open`, `openLibrary`) and renders the one viewer itself (`viewing` = the item's key, its start index in `gallery`, and the link the bubble already has), so a Delete for me on the message that opened it doesn't unmount it; `messages` and `gallery` are memoised so the 2-second typing tick doesn't refetch links. The viewer's top bar shows the sender and `when()`, ☆/★ Keep, ↪ Forward and ⋮: a bottom sheet on a phone, a menu on a computer, with Go to message (closes, scrolls, and lights the bubble with `element.animate`), Keep, Forward (≤ `FORWARD_MANY`), Share to another app (only where `navigator.share`/`canShare` exist: the bytes come from `/api/messages/file?raw=1`, streamed by `getObjectBody` with `private, no-store`, so no storage link shows; if the fetch outlasts the tap's activation the sheet waits for a "Share now" tap), Post as my moment and Set as my profile picture (own only), Save, All media, links and docs, and Delete for me (confirm; hides the whole message through the existing `hide` action). Moments and pictures go through `POST /api/messages/file/reuse` (`authed` for moments or messages, rate-limited 20 per 10 minutes) → `reuseOwnMedia` (`lib/chat-media-server.ts`): a participant, the sender, a live message; an avatar must be JPEG, PNG or WebP and is copied by `copyToPublic` to `avatars/{uid}/…` (the client then calls `updateProfile` and `notePictureChange`); a moment photo is copied to `moments/{uid}/…` and goes through `createMoment`; a moment video (MP4 or WebM) needs the length the viewer's `<video>` read, gets a verified `videoUploads` doc (purpose moment, `fromChat`) and plays its first 90 seconds. `components/messages/ChatLibrary.tsx`: Media (grid by "This week" then month, each square fetching its link when it scrolls into view, ▶ and length on videos, ★ on kept), Docs (badge, name, size, sender, date; tap opens a PDF or saves; ⋮ Go to message, Keep, Forward, Open, Save, Delete for me) and Links (`linkTokens` over each message, previews from `useLinkPreview`, now exported from `components/LinkPreview.tsx`; ⋮ Go to message, Copy link, Keep, Forward, Delete for me); press and hold or Select picks several for Forward, Keep or Delete for me. Full screen on a phone, a 420-pixel panel over the right of the chat on a computer; it notes when the chat has more than the 100 messages it loaded. In both Conversation options menus. Tests: `tests/messages/reuse.emulator.ts` in `npm run test:messages` ("REUSE OK").

**Auto-followed accounts count as followed (v0.62.1)** — Sign-up writes the follows of `MANDATORY_JOURNALS` (@notesapp and the founders) only at its follow step, so members who joined another way had none, while `FollowButton` showed a fixed "✓ Following" for those accounts and never wrote one: they couldn't follow a founder, and every mutual-follow check refused them. `isAutoFollowed(username)` (`lib/journals-directory.ts`) now counts a follow of those accounts as there in `startCall` (`lib/calls-server.ts`), adding to a group (`lib/groups-server.ts`), moment visibility (`lib/moments-server.ts`), moment reports (`lib/reports-server.ts`) and online status (`lib/follows-server.ts`); the other direction still needs a real follow. `FollowButton` writes a missing auto-follow when the profile opens. Test: `tests/calls/autofollow.emulator.ts` in `npm run test:calls-server`.

**Our Discord, linked everywhere it helps (v0.62.2)** — `SITE.discord` (`lib/site.ts`, the na-notesapp invite, `https://discord.gg/bbkg47stW`) and `DISCORD_LABEL`, with a `DiscordIcon` in `components/ContactIcons.tsx`. It is a fixed company link like LinkedIn, not an Admin setting. Linked from: the footer's contact list (after Facebook), the Contact page, About's Follow along card, the help centre's Still stuck? panel ("Join our Discord") and every help article's footer line, the API docs (in the hero, beside the Changelog, and after the MCP section), the changelog page (releases are posted to #announcements by `lib/discord.ts`), the Notes Life page (a 💬 Discord pill in the header, icon-only on a phone, where "Partner" and "NotesApp" drop "with us" and "by" so the header stays on one line at 360 pixels; a new FAQ entry; and the footer) and the game's Settings panel ("Players on Discord"). Help articles: Contacting #NotesApp (with a line not to post payment details or anything private there), The API and Console, About, status and updates, and Notes Life, so Nana can point people there too.

**The owner's menu on profile pictures (v0.63.0)** — `components/PictureViewer.tsx`: for the owner (`isOwn`), ⋮ on each picture opens the same sheet (phone) or menu (computer) as the chat viewer: Make this my profile picture (old ones only: `updateProfile(uid, { avatar: url })` with the picture's own address, then `notePictureChange(url, previous)`; `recordPicture` already has the address, so the history isn't duplicated and keeps its order), Save to this device (fetches the image and downloads it; if the browser can't fetch it, it opens in a tab), Change profile picture (to /profile/edit), and Remove from history (old ones, now with a confirm; it was a header button). The viewer keeps the picture in use in `cur`, labels it "Your profile picture now", and takes `onAvatarChanged`: OwnPictureMenu passes it on; opened from MomentRing without one, the page reloads on close so the new picture shows. On a computer a Make profile picture button also sits in the header.

**CardTap failures you can read (v0.63.1)** — A failed CardTap start answers the member with a 502 and keeps Paylony's reply on the payment (`cardtapStartError`), which nobody could see without opening Firestore. `startCardtap` now also keeps the HTTP status (`cardtapStartHttp`; 0 when the request itself failed, with the error message as the reply), and `GET /api/admin/paylony` returns `cardtap`: `ready` (`cardtapReady()`), whether `PAYLONY_CARDTAP_TERMINAL_ID` is set, and the latest ten CardTap payments (one-field query on `payWith`, sorted in memory, so no index) with status and, for those that didn't start, the HTTP status and raw reply. Admin → Paylony shows them under "CardTap top-ups", between Tools and Webhook. The refusal is also written to the function log (`[cardtap] start refused <reference> <HTTP status> <reply>`). And on /status: `startCardtap` records each attempt's outcome in `paylonyConfig/cardtapLast` (`ok`, Paylony's `code` and its meaning, HTTP status), and `checkServices` adds "Wallet top-ups (CardTap)" once `cardtapReady()`, from `cardtapHealth()` (`lib/cardtap-topup.ts`, tested in test:cardtap): Operational with no attempts or a started one, Down with the reason in words (never the raw reply) until a top-up starts again. There is no free test call to Paylony's CardTap, so it reports the latest real attempt.

**Kiswahili with NKENNEAi (v0.71.0, the NKENNEAi API Hackathon)** — `lib/nkenne.ts`: the four NKENNEAi calls (text → text, text → speech and its voices, speech → text, speech translation), Kiswahili only as the hackathon allows, with the key and `fetch` passed in so the same file is in the public `AceBoss1/notesapp-swahili` repo; NKENNEAi's errors become messages a member can read, with its own words kept for the log; nothing retries. `lib/kiswahili.ts` (pure): a journal's Markdown read into blocks (headings, paragraphs, list items, quotes; images, code and link addresses left out), up to 20,000 characters; blocks sent in groups of up to 1,200 characters joined by blank lines and split back, each block alone only when a group's paragraphs don't line up; audio in parts of about 700 characters, cut at sentence ends. `lib/kiswahili-server.ts`: `swahiliNote` (published, not premium, `offerSwahili`, author not suspended; kept in `swahili/note_{id}` under a hash of the source, made again when the journal changes; a transaction lets only the first of two readers translate, the other gets 425 and the page asks again in 5 s), `swahiliAudioPart` (one part, one voice, made when the listener reaches it, put in the public media bucket at `swahili/{id}/{hash}/{voice}-{part}.mp3`, kept), `swahiliVoices` (NKENNEAi's list, kept a week, with the documented ids as a fallback), `voiceNoteText` (participants, a voice note, a 16 kHz mono WAV of at most two minutes checked by `wavSeconds` before any token is spent; kept on the message as `voiceText.{i}.{mode}` so the other person never costs a second call), and `nkenneUsage`; every call goes to `nkenneCalls` and `nkenneStats/main` (calls, failures, characters, audio seconds, reads served from what was kept). Routes: `GET /api/kiswahili/note`, `POST /api/kiswahili/audio` (rate-limited by account or address), `GET|POST /api/kiswahili/voice` (signed in), `GET /api/admin/nkenne`. UI: `components/KiswahiliJournal.tsx` (English | 🌍 Kiswahili | 🔊 Sikiliza under journals whose author offers it, the Kiswahili view with Show original, and the player: parts asked for as they're reached and the next one just before, speed on the player so it costs nothing, bottom-left on a computer clear of the Ask Nana button), the editor's Offer this journal in Kiswahili (off by default, not with Premium), `components/messages/VoiceNoteKiswahili.tsx` (Transcript and Translate to English on others' voice notes, In Kiswahili on your own; `lib/wav.ts` decodes the note the page already plays into 16 kHz mono WAV, NKENNEAi's recommended format, since browsers record WebM or MP4), and Admin → Kiswahili (NKENNEAi) in Platform. Settings: `NKENNE_API_KEY`, `NKENNE_API_URL`. Tests: `test:kiswahili` and `test:kiswahili-server` (NKENNEAi is a stand-in `fetch` in both; no network or tokens), both in CI. Screenshots ran end to end against a local stand-in set through `NKENNE_API_URL`; only the R2 upload of audio was stubbed. Not yet: Academy lessons.

**Naija Exam Prep (v0.79.0)** — "Built for your next breakthrough." JAMB, WAEC and NECO practice in Notes Academy, at `prep.<domain>` (`PREP_HOST` in `lib/host.ts`, role `prep`; `middleware.ts` serves `app/exam-prep` at the root there, rewrites `/login` and `/signup` to its own sign-in, and sends `/exam-prep` on the other addresses to it with a 308; one host on localhost and previews). Firebase sign-in belongs to one address, so the prep address has its own sign-in (`app/exam-prep/signin`, the usual `LoginForm`/`SignupFlow`, which now honours `?next`). `lib/exam-prep.ts` (pure): exams, subjects and topics, questions (draft → in_review → approved → published, or changes/retired; provenance original, `ai-draft` or `editor`), `checkQuestion` (publishing also needs an explanation), packs (one exam, all subjects, ₦1,000, 12 months), access as a list of sources (`applySource`: idempotent by payment reference, extends from the current end or from now if it lapsed; `recomputeExpiry` after a refund), the refund rule (`refundable`: 7 days and no pack question opened, kept as `firstPaidQuestionAt`), marking, progress (one shape on the phone and the server, `mergeProgress`), the weekly board (ISO weeks, each question once a day, 300 a day), CSV import, and the offline pass (`nep1|uid|pack|exp|iat`, 30 days or the end of access). `lib/exam-prep-catalog.ts`: the starting subjects. `lib/exam-prep-server.ts`: the catalogue (live subjects with published questions only), practice sets (free for everyone, pack questions with access), buying (`startPackCheckout`, `payments` kind `exam_pack`, callback `/exam-prep/paid`; `lib/payments.ts` calls `grantPackInTransaction` inside `fulfillPayment`'s transaction and writes no ledger entry, so packs are platform revenue), pay links (`prepPayLinks`, 14 days, the payer needs only an email; the code is the proof on `/paid`), restore, the offline pass (ECDSA P-256 with `EXAM_PREP_PASS_KEY`, ieee-p1363 so WebCrypto can check it; `/api/exam-prep/pass-key`), server-timed mocks (`prepMocks`: owner `u:uid` or `t:sha256(token)` for signed-out students, the deadline kept on the server, 30 s grace, late answers ignored), progress and the board, reports, the editorial flow (invite links hashed and single use; an author can't review their own; `approvalsNeeded` per subject, 1 now), admin access, grants (a reason kept) and refunds (through `refundPayment`, then the months come off), teen mode (`users.teen` set only by the server; the parent's email in `prepTeens`, never on the profile; confirm link) and daily counts (`prepStats`, nobody identified). Teen mode elsewhere: `serverPublicUsers` and the mention picker leave teens out, `sendMessage` and `checkAddable` refuse unless the teen follows the sender (Moments aren't restricted yet). Browser: `lib/exam-prep-client.tsx` (base path, `useMe`, `prepApi`), `lib/exam-prep-local.ts` (IndexedDB: saved packs, progress; the pass checked with WebCrypto; `cachePages` keeps the prep pages and their scripts in the `prep-pages-v1` cache), `public/sw.js` (a fetch handler for prep pages only: network first, then the saved copy, then the offline hub; `_next/static` from the cache only for prep pages; nothing else on the site goes through it). Pages: home, exam, practice, mock, pack (with Ask someone to pay), progress, saved (offline hub), pay link, paid, parent confirm, review and invite; Admin → Naija Exam Prep (content: questions, import, subjects, reviewers, reports; finance: packs, access, grants, refunds, re-check with Paystack; product: usage), each area checked by department in `/api/admin/exam-prep`. Starter set: `scripts/exam-prep-starter.mjs` builds `content/exam-prep/starter.json` (120 original questions, 20 per subject, 8 free; every maths answer worked out and compared with the keyed option, options shuffled the same way each build); imported as in review. Tests: `test:exam-prep` (pure rules and the starter set) and `test:exam-prep-server` (Firestore emulator, Paystack a stand-in `fetch`), both in CI. Next release: access codes, class boards, Nana, more on the prep address.

**Team hub → Time (v0.82.0)** — The owner's brief (track hours across assigned and unassigned work; productivity, attendance and billable hours; a simple timer and timesheet) with the answers they gave: a 20-hour week (4 h × Monday to Friday), late after 9:00 am Lagos but hours are what count, everyone paid by the hour, approvals by department leads or super admins, a new team lead role. `lib/time.ts` (pure): the timer (`startTimer`, `confirmTimer`, `settle`: a check every 30 minutes, 10 minutes to answer, unanswered stops at the last answer so the unanswered half hour is dropped; a meeting's first check is its planned end and its time counts; Lagos midnight stops it), entries, the week grid (`weekRows`, corrections kept as `adjust` entries), `weekSummary` (tracked, billable, assigned share, days present with leave that counts, first in, late), leave days, projects, who sees and approves (`canSee`, `canApprove`), pay (`payFor`, `approvedMinutesInMonth`), the CSV and the Friday reminder. `lib/time-server.ts` and `/api/admin/time`; `/admin/team/time` (Timer, Timesheet, Leave, and for leads and super admins Team and Setup); `components/TimeCheck.tsx` in the main layout shows the check on any page with a chime and a browser notification, and the cron sends the bell and stops what wasn't answered. Payroll gains `basis` and `hourlyKobo`; a run pays approved hours × rate. No screenshots or keystrokes are ever recorded.

**Naija Exam Prep's new logo (v0.82.1)** — A student rising out of an open book under a graduation cap, with “Built for your next breakthrough.” In `public/images/exam-prep/` (header mark, favicons, app icons), drawn by `components/exam-prep/PrepChrome.tsx` with the Fredoka wordmark.

**Teen mode (v0.83.0)** — Ages 13 to 17 (`lib/young.ts`, `/api/young`): only people a teen follows reply to their journals and comments, their moments are seen only by people they follow back, and the month and year of birth are kept privately so it ends on their 18th birthday.

**Child profiles (v0.85.0)** — Under-13s are added by a parent under My account → Family (`lib/kids.ts`, `lib/kids-server.ts`, `/api/kids`, `/kids`): no login, the parent's PIN to leave, only what the parent switches on (Exam Prep, free courses, journals without comments, kids' Notesville), and a Sunday email of what each child practised.

**Turning 18 (v0.86.0)** — A bell and a one-time “You're 18 now” screen (`/eighteen`); every switch stays off until they turn it on; they accept the Terms themselves and can download or delete their practice log; the parent is told. Teens no longer get the digest.

**Exam Prep for schools (v0.87.0)** — A key member of staff applies at `prep.<domain>/schools` and signs the onboarding data agreement once approved (`lib/prep-schools.ts`, `lib/prep-schools-server.ts`, `/api/exam-prep/schools`); classes with access codes, teachers by email, and a class board per teacher (`app/exam-prep/class/[id]`).

**Client invoices (v0.88.0)** — Team hub → Time → Invoices (`lib/invoices.ts`, `lib/invoices-server.ts`, `/invoice/<id>`): one invoice a month per billable project from approved hours × rate, paid online (Paylony, then Paystack, or a marked bank transfer), locked hours, one reminder, optional 7.5% VAT.

**Five sciences and social sciences on Exam Prep (v0.89.0)** — Physics, Chemistry, Biology, Economics and Government with syllabus topics, and 300 checked starter questions (`scripts/exam-prep-starter.mjs`).

**Kiswahili fixes (v0.89.1, v0.90.1, v0.90.2)** — The NKENNEAi key is cleaned of pasted spaces, quotes and "Bearer"; a firewall block is reported as such; answers are read from whichever field NKENNEAi uses; journals are translated block by block (`lib/nkenne.ts`, `lib/kiswahili-server.ts`).

**The school pack (v0.90.0)** — A class has a size; every student who joins with its code gets that exam's full pack for 12 months, free in the pilot; leaving or removal ends it (a paid pack is kept).

**Backfill safety and masked details (v0.91.0)** — Emails and phone numbers are masked in admin pages (`lib/pii.ts`, `lib/pii-server.ts`, `components/admin/Masked.tsx`); showing one needs a reason and is logged (Admin → View log); Maintenance runs only after a backup is ticked and only on the dry run's list, keeping before-images (`lib/backfills.ts`).

**Stage triggers (v0.92.0)** — Five numbers on the admin dashboard against the line that starts each stage of the engineering guide (`lib/ops-metrics.ts`, `lib/ops-metrics-server.ts`, `components/admin/StageTriggers.tsx`), and anonymous page speed from a quarter of visits (`components/WebVitals.tsx`, `/api/perf`).

**Admin → Backups (v0.93.0)** — Point-in-time recovery, delete protection, daily and weekly backups and restores with the owner's own Google rights (`lib/backups.ts`, `/api/admin/backups`); `NEXT_PUBLIC_FIRESTORE_DATABASE_ID` switches the site to a restored database.

**More Exam Prep subjects (v0.94.0, v0.99.0)** — 11 more WAEC and NECO subjects and 1,520 questions, then 2,150 more (JAMB 70 a subject, WAEC and NECO 100), all through review first; imports in batches; the review queue filters before its limit.

**Notes Life: Wuse (v0.95.0 to v0.98.0)** — Wuse Market (Zone 4) and Aminu Kano Crescent (Wuse II), 14 errands, Emerald Ezurukam's convoy; Hygiene and Bladder away from home; LUXNAS on Wuse Market with its academy and jobs, billboards and LED boards; traffic and walking people in every outdoor scene (`lib/life/catalog.ts`, `components/life/world.ts`).

**Send-Na plan (v0.99.1, v0.100.1)** — Email, WhatsApp and SMS priced in Naira, and the owner's decisions on it (`docs/SEND-NA.md`). Plan only.

**Day, Night and Auto (v0.100.0)** — An app-wide theme (`lib/theme.ts`, `components/theme/*`), the #NotesApp African pattern (`lib/africa-drawings.ts`), emoji packs and flags in chats (`lib/emoji-packs.ts`, `lib/countries.ts`, `lib/country-suggest.ts`) and chat backgrounds on Pro and above (`lib/chat-background.ts`). Members' sites, Exam Prep and Notes Life keep their own looks.

**Plans and decisions (v0.100.2 to v0.100.5)** — The payments plan and mobile apps scaffold (`docs/PAYMENTS.md`, `docs/MOBILE-APPS.md`, `mobile/`), the vision and mission on About and in the engineering guide, Kenya first for payments across Africa, and the discount codes, referrals and affiliates plan (`docs/REFERRALS.md`). Roadmap only.

**Discount codes (v0.101.0, v0.101.1)** — Codes for every publisher and for #NotesApp (`lib/discounts.ts`, `lib/discounts-server.ts`, `/api/discounts`, `components/DiscountCodeField.tsx`); commission is worked out on what the buyer paid; never on delivery. Admin → Ads shows its result beside the button.

**Referrals and affiliates (v0.102.0)** — Referral links (`/r/<username>`: a friend's first month free, 20% of their plan payments for 12 months), the affiliate marketplace (`/affiliates`), publisher shares up to 50%, cash or NotesApp Credit with 10% more (`lib/referrals.ts`, `lib/referrals-server.ts`). The same day naapp.tech was chosen as the next primary domain (`lib/host.ts`, `docs/DOMAIN_SWITCH.md`).

**NKENNEAi Special Recognition (v0.102.1)** — On the About page.

**Codes on plans and referral codes (v0.103.0)** — Plan codes off the first payment; a member's username is their referral code.

**Coupons and Nana's pick (v0.104.0)** — Coupons shown in shops and saved under My coupons, the best one applied at checkout as Nana's pick (`/api/coupons/best`), coupon cards for sharing (`/coupon/<username>/<code>`), affiliate codes, reminders before a saved coupon ends.

**Quizzes (v0.105.0)** — Quiz lessons on any course, marked straight away (`/api/academy/quiz`), with a pass mark and explanations.

**Giving and paid event tickets (v0.106.0)** — Giving with funds, receipts and the bands in `lib/giving.ts`; paid tickets with QR codes and check-in (`lib/tickets.ts`, `lib/tickets-server.ts`, `/tickets`, `/events/<id>/checkin`). Tickets then carried the plan's session commission.

**Notes Life Low res (v0.106.1)** — A pixel ratio of 0.6, no shadows and 30 frames a second for computers that froze (`createWorld(canvas, { low })`); the next looks are planned in `docs/NOTES-LIFE-LOOKS.md`.

**The Notes Academy home page (v0.107.0)** — `/academy` is a product page around the catalogue (`components/academy/AcademyLanding.tsx`), with live numbers and the teachers' questions.

**Public pages caught up (v0.107.1)** — Pricing, Store selling, Community, Events, Organisations, home, About, the roadmap, status, the footer and help articles describe v0.101 to v0.106.

**Our own tools first (v0.108.0)** — Course groups in a community the teacher runs instead of WhatsApp or Telegram links, swiping Nana's suggestions (`components/SwipeChip.tsx`), and Nana suggesting #NotesApp's own tools first.

**Co-author and co-tutor access (v0.109.0)** — Can view or Can view and edit, an invitation page with the terms, agreed changes, leaving before publishing (`lib/invite-terms.ts`, `lib/invites-server.ts`, `lib/invite-agreements-server.ts`, `lib/coauthors-server.ts`).

**Business books plan and waitlist (v0.115.0)** — The plan is `docs/BUSINESS-BOOKS.md`, for the owner's approval, with mockups for phone and desktop in Day and Night. It covers walk-in sales and receipts, expenses, stock linked to inventory, money owed to you and money you owe, profit and loss, offline entry, roles, Nana entries, the monthly email and honest numbers. It also lists what can be imported today and how we'd import from Excel, Tralo, Shopify, WooCommerce, Selar, Paystack, bank CSV and paper-ledger photos, plus pricing options. Owner's decisions: customers who aren't members get receipts and debt reminders by WhatsApp (click-to-send through `wa.me`) or SMS through Send-Na, with a short #NotesApp line (1 Nov); and Business books has a waitlist, never a "coming soon" label (2 Nov). Built for the waitlist:
- `/books` (`app/(main)/books/page.tsx`, three mockups as WebP in `public/images/books/`, in the sitemap and in `APP_TO_MAIN`).
- `components/BooksWaitlistForm.tsx`, which asks for name, email (filled in for members), kind of business, what they sell, how they keep books today, city and "email me when it opens".
- `lib/books-waitlist.ts` (pure: the lists, `checkWaitlist`, `waitlistMessage`, `WAITLIST_LIMIT`).
- `/api/books/waitlist`, rate limited per address and per member.
- `submitBooksWaitlist` in `lib/leads-server.ts`: one lead per email, category `books-waitlist`, with a thank-you email, and a `books` bell for members.
- A `books-waitlist` rule in `firestore.rules`: server-written only.
- Admin → Leads → **Business books waitlist**, with counts by kind of business and by how people keep books today.
- Links to `/books` from the roadmap, `/store-selling#business-books`, the home features and the Inventory and Selling physical goods help articles.
- Tests: `tests/books/waitlist.emulator.ts` (`npm run test:books-server`) and the rules test.

**No written-in domains; tickets like gifts; events on Explore and Trending (v0.117.0)** — The owner, 2 Nov 2026. `mainSiteUrl(host, path)` in `lib/host.ts` gives the main site of the domain being viewed (prep.naapp.tech → www.naapp.tech), or the primary address elsewhere; Exam Prep's header and footer and members' "Powered by #NotesApp" use it, and other links that named a domain now come from `lib/host.ts` (`npm run test:host`). Tickets: no commission, giving's band per ticket plus the card charge (`quoteTickets` in `lib/tickets.ts`), recorded on the payment; older tickets keep their commission. Explore and Trending get Events tabs (`listedEvents`, `trendingEvents` in `lib/events-server.ts`; public, upcoming, not cancelled, not from invite-only communities; tickets ×5, RSVPs ×3, visits). From now on every release adds an entry here (HANDOVER §3).

**Business books, the first working release (v0.118.0, 2 Nov 2026)** — The owner approved the mockups ("start building books") with the plan's defaults: pricing option A, the name "Business books", only store orders flowing in, CSV only, WhatsApp click-to-send for non-members, SMS greyed out until Send-Na. Built steps 3 to 6 of `docs/BUSINESS-BOOKS.md` in one release. `lib/books.ts` (pure): whole-kobo money, Lagos days and periods (weeks Monday to Sunday), `booksAccess` and `capState` (Free Basic: 150 walk-in sales and expenses a month, 20 customers owing, 500 rows an import; online orders, imports and payments never count), `pnl` (walk-in, online and imported sales apart, cost of what was sold, refunds taking cost and commission back out, expenses by category, the commission line, cost prices missing, best sellers), `cashInHand` (online money and transfers never in the drawer), `settleFifo`, `debtors`, and the WhatsApp side (`waPhone`, `waLink`, `reminderText`, `receiptText`, each ending with `footnote(ROOT_DOMAIN)`). `lib/books-import.ts` (pure): fields per kind, `guessMapping` from headings with presets (Tralo's inventory and sales exports), `readRows` (dates day first, naira amounts, payment words, cedis refused), duplicate keys and templates. `lib/books-server.ts`: who may (`canUseBooks`: the seller, or an organisation's admin on a team plan), sales in a transaction with the month's count, the receipt and the customer's balance (a `clientId` makes a double tap one sale), stock through Inventory's own path (`bookStockMove`), expenses with private photos, payments, voids that put stock back, online orders written once from the paid and refund steps and caught up when Books opens, the views, reminders (one a day, stop from the statement), receipts, export, and imports with a dry run, an import record and undo for 24 hours. Settings and the count are in `bookSettings` rather than the public `users` document, and stock rows not in the store become private `bookItems`. The page is `/profile/books` (`components/books/`), with `/receipt/<code>` and `/statement/<code>` on the main site. Tests: `test:books`, `test:books-server`, the rules test; screenshots of the real screens at 1440×900 and 390×844.

**Business books live on the public pages (v0.118.0)** — `/books` turned from the waitlist into the landing page (`app/(main)/books/page.tsx`, `components/books/BooksCta.tsx`: Open Business books → `/profile/books` for members, Start free → `/signup?next=/profile/books` for visitors); the waitlist form went, its API, leads and Admin → Leads tab stayed. Roadmap (live list; the not-live line is what's next), `/store-selling#business-books`, the home features, `lib/nana-prompt.ts`, the anniversary draft and `docs/BUSINESS-BOOKS.md` say it's open. `test:books-server` runs both books emulator tests, each on its own emulator.

**Business books: Nana entries, offline entry, the monthly email, staff roles and paying a debt online (v0.119.0, 2 Nov 2026)** — The
owner's "build: Nana entries, offline entry, the monthly email, staff and cashier roles, paying a debt online, and … imports" (imports
were built alongside, separately). Tell Nana turns a sentence (typed, or the phone's own speech-to-text) into draft entries: Pearl answers
one strict JSON object, and every field is checked again in `lib/books-nana.ts` (Naija money like "5k", "45 thousand" and "₦45,000"; due
dates like "Friday" and "the 15th"; items matched by name, SKU and the price each; customers by first name; anything guessed is said on the
card). It's charged to the books' owner through the same meter as Nana's writing help, so a cashier typing for the shop uses the shop's
allowance. Offline entry is an IndexedDB outbox with a clientId on every entry; the server saves each once (`bookEntries/{owner}_{clientId}`,
now for sales, expenses, payments and purchases alike), keeps the day it was recorded, never drops a sale for stock (it says which items
sold more than was on the shelf) and adds a customer it doesn't know, saying so. Background Sync sends it when Chrome has it; otherwise
the page does on open, focus and the `online` event. Staff roles are a separate `bookStaff` collection rather than a field on
`orgMembers` (as the plan sketched): a personal Business seller has no organisation team, and an org writer shouldn't become a cashier by
accident; organisation admins keep the books as before. Roles live in one table (`can` in `lib/books.ts`) that `/api/books` checks for
every view and action. Staff seats are Business only by default (`staffSeatsPro` 0) because open question 4 is still open. Paying a debt
online is a new payment kind, `debt`, taken without sign-in from the statement link and fulfilled inside `fulfillPayment`'s transaction
(webhook-safe, once), with the store's commission by default (open question 5 still open, so it's a switch in pricing) and a 7-day hold.
The monthly email follows the referrals report exactly: the reminders cron, the 08:00 Lagos window with three days to catch up, batches of
40, a `create()` marker per seller and month, a preference and a signed one-click unsubscribe. Also built: a purchase (restock) entry.

**Business books imports from other apps (v0.120.0, 2 Nov 2026)** — The owner asked for "Shopify, WooCommerce, Sellar, Bumps, Paystack and bank imports" (Selar, the Nigerian creator store, and Bumpa, the small-business sales app). Each source's export was checked on the web first and its headings written into `lib/books-import.ts` with the page they came from: Shopify's products and orders CSVs (both the older "Handle, Variant SKU, Variant Price, Variant Inventory Qty" headings and today's "URL handle, SKU, Price, Inventory quantity"), WooCommerce's built-in product exporter; where a format isn't documented (Woo orders through plugins, Selar, Bumpa's columns, Paystack's default headings, bank CSVs) the preset holds the likely headings and the wizard says "we matched your columns; check them". The pipeline stayed the same (headings → columns → rows → dry run → import → undo) with new optional columns: order number, status, currency, email, refunded, fees, still to pay, line total, and for stock a handle or parent and up to three options. `readRows` groups rows with the same order number into one sale, keeps paid statuses only (Paystack: success; shops: paid, completed, processing; Bumpa's unpaid becomes owed), refuses other currencies, and turns refunds into refund entries; options become one item each, Shopify's image-only rows are dropped, and a variable Woo product gives way to its variations. Re-imports match by `Entry.extRef` before date + amount + item, and an order refunded since adds only its refund. Paystack skips our own `na_` references and orders already in the books as `online_<ref>`, and its fees become one expense a day. Bank statements are a fifth kind: every line goes back to the seller with a suggestion from the narration (rules, not Nana: free, and good enough for POS, TRF, airtime, NEPA, fuel and rent), and only ticked lines are saved; a text PDF is read in the browser with the `pdfjs-dist` the PDF viewer already uses. The wizard shows how to export from each app, switches source when the headings say so, and shows rows left out apart from rows to fix. No xlsx reader was added: Bumpa's customer export is Excel only, so the wizard asks for CSV (an open question). Fixtures for every source in `tests/books/fixtures/`; `test:books` covers detection, mapping, refunds, currency, dedupe and the PDF reader, and `test:books-server` imports and undoes Shopify orders, Paystack and a bank statement.

**Teen mode on Moments and Notes Life (v0.121.0, 2 Nov 2026)** — The team hub item "young-moments" said teen mode didn't restrict Moments yet. Audience was already mutual follows (v0.83.0); what was open was replies, @mentions and reshares (a reshare put a teen's moment on someone else's ring, for their audience). Now replies and mentions need the teen to follow the person, a teen's moment can't be reshared and older reshares keep to the teen's audience, and mention bells anywhere reach a teen only from people they follow. Notes Life got the same: teens off the Billionaires List except for people they follow back, out of presence both ways (firestore.rules), and unnamed on a stranger's invite list. The rules are pure helpers in `lib/young.ts`, reused by both, so turning 18 with "keep" switched on keeps the same behaviour (`keepRepliesFollowers`, `keepHidden`). Notes Life has no gifting or trading between players, so there was nothing to stop there.

**No Excuses Fund submission timeline (2 Nov 2026)** — The owner registered on the fund's site and asked for the submission timeline as a team hub task with the link, assigned to them. `FUND_SUBMIT_BACKLOG` in `lib/team-seed.ts` (seed `no-excuses-submit-2026-11`, run from `app/api/admin/team/route.ts` like the other seeds) adds five items owned by the founder: the timeline itself (in progress, due 8 Dec), the deck or video (22 Nov), the remaining answers (26 Nov), checking NotesApp works on naapp.tech (29 Nov) and the final read-through and submit (8 Dec). The dates, the questions from the fund's form and a draft answer are in `docs/NO_EXCUSES_APPLICATION.md`, which `docs/FUNDING.md` links. Internal only, so there's no changelog entry.

**Nana operator and Connect NotesApp, agent layer phase 1 (v0.123.0, 2 Nov 2026)** — Built to the three approved mockups (Nana's
inbox, Connect NotesApp, Console → Connected agents) and the owner's decisions of 2 Nov 2026 (`docs/AGENT_LAYER.md`). Built in steps:
pure rules first (`lib/agents/config.ts`, `scopes.ts`, `proposals.ts`, `pairing.ts`, `voice.ts`, `time.ts`, `urls.ts`), where every
number is a setting and publishing, prices and money are fixed in `decide()`; then the server (OAuth 2.1 with PKCE and dynamic
registration, a device flow that is also the MCP tool `connect_account`, grants with scopes, rules, limits and expiry, the MCP server
checking every call and counting it per Lagos day, idempotent proposals with approve, edit, decline, dismiss, undo and expiry, all logged
without content); then Nana's job runner (`/api/cron/agents`: message events queued by `sendMessage`, paid-booking confirmations,
shipping nudges, the Monday summary, metered on the member's Nana allowance with a template fallback); then the screens. The MCP
address everywhere comes from `lib/host.ts` (`mcpOrigin`, `mcpServerUrl`, `familyHost(host, "mcp")`) and the request's host;
`tests/agents/domains.test.ts` fails if any agent-layer file writes a domain in. Reading tools for a connected assistant reuse the
`/api/v1` handlers through an internal marker rather than a second copy of each query. The courier hand-off moved into
`dispatchWithCourier` so an approved "mark shipped" runs the same code as the Orders page. Emulator tests ran on a separate emulator
port (8197) with a temporary config.

**Courses step 3: course plans and limits in Admin → Limits (v0.122.0, 2 Nov 2026)** — Paid courses shipped in v0.55.0 with the plans
hard-coded (`canSellCourses`, `canUploadVideo` in `lib/courses.ts`) and a fixed 30 courses a member (90 an organisation), while
`docs/COURSES.md` had always said these belong in `lib/tiers.ts` and `lib/limits.ts` so an admin can change them. The flags went into
`TierConfig` (`freeCourses`, `paidCourses`, `courseVideoUploads`) as the source of the defaults, and became on/off rows in the existing
limits table rather than a second settings document: one place to edit (Admin → Limits, now with tick boxes for switches), one
server-only document (`serverConfig/limits`), the same 30-second cache, the same "only what differs from the default is saved". Course
counts, PDF storage and video hours are ordinary rows; storage and hours default to 0 = no limit, because there was no cap before and
nobody should lose anything. Usage is counted across every course the owner has (drafts too) only when a cap is set, so the default
costs no extra reads. To make video hours honest, a video lesson now keeps Stream's own length (`videoSeconds`) beside the minutes the
tutor types, and a PDF its size from the bucket (`fileBytes`); older uploads count by their minutes and as 0 bytes. Every message and
the editor, Teach page and pricing page name the plans from the settings (`plansWith`/`onPlans`), so turning a switch off can't leave
copy that promises it.

**Team hub "+ New task" and the rooms relay task (v0.123.1, 2 Nov 2026)** — The owner said there was no way to create a task in the team hub. There was one: a one-line "Add work" row (title, when, people) below the numbers, the Needs you card, Granola and expenses, easy to miss and short of fields. A "+ New task" button now sits first beside the title (`NewTaskForm` in `app/(main)/admin/team/page.tsx`), opening a card with everything an item carries: title, details, due date with Today / In 1 week / In 2 weeks chips (a date also picks the horizon, `horizonForDue` in `lib/team.ts`, the same seven-day window as the board's This week), when, status (To do, Doing, Needs a decision with its question, Blocked with what it's on), departments, people (`PeoplePicker`) and the monthly repeat. It uses the existing `createItem`; `cleanItem` already accepted every field, so the server is unchanged. Items have no link field, so links go in the details, which now render through `components/LinkedText.tsx` (links open in a new tab; React text, never HTML). The quick row stays for one-liners, and each item's Edit already changes title, details, due date, people and the rest. The owner's next task is seeded once as `ROOMS_RELAY_BACKLOG` (seed `rooms-relay-2026-11`): moving audio rooms past 20 listeners with Cloudflare Realtime (Serverless SFU), the dashboard steps for the app ID and token (and the TURN keys while there), and the build. The standing "rooms-relay" signal in `teamSignals` is left as it is. Tests: `test:team` (full create, `horizonForDue`) and `test:team-server` (the full create and the seed).

**Live commission and figures (v0.123.2, 2 Nov 2026)** — The owner reported that booking, bookings and pricing didn't show the commission on sessions, subscriptions and gifts, and that the help hard-wired figures an admin can change. Admin → Pricing saves `platformSettings/pricing`, and `applyPricing` writes it into `TIERS`, `BADGE_PRICE_KOBO` and the rest in place; but only `ensurePricing()` reads the saved copy, and only money paths (checkout, payments, books, Nana's meter) called it. So the pricing page, which rendered `formatPercent(t.sessionAndUnlockCommission…)` straight from `TIERS`, showed whatever its server instance had last loaded (on a fresh instance, the defaults), and pages without `revalidate` (gifts, booking, badges, boost, advertise, store selling, community, logistics, books, organisations, academy) were built once at deploy with the defaults for good. Client components (Rates & payouts, the badge card, boost pages, the course editor, the Academy FAQ) imported the defaults with their bundle. The help built its articles from the same objects without loading anything, and never saw Admin → Limits or the agent settings at all. `/booking` named no rate, `/bookings` none either. The fix keeps the one-source design and adds loading where it was missing: `loadLivePricing()` (never throws, so builds without a database still work) at the top of those pages with `revalidate = 60`; `/api/pricing` (public, the config minus the Nana site ceiling and dollar rate) and `useLivePricing()` to apply it in the browser and re-render; `loadKbLive()` in `lib/kb-server.ts` (pricing, limit overrides, agent settings, each through its existing short cache) passed to `builtInArticles(live)`, with the article cache keyed on those values so an admin's change shows at once. A publisher's own rate comes from `/api/publisher/rates` (`myRates` in `lib/my-rates.ts`: `commissionRateFor(tier, customRates)`, so Enterprise sees its agreed rate) and is shown by `MyCommission` where prices are set and earnings seen; it renders nothing for someone who can't publish, so a booker sees no commission. The pricing row became "Commission: paid sessions, journal subscriptions and gifts to you" (`commissionCell` in `lib/pricing.ts`, testable), with community giving and event tickets named as no-commission, flat-charge. In the articles, admin figures are read live and fixed ones from their constants; `tests/help/live-figures.test.ts` saves a non-default config in a stand-in Firestore, loads it through `getArticles`, checks the new numbers appear and the old ones don't, and scans the article source for literal percentages and naira amounts equal to an admin default (five allowed, each with its reason).

**Accelerators: Alliance, Village Global Velocity, Capital Wings (2 Nov 2026)** — The owner asked for three programmes to be checked on
their own sites and the application material drafted, without applying or contacting anyone. `docs/FUNDING.md` gained §5–§7 and three
rows in its table. Alliance (alliance.xyz, read 2 Nov 2026): USD 400k on a SAFE at a USD 4M post-money valuation with a 1:1 token side
letter, cohort ALL19 from 11 January 2027 with Regular Admission closing 18 November, funding before the cohort possible; the owner's
"USD 400k for up to 7%" doesn't match that price (400k at 4M post is 10%; 7% for 400k is about 5.71M post), and a second "USD 400k
follow-on at seed" appeared on only one of two versions of the page (it runs an A/B test), so it's marked unconfirmed, as are the
entity rule and the form's questions (the form loads them only after an email is entered, so none was entered). Fit is weak to
moderate because NotesApp has no crypto; the section names the one honest stablecoin angle (cross-border creator payouts) and leaves
apply-or-skip as a decision. Village Global Velocity (villageglobal.vc now redirects to villageglobal.com): up to USD 1M, rolling,
pre-seed and any country; the instrument and cap aren't published, and the drafts answer the questions of its live application form.
Capital Wings: an introducer registered in Bahrain with nobody named, no registration number or licence and placeholder legal pages;
the recommendation is not to apply and to share nothing. `ACCELERATORS_BACKLOG` in `lib/team-seed.ts` (seed `accelerators-2026-11`,
run from `app/api/admin/team/route.ts`) adds five founder-owned items: NotesApp Inc and the cap table first (6 Nov), the Alliance
stablecoin pitch (7 Nov; the owner decided on 2 Nov to pitch it) and application (13 Nov), Village Global (20 Nov), and Legal's SAFE,
dilution and stablecoin-licence check before anything is signed (13 Nov). Capital Wings stays a "don't engage" note in FUNDING.md §7. Internal only, so there's no changelog entry.

**Audio rooms on the Cloudflare relay (v0.124.0, 2 Nov 2026)** — Rooms ran phone to phone: the stage in a mesh and every listener fed by
the host's phone, so 20 listeners. The relay mode puts Cloudflare Realtime's Serverless SFU in the middle: the host and each speaker
push their microphone once, and everyone pulls the other stage tracks (the stage is at most 5, so everyone pulls all of it; no
"active speaker" selection was needed). `lib/rooms-relay-server.ts` is the only code that talks to Cloudflare (sessions/new, tracks/new
local with the browser's offer, tracks/new remote with the SFU's offer, renegotiate, tracks/close with force), written from the OpenAPI
file `realtime-api-2024-05-21.yaml` and tested against a stand-in fetch; its errors are worded like the TURN ones in
`lib/calls-server.ts`. The browser keeps one RTCPeerConnection per room and sends each step to `/api/community/rooms` (action
"relay"); `relayStep` in `lib/rooms-server.ts` checks the caller is in the room and on stage before a push, that the track it wants
belongs to a stage member who is sending before a pull, and keeps each person's Cloudflare session id and track in the server-only
`communityRooms/{id}/relay/{uid}` (the room doc says only who is sending, `published`, so a listener can't name someone else's session).
The host moving a speaker off stage cuts their track at Cloudflare server-side, so a demoted speaker can't keep talking. A room keeps
the mode it opened with (`chooseRoomMode`: both keys and the Admin switch); if Cloudflare doesn't answer at start, the room opens phone
to phone with a note to the host, and the failure is recorded in `serverConfig/roomsRelay` for /status. Scale (the coordinator's
point during the build): a Firestore document takes about one write a second, so 500 listeners beating every 20 s into the room doc
would fail. In relay rooms only the stage stays in `joined`; listeners live in `communityRooms/{id}/people/{uid}` (server-written,
readable only by that person), their heartbeat goes there, the room doc carries a `listening` count re-counted at most every 15 s
(a transaction claims each window; a count() aggregation does the counting), moving on or off stage moves the person between the two,
the screen shows the count and a paged "People here" list, and the chat goes through the server with slow mode past a setting (the
rules refuse a browser's own chat write in a relay room). The settings (relay switch, 500 / 20 listeners, slow mode above 200, 10 s)
follow the Nana-and-agents pattern (`serverConfig/rooms`, 30-second cache, an "Audio rooms" section in Admin → Limits), not the
per-plan table, because they're the same for every plan. Every figure people read (the help, `/community/audio-rooms` and the events
page, course live classes, the Start a room form, Nana's prompt) now comes from the settings (`roomFigures`), and `/api/limits` serves
them to client pages. The Team hub reminder now reads "rooms run phone to phone … switches on when the keys are set" and goes once they
are; /status gained "Audio rooms relay". Emulator and rules tests ran from a temporary copy on port 8209.

**Live mode in audio rooms (v0.126.0, 3 Nov 2026)** — Step 2a of the owner's live plan, on top of the Cloudflare relay (v0.124.0).
The owner's decisions: the host (and speakers if the host allows) turns video on and off during a relay room, as a second track
through the relay capped at 480p, about 600 kbps and 24 fps; off goes back to audio without reconnecting; while it's off everyone sees
the host's poster (an upload, the profile picture or the challenge art; a picture, never video, never counted); viewers get Audio only,
on by default on slow connections and remembered per device; each live has a video-minutes budget (15 by default) counted by the
server, with a 30-second grace before video turns off; and the host is prompted when listeners drop ("Try 2 minutes of video?") or a
burst runs long ("Back to audio to keep your video minutes."). Every number is a setting in a new Live mode group under Admin → Limits
→ Audio rooms, quoted live by the help and /community/audio-rooms. Design: the room doc is read by everyone in the room, so it gains
only who has a camera up (`videoOn`), `stageVideo`, the poster and the host's booking flag; the minutes, the open cameras, the listener
samples and the prompt times live in a server-only `live/state` doc behind a handful of functions in `lib/rooms-live-server.ts`, so the
parallel step 2b (chat and live signals on a Durable Object) can change the transport. Minutes are counted per camera from idempotent
on/off events (a second on keeps the first start, an off for a camera that isn't up changes nothing); the samples ride on the
existing 15-second recount, so the drop prompt costs one small write per window. The host's minutes and prompts come back on their
own beat, so no listener read is added. Enforcement is server-side: a camera is refused before Cloudflare hears of it once the minutes
are used, and after the grace the next stage beat cuts every camera at Cloudflare. The relay listener ceiling went to 10,000 (default
500) after checking nothing writes per listener. Rooms are community-scoped, so teen mode's follower rules have nothing to add here.
Emulator and rules tests ran from a temporary config on port 8213.

**Pricing table without repeats (v0.124.2, 2 Nov 2026)** — The owner asked to take out repetitions in the /pricing compare table (giving's charges the same on all five plans, paying what you owe online the same on the four publishing plans, voice notes and calls the same everywhere, and pairs of plans with the same answer). `mergeCells` in `lib/pricing.ts` groups neighbouring cells with identical text into one cell with `colSpan`, centred; it runs on the live text every render, so merges follow Admin → Pricing and Limits. Test in `tests/pricing/pricing.test.ts`.

**Calls: earpiece for voice, speaker for video, and a Sound picker (v0.124.3, 2 Nov 2026)** — The owner reported that one-to-one voice
calls played through the loudspeaker; only video should, and people should be able to choose the sound's input and output like the
front/back camera. Why it happened: on iPhone, WebKit plays a page that has the microphone open through the loudspeaker unless the page
sets `navigator.audioSession.type = "play-and-record"` (Safari 16.4+), and Notes Life's game sound sets "playback"; on Android, Chrome
chooses the call route from the microphone that was opened, and for "default" it picks a wired headset, then USB, then Bluetooth, then
the speakerphone, never the earpiece (Chromium `CommunicationDeviceSelector.java`). Chrome's microphone list on Android holds the routes
by name ("Headset earpiece", "Speakerphone", "Wired headset", "Bluetooth headset", "USB audio"), and its speaker list only "default",
so `setSinkId` can't move a call there; opening the "Headset earpiece" microphone (with echo cancellation, which switches Android to call
mode) does. Also, a 1:1 video call attached the other person's stream to an unmuted `<video>` as well as the `<audio>`, so the voice
played twice. `lib/call-audio.ts` holds the rules (platform, device labels, the choices each platform allows, which route to use:
picked in this call > a headset that's there unless the remembered choice is a headset > remembered > earpiece for voice, speaker for
video), and `components/calls/useCallAudio.ts` applies them in both call screens: the iPhone audio session set before the microphone
opens and restored after, Android routes and computer microphones swapped in with `RTCRtpSender.replaceTrack` (no reconnect), computer
speakers by `setSinkId` on every remote `<audio>` (group video tiles now play sound through a hidden `<audio>` too), and the list
reloaded on `devicechange`. The Sound button shows only where there's a real choice; iPad has no earpiece, and on iPhone AirPods and
Bluetooth are chosen in Control Centre. Narrow phones get slightly smaller call buttons so five fit in a row. Tests: `test:calls`.

**API image uploads (v0.125.0, 3 Nov 2026)** — Enterprise partners publishing through the API had no way to add images, so
partner sites fell back to their own image hosts (Precheks' Cloudinary preset had gone). New `POST /api/v1/uploads`
(`app/api/v1/uploads/route.ts`, scope `write:posts`, behind the same `v1()` key, API-access and plan check as every v1 route)
returns a presigned R2 PUT URL (5 minutes) and the public URL, with the editor's rules from `lib/upload-rules.ts` (images
only, 10 MB). Files go under `api/<uid>/`. Documented in `lib/api-docs.ts` (the /docs page); `/docs`, `/organisations`, the
Console scope label, the roadmap, the API help article and README say so.

**Live chat and signals for big audio rooms on a Durable Object (v0.127.0, 3 Nov 2026)** — Step 2b of the rooms plan. A relay room's
Firestore chat costs one read per person per message, so a 10,000-listener room can't afford a live read of it. Each relay room opened
while `NEXT_PUBLIC_LIVE_ROOMS_URL` and `LIVE_ROOMS_SECRET` are set (`edge: true` on the room doc; a room keeps what it opened with) gets
one Cloudflare Durable Object (`workers/live-rooms`, its own package.json, tsconfig and wrangler.toml; excluded from the app's
tsconfig) holding every socket through the Hibernation API, so a quiet room bills nothing. Chat, the live listener count (distinct
people, not tabs, broadcast at most every 2 s), raised hands, stage moves and a video on/off signal go over the socket. Trust: the
socket needs a 10-minute HMAC-SHA256 token (`lib/live-token.ts`, pure WebCrypto, imported by both sides) minted only for someone the
room already let in; the role can change only by our server's signed push (`role` after `setSpeaker`), which also overrides an older
token on reconnect; moderators come from the community role at mint time. Slow mode, the rate limits (a token bucket per connection,
kept in the socket's attachment so it survives hibernation) and the size limit are enforced at the edge; the host can now switch slow
mode on or off (or leave it automatic, from the existing settings, pushed to rooms at creation and when an admin saves them).
Firestore stays the record: the object batches the chat (3 s or 50 messages), removals and bans to `/api/community/rooms/edge` (signed
over the exact body, 5-minute clock window), which writes `communityRooms/{id}/chat` with the object's ids (same shape as
`sendRoomChat`'s, so a removal through either side finds it) and the room doc's count at most every 15 s plus a 45 s keepalive;
`recount` stands aside while the edge reports (`edgeFresh`, 45 s) and the cap takes the higher count. Messages sent through the server
(the fallback) are forwarded to the object to broadcast, not batched back. A failed batch stays in the object's storage and retries
with backoff (5 s up to 2 min); the end op closes every socket, sends the final batch with the peak (kept in `edge/state.finalPeak`)
and clears the object, which then refuses old tokens. The client side is one hook, `components/community/useLiveChannel.ts`, so the
room screen only swaps its chat source, count and hands (step 2a edits the same component in parallel); after three failed connects
it polls Firestore for new chat every 10 s and sends through the server. Deploy: `.github/workflows/deploy-live-rooms.yml`
(cloudflare/wrangler-action, skips green without the two repository secrets) or `npx wrangler deploy`. Tested without Cloudflare: the
object against in-memory fakes (including a second instance on the same state as the "woken" object) and end to end against the
Firestore emulator with our server's code on both sides.

Second round (same release, after merging step 2a): listeners in rooms on the worker no longer heartbeat their people/ doc. The worker
reports each person's sessions (first tab in, last tab out, deduplicated by an "o:<uid>" mark in the object's storage) in the signed
batches; our server sets people/`edgeIn` and adds the time up per person in `listenTime/{uid}` (one write per person per batch, never
per heartbeat), closing anything still open when the room ends. Presence for those listeners is `edgeIn` while the worker reports
(`listenerPresent`, 150 s), so tokens, pulls, Bring up and People here keep working without heartbeats, and a dead worker puts
everyone back on heartbeats through the client's fallback. The exact count goes to `edge/state` every 15 s (the cap) and the room doc
only once a minute, since everyone reads it; Live mode's `noteListenerSample` now runs on the worker's counts. Raised hands are kept in
`edge/state` too and come back on the host's beat; chat mutes can be undone; camera on/off over the socket is told by our server from
`markVideoOn`/`markVideoOff` instead of trusted from the browser. /status gained "Live room chat" (a signed ping proves both secrets
match). The room doc is still a live read for everyone in the room (the stage and cameras drive the pulls); moving that onto the socket
was left for a follow-up because it means reworking the pull logic step 2a just built.

**Live recording and replays (v0.128.0, 2 Nov 2026, step 2c of lives; off until the recorder is set up)** — The decided rule ("Recording for safety review, with the host's consent … Kept 30 days, then deleted unless the host publishes the
replay") and the owner's choices of 2 November: the host switches recording on before going live (off by default; Admin can force it
for safety later), everyone is told before they use a microphone, speakers agree with one tap, the recorder runs on our servers and
never on a phone, recordings are server-only and deleted after the keep days unless published, and the host can publish a replay.
Later the same day the owner changed one thing: **a published replay is not a journal post by default**. It shows in the host's Media
area and on Explore and Trending; only "Share to Journal" makes a journal post (a draft with the transcript and Nana's summary).

Why a recorder service and not the host's browser: a recording must not depend on the host's phone staying awake, and must include
what the host can't record about themselves (the whole stage). The Cloudflare relay (v0.124.0) already lets anyone in the room pull the
stage's tracks, so the recorder is just another receive-only participant: a hidden page in our own app
(`/rooms/record/[id]?token=…`) opened by headless Chromium in a small Node service (`services/room-recorder`, Playwright, a
Dockerfile, deployed on Cloud Run with Google Cloud credits: `docs/RECORDER.md`). Using our own page means the relay code, the mixing
and MediaRecorder are ordinary browser code we can change with the app, and the service stays about 150 lines. The page's token is
signed with a key derived from `RECORDER_SECRET`, names one room and one recording, and only allows pull/answer/close (the server
refuses push); requests between the app and the service carry an HMAC over the body hash (`lib/recorder-sign.ts`, mirrored in
`services/room-recorder/sign.mjs`, checked against each other in the tests).

Storage: chunks arrive about every 10 seconds per file, far below R2's 5 MiB minimum part size, and a serverless function can't keep a
buffer between requests, so each chunk is written as a small object and joined into a part once 5 MiB have arrived; finalize sends the
rest as the last part. Nothing is lost if the recorder dies: the cron finishes a recording from what arrived. Two files are recorded:
`stage` (a canvas picture with the mixed sound: the host's video track when one arrives, else the room's poster, else a title card) and
`audio` (sound only, small enough for speech to text). Replays copy the stage file to Cloudflare Stream (copy from a signed link) so
both audio-only and video replays stream with the same signed-playback rule as course videos.

Transcripts: the only speech-to-text in the codebase is NKENNEAi (Kiswahili voice notes), with a 25 MB file limit, so transcription is
a pluggable step (`Transcriber` in `lib/live-recording-server.ts`) that is off until `REPLAY_TRANSCRIBE` names a provider; Nana's
summary needs the transcript. Teen mode: a host or a speaker in teen mode keeps the replay inside the community and off every list
(`audienceFor`). Settings follow the rooms pattern (`serverConfig/recording`, a 30-second cache, its own section in Admin → Limits so
the audio room settings stay untouched for parallel work), with two plan switches in the limits table for who can record and publish.
Merged with 2a (Live mode) on the same day: the recorder pulls each camera that's up as a video track and draws the poster while every camera is off; a speaker's camera in a recorded room waits for their agreement like their microphone; the recorder is never a listener (no people/ doc), so it's in no count and costs no video minutes. Emulator and rules tests ran from temporary copies on ports 8217, 8218 and 8227.
**Owner set-up guide (docs, 3 Nov 2026)** — The owner steps for the recent features were spread across HANDOVER items 91 to 101 and
the pending branches' notes. `docs/OWNER_SETUP.md` gathers them in one place, in order, for a non-developer: one `firebase deploy
--only firestore` for every pending rule (run again after each merge) and the three TTL policies not yet declared in
`firestore.indexes.json` (`agentProposals.purgeAt`, `agentUsage.expireAt`, `agentEvents.expireAt`); the Cloudflare Realtime SFU app
and TURN key; the live rooms worker (Workers Paid, the API token, GitHub secrets, the workflow, `LIVE_ROOMS_SECRET`,
`NEXT_PUBLIC_LIVE_ROOMS_URL`); the Cloud Run recorder (APIs, Secret Manager with the accessor role, the deploy command, `RECORDER_URL`
/ `RECORDER_SECRET`); Stream; the cron-job.org agents job; `mcp.` authorised domains; optional transcripts; the counsel list; a
testing checklist with the /status rows to expect; costs only from our docs or marked to verify; and troubleshooting quoting the
code's own messages. Internal doc: no changelog entry. HANDOVER and README point to it.
**Media, phase M1 (v0.129.0, 3 Nov 2026)** — The owner approved the Media mockups (`docs/MEDIA.md`) and decided: Media is a tab on
the public profile (Notes · Media · Store · Courses, with its own count; the phone tab bar is unchanged), and `/u/{username}/media`
is that tab as a page (`ProfilePageClient` with `initialTab="media"`). The creator's grid (`components/media/CreatorMedia.tsx`):
their videos and pictures, the past profile pictures as an album, the site kit's pictures shown by default, Lives & replays, and
pinned Moments and pinned posts at the top; a tile with no picture shows the African pattern (`na-pattern`). Data: `mediaPosts`
(server-only like `moments`; read through `GET /api/media/u/{username}`, which applies the audience, teen mode and blocks for the
viewer, signed in or not). Every post already carries M2's counters (`commentsCount`, `reactions`, `reactionsCount`, `giftsTotal`,
`giftsCount`, `sharesCount`) at zero. Posting (`/profile/media`, `components/media/MediaStudio.tsx`): pictures through
`/api/upload` purpose `media` (WebP in the browser, `media/{uid}/`, then the post checks each object exists in that folder, its
size and its first bytes); video through Cloudflare Stream direct creator upload with public playback and the plan's longest video as
`maxDurationSeconds` (`createPublicDirectUpload` in `lib/stream.ts`). Plan usage is one document (`mediaUsage/{uid}`: the ISO week's
videos, the Lagos day's picture posts, bytes) changed in transactions; a video that Stream rejects, that comes out longer than the plan
allows, or that never arrives within a day is marked rejected, removed from Stream and its slot and bytes given back (`refreshVideo`,
run when the studio opens and by the cron). Admin → Limits gets a Media group (`mediaVideosPerWeek` = `VIDEO_WEEKLY_LIMIT`,
`mediaVideoMaxSeconds`, `mediaPicturePostsPerDay`, `mediaStorageGB`, 0 = no limit); the pricing table's Media row and the `media`
help article read them live (`tests/help/live-figures.test.ts` checks a changed set). Audience: everyone / followers / subscribers
(an active `subscriptions/{uid}_{username}`); teen mode (`hearsOnlyFromFollowed`) overrides it with `teenAudience` (mutual followers,
never signed out), forces downloads, shares and gifts off, and refuses @mentions of a teen from people they don't follow (the Moments
rule; `mayCommentOnMedia` is exported for M2's comments). Watermarked downloads (default off): `GET /api/media/posts/{id}/download?i=`
checks the post is visible to the viewer, allowed, not a teen's and a picture post, then `lib/media-watermark.tsx` decodes the original
with Next's own WebAssembly codecs (`next/dist/server/lib/squoosh/impl`, as `lib/cover-render.tsx` does; its `ImageData.data` copies
the pixels on every read, so they are read once), draws a pill with the "na" mark, @username and "NotesApp" with `next/og`, blends it
bottom right and returns a JPEG; the original is never sent. Video downloads are not in M1: Stream's watermark profiles are burned into
every rendition at upload and can't be added to an existing video, so a watermarked download needs a second copy
(`POST /stream/copy` with `watermark: { uid }`, then `POST /stream/{uid}/downloads`), which doubles storage; left for M2 with the
owner's say on cost. Site pictures (`sitePicturesOf`): cover, top banner, gallery and services (sections that are on), each once, with
a stable id from its address so a Hide switch survives reordering; `mediaSettings/{uid}` holds the hidden ids, "hide all" and the album
switch. Profile picture history already existed (`profilePictures`, recorded when the browser reports a change); `profileAlbum` now also
records the picture in use on the server whenever Media reads it, so a missed change is caught. Pinned Moments: `pinMoment` (owner,
up to 10) removes the TTL field, `sweepExpiredMoments` passes pinned ones by (paging past them so they can't stall it), `loadActive`
and `listViewers` accept a pinned moment past its time, the ring (`listForOwner`) still shows live ones only, a reshare of an expired
pinned moment is refused, and unpinning one whose time is up deletes it at once; the viewer has 📌 Pin / Unpin. Lives & replays read
`replaysFor` (`lib/media-replays.ts`), which returns none until PR #256's replays land. Account deletion removes Media posts, their
files and Stream videos. Tests: `test:media` (rules, limits, watermark on JPEG and WebP), `test:media-server` (emulator: uploads,
limits, Stream processing and rejection, audiences, blocks, teen rules, downloads, site pictures, the album, pinned posts and Moments
past expiry, deletion), the rules test (all four collections client-proof), all in CI. Not in M1: the `/media` feed, comments,
reactions, gifts, shares and reports of Media posts, the automatic safety check, lives (phases M2 to M5 in `docs/MEDIA.md`).

**Chief of Staff in Team access (team hub, 3 Nov 2026)** — The owner asked for the Chief of Staff to assign new team members to any
department and move existing ones, as there is no HR team yet, but never themselves. A `cos: true` custom claim on an admin
(`lib/admin-access.ts`: `isChiefOfStaff`, `canManageTeam`, the new `"team"` need for /admin/access, "Chief of Staff" in `roleLabel`);
`changeAccess` in `lib/admin-access-server.ts` lets the Chief of Staff add, move and remove admins but refuses their own access, any super
admin, appointing one, and naming or changing a Chief of Staff (owner only; a non-owner super admin can't change the Chief of Staff either).
Team access shows the role and, for the owner, a Chief of Staff tick on an admin's row. Test: `npm run test:access` (emulators).

**Careers (v0.131.0); Nana-HR and the staff library (team hub), 3 Nov 2026** — The owner approved the Nana-HR spec and asked for the careers page
with five seeded vacancies (CMO, User Acquisition Lead, Growth & partnerships team lead, Customer care team lead, Trust & safety team
lead), every SOP, brief and the handbook seeded where it belongs, and Nana-HR drafting new hires' documents from the Chief of Staff's
templates. Built on `push/cos-departments`. Library: `body`, `depts`, `seedKey`/`seedHash` on `staffDocs` (`lib/staff-ops.ts`);
`content/staff-library/*.md` (exported from the approved docs) and the Engineering Guide become `lib/staff-library-content.ts`
(`node scripts/staff-library-content.mjs`); `lib/staff-library-seed.ts` seeds or refreshes them once per content version (fixed ids,
a changed text bumps the version and clears acknowledgements); the library reads a document (`?read=`, remark + remark-gfm + remark-html,
sanitised) and counts the open. New department `executive` (Executive office). Nana-HR: `lib/nana-hr-server.ts` (rules, the library
the person may open, their own week, leave and pay basis) passed to `chat()` as `hr` (a cached system block), NanaPanel context "hr",
`/admin/team/hr`. Careers: `lib/careers.ts` (rules, seed roles), `lib/careers-server.ts` (public roles, apply once per role, the board
for super admins and the Chief of Staff, open/close by super admins, applicants told at interview, offer and decline, a 6-month TTL
`purgeAt` from closing, Nana-HR's screening summary without the applicant's name or email, drafts), `lib/hr-drafts.ts` (the offer
letter, option grant and announcement templates from the owner's documents, personal details removed), `/careers`, `/careers/[id]`,
`/api/public/careers`, `/api/careers/apply`, `/api/admin/hr`. Server-only rules for `careerRoles`, `careerApplications`, `hrDrafts`,
`staffMeta`. Tests: `npm run test:hr` (the rules, then the emulator) and a rules test.

**Passkeys (v0.132.0, 3 Nov 2026)** — The owner asked for passkeys or security keys for all users, usable at the team hub too. WebAuthn
with `@simplewebauthn/server` and `/browser` (v14): `lib/passkeys.ts` (pure: the RP ID is the domain family's root from `lib/host.ts`, so
a passkey made on www.naapp.tech works across app., life. and prep.naapp.tech; members' own domains get none; allowed origins; names),
`lib/passkeys-server.ts` (registration and sign-in ceremonies; one-time challenges in `passkeyChallenges` with a 5-minute TTL on
`expireAt`; credentials in `passkeys/{credentialId}`; sign-in ends in a Firebase custom token, so custom claims such as staff access
apply as with a password), `/api/passkeys` (list, rename, remove), `/api/passkeys/register` and `/api/passkeys/login` (two steps each),
`lib/passkeys-client.ts`, `components/PasskeySignIn.tsx` (the sign-in form and Staff login) and `components/PasskeySettings.tsx`
(Account settings). Both collections server-only in `firestore.rules`; erasing an account removes its passkeys. Tests:
`npm run test:passkeys` (the rules, then a full ceremony against the emulators with a software P-256 authenticator) and a rules test.

## Help backfill from Nana's unanswered questions (built 3 November 2026)

Nana's "Couldn't answer" list showed questions the help centre either didn't cover or covered under other words. New articles:
`post-a-moment` (moments are what other apps call a status or story, and a moment never changes your profile picture),
`verify-your-email` (the yellow bar's Resend link, the 60-second wait, and "I've verified"; not the same as the verified badge),
`nana-suggestions-on-forms` (swipe or ✕ to remove a suggestion, Not now to hide the box), `currency-and-exchange-rates` (everything
is in naira; Nana gives no exchange rates), and the staff-only `hub-new-task`. Search now folds status/story into "moment",
dp/photo/pic/avatar into "picture" and dollar/usd/forex/exchange into "currency". A short follow-up question is searched on its own
before being joined with the earlier question, so "what about mcp?" after a profile picture question finds the MCP article. The
Add item category suggestions gained the **Not now** button the topic and course-line boxes already had.
**Animated gifts and daily gift targets (v0.133.0, 3 Nov 2026)** — Owner decisions of 3 Nov 2026: gifts in lives and in Media keep
the same 7-day hold and commission; a catalogue of named animated gifts with big values; and a daily gift target that pins creators
at the top of Trending and Explore. The catalogue lives in `lib/gift-catalogue.ts` (pure, client-safe): ten drawings fixed in code
(`GIFT_MOTIFS`), each with a name, a price and on/off that admins edit, in the order they choose, in Admin → Pricing → Gifts. It is
one more key (`gifts`) of the pricing config, so it uses the existing save, log, `ensurePricing` and `/api/pricing` path; a config
saved before keeps the defaults, and a drawing left out of an older form is kept, switched off. `describeChanges` now also logs
booleans (switching a gift off was invisible before). The drawings (`components/GiftArt.tsx`) are inline SVG moved by CSS
transforms and opacity only, a few kilobytes in all, still when the viewer prefers reduced motion; sound is a short chime made with
Web Audio, off unless the viewer turns it on. Sending one is an ordinary gift: `giftId` on the gift checkout, priced on the server
from the catalogue, with the verified-sender rule above `UNVERIFIED_GIFT_CAP_KOBO` (the ✔ worked out as `hasVerifiedBadge` does,
plus gold, without importing `lib/users.ts`, which loads the browser SDK). The receiver's day (Lagos is UTC+1 all year, so the day
is the UTC date an hour on) is updated in the payment's own transaction in `giftDaily/{day}_{uid}`: gross, after commission (each
co-author's share at their own rate), the number of gifts, up to 100 distinct sender ids and when the target was first reached; a
gift to yourself never counts. There was no linked-account check to reuse (same device, bank or phone), so only distinct accounts
are counted, and the admin page says so. The shelf orders today's totals that reach the target under the settings in force, most
first, a tie to whoever reached it first, caches the list a minute in `statCache`, and filters protected members per viewer
(`keptOffLists` from `lib/young.ts`, shown to followers and themselves only). Everyone signed in on a member's page sees an
animated gift play as it arrives (`giftShows/{uid}`, `GiftShowWatcher`), the receiver sees it in the bell, and the live room will
call `playGift()` when the live chat edge lands. The gift sheet was rebuilt to the media mockup (gift grid, message, anonymous,
NotesApp Credit or card). The help article "Gifts", /gifts and the /pricing gifts row read the figures live; `tests/help/live-figures.test.ts`
saves a changed catalogue and target and checks the help shows them. Tests: `test:gifts` (catalogue checks, saving with pricing,
prices and the verified rule, Lagos midnight, target and distinct senders, shelf order), `test:gifts-server` (an animated gift paid
from the wallet → ledger, daily total, page show, bell → target with three senders → shelf, teen only for followers), the rules
test (`giftDaily` server-only, `giftShows` signed-in read) run from a temporary copy on port 8241.

**Gifts, second pass: the owner's 14 gifts, VIP gifts and their commission (v0.133.0, 3 Nov 2026)** — The owner replaced the ten-gift
catalogue with fourteen (six premium, ₦200 to ₦20,000; eight VIP, ₦25,000 to ₦1,000,000, verified senders only) and asked that each
"plays full screen with a mix of some or all of rays, stars, fireworks, sounds and confetti", that each VIP gift be announced
sitewide with a link to join the live, and that #NotesApp take an extra 10% (premium) or 20% (VIP) **of the normal commission rate**.
Four new drawings (Garden Egg, Circova Champagne, Argungu Fishing, Ijele Masquerade), Zobo redrawn as a bottle and Jollof as a plate.
Effects are a fixed list per drawing (`MOTIF_EFFECTS`) so admins can rename and reprice without breaking a design; the overlay draws
them in CSS only (rays a conic gradient, stars text glyphs, fireworks 14 dots per burst flying out of a rotated wrapper, confetti
falling bits) and the sound is made with Web Audio (a two-pitch drum for the Talking Drum, a fanfare for VIP gifts, noise crackles
for fireworks), still only for viewers who switched gift sounds on. "VIP" is one admin line (`grand.fromKobo`, default ₦25,000) that
decides the verified-sender rule, the longer play, the announcement and the higher uplift, so they can't drift apart; the ₦20,000
cap for unverified senders still applies under it. The announcement is one public document (`giftBursts/latest`) that every open
page listens to: cheaper than a fan-out and enough at the rate VIP gifts arrive; the banner checks the link is a path on our site.
The uplift is fixed on the payment at checkout, so a later Admin change never re-prices a gift already paid. Tests: `test:gifts`
(catalogue, effects, VIP line, uplift maths with the owner's 8% example), `test:gifts-server` (the announcement: page link, live
link while the live is on, page link once it ends, never for a teen, anonymous kept, switched off), rules (`giftBursts`), `test:help`.

**Calls reconnect after a network change (v0.136.0)** — The owner asked for calls to use WebRTC first and switch to the relay when the
network has trouble. Before, a mid-call "disconnected" waited 10 seconds and ended the call, with no ICE restart. Now `lib/ice-recovery.ts`
(pure: the restart schedule, who restarts, the restart offer and answer, candidates matched to their description by ICE username fragment)
and `components/calls/ice-recovery-client.ts` (the browser side, one per connection) restart ICE through the existing Firestore signalling
(`restart` / `restartAnswer` on `calls/{id}` and on each group call link, rules for only the two people, and for groups only the smaller
uid restarts): two direct restarts, then one through the TURN relay when it's configured, and the call ends under 30 seconds after the drop
if nothing works. "Reconnecting…" shows in the call (and on a group call tile). The safety code is recomputed after a reconnect. Help article
and roadmap updated. Tests: `npm run test:calls` and a rules test; not yet tried on real phones and networks.

**Staff test pass (3 Nov 2026, staff only, no version)** — The owner asked for staff and team accounts to skip the live limits, with a switch
for super admins, so live rooms can be tested properly before challenge time. `lib/staff-pass.ts` (pure: on only with an end ahead, 7 days by
default and 30 at most; the hard listener ceiling; the video budget and longest recording on the pass) and `lib/staff-pass-server.ts`
(`serverConfig/staffPass` behind a 30-second cache, `hasStaffPass` from `isTeamMember`, changes logged to `staffPassLog`). Wired into
`lib/rooms-server.ts` (join cap, rooms started on the pass carry `staffPass`, video budget through `liveSettingsFor`/`hostLiveFor`) and
`lib/live-recording-server.ts` (plan switches for recording and replays, the longest recording). Admin → Limits has the panel for super
admins, the admin area a strip while it's on, and the host's screen says "Staff test pass: video minutes aren't counted". Safety rules
are untouched. Tests: `npm run test:limits`, `npm run test:rooms-server` and a rules test.
**Watermarked video downloads for Media (v0.134.0, 3 Nov 2026)** — The owner said yes to video downloads, "emphasis on TRANSPARENT
watermark". Stream can only burn a watermark in when a video is uploaded or copied, and it then shows in playback too, so the video
people watch stays as it is and downloads come from a second, marked copy: Stream makes an MP4 of the original (the only thing its
copy-from-link can fetch), copies it with a watermark profile, the original's MP4 is deleted, and MP4 downloads are switched on for the
copy only, which keeps signed links on (an hour-long `downloadable` token per download). The mark is a transparent PNG drawn with next/og
(the "na" square, @username, NotesApp, white with a soft dark edge, no backing) and Stream applies the opacity: 40% by default and
capped at 70% so it never turns solid. Stream's profile is one fixed image, so @username on the video means one profile per creator
(`mediaWatermarks/{uid}`), remade when the username or the admin's look changes. The steps are a pure function (`nextDlStep`) run from
the studio, the download button and the existing cron job, so no webhook is needed; any error or a day without finishing removes what
was made and gives the bytes back. The copy's bytes count in Media storage (the owner was told it roughly doubles a downloadable
video). Tests: `test:media` (the look, the steps, the signed link, the PNG's transparent corner), `test:media-server` (a fake Stream
through every step, storage, failure, a full store, a new look, deletion, teens), rules. Not run against real Stream.

**Fan levels and Premium / VIP / VVIP subscriptions (v0.135.0, 3 Nov 2026)** — The owner asked for three subscription categories
(VVIP ₦10,000–₦500,000, VIP ₦5,000–₦200,000, Premium ₦1,000–₦100,000 a month; #NotesApp takes the rate plus 20% / 10% of it on
VVIP / VIP, "like in gifts"), a fan level built from subscribing, gifting, sharing, reactions and comments with Top Fan badges for
#1–99 that show wherever the fan comments in the creator's space, subscriber badges (🏆 VVIP, 🛡 Army, 🌄 Starter) and live
entrances for the top three (yacht or private jet with VVIP, SUV or sports car, e-bike or bicycle). The mockups were approved with
the open details chosen as: creators price each tier within the range, each tier includes the ones below, existing subscribers are
Premium, points are all-time (1 per ₦100 paid; share 10, comment 3, reaction 1, with daily caps 5 / 10 / 20 so they can't be farmed),
the fan picks their vehicle, and the creator can hide the list. Design: tiers sit beside the old single subscription fields
(`subscription.tiers`, the old ones mirroring Premium) so every older reader keeps working and no data migration is needed; a tier
is a separate Paystack plan, so renewals find the record by plan code as before and keep the tier's commission share. A tier change
can't be prorated through a Paystack plan charge, so it starts the new tier now at full price and carries the days left on the old
one, then stops the old plan's subscription on Paystack. Points live in one server-only document per (creator, fan) with today's
counts in it, so a cap check and the add are one transaction; the top 99 are one indexed query cached a minute per server, and the
badges for a whole comment thread are one request. Live entrances reuse the room doc everyone already reads (one `entrance` field,
the latest only) rather than a new channel. Teen mode: teens show on lists only to their followers and a teen creator's list is
hidden. Tests: `test:fans` (ranges, the owner's 8% example, old settings, audiences, badges, bands, vehicles), `test:fans-server`
(caps, self, top list, badges, hidden list, teens, fan level, vehicles, entrances, comment and reaction points through the real code,
admin settings), rules, `test:help` live figures.

**Media video uploads: an honest message when Cloudflare Stream refuses (v0.136.1, 4 Nov 2026)** — The owner's upload of a 10-second,
14 MB video to Media failed with "We're at capacity right now" (HTTP 503 from `/api/media/video`). That text belongs to Firestore's
daily quota (`lib/api-errors.ts` matched any message containing "quota"), but the request had passed every check of our own and failed
at Cloudflare Stream's `direct_upload`, whose refusal mentions storage or quota when the account's Stream storage is used up or Stream
isn't subscribed. `lib/stream.ts` now throws a `StreamError` ("Cloudflare Stream: …", with Stream's status and code), the quota rule
only matches Firestore's `RESOURCE_EXHAUSTED` or a quota message that isn't Stream's, and the Media routes answer a Stream refusal with
what happened ("our video storage is full… pictures still work") and record it in /admin/errors, which alerts the team. The fix for the
owner's case is on Cloudflare: Stream → plan and storage (minutes stored), since each direct upload reserves the plan's longest Media
video against the account's storage. Test: `test:media`.

## Printed QR codes that scan (v0.136.2, built 4 November 2026)

A receipt saved as PDF on an Android phone showed its QR code as faint pink stripes, though the page on screen was fine. The `qrcode`
package draws dark modules as 1-unit-wide stroked lines; phone print engines and PDF viewers can draw those thinner than a module, leaving
white gaps between rows. `lib/certificate-qr.ts` now builds the SVG itself from the QR matrix, one filled rectangle per run of dark modules
in a row, with `print-color-adjust: exact`. A pixel comparison against the old SVG matched all 1,521 modules of a receipt link. Receipts
and certificates share this helper, so both are fixed; tickets and Cardtap top-ups use PNG and were never affected.

## Anya smart glasses page (v0.137.0, built 4 November 2026)

The owner adopted Anya ("eye" in Igbo) for NotesApp's own Qualcomm-based glasses: Anya Display, Anya Nana and Anya Audio. /anya is a
coming-soon page with the owner's launch artwork as its hero, the three models, what Display does, a comparison table that lists only
decided features, and one action: register interest, which opens the contact form on the new **anya** lead topic with a starter
message. No prices, specifications or dates are shown until they are decided. The names are listed as trademarks on /brand.
**Sign in with Google and LinkedIn (v0.138.0, 4 Nov 2026)** — The owner switched on Google in Firebase Authentication and asked for
accounts made with Google and, if possible, LinkedIn, and for existing members to link both like passkeys. Google: Firebase's
`GoogleAuthProvider` (a pop-up; a redirect in in-app browsers or when the pop-up is blocked; optional `/__/auth` on our own addresses
through `next.config.js` and `NEXT_PUBLIC_FIREBASE_AUTH_ON_SITE`), then `/api/auth/google` records the link in `authLinks` or, when
Google landed on an account that already existed, takes it off again (no silent merge); `auth/account-exists-with-different-credential`
keeps Google's credential and links it right after the password sign-in. LinkedIn ("Sign In with LinkedIn using OpenID Connect", the
publishing app unless `LINKEDIN_LOGIN_CLIENT_ID/SECRET`): `/api/auth/linkedin/start` (state, nonce and a browser-binding cookie, kept in
`authStates` for 10 minutes) → LinkedIn → `/api/auth/linkedin/callback` on the www. address of the visitor's domain family (state once
only, code exchanged, ID token checked in `lib/social-oidc.ts` against LinkedIn's JWKS) → back to the page with a one-time ticket in the
fragment → `/api/auth/linkedin/finish` (same browser, same address) signs in with a custom token (staff claims kept), makes a new account
(confirmed email only), refuses an email that has an account, or links (fresh ID token). First-time accounts finish in `SignupFlow`
(`completeUser`: username, Terms and age line, work, journals). Account settings → Sign-in methods (`components/SignInMethods.tsx`,
`/api/auth/methods`); never the last way in (also for passkeys); every link and unlink in `authAudit`; an email when a method is linked.
New collections server-only; export and erase cover them. Tests: `npm run test:social-signin` (the rules and OIDC checks with a stand-in
JWKS, then Firestore and Auth emulators), the rules test, `test:passkeys`.


## Boosts and adverts refund their undelivered share by themselves (v0.138.1, built 5 November 2026)

The owner's Promotion tab showed a ₦12,500 advert (Starter: 5,000 impressions over 30 days) as "Completed" with 258 seen and the full
₦12,500 spent. Ad campaigns are marked completed lazily when their window ends (`lib/ads-server.ts`), and boosts stop counting at
`endsAt`; in both cases the promised pro-rata refund of the undelivered share was only made when an admin pressed "Refund undelivered"
(Admin → Ads, Admin → Payments). `lib/promo-settle-server.ts` now settles them: claimed in a transaction, refunded the way the member
paid, recorded with `settledAt`/`settledBy`/`refundedKobo`, the member told when money goes back. The cron runs it every 15 minutes,
25 of each kind per run; the admin buttons call the same functions. For the screenshot's advert that is ₦11,855 back.
**Stage seats and moderators in audio rooms (v0.139.0)** — The owner asked for a stage the host controls: a stage mode the host picks and
changes during the live (Solo, Approve, Open), empty chairs with a + (a request in Approve, the seat itself in Open), invitations the
invited person accepts, and moderators for the live. After a first pass, the owner widened moderators to permissions the host ticks per
moderator (presets Basic and Full) covering the whole live, never against the host or a moderator with as much say, every action logged.
The pure rules are in `lib/rooms.ts` ("Stage seats": `seatAction`, `MOD_PERMS`, `permsOf`, `mayActOn`, `inviteFor`, `isMicMuted`),
every check is on the server in `lib/rooms-server.ts` (one `moveStage` transaction for approvals, open seats, accepted invitations and
bringing down), and rooms on the live-rooms worker get the mode, hands, mic marks, invitations and moderators' permissions from our
server (`workers/live-rooms/src/room.ts` checks the permissions for chat removals, chat mutes, removals and slow mode, and sends its
moderators' actions back in the batches for the log). Mic off is enforced on the relay by unpublishing and closing the track at
Cloudflare (`canPush` refuses it); phone to phone, every phone obeys the room doc. Teen mode turns an Open seat into a request and allows
invitations only from people the teen follows. UI: `components/community/StageControls.tsx` (the mode switch, the seats, the
moderators sheet) and `AudioRoom.tsx` (menus per permission, seat requests, the invitation card, the pinned message, the log). Tests:
`test:rooms`, `tests/community/rooms-stage.emulator.ts` in `test:rooms-server`, worker tests in `test:live-rooms`, `test:live-rooms-server`,
existing tests updated so a bring-up without a request is an invitation.

**Gifting everywhere (v0.140.0, 4 Nov 2026)** — Phase 2 of the live economy plan. A ⋯ menu with Gift · Block · Report beside names on
journal comments, shop and course reviews, a live's stage, Media posts and replays (`components/gifts/PersonActions.tsx`), with the server
deciding whether the viewer may gift that person (`giftGate`: payouts, gifts off, blocks, teen mode only from mutual followers). Double-tap
a small gift for How many? (`giftQuantity`; one payment, ×N on the overlay and the bell). Wallet gifts never touch Bonus Credits. The
profile's new Gifts tab lists received gifts by gift with count and value, archive, and Withdraw: every gift past its 7-day review goes out
as one `gift_payout` ledger entry through the existing payout path, automatically under the Admin line (₦20,000 to start) and after
approval in Admin → Payments from it up (`lib/gift-earnings-server.ts`). Weekly Top gifted and Top gifters (Lagos Monday 00:00) and gift
points (1 per ₦100) are written with each gift (`giftWeekly`, `gifterWeekly`, `giftPoints`, `giftReceived`).
## Paid lives: tickets, the recording choice and subscriber discounts (v0.141.0, built 5 November 2026)

Phase 1a of the live economy plan (`docs/LIVE_ECONOMY.md` on the plan branch; owner's decisions of 3 and 4 November). A publisher
schedules a live with three prices (early bird until a time they pick, normal until the start, late until the live has run
`lateWindowMin`), who may buy (everyone, Premium and up, VIP and up), a poster and the recording choice (off, safety only, replay).
Subscribers get the discount the host set for their tier once, beside its price (Rates & payouts → Subscriptions), capped in Admin and
applied on top of the band. The pure rules are `lib/live-tickets.ts`; the server is `lib/live-tickets-server.ts` (scheduling, the
lobby, checkout, the door, cancelling, reminders and no-show refunds), with `lib/live-door-server.ts` holding what the rooms need
(the ticket check, and moving the ticket money's hold when the room ends or reopens).

**Hosting a member's own live.** Every audio room was a community room. Rather than a second room collection, a paid live is the same
`communityRooms/{id}` doc with no community (`cid: ""`) and `paid: { eventId, record }`, so the relay, the live-rooms worker, Live mode,
the stage seats and the recorder all work unchanged. The community checks in `lib/rooms-server.ts` became one `mayEnter` (community
members for a community live; the host, the moderators the host names and ticket holders for a paid live), and `isMemberLive` takes
community moderators' chat powers away there (owner, 5 November). Moderators for a paid live are found by @username across #NotesApp.

**Money.** Payment kind `live_ticket`, by card or NotesApp Credit (credit only, like event tickets never take Bonus Credits). The
commission is the host's session rate plus `liveTicketUpliftPct` % of it (Admin → Pricing), fixed on the payment like premium gifts
(`upliftedRate`). The ledger entry waits (`awaitingLive`) until the room ends, then `PAYOUT_HOLD_HOURS` like a session. Refunds always
go to NotesApp Credit, card payments included (`refundCardToCredit`); a payment that lands after a cancel is refunded the same way.
Tests: `tests/live-tickets/live-tickets.test.ts` (bands, late window, discount stacking, uplift, form checks) and
`live-tickets.emulator.ts` (checkout → ticket → door → end → payout; cancel and no-show refunds; moderators), the rules test, `test:help`.


**Google sign-in checked before the app sees it (v0.141.1, 5 Nov 2026)** — The owner's HAR of a real sign-in on www.naapp.tech showed
Firebase signing a Google account straight into the existing account with the same email, and every `onAuthStateChanged` listener
acting as that account for about two seconds (pages prefetched signed in, two Firestore writes) before `/api/auth/google` answered
"link-required" and the client signed out. `lib/google-gate.ts` now runs that check inside Firebase's `beforeAuthStateChanged`: while a
Google sign-in pop-up is in flight (armed in `continueWithGoogle`) or the page load is the return from a Google sign-in redirect (the
`na_google_redirect` flag now says "signin" or "link", read once at page load), the server's answer is awaited before Firebase sets the
user; "link-required" or a failed check throws, so the user is never set and no listener runs. Linking Google never goes through it (the
server's sign-in check would take Google off an account being linked on purpose), nor does the same account refreshing. If the gate
didn't run, `afterGoogle` still checks the old way. Test: `tests/social-signin/google-gate.emulator.ts` (browser SDK against the Auth
emulator, in `test:social-signin`). The same HAR confirmed LinkedIn end to end on the live site (real ID token and nonce accepted) and
the `/__/auth` on-site handler.
## Pay-per-minute sessions: holds, the server's meter and paid calls (v0.142.0, built 5 November 2026)

Phase 1b of the live economy plan (`docs/LIVE_ECONOMY.md`; owner's decisions of 3 and 4 November), built on paid lives (1a). A publisher
sets a price per minute for voice and for video and who may book (everyone, or their own Premium, VIP or VVIP subscribers from that tier
up) under Rates & payouts; a viewer books one of the publisher's session times and chooses the minutes to hold (at least `ppmMinMinutes`).
The pure rules are `lib/ppm.ts` (the offer, the gate, the commission, the meter); the server is `lib/ppm-server.ts`; the screens are
`components/ppm/` (Book · per minute on the profile, the settings card, the meter, `/ppm` and `/ppm/<id>`), with the meter shown over the
call screen (`components/calls/CallManager.tsx`).

**A hold in the wallet.** There was none: a wallet payment took the money at once. `placeHold` / `settleHold` (`lib/wallet-server.ts`)
move credit (never Bonus Credits) out of the spendable balance into `walletHolds/{id}` inside the caller's transaction, can add to an open
hold, and settle it once: the charge is kept (capped at the hold, `settleSplit` in `lib/wallet.ts`) and the rest goes back, with "hold"
and "release" lines on the statement. The wallet page shows what's held.

**The meter is the server's.** The call is the existing one-to-one call (`calls/{id}` with `ppm`), so it goes phone to phone first and
through the relay only when needed, with PR #269's ICE recovery. Each phone posts a beat every 15 seconds while connected; the server
writes its own time for each side, starts the meter when it has heard both, and decides everything else from those times: the top-up
prompt when the held minutes are used, the end after the wait (`ppmTopUpWaitSec`, never charged), and a dropped phone (silent 45 s: the
end is the last moment both were there). The cron sweeps sessions nobody is beating for, and expires sessions whose call never started.
Billing is nothing within the grace (`ppmGraceSec`), then every started minute from the start (12:41 is 13 minutes, as in the mockup).

**Money.** The commission is the publisher's rate plus `ppmUpliftPct` % of it (Admin → Pricing, default 20), fixed on the session at
booking, like paid-live tickets (`upliftedRate`). At the end the charge becomes payment kind `ppm` (from the held credit, so a refund goes
back to the wallet) and a held ledger entry released `PAYOUT_HOLD_HOURS` after the call, like a session; the viewer can report a problem in
that window. Teens can neither sell nor book. Tests: `tests/ppm/ppm.test.ts` (grace, per started minute, the hold running out, the wait,
unused minutes back, uplift, the offer, the gate) and `ppm.emulator.ts` (book → hold → call → beats → top-up prompt → add → end → charge
and release → ledger → payout; the hold running out, a dropped phone, the grace, a missed call, cancelling, the sweep, teens, the tier
gate, a report and a refund), the rules test, `test:help`.

**R2 CORS for every address of both domains (v0.142.1, 5 Nov 2026)** — The owner's console on www.naapp.tech: avatar uploads (a
presigned PUT straight to `notesapp-media` on R2) "blocked by CORS policy: No 'Access-Control-Allow-Origin' header". `scripts/r2-cors.json`
predated the move: it had only www./bare/app. of notesapp.name.ng and notesapp.ng. It now lists bare, www., app., life., prep. and mcp. of
notesapp.name.ng and naapp.tech, plus notesapp.ng, www.notesapp.ng and localhost:3000. `tests/host/host.test.ts` (in `test:host`)
fails when a domain in `KNOWN_ROOTS` / `APP_SHORT_DOMAINS` or one of those subdomains is missing. Owner step: paste the file into both
buckets' CORS policy (docs/DOMAIN_SWITCH.md step 2, docs/OWNER_SETUP.md). Nothing in the code changed.
**The permanent NotesApp mark (v0.143.0, 5 Nov 2026)** — The owner chose a permanent mark over watermarked downloads: every Media picture
and video and every published video replay carries it, and the same day added shop item photos, site service pictures and journal
pictures. The approved look ("Both", then the Anya photos) is a faint full logo across the middle and na @username in a corner, sized
from each picture; `markGeometry` in `lib/media-mark.ts` turns the mockup's CSS into numbers (centre 15% + 8.8% of the width, 16%;
corner letters 3.6% of the width, 3% in, 88%) and is tested on square, 9:16, 4:1, 16:9 and 1:3 frames. Pictures are drawn with next/og
in Inter (each mark in its own small box, blended onto the decoded picture: about 0.7 s for a 1600-px photo, against 5 s for a
full-frame layer) and kept WebP. The marked file is the only copy: Media posts stay "processing" until every picture is marked and its
clean upload deleted; shop, service and journal pictures go to the uploader's own folder and are marked by `/api/upload/mark` before the
editor sees an address, so shared folders (journals/) are never touched at upload. Stream lays one image per video, so the profile is a
full-frame transparent PNG with both marks, one per frame shape (seven, picked from the video's size), at scale 1 in the centre; replays
use the recorder's 16:10. Downloads keep the per-post permission but serve the marked file (videos: the MP4 of the post's own video), so
the v0.134 second copy and its double storage went. The re-marking job runs a batch per cron tick, keeps every step on the item it
touches (a picture's `cleanKey`, a video's `remark`), records old → new keys in `markedFiles` so shared pictures are marked once, keeps
an original that the owner's site or profile still uses, and recounts Media storage at the end. After review, the job writes a picture
back over its own key in its own format instead of a new key (share cards, journal drafts, emails and link previews on other sites copy
addresses, so a new key plus a delete would have broken them); only a picture still used unmarked, or a GIF/AVIF, gets a new key. Tests: `test:media`, `test:media-server`,
`test:marks-server` (new), `test:recording-server`, rules.

**Moments carry the mark (v0.143.0, 5 Nov 2026)** — The owner added moments and chose "Move to Stream, burn in" for their videos. A
moment's picture is marked as the moment is created; a moment's video now goes from the browser to Stream with the creator's per-shape
watermark profile and signed playback (a moment is only for its audience, so the player link comes from an audience-checked action). The
Stream video is kept in the moment's existing `videoKey` as "stream:<uid>", which meant expiry, the shared file of a long video's parts,
reshares, reports and account deletion needed no new logic: the remover knows the prefix. The moment viewer plays a Stream video in the
iframe player and moves between parts from its timeupdate messages. The re-marking job marks moment pictures in place, lets unpinned moment
videos expire, and copies pinned ones to Stream. Tests: `test:moments-server` (new), `test:marks-server`, `test:messages`.


**CardTap top-ups ask for the payer's phone (v0.143.1, 5 Nov 2026)** — /status showed Wallet top-ups (CardTap) down with Paylony's code
07, "Incomplete request". `startCardtap` sent `phone: String(users/{uid}.phone ?? "")`, and profiles have no phone field (they are
public; the owner chose email over phone), so every start went out with an empty phone. Now: `ngMobile` (lib/cardtap-topup.ts) accepts
any usual spelling of a Nigerian mobile and returns the 11-digit local form; the wallet's CardTap box asks for it (or shows the saved one
as 0803•••4567 with Change); the server refuses a start with no valid phone before writing a payment or calling Paylony, and keeps the
number server-only in `paymentContacts/{uid}` (rules: no browser access; in the data export, removed on erase). Tests: test:cardtap
(ngMobile), test:cardtap-server (no phone → 400 and nothing sent; typed → local form, saved, reused; never on the profile), rules 91/91.
Invoices' Paylony checkout accounts also send an empty phone (lib/invoices-server.ts); not changed here.

**Notes Jobs (v0.144.0, 5 Nov 2026)** — The owner asked for a job board where firms say what they need and members apply with their
NotesApp account, with Business and Enterprise jobs pushed to the right people. Decisions: verified (CAC) organisations only, free to
post with paid promotion later (boosts are phase 2; adverts now), live at once and reportable, and all four matching surfaces (Jobs for
you, a bell, suggested candidates, the "I need a job" switch). The owner named it Notes Jobs and added a city. Matching is a small,
explainable score on what profiles already hold (industry, job title, interests) plus the private city, so the firm and the member both
see the reasons; it needs no new model and can be tuned in one function. The bell is capped per member per day in a transaction
(`jobBells/{uid}_{day}`) and per job, so a busy day of postings can't flood anyone. Applications carry no email (firms reply on NotesApp),
and suggested candidates never include contact details or the city. Tests: `test:jobs`, rules.

**CardTap: read Paylony's real start reply (v0.146.1, 6 Nov 2026)** — The owner's first live top-up after v0.143.1 got HTTP 200
`{"status":"00","message":"Transaction initialized","initiationTranRef":"202611060112REL2QV",…}` from /pay_with_cardtap, but `readStart`
(lib/cardtap-topup.ts) looked for initiationRef and other spellings, not initiationTranRef, so the start was recorded as failed and the
member saw no code. initiationTranRef (and initiation_tran_ref) are now read first; tests/cardtap/topup.test.ts checks the exact live reply.

**Cricova Champagne video (v0.147.0, 6 Nov 2026)** — The owner sent a 16.5 s video of the champagne gift and asked for it to play,
with its sound, whenever the gift is given, without the video's black background. The gift was renamed from "Circova" to "Cricova".
The owner picked "dim page, fade edges": the page is dimmed behind a radial scrim and the video is masked with a radial gradient, so
its dark background fades into the scrim instead of showing as a black box. The owner then asked for a little transparency so the page's
activity shows faintly: the video plays at 85% opacity over a lighter scrim. It plays the full video with Skip after 8 s (owner's choice).
`GIFT_VIDEOS` in lib/gift-catalogue.ts maps a gift to its video (src, poster, length, skip delay), so another gift can get one by adding
a line. Sound follows the viewer's gift-sound setting; when it's off, or the browser won't play sound without a tap, the video plays muted
with a 🔊 Sound button (which also turns gift sounds on). A fallback timer ends it if the video stalls. Reduced motion shows the poster.
The file is the owner's original, remuxed with faststart (2.0 MB) so it starts before it has fully downloaded. Tests: test:gifts.

**Stablecoin rails, the early-investor note and cross-border payouts on the roadmap (6 Nov 2026)** — The owner shared a post on
stablecoin settlement in African payments and a table of Uber's first investors, and asked for all three follow-ups. The claims were
checked first: Ripple's and Circle's Flutterwave investments, Circle's CrissCross investment, Kora's One Rail, Yellow Card's move to
business and Chainalysis's USD 205B are confirmed; "Nigerian USDC at USD 3B a month" and "sixfold" aren't, and the Uber table's
per-investor amounts aren't either, so `docs/FUNDING.md` §11 and §12 say what may be used and what may not. §11 gives the Alliance
answer a "why now" line and names the partners to ask (Flutterwave first: it's our Kenya partner and now settles in USDC and RLUSD).
§12 is an honest early-investor slide with a risk line, for a friends-and-angels round only after counsel. The public roadmap and the
"What is coming next" article add **Getting paid across borders** as being explored, worded around a licensed partner and paying
in your own currency, with no crypto to hold and no date.

**The CBN's stablecoin rules, and crypto in the shop and adverts (v0.149.0, 6 Nov 2026)** — The owner asked what the Central Bank of
Nigeria's stablecoin and virtual asset rules (5 Nov 2026: ₦10B for naira issuers, ₦15B and local presence for dollar issuers, ₦1B for
other virtual asset businesses, a ban on yield) mean for NotesApp, then for three follow-ups. Nothing we run today needs a licence;
the cross-border idea survives only through licensed partners (the rules' wholesale-settlement exception), and the dollar-balance
idea is off for Nigeria (FUNDING.md §5 and §11). To keep us out of unlicensed virtual-asset business, stores can't sell crypto or
stablecoins themselves (books and courses about them are fine), and crypto adverts need the advertiser's CBN licence or registration,
with yield promises never run. The shop rule is enforced in firestore.rules: a coin word next to a trade word in the title, unless the
title says it's a guide, book or course. Whole-word matching had to be built without lookarounds (Firestore's RE2 has none), and
"eth" and "token" were left out because they match ordinary words ("Ethiopian", "a token of love"). Adverts are flagged for the admin
reviewing them, never refused by a pattern.

**Go live links, Moment window, song list, stuck videos (v0.151.0, 7 Nov 2026)** — The owner reported four things from the live site:
there was no place to start a live; three videos from 5 Nov still said Processing; and the Moment window couldn't be finished because the
song list ran past the screen and the window didn't scroll. Lives: paid lives and community rooms already existed, but the only link was
"Paid lives" in the footer. The owner chose "link now, build next": a 🔴 Go live button (profile Media tab, Media studio Lives & replays,
account menu) opens /lives/start. The owner then asked that it be for the team only until they switch it on: it reuses the existing staff test
pass (Admin → Limits, super admins, always with an end date). GET /api/lives?golive=1 answers hasStaffPass (pass on and a team account);
everyone else sees no button and /lives/start says it's coming soon. The page lists the host's paid lives (Schedule a paid live) and every community they can host a room in
(owner, admin or moderator: `communitiesIHost`, GET /api/community?host=1). Each opens the community with ?start=room, which opens and
scrolls to the Start a room form. A free live from your own profile is the next build (mockups first). Moments: the window is capped at
the screen height and scrolls. Songs: the list shows three at a time (owner's ask) with search kept; the grid now has a minmax(0,1fr)
column, so long titles truncate instead of pushing ▶ Listen off a phone screen. Videos: refreshVideo only rejected a post when Stream had
no record of it or reported an error; an upload that never arrived (state "pendingupload", likely the Stream-storage-full window on 5 Nov)
stayed Processing for ever. Now anything not ready after a day is rejected with a reason and the week's slot given back (test:media-server).

**Go live from your profile (v0.152.0, 7 Nov 2026)** — Built from the six approved mockups (docs/GO_LIVE.md; owner: "nothing should
change"; defaults as drawn: Everyone, recording off). A profile live is a room (`communityRooms`, cid "") with `profile: { audience,
hostUsername, gifts, notified }`, opened by `startProfileRoom` → the shared openRoom, so video, chat, the stage, moderators, recording and the
staff test pass all work as in community and paid lives. Starting (`startProfileLive`, POST /api/lives go_live) is for team accounts while
the staff test pass is on (`mayStartProfileLive` = hasStaffPass); joining goes through rooms-server `mayEnter`: everyone signed in, the
host's followers (`follows/{uid}_{username}`), or subscribers (an active subscription, as for replays). Followers get a bell and a push,
at most 2,000 per live. Finding it: GET /api/lives?live_now=1 (public ones, cached 15 s; the feed above the moments and Explore),
?profile=<username> (the profile's LIVE / Join the live, shown even to people who can't join yet), ?live=<id> (the /live/[id] lobby). The
summary (?summary=<id>, host only) counts people/ plus the stage, the peak, gifts with that liveId, and new followers between start and end
(a new follows index: username + followedAt; "—" until it's deployed). Gifts off is enforced at checkout; a grand gift in a profile live
links to /live/[id]. In the room, viewers get Follow under the title. Not done: watching while signed out (rooms are read by signed-in
members only, so the lobby asks them to sign in), and the LIVE ring inside the Moments strip itself (Live now sits just above it).
Found while testing: the poster defaulted to the profile picture and refused a host without one; it now goes on with no poster. Tests:
`test:profile-lives-server` (new, in CI), rooms, rooms-server, live-tickets(-server), gifts(-server), help, host.
**Gifts: bell, no email (v0.153.0, 7 Nov 2026)** — Owner: "every gift should trigger bell but not email", then "no gift email, to any
party". Removed every gift email: the receiver's email in `notifyGift` (the bell stays, written for every gift however it was paid;
co-authors get theirs in notifyGiftShares); the giver's emailed receipt for a gift to a community (`notifyGiving` now sends bells to the
giver and the community's owner; the receipt stays under My giving); and the payout emails for gift earnings (`gift_payout`) and community
gifts (`giving`) in lib/payouts.ts, which now ring the bell only. Wording that promised an email (Give, the giving confirmation, My giving,
the help article) now points to My giving and the bell. Paystack may still send its own card receipt; that isn't ours to switch off.

**Gifts in a live: the sheet behind the room, gifting commenters (v0.153.1, 7 Nov 2026)** — The owner's HAR from a live: the gift sheet
for Chef Adams loaded (/api/gifts/can ok, the wallet read) but nothing was ever sent. The sheet is portalled to the page at z-50 while
the live room covers the screen at z-[130], so it opened behind the room. The gift sheet (both forms), Report, the gift animation and the
grand-gift banner now sit above every full-screen layer (z-[150]–[160]; the room is 130–140, calls 120–130, the Media and picture viewers
100–110), which also fixes gifting from the Media viewer. Second: paying from the wallet still sent the browser to /booking/confirm,
taking the sender out of the live (and ending it if they host). The gift route now answers `paid` like the others, and startCheckout's
`stayIfPaid` keeps a live gift in the room: the sheet closes and the gift plays there. By card it still goes to Paystack. Third (the
owner's ask): the live chat has ⋯ (Gift · Block · Report, toKind commenter/host/speaker, context live) beside everyone else's name,
hidden in a profile live with gifts off. Checked in the browser against emulators: a viewer gifting the host from the stage, the host
gifting a commenter from the chat, a wallet gift sent with the host still in the room and the animation playing over it.
**Live chat events, Like and Share (v0.154.0, 7 Nov 2026)** — Owner: every notification about a live should appear in its chat "the same
way the day shows in chats" (the YESTERDAY divider). Choices asked: add Like and Share (yes, both), "burst mode" = a grand gift's
sitewide burst, joins grouped. `lib/room-events-server.ts` writes event lines into the room's chat with no sender (`ev` set: join, like,
share, gift, follow, burst; nobody can fake one, since the client's chat writes must carry their own uid), and on the live-rooms worker
sends them through the existing server "chat" op, so the worker needed no change. Joins: alone in a quiet moment, at once; within 6 s of
another, kept in meta/events and written as one line ("@ada, @tunde and 12 others joined") by the host's next heartbeat or the next quiet
join. Like, share and follow are once per person per live (marks/{kind}_{uid}); a like counts on the room (`likes`); a follow only when the
follows doc exists (POST rooms action "event"). Gifts: notifyGift writes "@ada gifted @host a Jollof Plate 🎁" (anonymous stays
"Someone") before the grand-gift announcement, which adds the burst line. Slow mode is drawn by each screen from the room's own signal
(the worker's or chatSlow), not written. The chat draws event lines as dividers (mono, spaced capitals, a rule each side) and doesn't
count them as unread. The room's bar gets ❤️ (viewers; the host sees the count) and ↗ Share (navigator.share or copy, then the line);
Follow shows in every live with a known host username. Tests: test:profile-lives-server (joins grouped and flushed, once-per-person
likes/shares/follows, a follow that isn't real, the like count, no line after the end), rooms-relay's chat count now leaves out event
lines and checks the join line. Checked in the browser against emulators: join, like, share and gift lines on both screens.


**The Nana tutor (v0.156.0, 9 Nov 2026)** — The owner asked for Nana to become "a small, intentional, tailored AI" and to build the
education version first, for the USPF Changemaker Challenge (applications close 15 Nov). The tutor belongs to one course: it is given
only that course's lessons and the teacher's notes, and the rules forbid general knowledge, so a learner gets the teacher's version of
the subject and an honest "ask your teacher" when the course doesn't cover it. Graded quiz answers live in quizKeys/, which the tutor
never reads, and the quiz questions are given without their options so it can't be used to look answers up. Low bandwidth decided the
shape: text only, short replies, three quick buttons, and languages chosen once and remembered on the device. Learners pay from their
own Nana allowance so a free course can't run up the teacher's costs. The sector kits we already have (clinics, solar, schools,
churches and NGOs) can take the same pattern next.


**Room recorder deployed from GitHub (7 Nov 2026)** — The owner asked why recording said it wasn't available: the recorder
(services/room-recorder, Cloud Run) was never deployed, so RECORDER_URL and RECORDER_SECRET aren't set. They asked for a GitHub Action
like the live-rooms one. `.github/workflows/deploy-recorder.yml` runs by hand or on pushes to main that change the service: it checks the
secret's shape, signs in with a service-account key (GCP_SA_KEY, GCP_PROJECT_ID), turns on Run/Artifact Registry/Cloud Build/Secret
Manager, keeps RECORDER_SECRET in Secret Manager as recorder-secret (a new version only when it changed) and lets the default compute
account read it, deploys with the flags in docs/RECORDER.md (africa-south1, 2 vCPU/2 GiB, CPU always on, 0–3 instances, 3 recordings
each, APP_ORIGIN from a repository variable so no address is hard-coded), checks /health and prints the address for Vercel's RECORDER_URL.
Missing settings: a notice naming them, green, nothing deployed. Owner steps (making the secret on Mac, Windows or Cloud Shell, the
service account and its roles, the GitHub settings): OWNER_SETUP.md 4.0.

**Replies on applications, Nana-HR for firms and the HR area (v0.157.0, 9 Nov 2026)** — The owner asked for a Campus Ambassador vacancy
(affiliate rewards and employee stock options), for reviewers to reply to applicants as HR, Nana-HR or themselves on every internal
application, including Notes Jobs applications where the firm uses "Apply with NotesApp", for Nana-HR to be available to organisations
before the team hub is public, and then corrected the access model: the owner assigns each team member the areas they work in, so HR is
a per-member switch, not admin versus writer. Nana-HR only drafts; a person sends, so a reply is never an unreviewed AI message to a job
seeker. "Sent by" stays with the team on HR and Nana-HR replies (the organisation speaks as one), and is shown on a reply sent as a
person. Nana-HR's summary for firms is the same requirement-by-requirement check as the team hub's, with no ranking, and the applicant
never sees it. The Campus Ambassador is a contract role, so the onboarding drafts give an option grant and no employment offer.


## v0.158.0: global subscriptions (9 November 2026)

The owner wanted Stripe for dollars, pounds and euros, Paystack for the naira and Flutterwave for the rest of Africa, and readers and
creators in different currencies to meet, with the system balancing the currencies. Built as **NotesApp sells, the creator earns**: a
reader's money is NotesApp's revenue and the creator's share is an earning in their own currency, fixed at the sale, so NotesApp never
transmits money for creators (which would need licences in the US, Kenya and Nigeria). Each currency has a pool; sales in opposite
directions offset, and Finance converts only the difference through licensed channels, guided by the Treasury page. Exchange rates are
Finance's own, never a live feed at checkout, and expire after 48 hours so a stale rate can't sell at a loss. A subscription paid this
way is one month per payment: three providers' recurring billing would each need their own cancellation and failure handling, and a
reminder covers it for now. Payouts outside the naira go through Flutterwave for African currencies; dollar, pound and euro creators
are paid by Finance and recorded until Stripe Connect is added. The existing naira flows are untouched.

## Plans: My Cycle, Hotel kit and Nana Jobs (mockups for approval, 12 Nov 2026)

Three plans with mockups, from the owner's request to bring three of github.com/vicintel's projects into NotesApp's own web app (not
Flutter). **My Cycle** (`docs/MY_CYCLE.md`, from bloom-app): a cycle companion for women and girls. It is set up once in private (no
gender on profiles), teens get periods only with no fertility, data is encrypted on the server, and it is locked behind a passkey
(fingerprint or face) with a privacy shield. **Hotel kit** (`docs/HOTEL_KIT.md`, from hotel-ops): Starter, Standard and Grand on Pro,
Business and Enterprise, plus add-ons priced in Admin. **Nana Jobs** (`docs/NANA_JOBS.md`, from shortlist-engine): a daily shortlist
scored by the member's own AI, in `/jobs`. bloom-app and hotel-ops have no licence, so only their ideas are used. shortlist-engine is MIT
and is credited where its code is adapted. The owner chose the recommended answer to all four questions. Nothing is built until the
mockups are approved.

**Nana Jobs (v0.162.0)** — `/jobs/nana`, a third Jobs tab: members 18+ connect their own AI (Gemini, Groq, Claude or any
OpenAI-compatible API; `lib/ai-providers.ts`, `lib/ai-connect.ts`), start from their CV (PDF, .docx or pasted, read in the browser,
kept encrypted, reviewed by their AI with "shipped" lines checked against the CV), and get a daily shortlist from Notes Jobs, four open
feeds and the company boards they watch (`lib/nana-jobs-sources.ts`), through Shortlist's funnel (`lib/nana-jobs-funnel.ts`: dedupe,
hard filters, prescore, the AI rubric, link check) with statuses, bell and email, and a cover note from the shipped list
(`lib/nana-jobs-server.ts`). Shared pool once a day (`/api/cron/nana-jobs`), runs at each member's hour from the reminders cron. Public
page `/nana-jobs`, help article, `THIRD_PARTY_NOTICES` (Shortlist, MIT). Tests `test:nana-jobs`, `test:nana-jobs-server`.

## v0.163.0: My Cycle (12 Nov 2026)

**My Cycle (v0.163.0)** — built from the approved plan and mockups (`docs/MY_CYCLE.md`). A private cycle and wellness companion at
`/cycle`: first open asks once, in private ("I'm female" or "Not for me", stored only in `cycleProfiles`, never on `users/{uid}`), with an
NDPA consent line; a passkey check with user verification every time (`verifyUser` in `lib/passkeys-server.ts`) sets a short httpOnly
unlock cookie bound to her uid that every My Cycle route needs; the page blanks and locks on `visibilitychange`/`pagehide` and after 2
idle minutes. Predictions are pure in `lib/cycle.ts` (average of the last 6 cycles, else her setting, else 28; 21 to 45 days; ovulation
14 days before the next period; fertile window −5 to +1; four phases or pill Active/Break; "early guess" under 3 periods). Teens get
periods only, enforced on the server; child profiles and organisations don't get it. Check-ins, settings, notes and chat are encrypted with
`ACCOUNT_DATA_KEY`. Nana (daily note, check-in advice, monthly report, private chat) gets only her phase and a summary of her logs, uses her
own AI key or Nana's allowance, and falls back to our own phase tips. Bells never say what they're about. Download my data, Delete
everything, Settings → Privacy, the explainer `/my-cycle`, the help article, Privacy Policy section, and `npm run test:cycle`.

**Hotel kit (v0.164.0)** — built from the approved plan and mockups (`docs/HOTEL_KIT.md`), with hotel-ops (no licence) read for ideas and
rules only. Starter on Pro: the `hotel` site kit and the site's `/hotel` page (rooms with live availability, booking with a hold, ordering
from a department to a room, a table or for pick-up), Paystack, bells, Business books. Standard on Business: departments (limit in Admin), the
live staff board and kitchen screen (a pulse document plus polling), tills with their own PIN and cash-up, Inventory stock, the room bill
settled at checkout, staff roles from the existing team. Grand on Enterprise: branches with one owner view, Nana ordering by tool use in five
languages, Conversations and monthly reports with a CSV. Add-ons: an account number per order (Paylony) and Housekeeping built; WhatsApp and
the Moniepoint card-machine link built behind settings with signed webhooks and "not set up yet"; Set it up for me as a lead to the team.
Money rules in `lib/hotel-pay-server.ts`, tested against the emulators: only a verified payment sets paid, idempotent per provider reference,
holds expire, late money stored and flagged (ledger disputed until rebooked or refunded), every sale in Business books.

## Booking calendars in My Cycle's look (v0.164.1, 12 Nov 2026)

The owner liked My Cycle's calendar and asked for the same look for booking and scheduling. `components/MonthCalendar.tsx` is a
Monday-first month picker: ‹ › between months, today outlined, the picked day in crimson, past days and days the creator isn't open
greyed out. On 1:1 sessions it tints the weekdays the creator has times on (from `publisherSettings.session.availability`), so clients
see at a glance which days are worth opening. It replaces the browser's plain date box in `BookingCard` (profile and site), `PpmBook`
(pay-per-minute) and the reschedule box on `/bookings`; the time buttons and checkout are unchanged. `npm run test:calendar` covers the
month grid (blanks before the 1st, month lengths, leap years).

## Hotel booking on the new calendar (v0.165.1, 14 Nov 2026)

The owner asked for the booking calendar on hotel bookings too. `MonthCalendar` gains a range mode: the first tap is check-in, the next
tap after it is check-out, a tap on or before check-in starts again, and the nights between are shaded. On the hotel's site the dates
show as a summary ("Mon 16 Nov → Thu 19 Nov · 3 nights", Change) that opens the calendar and closes once check-out is picked. Dates
are written out by hand (`dayLabel`) rather than with `toLocaleDateString`, which printed "Sun 15 Nov" on the server and "Sun, 15 Nov"
in Chrome and broke hydration.

## Plan: My Calendar (mockups for approval, 14 Nov 2026)

The owner asked for "a my calendar in the menu which syncs with user default calendar on device". `docs/MY_CALENDAR.md` and six phone
mockups cover the menu entry, a month view in the booking-calendar look, a day's agenda, and syncing with the phone's calendar.
Syncing works three ways: "Add to my calendar" (.ics) on any single entry; a private subscription link that iPhone, Google and Outlook
calendars refresh themselves; and, in the installed app, writing straight into the phone's default calendar. Two-way sync with Google
or Outlook is left for later. Nothing is built until the mockups are approved.

## My Calendar (v0.166.0, 15 Nov 2026)

Built from the approved plan and mockups (`docs/MY_CALENDAR.md`). "📅 My Calendar" is in the account menu and the phone menu with
today's count. `/calendar` shows the month in the booking calendar's look (`MonthCalendar` gains optional dots, shading, a legend and a
month callback) with a dot per kind, hotel nights shaded and the day's agenda; each entry opens where it came from and has "Add to my
calendar" (.ics). Entries are read live from bookings, per-minute sessions, hotel bookings (the guest's own, and a hotel's arrivals and
departures for its staff), event and paid live tickets, events going to or hosted, interviews and Business books (`lib/my-calendar.ts`
pure, `lib/my-calendar-server.ts` reads; a failing source is named and the rest still show). A private feed `/api/calendar/<token>.ics`
(SHA-256 of the token stored, an encrypted copy so the member can see it again, titles and times only, her kinds, Make a new link) and a
`webcal://` link from `lib/host.ts`. New reminders only where none existed: a bell before sessions and calls, an hour before events for
ticket holders not going, the day before a hotel check-in, and a Monday week-ahead email. My Cycle is left out (its dates are only kept
encrypted); the installed app's calendar plugin is an owner step (web bridge `lib/native-calendar.ts`). Tests `test:my-calendar`,
`test:my-calendar-server`, and the rules test for `myCalendar`, `calendarFeeds`, `calendarBells`.
**AI content checks (v0.174.0)** — every photo, video frame and text that people other than the author can see is checked before it is
published (owner's decisions and approved mockups, 15 Nov 2026: `docs/CONTENT_CHECKS.md`, `docs/mockups/content-checks/`). Pure rules
`lib/content-checks.ts` (settings with the owner's defaults, `decide`: pass, hold for a person, block with a strike, child safety; news,
medical and art in context; teens stricter; strikes, pauses, bans, community steps, the words). The checker `lib/content-checks-ai.ts`: one
structured call per post through the Anthropic SDK and `ANTHROPIC_API_KEY` (smallest current model, `CONTENT_CHECK_MODEL`), pictures shrunk
to 768 px WebP, Stream posters and frames for video; no key, an error or a timeout publishes and queues. `lib/content-checks-server.ts`:
`gateContent` (called by journals' pass and server publishes, journal comments, communities, community posts and comments, Moments, Media
pictures, captions and videos before they show, events, shop items' and profiles' passes), the answer cache, strikes and pauses
(`contentStanding`), bans through the existing suspension records, the Legal queue, appeals, reviews, `recheckQueued` (cron
`contentRechecks`), check passes (`contentPasses`, required by `firestore.rules` to publish a journal or change a shop item's or profile's
words or pictures). UI: the rules card (community About, journal editor, Media studio, `/content-rules`, Terms 2e), the blocked message
with Remove the photo / Ask for a review, the account page's Content checks, Admin → Reports → Content checks. Tests: `test:content-checks`,
`test:content-checks-server` (AI stubbed by injection), rules.

## Nana Jobs fixes (v0.174.1, 15 Nov 2026)

The owner tried Nana Jobs on his phone and hit two faults. **No job ever fitted** (Collected 455, Fit your rules 0, with Claude
connected): the first visit had copied the account's job title in as the only role, the first save (connecting the AI) stored it, and a
title gate of a founder's job title matches no posting. We reproduced it with real-looking feed data saved as fixtures (never fetched in
tests), cleared the other suspects (date formats, locations with no cities, empty deal-breakers, the pay floor), and changed the rule: a
role counts only when the member chooses it; with none, the CV review's roles or no title gate. The run now says why openings were cut,
an empty profile says so with a button, and **See all collected jobs** shows every opening with its reason. **The CV review failed**:
Claude thinks before answering and that counts against the output limit, so the 2,000-token answer was cut off; a slow answer could also
outlive the 60-second function, and the browser turned the platform's timeout page into "Something went wrong". Low effort, room for the
thinking, plain errors for cut-offs, a 120-second route and real error text in the browser fix it, with tests that stub the provider.
Every shortlisted job also got a clear Apply button and Mark as applied.


**Onboarding drafts for contract roles (v0.174.2, 15 Nov 2026)** — The owner reported that "draft documents should draft from templates
but it's not happening", for a Campus Ambassador. Team hub → Nana-HR & hiring (`app/(main)/admin/team/hr/page.tsx`): the terms form now
opens under the applicant, scrolls into view with the heading "Onboarding documents for <name>" focused, hides salary fields for contract
roles, shows errors in place, and the drafts open there too (before, it opened at the top of the page, out of sight on a phone).
`lib/hr-drafts.ts`: the Campus Ambassador Agreement (`ambassadorAgreement`) and the Contractor (Consulting) Agreement
(`contractorAgreement`), both independent contractors, with the DRAFT FOR COUNSEL REVIEW banner and company details from `COMPANY_INFO`;
`draftsFor` returns them (kind `agreement`) with the option grant and the announcement for contract arrangements; a `campus-ambassador`
preset from its listing (about 5 hours a week). No referral rates are written in (the agreement points at the programme's published
terms). Both are staff-library templates. Tests: `test:hr` (extended, now in CI).

**Growth measurement (v0.175.0)** — step 1 of the six-step growth plan, built from the approved mockups (`docs/GROWTH.md`,
`docs/mockups/growth/`). A visitor's first page sets a first-party `na_src` cookie with the channel that brought them (`?by=`, `?src=`,
utm tags, the referring host, the landing page: `classifyTouch` in `lib/growth.ts`, set in `middleware.ts`); `?by=<username>` also works
like `/r/<username>` for referrals. The referral claim at sign-up now also writes `growthMembers/{uid}` (channel and a small detail; the
channel only for teens and children). Installs are counted from `appinstalled` and the installed app's first open; first value at the
server paths that already exist (jobs, Nana Jobs, Academy, Exam Prep mocks, Notes Life, Business books, bookings, Community) and for
journals from the browser, checked by the server; a once-a-day "seen" marks returns in weeks 1 to 4, with `?r=` on bells, push, the
digest, reminders and Nana Jobs links. Admin → Growth (`/admin/growth`) reads an hourly snapshot (`statCache/growth`): every channel,
a channel's funnel with the biggest drop, weekly cohorts with what brings them back, and creator links joined with the referral data.
Members get "Your invite link" on My account → Growth → Referrals. Privacy Policy line, help article `invite-link`, server-only rules and tests
(`test:growth`, `test:growth-server`, rules).

**Notes Planner (v0.178.0, 16 Nov 2026)** — the owner shared Charlie Hills' article "5 things to build with Fable 5.2" and asked where
it could make #NotesApp better; build 4 ("plan your year like a product launch") became a personal planner on My Calendar. Mockups
were approved the same day ("planner approved build"). Only the idea is used; the questions and Nana's instructions are our own words.
`lib/planner.ts` (pure): the plan's dates (the 1st of next month, 12 months; a teen may plan one term), `cleanPlan` (what Nana wrote
or the member typed, checked), Nana's reply markers (`[[PART n]]`, `[[SUMMARY]]`), the interview's progress, ticks and the streak, the
Sunday review, `planEntries` (each month's project on its last day and the Sunday review, as the calendar's new `plan` kind), her
choices and when the bells are due. `lib/planner-nana.ts`: what Nana is told for the interview, the plan (JSON, our own tools first,
never invented facts) and the review note, with the teen wording and the care rules. `lib/planner-server.ts`: encrypted storage
(`ACCOUNT_DATA_KEY`) in server-only `plannerPlans`, `plannerDays` and `plannerReviews`, Nana through the meter (her answer is kept even
when Nana can't reply), by-hand plans and edits, ticks, reviews, the optional passkey lock (a signed httpOnly cookie for `/api/planner`),
`planCalendar` as a My Calendar source (left out when locked), Download, Delete, account closure and `plannerBells`. Routes:
`/api/planner` and `/api/planner/unlock`. Screens in `components/planner/`: `/calendar/planner`, `/calendar/planner/review`,
`/calendar/planner/settings`; `PlannerDay` puts the month's project and the tick boxes above the day in My Calendar, which gains
Calendar | Planner tabs. The private feed gets a "Notes Planner" switch, off by default, titled "Planner" unless she chooses titles.
Tests: `test:planner`, `test:planner-server`, rules. Still to measure: what one interview costs on the real model.

**Moments: tidy up and captions (v0.179.0, 16 Nov 2026)** — second item from Charlie Hills' article (build 3), built from the approved
mockups (`docs/MOMENTS_TIDY.md`). Behind `NEXT_PUBLIC_MOMENT_TIDY_LIVE` (off). **Trim the pauses:** the browser decodes the
recording's sound (`lib/moments-tidy-client.ts` `readSound`), `findPauses` marks stretches quieter than this recording's own speech
for longer than ¼, ½ or 1 second, less a breath each side, and `playSpans` gives the stretches that play. Nothing is re-made: a moment
keeps `spans` (flat in Firestore) and the viewer skips between them (`playhead`); a long recording is dealt out over moments by playing
time (`splitSpans`), and `/api/video` takes `playSec` so a trim can use fewer of the week's video moments (each moment is still held to
90 seconds of playing time when it is made). **Captions:** 16 kHz mono WAV pieces of at most 45 seconds go to `/api/moments/captions`,
then to Workers AI Whisper (`lib/moments-captions-server.ts`); nothing is kept but a daily count (`momentCaptionUse`). Timed words
are corrected in `components/moments/TidyPanel.tsx`, stored on the moment (`captions`), checked with the moment's text by the content
checks, and drawn by `CaptionOverlay` with the current word marked. Voice-overs get both (`audioSpans`). Tests: `test:moments-tidy`
(pure and emulator), rules. Verified in a browser on a plain video; not on Stream's player or the real speech model (HANDOVER 141).

**Moments redesign (16 Nov 2026)** — the owner shared a Moda canvas ("Moments Redesign", six phone and six desktop screens) and asked
for all of it. `MomentComposer.tsx` is now a full page in up to three steps (New moment, Trim the pauses, Check your captions) with
the tidy logic in `useTidy.ts` and the shared pieces in `tidy-parts.tsx` and `icons.tsx` (`TidyPanel.tsx` is gone); `MomentViewer.tsx`
is a light page with a rounded stage and the owner's or viewer's controls under or beside it; the settings are cards with switches.
Every behaviour is kept. Differences from the canvas are listed in `docs/MOMENTS_TIDY.md`.

**Moments fixes (v0.180.1, 17 Nov 2026)** — the owner reported from the live site that "the audio removes the video". In
`MomentViewer.tsx` the Stream video and the voice-over were siblings with the same React key (the moment's id). That was harmless
while the viewer rarely re-rendered; captions made it re-render several times a second (`setHeard`), and React duplicated the
"Loading the video…" placeholder on each one and never mounted the player. The voice-over now has its own key (reproduced on the
emulators: 21 copies before, 1 after). In `MomentComposer.tsx` the trim and caption steps for a voice-over now show the video or
picture it goes over, with the voice-over's controls under it.
**Notes Live Studio: automatic subtitles (v0.181.0, 17 Nov 2026)** — the owner asked whether the Cloudflare transcription built
for Moments could drive subtitles in the studio, approved the mockups and added a rule: a lone voice has no name
(`docs/STUDIO_SUBTITLES.md`). Each speaker's own device listens to its own microphone (`useLiveSubtitles.ts`), sends a few seconds
at a time to `/api/studio/subtitles`, and posts the words as a line (`studioStep` `say`); the room's document carries up to two
lines (`studio.said`) and `ProgramFrame` draws them in Clean, Bold word or Colour word, the highlight moving evenly through the
line. `voiceAlone` leaves the name off when nobody else's microphone is on. Tests: `test:studio`, `studio.emulator.ts`.

**Moments captions froze on the first word (v0.181.1, 17 Nov 2026)** — reported by the owner from the live site. Captions follow the
time the Stream player reports; the viewer read that from the player's messages in one shape only, and on the real player got a single
reading. `StreamMoment` now keeps time three ways: the messages read in every shape (`playerNews`), the player SDK asked five times
a second, and a clock from when the video started when both are silent (`playClock`, `lib/moments-tidy.ts`). Not verified against
the real player from the build environment.

## Console fixes: app → main-site navigation, Admin → Maintenance, web-app meta (v0.183.1, 17 Nov 2026)

The owner sent the browser console from Admin → Maintenance on app.naapp.tech.

- **Blocked RSC fetch.** A link inside the app to a main-site page (`/challenge` and the rest of `APP_TO_MAIN` in `middleware.ts`) is
  followed by the router with a background fetch for the page's RSC payload. The middleware redirected that fetch to www., which the
  browser blocks as a cross-origin request ("Request header field rsc is not allowed"), then fell back to a full page load. Next.js hides
  its RSC headers and `?_rsc` from middleware (`server/web/adapter.js` strips `FLIGHT_PARAMETERS`) and only rewrites redirects for the
  pages router, so the middleware now tells the router's fetch apart by the browser's fetch metadata. A `Sec-Fetch-Mode` other than
  `navigate` with a `Sec-Fetch-Dest` other than `document` gets an empty 204 on the same origin, and the router does a full load of the
  same address, which is then redirected as before. Browsers without fetch metadata keep the old behaviour.
- **Admin → Maintenance 500.** `GET /api/admin/maintenance` read the backfill status, the recent runs and Nana's answer bank with no
  error handling, so any failing read took down the whole page. Each part now loads on its own: a failure is logged with its name
  (`[admin/maintenance] … failed`) and returned in `problems`, which the page shows; POST failures return their message. The cause in
  production is not known yet: the Vercel log line, or the page's message, will name it.
- **Meta tag.** `mobile-web-app-capable` is added beside Apple's `apple-mobile-web-app-capable` (Chrome's deprecation warning).

**Themes and kits: Nana sets up your site, and Review my site (v0.185.0, 17 Nov 2026)** — third in the owner's order after Notes
Planner and Moments; mockups approved the same day (`docs/SITE_NANA.md`). Fixed questions (no Nana until the end), then one Nana call
chooses kit, look, colours and buttons and drafts the words. `cleanDraft` (`lib/site-nana.ts`) keeps her to the facts in code:
`numbersIn` reads "25k" and "₦25,000" alike, and any price, duration or sentence with a number the member didn't give is dropped, as
are phones and emails they didn't type. `applyDraft` uses the kit's look and sections but none of its sample prices, and replaces the
member's own words only where they switch it on; the site before is kept 30 days (`putBack`). Review my site (`lib/site-review.ts`) is
pure and free; Nana's read adds banner rewrites and the last 30 days' numbers. Two bugs caught by the emulator test: undefined fields
in the saved copy of the site (now written through JSON), and merged writes that could leave old draft fields behind (now
`mergeFields`). Tests: `test:site-nana`, `test:site-nana-server`.

**Merch in 3D (v0.186.0, 19 Nov 2026)** — last in the owner's order; mockups approved with the owner's four custom shirt designs
(₦10,000, a name on the back ₦1,500) (`docs/MERCH_3D.md`). The designs were cut out of their grey studio background (a flood fill of
mid-grey neutral pixels from the edges and down the neck). The 3D view builds every model in code with `three`: shirts are two
curved sheets cut to the outline by the texture's alpha, the back drawn in the shirt's main colour. Prices, colours, extras and the
batch moved into the pricing settings (`merch`), so Admin → Merch sets them with a change log; `quoteMerch` prices the item page and
checkout alike. Found while testing: a name typed while the 3D view loaded could be lost (now the latest choice is built when the
stage is ready), Front did nothing when the view was already on "front", and a long row of logos widened the page on phones.
Tests: `test:merch`, `test:merch-server`.

**Watch a live without an account (v0.193.0, 19 Nov 2026)** — the owner asked on 17 Nov for public live links to work for people without
an account, approved the mockups and asked that Admin can set guest limits (`docs/GUEST_LIVES.md`). `docs/GO_LIVE.md` already promised it,
but every part of a live (joining, the relay, the worker, the rules) needed a uid. Guests got their own path: a signed pass in a cookie,
`/api/lives/watch` for a shared, two-second view of the live and receive-only relay steps on their own Cloudflare session, a guest count
on the live, and conversions counted when a guest signs in. Admin → Limits sets guests on or off and the most per live. Teens: a teen
host's live stays members-only, `stageBarred` keeps teens off a guest-open stage, and their chat lines are hidden from guests. The pass
signing was split out of the pure rules so the browser bundle never carries Node's crypto.

**Square advert pictures for Notes Arcade; shapes never cross (v0.197.0, 21 Nov 2026)** — the owner asked for square advert slots in the
Arcade: "square can't fit in rectangle and vice versa". Adverts now carry up to three pictures: the wide one (`image`, 1200 × 628), the
billboard (`billboard`, 1600 × 900) and, new, the square (`square`, 1080 × 1080, `SQUARE_IMAGE` in `lib/ad-config.ts`, safe area the middle
864 × 864). The Arcade's square spots (Ludo's centre and yards, the tiles beside Naija Landlord's dice) became their own placement,
`arcadesq`, chosen on the campaign form like Notes Life: ticking it asks for the square picture (cropped by `ImageCrop` to the square
spec), and checkout and Admin → Ads refuse it without one. `/api/ads` gives `arcadesq` only adverts with a square and returns it, and
returns `billboard` for `arcade` too. `fitsSpot` and `spotPicture` (`lib/ads.ts`) hold the rule: a square spot takes only a square
picture, a billboard only a billboard picture, a wide spot any advert (its wide picture or the title). So `ArcadeAdSpot`'s square variants
draw the square picture (cover) and count under `arcadesq`, the banner keeps the wide picture, and Naija Run's 16:9 boards no longer
stretch the wide picture (`billboard || image` before): only adverts with a billboard picture go up, the rest of the street keeps
"Your brand here". Notes Life already used only billboard pictures. The specifications page has a "Square picture (Notes Arcade)"
section and `/api/ads/template?kind=square`. Tests: `test:ads`.

Then, the same day, the owner asked to "deploy ads, different designs for each Ludo square, each in Ludo yard color, then one center...
deploy directly on all games and all ad slots too... it should run 1 month". There is no database access from where the code is built, so
"directly" means in code, live on merge. Adverts can carry a `pin`: `forSpot` (`lib/ads.ts`) shows a spot the adverts pinned to it,
otherwise the unpinned ones, and never one pinned elsewhere; `/api/ads` returns pinned adverts only for `arcadesq`. Ludo passes
`ludo-yard-${p}` (0 green, 1 red, 2 yellow, 3 blue) and `ludo-centre`, Naija Landlord `landlord-tile` to both tiles. `lib/house-ads.ts`
holds the house campaign (`HOUSE_ADS`, weight 10, 21 Nov to 21 Dec 2026, Lagos time): the wide "Happy 34th birthday, Davido" advert
with a billboard picture on every wide spot except the digest plus `life` and `arcade`, and six square designs pinned to the Ludo
yards, the Ludo centre and the Landlord tiles, linking to `/arcade/tournament` (the wide advert to `/offers/DAVIDO-at-34`, the claim page from v0.196.0). Links are site paths (they stay on the visitor's domain; the
Life and Arcade hosts pass them on), and the digest is left out because its click link (`/api/digest/go`) reads `adCreatives/{id}` and
wants an https link. `loadActiveAds` appends the open ones after the paid-campaign budget check, so `/api/ads/track` counts them like any
advert; Admin → Ads lists them read-only. Tests: `test:ads` (forSpot, the window, no digest, the word limits, the pictures exist).
Then the owner asked to "make the yard pictures stronger": the yard picture (`.arc-ad-yard img`) goes from opacity .42 to .95, the
seed holder (`.ludo-yard-inner`) from `#f7f7f2b8` to `#f7f7f28c` without the blur, the circle round each seed from the yard colour at `55` alpha to `26`, and the yard's Sponsored label sits at the very top
(top .6%) so the yard designs' top line stays clear of it.

**Homepage doors and what a free trial kept you (v0.208.0, 25 Nov 2026)** — Victory Adugbo's external GTM review said the homepage spoke
to everyone at once and that claims needed proof. The owner chose a door per audience on one landing page ("4-in-1", which Victory
agreed with) and, instead of a commission calculator on the pricing page, the maths after a free trial, with the member's own payments.
Rules kept: nothing made up (sample dashboards are marked, figures are rounded down and hidden below floors, quotes only with permission),
and the trial card says "Free Basic suits you for now" when the plan didn't pay. The emulator test caught one real bug before shipping:
the later nudge first compared last month's payments as if charged at the trial plan's rate; they were charged at the member's current
plan, so the comparison runs the other way.

**Discover events, meetings, sessions in person or online, invitations (v0.210.0, 26 Nov 2026)** — the owner sent an event discovery page and
a plan-pricing page as the idea and approved the sample screens with "build with your recommendations", adding that events, meetings and
sessions should all work in person and online, and asking for an event kit. Decisions kept: tickets stay at the giving bands with no
commission; meetings and sessions carry the plan's commission; invitations get a weekly allowance by plan with packs. Two privacy points
came up while building: publisher settings are publicly readable, so a session's address and link live in a server-only `sessionPlaces`
document and reach a client on their booking; and an event's online link is hidden from people who aren't in once the event has tickets
or approval (older free events keep their public links, as before). Online meetings use the host's link for now: #NotesApp group calls
hold 4–6 people.

**Hiring on Notes Jobs: shortlist, interview scorecards, hired joins the team (v0.213.0, 10 Dec 2026)** — the owner sent a pitch
paragraph for #NotesApp as an all-in-one tool ("post jobs, receive applications, shortlist, interview, score, send offers...") and asked
to find every gap and build so the product backs each claim, one pull request per batch, nothing deployed until approved. This is batch 1,
the hiring part. Notes Jobs already had posting, applying, statuses, Nana-HR's check against the requirements and scheduled interviews;
three claims weren't true. **Shortlist**: a `shortlisted` status between Reviewing and Interview (`lib/jobs.ts`), with a bell to the
applicant, counted as still in the running (`IN_THE_RUNNING`), and scheduling an interview moves it on like Reviewing does. **Score**:
interview scorecards in a server-only `jobScores` collection, one per person per application (`{applicationId}_{uid}`), on the
job's requirements (1 to 5 each, any may be left blank), an overall score, a recommendation and a note; only the hiring team
(`hiringTeamFor`) reads or writes them, through `/api/jobs/manage` action `score`, and `firmBoard` returns them with a summary
(`scoreSummary`). Nana-HR still never scores: scores come only from people, which keeps the promise in the help article. Scorecards get
the application's `purgeAt` and are deleted with the application or the job. **Hired**: marking an applicant Hired invites them to
the organisation's team with a new `staff` role (`lib/org.ts`): on the team, not publishing. Publishing checks (`firestore.rules`
`orgRole`, courses, content, books, store) all look for `writer`/`admin` or explicit flags, so staff gets nothing by default; the
owner gives store, HR or books on the team page. The invitation logic moved out of `/api/org/team` into `lib/org-invites-server.ts`
(`inviteToTeam`) so both use the same plan, seat and duplicate checks; when there's no seat or no team plan the hire still stands and
Your jobs says why no invitation went. The team page now lets owners and admins change a member's role. Then the owner
added "Nana HR scores should come in handy too": Nana-HR now scores the written application on request (`nanaScoreJobApplication`,
`NANA_SCORE_SYSTEM` in `lib/app-replies-server.ts`), as JSON read by `parseNanaScore` (`lib/jobs.ts`): only the job's own criteria,
pulled into 1 to 5, with the quoted words each score rests on; an answer that can't be read shows nothing rather than half a score. It
sits on the application as `nanaScore`, shown beside the team's scorecards and kept out of their averages, because she reads only
the cover note and never the interview. She still never recommends hiring or rejecting, never compares applicants, and gets nothing
about protected characteristics; the applicant never sees it (`myApplications` strips it). Offer letters and
contracts for organisations are batch 2. Tests: `test:jobs` (statuses, scorecards, the hire invitation, a firm without a team plan),
`test:rules` (`jobScores` closed).

**Offer letters and contracts on Notes Jobs (v0.214.0, 10 Dec 2026)** — batch 2 of the "support every claim" work: the pitch says firms
can "send offers, offer letters and contracts", and before this an Offer was only a status with a bell saying the firm would "be in
touch". The only letter templates (`lib/hr-drafts.ts`) were #NotesApp's own, for its own hires, so they weren't reused: a firm's offer is
written from the terms the hiring team enters (`lib/job-offers.ts offerDocument`) in plain words, with "to be agreed" for anything not
given, the organisation's CAC number when it has one, and nothing made up; the form says it isn't legal advice. Two kinds: an offer of
employment (probation, notice) and a contract for services (independent contractor, own taxes, an optional end date); contract and
volunteer jobs start as the second. The offer lives in a server-only `jobOffers/{applicationId}`. The team drafts and previews it, sends
it (the application moves to Offer, the document is frozen on the offer so what's accepted is what was sent), and can withdraw it before
it's answered. The applicant sees it only once sent (`myApplications`, without who on the team sent it), and accepts by typing their full
name and ticking that they accept: the name and time are kept, the application becomes Hired and the staff invitation goes the same way as
marking Hired by hand (`addHireToTeam`). An offer lapses after its last day to accept (Lagos date). Offers follow the application's 6-month
clock, except an accepted one, which is kept with the hired application as the record. Tests: `test:jobs` (`offers.test.ts`,
`offers.emulator.ts`), `test:rules` (`jobOffers` closed).

**Invoices and proformas in Business books (v0.215.0, 10 Dec 2026)** — batch 3 of the "support every claim" work: the pitch lists
"invoices, receipts, proformas", and a seller's books had only receipts. A new Invoices tab makes proformas (a quote, valid until a date)
and invoices (the bill, with a due date) for a customer from the seller's items or typed lines, with a note. Sending numbers them (INV-0001,
PF-0001; drafts have none) and gives the customer a link at `/bill/<code>` (PDF, QR, WhatsApp or email). Sending an invoice books it as a
sale on credit through `recordSale`, once (clientId `inv_<id>`), so Money owed, reminders, statements and Pay now carry it with no new
paths; Part paid and Paid come from that sale. A proforma becomes a draft invoice in one tap. Void works on a sent document (an invoice's
sale is voided with it, not once part is paid). Owners, admins and managers only. Details: docs/BUSINESS-BOOKS.md §11. Tests: `test:books`,
`test:books-server`, `test:rules`.

**Scheduled journals (v0.216.0, 10 Dec 2026)** — batch 4 of the "support every claim" work: the pitch says "planning your journals", and
the editor could only publish now or keep a draft. The Status menu gains **Publish later** with a day and time (5 minutes to a year ahead,
`cleanPublishAt`). The journal is saved as a draft with `publishAt`; the reminders cron calls `publishScheduledNotes`, which claims each due
draft in a transaction (`publishingAt`, so two runs never publish twice), runs `gateJournal` as the writer (an org post's team member), and
publishes it with the date set to the run's time, then the followers' bell (`notifyNewPostServer`, which already sends once), @mentions
and the `post.published` webhook, and a bell to the writer. A post the check stops stays a draft with `scheduleError` and its time cleared;
a checker that can't answer leaves it for the next run. Write lists "Scheduled for" with the Lagos time. No rules change. Tests:
`test:scheduled-posts`, `test:scheduled-posts-server`.

**Customers in Business books (v0.217.0, 10 Dec 2026)** — batch 4b of the "support every claim" work ("setting up ... customer
relationships"). A Customers tab joins books customers, store buyers and session clients into one list with spent, visits, last visit,
owed, tags and private notes (`bookCrm`), one page per customer with their whole history, "Not seen lately" for lapsed regulars, a CSV,
and Add to my books customers for a member who bought online. A sale paid in full can now name its customer. Owners, admins and
managers. Details: docs/BUSINESS-BOOKS.md §12. Tests: `test:books`, `test:books-server`, `test:rules`.

**Team hub for organisations (v0.218.0, 10 Dec 2026)** — batch 5 of the "support every claim" work ("the Team Hub, with
responsibilities, permissions, SOPs and policies, plus attendance, performance, compliance"). The owner decided the hub comes with every
plan on the seats each plan already has. `/organisation/hub` has five tabs: People & duties (`orgHubProfiles`), SOPs & policies with
versioned acknowledgements (`orgHubDocs`; an edit to the title or wording raises the version and asks everyone again), Attendance
(`orgHubAttendance`, one row per person per Lagos day, queried by `orgMonth`), Reviews (`orgHubReviews`: draft, shared, acknowledged
with a reply) and Compliance (`orgHubCompliance`, repeating due dates; `complianceReminders` in the reminders cron bells the owner and
the person looking after it 7 days before and once late). Owner and admins manage; writers and staff see the people list, the
documents and only their own rows. Tests: `test:org-hub`, `test:org-hub-server`, `test:rules`.

**Payroll on the Team hub (v0.219.0, 10 Dec 2026)** — batch 6 of the "support every claim" work ("payroll and remittances"). A Payroll
tab on `/organisation/hub` (`payroll-tab.tsx`, `lib/org-payroll.ts`, `lib/org-payroll-server.ts`, `/api/org/payroll`). Each person's
pay is set once (`orgPaySetups`: basic, housing, transport, other, pension on by default, NHF off by default because it is voluntary
for private employers, yearly rent for the rent relief). A month's run (`orgPayRuns/{org}_{YYYY-MM}`) snapshots everyone's payslip:
PAYE is the year's tax on 12 × (gross − pension − NHF) − rent relief on the Nigeria Tax Act 2025 bands (0% to ₦800k, then 15/18/21/
23/25%), divided by 12, and nil at or below the ₦70,000 minimum wage; pension 8% + 10% of basic, housing and transport; NHF 2.5% of
basic. Figures checked on 10 Dec 2026 against PwC's Worldwide Tax Summaries, Forvis Mazars (rent relief) and PenCom (pension due
within 7 days of pay day); PAYE is due by the 10th of the next month, NHF within a month. A draft can be refreshed (deductions after
tax are kept) or deleted; approving fixes it, bells each person their payslip and adds each remittance to `orgHubCompliance` as a
one-off item, which `markRemitted` deletes once a reference is recorded. Owner and admins only; others see their own approved
payslips. The internal staff payroll at `/admin/team/payroll` is separate and unchanged. Tests: `test:org-payroll`,
`test:org-payroll-server`, `test:rules`.

**Team seat packs (v0.220.0, 10 Dec 2026)** — the owner's answer on extra seats for the Team hub: included on every plan, with extra
seats as packs, never per person, and no seat above ₦1,500. `lib/seat-packs.ts` holds the sizes (small 3, medium 5, large 9), who may
buy which (`packsFor`: Free Basic and Pro small only, Business all three, Enterprise none), the price a month or a year (10 months),
`activePack`, `orgSeatLimit` (plan seats plus a running pack), `orgCanHaveTeam` (Business and Enterprise, or Free Basic and Pro with a
pack; writers still need Business, since publishing for the organisation does), `canBuy` (no smaller pack while a bigger one runs) and
`applyPack` (the same pack runs on from its end; a bigger one starts now with the old pack's unused time converted at the price ratio).
Prices live in Admin → Pricing (`seatPacks`: ₦4,500, ₦6,000, ₦9,000 a month, so ₦1,500, ₦1,200 and ₦1,000 a seat). Payment kind
`seat_pack` (initialize: organisation accounts only, `canBuy`, discount target `seat_pack`; fulfil writes `users/{uid}.seatPack` in the
transaction; referral earning like a plan; revenue stream "plans"). Invitations (`inviteToTeam`, the team route), the hub's seat count
and the organisation page read the pack; Business books staff seats add `packStaffSeats` (`staffSeats(tier, caps, extra)`), and an
admin of a Free Basic or Pro organisation with a pack gets admin on its books. A lapsed pack removes nobody but blocks new invitations.
Also corrected the organisations, about, roadmap and help wording that still called the Team hub a future paid add-on. Tests:
`test:seat-packs`, `test:seat-packs-server`, `test:rules`.

**Admin dashboard in the account menu for staff (v0.221.0, 11 Dec 2026)** — the owner: "there is no easy way for NotesApp staff to access
dashboard from menu, make it possible for logged in staff to be able to add admin dashboard to shortcuts in the menu". `accountMenu` takes
`staff` (the `admin` claim, read with `adminAccess` in `components/shell/AccountMenu.tsx`); staff get a "#NotesApp staff" section first,
holding the Admin dashboard (`/admin`, open to any staff member) with an Add to shortcuts button, and it comes first in Edit → Add a
shortcut. Everyone else never sees it, and a pin left in the browser is dropped once the account isn't staff (`shortcutsFrom` keeps only
places in the menu). UI only: `/admin` and its API check the claims. Test: `test:menus`.

**Swiping profile videos and reacting to profile pictures (v0.223.0, 11 Dec 2026)** — the owner asked for profile videos to slide
"same way" as the new ClockIt-Na feed (play to the end, then the next) and for profile pictures to take likes and comments. Videos:
`components/media/SwipeFeed.tsx` is a full-screen scroll-snap list of a creator's ready videos in grid order (pinned first), opened by
a video tile or a `?post=` link; picture posts still open `MediaViewer`. Only the slide on screen mounts the Stream iframe
(`?autoplay=true&preload=auto`, no loop); the others show the poster. `lib/stream-sdk.ts` loads Stream's player SDK for "ended", play
and pause; if autoplay with sound is refused it falls back to muted with a "Tap for sound" button, and without the SDK a timer of the
video's length plus two seconds moves on (`lib/swipe-feed.ts`: `activeSlide`, `afterEnd`, `fallbackMs`). A transparent layer over the
video, stopping above Stream's control bar, lets a swipe scroll the list and a tap pause. `MediaViewer` was split so the feed reuses
`MediaPanel` (rail, caption, likes and comments) with its own video slot; ClockIt-Na can reuse both. Pictures: likes and comments live
under `profilePictures/{id}/pictureLikes` and `pictureComments` (not `comments`, which an open collection-group rule matches), both
closed to clients and served by `/api/media/pictures/[id]` (`lib/picture-reactions.ts`, `lib/picture-reactions-server.ts`). The
current picture is reacted to as `u:<uid>`, which records it in the album first. Rules: signed in, not a kid or suspended, not
blocked either way, the owner's `mediaSettings.pictureReactions` on (default on, switch in the Media studio), a teen owner hears only
from people they follow and their comments are read only by mutual followers, and commenting needs a verified email and passes the
content checks (`picture_comment`). Replies are one level deep; the author or the picture's owner can remove a comment. Bells: one
"like" per person, plus comment and reply. Photos (asked the same evening: "photos can swipe left or right while videos swipe up and down"): picture posts and site pictures
open in `components/media/PhotoFeed.tsx`, a sideways scroll-snap list of every picture of every ready picture post in grid order, then
the site's pictures, then a closing card (`photoSlides`, `photoStart` in `lib/swipe-feed.ts`). The slide on screen is `MediaPanel` told
which picture to show (`pictureAt`, which also turns off its own ‹ › and arrow keys); the others are plain pictures. The profile
picture album already swiped sideways in `PictureViewer`. The album opens from Media tiles and the profile picture, and `?picture=<id>` opens a
picture with its comments (the bell link). Tests: `test:media`, `test:picture-reactions-server`, `test:media-server`, `test:rules`,
`test:help`. Not tried on a phone or against Stream from here.

**Fewer Vercel requests, quicker chat (v0.223.1, 14 Dec 2026)** — the owner asked why NotesApp used 1.1M Vercel CDN requests in November with
under 2,000 members, and for a faster site and chat. Causes found in the code: Next.js preloads every link that comes on screen (1,427 links,
none switched off), so a feed of cards fetched each card's page, which also read and refreshed Vercel's page cache; 30 cached pages refreshed
every minute and journal pages every two. Fixes: `components/IntentLink.tsx` (preload on hover, touch or focus), longer `revalidate` times
with on-demand rebuilds where staff edit (Admin → Pricing already, Admin → Help added), once-a-day client checks, an optimistic "Sending…"
bubble in chat, robots.txt off `/api/`. Tests: `tsc`, `test:help` (now accepts any revalidate and checks the pricing rebuild), `test:chat`.
Not measured on Vercel from here: compare Usage → Edge Requests and ISR for a week after the deploy.

**A page for each content product, with analytics and settings (v0.236.0, 14 Dec 2026)** — Adams, looking at Admin → Content: "So it can
host general analytics as well as settings... same with other content products". Admin → Content now lists ClockIt-Na, NotesCube, Notes
Live, Events and Notes Market beside Journals, Notes, Academy, Naija Exam Prep, Topics and Sounds (`lib/admin-access.ts`: content,
moderation and product staff; Notes Market also Customer care). Each page (`components/admin/ContentProductPage.tsx`) has an **Analytics**
section (`components/admin/ProductOverview.tsx`) and a **Settings** section (`components/admin/ProductSettings.tsx`). Journals, Academy and
Sounds keep their pages and gain Analytics at the top; Academy also gains Settings (the Courses rows of Admin → Limits). Analytics comes from
`lib/content-stats-server.ts`, one reader per product over what the app already stores, with `select()` on only the fields it needs and
`count()` for collections it only counts: `notes`, `dramaSeries` + `dramaSales`, `mediaPosts` (videos; picture posts on their own line),
`cubeVideos` + `cubeChannels` + `cubeSubs`, `liveEvents` + `liveTickets`, `events` (coming up from `nextOccurrence`) + `eventRsvps`,
`storeItems` + `storeStats` + `storeOrders`, `courses` + `certificates`, and Sounds' house songs, `sounds`, `songTotals` and `songPlays`.
`lib/content-products.ts` `summarise` turns the rows into totals, live, creators, the ranking number, new in 7 and 30 days against the 30
before, 30 Lagos days, statuses, and the top and newest five; names missing from a row are read from `users/{uid}` (ten reads at most).
Snapshots are kept in `statCache/content_<key>` for an hour (`storedSnapshot`, as Traction); Refresh now counts again. `/api/admin/content-
stats` checks the same departments as the page's menu entry. Settings shows only settings that already exist: the Limits rows for the
product (Media, Courses, Audio rooms and live), the room settings for paid lives and guests, the ClockIt-Na watermark and the live recording
panel, saved through `/api/admin/limits` and `/api/admin/recording` as before, so Product & tech edit and others read. Settings kept
elsewhere are links (Video storage, Content checks, Recordings, Shops, Payments, Topics, Weekly digest, and Admin → Pricing sections that
now have anchors), and rules fixed in the code are listed with their values. NotesDrama's page (`/admin/drama`, added with its Seeds in
v0.235.0) gains Analytics and Settings and opens to content, moderation and product staff; Seeds stays super-only (its card and API check). Tests: `test:menus` (menu counts and `content-stats.test.ts`), `test:admin-users`
(`content-stats.emulator.ts`: every reader against documents shaped like the app's, and the hourly snapshot). Nothing to deploy.

## Translate with Nana everywhere (v0.263.0, 19 Dec 2026)

Adams asked for Translate with Nana in place of Translate to NKENNEAi, on Claude, in Igbo, Yorùbá, Hausa and Pidgin plus Kiswahili,
Luganda and French, in journals, chat, calls, audio, NotesCube, ClockIt-Na and NotesDrama. `lib/translate.ts` (pure): the eight
languages and how each is named to the model, pieces and their limits, batches of about 6,000 characters, the numbered-JSON prompt and
its parser, journals' Markdown read into blocks (moved from the old `lib/kiswahili.ts`), and WebVTT cues. `lib/translate-server.ts`:
`translateSegments` through `runAi` (own key, else Pearl metered), up to four batches at once, a broken batch retried piece by piece;
shared pieces kept in `nanaTranslations/{sha256(lang, words)}` (translation only, 120 days). Surfaces: `components/nana/TranslateWithNana.tsx`
(button, eight-language sheet, `useNanaTranslate`), `components/JournalTranslate.tsx` (every free journal; premium stays with subscribers),
`components/messages/ChatNana.tsx` and `Thread.tsx` (eight languages, scheduled calls' topic), `components/messages/VoiceNoteNana.tsx` with
`lib/voice-note-server.ts` (Workers AI transcript in 30-second pieces via `splitWav`, then Nana), `components/cube/CubeTranslate.tsx` with
`lib/cube/translate-server.ts` (title, description, summary, chapters; English captions translated and uploaded with `uploadCaptions`,
the player reopened on that track at the same second), ClockIt-Na's caption, and NotesDrama's ⋮ menu (`episodeTexts`/`translatedEpisode`
in `lib/drama.ts`, the episode in view translated as it is reached). Removed: `lib/kiswahili*.ts`, `/api/kiswahili/*`, the NKENNEAi admin
page and the editor's Kiswahili option; help article `translate-with-nana` (the old slug redirects). Not built: live speech translation
during calls (calls have no chat), Translate on comments. Not checked live: Stream's acceptance of caption tags for Pidgin, Luganda,
Yorùbá, Igbo and Hausa.

**Three numbers for our own video server and Lagos data centre (v0.264.0, 19 Dec 2026)** — Adams asked for the three numbers from the
plan for local infrastructure (NotesApp's own video server in the seed round, a Lagos data centre in the Series A) on the admin dashboard.
`gatherTriggers` (`lib/ops-metrics-server.ts`) adds a sixth card, `local`, labelled with the two new Na- names (**Na-Herald**, the video
server; **Na-Citadel**, the data centre; both added to `docs/ENGINEERING_GUIDE.md`'s names). Video watched: Stream minutes viewed in the
last 30 days and by viewer country, from Cloudflare's GraphQL analytics (`videoWatched`; new setting `CLOUDFLARE_ANALYTICS_TOKEN` with
Account Analytics: Read, falling back to `CLOUDFLARE_STREAM_TOKEN`), line 10 million minutes. AI spend: `nanaSpend/{YYYY-MM}` (allowance
plus credit, Lagos months) at Admin → Pricing's dollar rate, this month so far and last month, line US$15,000; content checks and Workers AI
aren't metered yet, and the note says so. Use from Nigeria: `/api/perf` now adds one to `perfcc:<day>` (Redis hash, 35 days, in memory
without Redis) for the country of each sampled page timing, from Vercel's geolocation or the `na_cc` cookie; only the count is kept. Falls
back to the share of video minutes watched in Nigeria. Line 70%. `localStatus` (`lib/ops-metrics.ts`) reads video or AI over its line as
crossed only when most use is from Nigeria, otherwise as getting close. `Trigger.stage` takes a name as well as a number (`stageLabel`).
Tests: `test:ops` (`shareOf`, `localStatus`, formats), `test:ops-server` (the card against nanaSpend and country counts, Cloudflare not
connected). Not run here against Cloudflare's analytics; after deploy, add the token if the card says so.

**Library documents for several departments (v0.269.0, 19 Dec 2026)** — Adams added the founder's memo on our own video server and
Lagos data centre to Admin → Team → Library for Engineering and wanted Executive to see it too, but the form let a document open to one
department only. The data already allowed more (`StaffDoc.depts`, used by seeded documents, and `canSeeDoc` checks it), so the form's
Department list is now ticks ("Departments"), `cleanDoc` (`lib/staff-ops.ts`) takes `depts` (kept in order, repeats and unknown keys
dropped, the first also stored as `dept`) and falls back to the single `dept`, and `updateDoc` keeps the document's departments when an edit
doesn't send them and removes `depts` when it stops being a department document. New-version reminders (`tellScope`) reach every ticked
department. Tests: `test:hr` (`cleanDoc` and `canSeeDoc` for two departments). After deploy: Edit the memo, tick Executive, Save.

## Translate with Nana on long NotesCube videos (v0.270.2, 19 Dec 2026)

Adams reported Translate with Nana ending in "Something went wrong. Try again." on LOVE CIRCLE (a feature film). The whole caption
track was translated in one request; with a film's thousands of lines that ran past the request's time limit, and the platform's
timeout page isn't JSON, so the page showed its generic error. Now `cubeTranslation` returns the title, description, summary and
chapters with `captions: "pending"` and a part count, and the page sends `{ to, part }` for each part (`cubeCaptionsPart`, 250 lines a
part, `maxDuration` 120); the last part reads every kept line back (no new calls), uploads the track and returns "track" or "lines".
`CubeTranslate` shows "part n of m" and Try again from the part that failed. `BATCH_CHARS` 6,000 → 3,000 and up to 8 calls at once, so
a full `/api/nana/translate` request is one quick round; `NANA_TRANSLATE_DAILY` default 80 → 300. Test: `cube.emulator.ts` (parts,
read-back, kept track for the next viewer, lines when Stream refuses).

## NotesCube: the player's own CC button (v0.275.1, 20 Dec 2026)

Adams: "CC seems to have been totally removed", with the watch page saying "Captions in Igbo are on in the player (CC to change)" and no CC
in sight. No change of ours removed it: NotesCube's CC was Stream's own button in its player's control bar, which hides while a video
plays and on some phones doesn't show at all, and the page had nothing of its own. `CubePlayer` now draws a CC button in the player's top
corner (`CaptionsButton`): it shows the language on ("CC · IG"), and its menu lists Off and the video's ready caption tracks from
`GET /api/cube/videos/[id]/captions` (`cubeCaptionTracks` in `lib/cube/translate-server.ts`: English first, then the eight Translate with Nana
languages, then any other; asked only when the menu is first opened; 60 per 10 minutes per address). A pick reloads Stream's player with
`defaultTextTrack` (or none for Off) from where the video was, playing if it was. A new translation opens the player on its language
again. Test: `cube.emulator.ts` (order, ready only, Stream down or not set up gives none, a video the viewer can't see is 404).


## NotesCube: no CC button in the player's top corner (v0.276.2, 20 Dec 2026)

Adams, after v0.275.1: "The CC top right is taking position for the channel logo+word mark (the cc down is enough)". His screenshot shows
Stream's own CC button in the player's controls at the bottom, and its menu lists every caption track, translated ones included. So the
top-corner `CaptionsButton`, `GET /api/cube/videos/[id]/captions` and `cubeCaptionTracks` are gone again, and the watch page goes back to
"(CC to change)". That corner stays free for the channel's logo and wordmark.


## The challenge page redesign (v0.278.1, 21 Dec 2026)

Adams: "redo challenge page", from his Moda canvas "Challenge page redesign" (a 1440 desktop page and a 390 mobile page). `/challenge`
(`app/(main)/challenge/page.tsx`) is now a server component in the canvas's sections: a dark gradient hero (eyebrow, the two-line title,
the banner, and three figures: the monthly total, the prize each and the status), "How it works" as four numbered cards with the last filled
crimson, "What each ₦… is made of" as a proportional bar plus the cash card and the credit and followers cards, the ground rules numbered
1 to 7 beside their heading, and a dark closing band with Nana. Every bar and amount comes from `challengeSettings` (Admin → Growth →
Challenge; the prize is credit + cash + the followers' pool, the monthly total that times the paid places, the cash after VAT from `vatPct`),
falling back to `DEFAULT_CHALLENGE` without a database; the page revalidates every 5 minutes, and its metadata description no longer
carries figures. `components/challenge/ChallengeStatus.tsx` now exports `ChallengeHeroStatus` (the hero's third figure: "Not live yet" or
"Open now" with the places left) and `ChallengeClosing` (the closing band: the canvas's "Want to be first to know?" while closed; "Enter
the challenge" with places left, Enrol, Create an account and the winners once open). On phones the bar shows only the amounts. On desktop
only, the challenge artwork from `/brand` (`/images/brand/challenge-graphic.webp`) sits under "The ground rules" heading (Adams: "below
the ground rules on desktop alone, can we have that challenge image on /brand page").

## ClockIt-Na like TikTok: titles, Hide, editing, the remix pile and its own bar (v0.280.0, 21 Dec 2026)

Adams sent four TikTok screenshots: "it should have title which is short... the long Descriptions on ClockIt-Na should on default show
first 3 lines with a show more/less link... the full description should be scrollable... a hide all icon and text button. Creators should
be able to edit title or descriptions... Remix should also allow placing the original video by side or top/bottom position or using only
sound... links back to original and shows a remix counter on the original as well as clicking counter should show a pile of remix... that's
how ClockIt-Na should be on opening it". The mockups (`docs/mockups/clockit-tiktok/`) were approved with "they can have inbox which is
shared with whole of notesapp, replace friends with any other important tab... maybe analytics, retain everything else we had already".

- **Title:** `mediaPosts.title`, one line, up to 80 (`MEDIA_TITLE_MAX`, `cleanTitle`), checked with the caption by the same content gate
  and removed with it on a takedown. The studio has a Title box above the (now) Description; a remix's title starts as "Remix of @x".
- **Description:** `Description` in `ClockitFeed` clamps to three lines with more; opened, it scrolls inside 38% of the screen with less,
  and the video darkens behind it. Taps on it don't pause the video.
- **Hide:** the eye at the top (and Clear screen in More) hides the rail, the words, the top bar and the bottom bar; Show brings them back.
- **Edit:** `EditClockit` (More → Edit title and description, own videos) PATCHes title, caption and audience.
- **Remix pile:** the 🔁 count opens `RemixPile`: public remixes (`remixOf.id ==`, audience everyone, not teen or suspended creators),
  Most watched (`trendingScore`) or Newest, up to `REMIX_PILE_MAX`; a tile opens the Remixes feed (`/clockit?remixes=<id>&v=<tile>`).
  With no remixes yet, the count goes straight to the studio. Each remix stores `remixOf.kind`; only `sound` is recorded today. The
  side-by-side, top-and-bottom and picture-in-picture recorder is the next PR: it needs the original's HLS drawn onto the studio canvas
  (hls.js) with its audio mixed in.
- **Bar:** `ClockitBar` takes the phone's bottom tabs' place inside ClockIt-Na: Home (#NotesApp's home, `/journals`, with the #NotesApp
  mark: Adams, "there has to be a way to get back to either notesapp home or profile"; For you at the top is the feed's start), Analytics (`/profile/analytics?tab=adshare&kind=clockit`),
  +, Inbox (`/messages`, the shared NotesApp inbox with its unread count) and Profile. The top + moved into it; back, the tabs, sound, full
  screen and Go live stay.
- **Studio:** the Post your ClockIt bar is solid, so it no longer overlaps the preview.

Tests: `clockit.test.ts` (`sortRemixes`, the remixes link), `tests/clockit/remixes.emulator.ts` (`test:clockit-server`: the pile and
feed leave out followers-only, teen and suspended remixes; title edit, clear and owner-only).
## ClockIt-Na's logo, brand page, emoji and stickers (v0.279.0, 21 Dec 2026)

Adams sent ClockIt-Na's brand sheet and logos ("Brand guide for ClockIt-Na by NotesApp... fix on ClockIt-Na and on brand guide and add to
emoji sets and and sticker sets"): the 👌 hand holding a clock with a red swoosh, as an icon (on white, black and crimson), a landscape
logo on white and on black, a stacked logo with "clock it. make it. done.", the colours (black, white, crimson #C8102E, peach #F7C9A8 for
the skin only) and the clear space (the clock's height). From his files: `public/images/brand/clockit-icon.png` (the icon cut out of its
black field onto a clear background, 512, with `clockit-icon-192.png`), `clockit-app-icon-512.png` (on black), `clockit-favicon-48.png`,
`clockit-apple-touch-180.png`, `clockit-lockup.webp`, `clockit-lockup-dark.webp`, `clockit-logo-stacked.webp`, `clockit-brand-sheet.webp`,
and the 96 px emoji `public/images/emoji/brands/clockit-na.png`. `lib/brands.ts` gives ClockIt-Na those marks, colours, notes and the
emoji picture in place of the 👌 glyph, so `/brand/clockit-na`, the Our brands emoji pack and the brand stickers (`lib/stickers.ts`, every
mark but the app icon and the brand sheet) follow; `scripts/brand-pack.mjs` re-ran, so the logo pack has a clockit-na/ folder.
In the app, `components/clockit/ClockitMark.tsx` (`CLOCKIT_ICON` in `lib/clockit.ts`) replaces the 👌 on the phone tab bar, the Explore
apps card, the ClockIt-Na shelf, the studio's notices, Saved, a profile's "Watch in ClockIt-Na" and Original sounds; /clockit and
/clockit/create use its favicon and home-screen icon. `CLOCKIT_EMOJI` stays for plain text (titles, tab labels, share text).


## ClockIt-Na: side by side, top and bottom, picture in picture and sound only remixes (v0.281.0, 21 Dec 2026)

Adams: "Remix should also allow placing the original video by side or top/bottom position or using only sound... people should be able
to choose the kind of remix they want... but which ever also links back to original and shows a remix counter". Built to mockups 5 and 6
(`docs/mockups/clockit-tiktok/`), after v0.280.0 stored the kind and added the pile, then "merge these and build the remix layouts next".

- **Choosing:** a remix with a video opens the studio on `RemixChooser` (Side by side, Top and bottom, Picture in picture, Sound only,
  `REMIX_CHOICES` and `REMIX_KIND_NOTE`); the chip at the top reopens it until the first clip. Picture in picture has **Move**
  (`nextCorner`), starting top left, clear of the tools.
- **The original:** `remixSource` now gives `hls` (`streamHlsOf`, Stream's playlist). `lib/remix-original.ts` plays it in a
  `crossOrigin="anonymous"` element of its own (made once, so its sound can be taken once) through hls.js 1.7.4, imported only here, or
  Safari's own HLS. Stream answers playlists and segments with `Access-Control-Allow-Origin: *`, so the canvas stays readable; the first
  frame is checked (`canvasReadable`) and a tainted canvas or a load that fails switches to Sound only with a note.
- **Drawing:** `drawFrame` takes the layout: `remixRects` puts theirs left or on top or in a 9:16 corner box a third wide, and
  `drawPicture` fills each box with the middle of its picture (`coverCrop`). The look applies to yours only; words go over everything.
- **Sound:** one studio `AudioContext` (`routeSound`): mic + original while recording, upload + original while rendering an upload; the
  original is also heard, so you can move to it. A layout leaves off the NotesApp or Original sound it came with (the original's sound is
  already in the video, and posting matches the Original sound again from the audio, so its creator keeps the credit); Sound only puts it
  back.
- **Length:** a layout stops at the original's end (`remixLimit`), and an upload longer than the original is refused with why.
- **Posting:** `remixKind` is the chosen kind (Sound only when the original isn't showing).

Checked in Chromium with a fake camera and Stream's public demo video: each layout draws, Move cycles the corners, and a 4.6 s side by
side recording is a 720×1280 MP4 with the original on the left, the camera on the right and sound. Tests: `clockit.test.ts`
(`remixRects`, `remixLimit`, `coverCrop`, `nextCorner`).


## ClockIt-Na's bar: the logo in place of Analytics (v0.281.1, 21 Dec 2026)

Adams, with a screenshot of the For you feed: "analytics should change to clockit-na logo and should open this rather". The second tab of
`ClockitBar` is now the ClockIt-Na mark (`ClockitMark`), lit while For you is showing; tapping it goes to For you (from any tab, a
creator's videos or a remix pile) or back to its first video. Analytics is still the button in the studio's top bar and under the profile.
The bar is now Home (#NotesApp) · ClockIt-Na · + · Inbox · Profile.


## ClockIt-Na: a NotesApp sound after posting, and the Original sound notice where sounds are picked (v0.282.0, 21 Dec 2026)

Adams: "every clockit-na should have option of adding notesapp sound if creator wants and add the notice to \"Use this sound\" and the
sound picker, as one change" (and "dont build back-fill": videos posted before Original sounds keep no Original sound).

- **Before posting** the studio already had the picker (while recording and on the post screen). **After posting**, More → Edit title
  and description now has it too: `updateMediaPost` takes `songId`, checks it with `findSong` (refuses an unknown one, and the video's own
  Original sound, which would play twice), sets `sound` and moves the use counts (`countUse` -1 / +1, artist songs only). "" takes the
  song off. The video file isn't touched, so its Original sound stays.
- **The notice:** `ORIGINAL_USE_NOTICE` in `lib/original-sounds.ts`. `SongPicker` (studio, Media studio, Moments, Edit) shows it under the
  list when the chosen sound is an Original sound, with "Is this your audio?" to its claim page; a chosen sound outside the list (opened
  from Use this sound) is shown, chosen, at the top. ClockIt-Na's More → Use this sound carries a one-line version (`isOriginalSoundId`).
- Tests: `tests/media/media.emulator.ts` adds, refuses an unknown song and takes it off.

## ClockIt-Na: the date on every video, and Download video in Share (v0.283.0, 21 Dec 2026)

Adams: "each clockit-na should have date we missed that". `clockitWhen` (lib/clockit.ts): just now, 5m, 3h, 2d ago for the first week, then "21 Dec" (with the year when it isn't this year), Lagos time; shown after the name with the full date on hover. "Share to journals also moments": Share to Moments was already in the menu (`ShareToNotesApp`, behind `NEXT_PUBLIC_MOMENTS_LIVE`); checked with the flag on.


Adams: "share should have a download button that allows viewers to download clockit-na videos" and "if possible fix download". ClockIt-Na
had no way to download at all (Media's viewer had Save). `ShareMenu` (components/share/ShareToNotesApp.tsx) now takes an optional `top`
row; ClockIt-Na's Share puts **Download video** there. It uses the Media download as it is (`downloadMediaVideo` →
`/api/media/posts/<id>/download?video=1`): the marked MP4 with a see-through @username and the NotesApp mark, only when the creator allows
downloads (off by default; teen accounts can't), counted in downloadCount. With downloads off it is greyed with why; on your own video it
reads "Turn on downloads" and switches them on (the MP4 takes a few minutes). Checked with screenshots: on, off and the download called.



## ClockIt-Na: Duet, Stitch and Swap on every remix (v0.284.0, 21 Dec 2026)

Adams approved the live mockups ("approved all your mocks-build"): screens 11 to 13 are Duet and Stitch in the remix chooser, picking their
part, and a posted Stitch. Then: "all remix should have possibility of swapping creator position with other position".

- **Duet:** `side` keeps its id (posts already carry it) and is labelled "Duet (side by side)"; a posted one says "Duet with @them".
- **Stitch:** a new remix kind (`stitch`, server-validated through `isRemixKind`). In the studio a panel picks where their part starts and
  how long it is (1 to 5 s, `stitchPart` keeps it inside the original) with Preview. Recording starts by playing their part full frame
  (with its sound, mixed with the mic) and carries straight on into the camera; the record button can't pause in the middle of it. An
  upload is rendered with their part first. It keeps the plan's limit (their part counts towards it). The posted video says "Stitched
  from @them". A layout's dropped NotesApp sound rule applies (their sound is in the video).
- **Swap:** the ⇄ tool on the right for every kind with the original showing, before the first clip. `remixRects(kind, W, H, corner,
  swap)` swaps the two boxes; in picture in picture theirs then fills the frame and yours is the corner box (drawn on top with the
  shadow and white edge). A swapped Stitch records yours, then on Next plays their part onto the end; yours stops early enough to fit.
- Checked in Chromium with a fake camera and Stream's demo video: Stitch 7.2 s (theirs first), swapped Stitch 13.1 s (yours, then their
  5 s), Duet and picture in picture swapped. Tests: `clockit.test.ts` (`remixRects` swap, `stitchPart`, `remixLimit` stitch).

## ClockIt-Na: photo ClockIts with a sound and transitions (v0.286.0, 21 Dec 2026)

Adams: "creators can post one image patched with sound or multiple image patched with sound and transitions"; mockups 15 and 16 approved
("approved all your mocks-build").

- **Timing (`lib/photo-reel.ts`):** `reelCuts` (one photo shows 8 s; several show 1.5, 2.5 or 4 s each, shrunk to fit the plan's longest
  video; up to 10). "To the beat": `findOnsets` finds the song's beats from its hook (energy jumps in 50 ms windows), `beatCuts` moves each
  cut to the nearest beat within half a photo, keeping a second per photo. `reelFrame` gives the photo showing, its slow zoom (8%) and the
  next one coming in over the last half second.
- **Studio:** a third source, **Photos** (not in a remix). Pick, reorder (tap to move earlier), remove, add; the preview loops on the
  studio canvas with the look and words, and the song plays. **Next** records it in real time from the canvas, with the song decoded
  (`decodeAudioData`) and played from its hook into the recording, so the video has the song in it. If the song can't be fetched, the
  video is silent and the song is played beside it like any other post.
- **Posts:** `reel: { cuts, songIn }` (`cleanReel`; songIn only with a song). The feed and the Media viewer don't play the song again
  when it's in the video; a photo ClockIt with its song in it can't change song (Edit hides the picker, the server refuses). The feed
  shows a bar per photo (`slideAt`).
- Checked in Chromium: three photos with Leave Am, Slide, rendered to a 7.4 s video with sound (rms 0.14). Tests: `photo-reel.test.ts`
  and `media.emulator.ts`.

## ClockIt-Na: live wars, Fan wars, Tap wars and the Gifting challenge (v0.287.0, 21 Dec 2026)

Adams, on the ClockIt-Na live mockups: "approved all your mocks-build". Built on the rooms, stage invites, gifts and highlights that
were there; nothing new to join or pay through.

- **The choice:** `GoLiveNow` (components/lives/ProfileLive.tsx) shows `FormatPicker` when opened with `?from=clockit`: Just me, Fan wars,
  Tap wars, Gifting challenge, and Stream a game / Play a friend live as disabled "Coming soon" rows (`FORMAT_ROWS`). `go_live` takes
  `format`; `startProfileLive` → `startProfileRoom` → `openRoom` stores `RoomDoc.format` (Fan wars and a challenge refuse gifts off).
- **The round:** `RoomDoc.battle` (`LiveBattle` in lib/live-wars.ts): `kind` fans | taps | goal, `round`, `status` on | done, `sides`
  (uid, name, username, `score`, top three `fans` { uid, name, n }), `minutes`, `startedAt`, `endsAt`, `forfeit`, `gifts` (Tap wars:
  gifts add points), `goal` { giftId?, giftName?, target, promise?, reachedAt? }, `winner` (a side's uid, "" for a draw), `countedAt`.
  Server-written only. `{ action: "battle", id, op: "start" | "finish" | "clear" }` on /api/community/rooms (`battleStep`): only the host
  starts or clears, in a profile live; a war needs the guest on stage (`stageOf`; the host picks if several). With the studio on, the
  layout goes to Auto with no focus (side by side); without it the screens draw `BattleStage`, the two side by side. The host may end a
  round early; anyone may `finish` once `endsAt` passes (every screen asks when its timer hits 0, the host at once, others after 2–6 s).
  `endRoom` finishes a round still on, and deletes `communityRooms/{id}/wars` once the live has ended. Start, goal reached and result are
  chat lines (new room event kind `battle`, weighted like a burst for the highlight's busiest stretch).
- **Points:** Fan wars ₦1 a point; Tap wars a tap a point and, with gifts on, ₦10 a point (`TAP_GIFT_NAIRA`); a challenge counts the
  chosen gift's quantity, or naira for a total (`giftPoints`). Top fans are kept as each gift or batch arrives (scores only grow, so
  `withFan` is exact). Anonymous gifters show as "Someone" under a hashed key.
- **Gifts reach a side** from `notifyGift` in lib/payments.ts (runs once after a fresh settled payment) → `countBattleGift`: the gift's
  `liveId` room, its `publisherUid` must be a side and the round on. One transaction reads the room, the payment's marker
  `wars/r{n}/gifts/{reference}` (so a payment is never counted twice) and the fan's `wars/r{n}/people/{uid}`, then updates `battle`.
  The receiver is chosen by the viewer: the bar's 🎁 Gift @x buttons open the usual gift sheet for that creator with the live's id.
- **Taps:** phones batch taps and send `{ action: "taps", id, side, n }` about once a second (`useTaps`). `sendTaps` refuses the two
  creators and people not in the live, and keeps each viewer to `TAP_RATE` (12) a second with a `TAP_BURST` (24) bucket on their own
  people doc (`takeTaps`; extras dropped, a batch at most 60). Counted taps go to one of `TAP_SHARDS` (10) counters, never the room doc;
  `refreshTaps` sums the counters and reads each side's top three (`orderBy("s0"|"s1")`) onto the room at most every 2 s (claimed with
  `battle.countedAt`; totals never go down), and once more when the round ends. The route also rate-limits `room-taps`.
- **Highlights:** `makeLiveHighlight` (lib/live-highlights-server.ts): when the room's last round is a finished Fan wars or Tap wars
  (`warForHighlight`), the host's post takes the result as its caption (`highlightCaptionFor`, "Fan wars with @amaka · @emmanuel won
  7,980 to 5,020") and `guestHighlight` cuts a second clip of the same window for the other creator (checked like the host: not suspended,
  teen, child or hidden, has a username), posted as theirs with the same `fullLive`; its id is `cubeVideos.highlightGuestPostId`, and
  removing the NotesCube video drops both. If the guest's clip fails the host's stands and the guest's isn't retried. With several rounds
  in one live only the last finished one is named.
- **Rules:** `communityRooms/{id}/wars/**` server-only in firestore.rules. No composite index (single-field orderBy on a subcollection).
- **Not done:** the guest's camera being on is shown in the setup sheet (🎥) but not required by the server (an audio-only room can still
  run a round). Stream a game and Play a friend live are placeholders only. Rounds aren't kept as a history (the room holds the latest).
- Tests: `tests/live-wars/live-wars.test.ts` (`test:live-wars`: setup, points, fans, winner, tap bucket, lines) and
  `tests/live-wars/live-wars.emulator.ts` (`test:live-wars-server`: format on the room, start rules, paid gifts → sides, once per
  payment, anonymous fans, early finish host-only, tap caps and batched totals, taps-and-gifts, challenge reached, end of live), both in CI.

## ClockIt-Na profiles: creators' pages inside ClockIt-Na (v0.288.0, 21 Dec 2026)

Adams: "opening profile on clockit-na should actually open clockit-na profile which would then have a link to open the notesapp profile,
if you open a creator profile you will still see the creators details plus clockit-na contents plus, followings, fans leaderboard,
gifts, and messaging, opening your own profile add analytics, if i missed any important thing add it." Mockups in
`docs/mockups/clockit-profile/` (mockups.html and the webp). On approval: "approved, build, but borrow top 20 fan leaderboard from profile".

- **The page:** `/clockit/u/<username>` (`app/(main)/clockit/u/[username]/page.tsx`, `components/clockit/ClockitProfile.tsx`), dark and
  full screen like the feed, with ClockIt-Na's bar. Picture (LIVE from `/api/lives?profile=`, opening the live with `?via=clockit`), name,
  @username, bio; following, followers, likes and ClockIts; Follow (`lib/follows.ts`, the same record as everywhere), Message
  (`/messages/new?to=`), Gift (`GiftButton` as a sheet); #NotesApp profile › and `SubscribeButton`; the top three fans; tabs Videos,
  Pinned, Lives, Remixes and Sounds; ⋯ with Share (`ShareMenu`, link and QR), Report (`ReportDialog`) and Block (`/api/messages/block`).
  On a computer, two columns: details, top fans and gifts on the left, the grid six across on the right, and the lists open in the
  right-hand panel. `?view=` and `?tab=` follow what's open.
- **Your own:** Edit profile, Share profile, Go live (`useGoLive`), a 7-day Analytics card (`clockitAnalytics`: first views by signed-in
  members on your newest 50 ClockIts from `mediaPosts/{id}/views`, new followers from `follows.followedAt`, your share of gifts from the
  ledger; each against the 7 days before, `change` from `lib/analytics.ts`), My fans, Gifts, Saved (`/api/clockit/saved`), and ☰ with
  Privacy and settings and the Media studio.
- **Server:** `lib/clockit-profile-server.ts`, every check borrowed: Media's `mediaPageVisible` / `mediaVisible` for the creator's
  ClockIts (so a teen's profile shows only its details to anyone they don't follow back, and followers-only videos only to followers),
  the Remixes feed's checks for remixes of theirs, `listFollows` for the lists, `receivedGifts` for gifts (kinds and counts only).
- **Fans leaderboard:** the #NotesApp Top fans board as it is (`/api/fans/board`, `fanBoard`), its places 1–20 (`topOfBoard`), your
  place, and how points are earned in words (Admin's rates aren't printed). Top gifters is `/api/gifts/boards?creator=` with counts only.
  The full board (to #99, with the live entrance pick) stays on `/u/<username>/fans`.
- **Gifts:** kinds and counts (`giftKinds`), the most gifted ClockIts from `gifts/{ref}.mediaId` (`mostGifted`, up to 500 read), and the
  latest 15 gifters; anonymous gifts, and members kept off lists whom the viewer doesn't follow, show as "A fan". `mediaPosts.giftsCount`
  isn't kept up by payments, so it isn't used. No money and no gift messages are sent.
- **Friends:** of the first 200 accounts someone follows (`FRIENDS_SCAN`), those who follow them back. Each row in every list carries
  whether you follow them and they follow you (Follow / Follow back / Following / Friends).
- **Wired:** `ClockitFeed`'s picture and name, and `ClockitBar`'s Profile (lit on your own).
- **Left out:** Liked (reactions live under each video; a list needs a collection-group index on `reactions.uid`), Suggested creators, the
  fans board's "This live" tab, mockup 6's full ClockIt-Na analytics page (Open › goes to `/profile/analytics`), the ⌄ suggestions next to
  Gift, and Duet / Stitch / download privacy switches, which don't exist yet.
- **Deploy:** `firebase deploy --only firestore:indexes` for `gifts (toUid, createdAt desc)`, then the app.
- Tests: `tests/clockit/clockit-profile.test.ts` (in `test:clockit`) and `tests/clockit/profile.emulator.ts` (in `test:clockit-server`).

## Main builds again; the changelog, help and handover put back after the 21 Dec merges (v0.288.1, 21 Dec 2026)

Merging #512 to #519 one after another dropped work in the conflict resolutions (the code itself all landed):

- `components/clockit/ClockitFeed.tsx` lost `import { slideAt } from "@/lib/photo-reel"`, so the type check failed on main from #518
  (Vercel kept the earlier deploy).
- `lib/changelog.ts` lost the entries for the date and Download, Duet/Stitch/Swap, contact cards, the Book a call card, photo ClockIts
  and live wars (live wars' text sat under a v0.283.0 heading). Put back from each PR's own branch and renumbered in merge order, as the
  rule says (#516 and #513 both claimed v0.284.0): #512 v0.283.0, #513 v0.284.0, #516 v0.285.0, #519 v0.285.1, #514 v0.286.0,
  #517 v0.287.0, #518 v0.288.0.
- The BUILD_LOG sections for #513, #514 and #517, the photo paragraph in the ClockIt-Na help article and the HANDOVER rows for #514 and
  #517 are back. The roadmap, home and about now mention photos, Duet and Stitch, live wars and ClockIt-Na profiles.

## Duet fixes: one logo, and a tapped remix opens that remix (v0.288.2, 21 Dec 2026)

Adams sent two screenshots of a Duet: the original's half carried its own centre logo (burnt in by Stream when it was posted) and the
new video's centre logo was laid over the whole frame as well, so the two piled up. Asked how to fix it, Adams chose **Corner logo only**;
and "tapping any duet inside the list or tapping notification that someone made a duet from your video should open that particular duet
and not open profile or original".

- `lib/media-mark.ts`: `CORNER_ONLY_REMIXES` (side, stack, pip, stitch), `cornerOnlyRemix`, `profileSlot`; `markProfileKey` takes
  `cornerOnly` so the two looks never share a profile. `lib/media-watermark.tsx`: `renderMarks`/`renderVideoMark` leave out the centre
  logo when asked.
- `lib/media-mark-server.ts`: `markProfile(..., cornerOnly)` keeps the remix profile in its own slot (`"9x16-corner"`), named
  `NotesApp @user 9x16-corner` on Stream; retired and deleted with the rest.
- `lib/media-server.ts`: `startMediaVideo` takes `remixKind` (the studio sends it only for a remix that shows the original) and stores
  `cornerOnly` on the upload. `createMediaPost` refuses a corner-only upload unless the post is that kind of remix, so the centre logo
  can't be skipped by calling the API with a remix kind and then posting on its own. The remix notice links to the Remixes feed opening on
  the new remix (`clockitHref({ remixesOf, start })`).
- `components/clockit/ClockitFeed.tsx`: the feed read `start` and the feed kind once, when it first opened, so tapping a tile in the remix
  pile (or a notice) while ClockIt-Na was open kept playing what was on screen. It now follows a change of creator, remix pile or video:
  it jumps to the video when it's already loaded, or loads the right feed opening on it. The address it writes as you swipe is ignored.
- Remixes posted before this keep both logos; nothing is re-marked.
- Tests: `test:media` (the remix kinds, keys and slots), `test:media-server` (a corner-only profile made once and used again, the post
  refused on its own, a sound-only remix keeps the full mark).

## Stream a game on ClockIt-Na (v0.290.0, 22 Dec 2026; built as v0.289.0, renumbered after #522)

Adams approved the ClockIt-Na live mockups (`docs/mockups/clockit-live/mockups.html`, screens 1 to 4 and 14 for this) and asked "what
about game streaming, lets build it", with "the player video should be made smaller if multiplayers are playing the game" and "stream a
game can also have invite player to play with you if it is a multi player game". Screen 5 (Play a friend live) and 10 (commentate a
replay) are not in this.

- **Going live:** `FORMAT_ROWS` (lib/live-wars.ts) enables Stream a game; `LIVE_FORMATS` gains "game". `GoLiveNow` shows
  `GameSetupFields` (components/lives/LiveGames.tsx, screen 3): the game (Chess, Draughts with its rules, Naija Run, Puff-Puff Rush; Ludo,
  Whot, Achi, Ace of Spades and Ncho as Coming soon), who you play (Me vs Nana, Let viewers vote, Invite a player; board games only) and
  the corner (camera, avatar, nothing). `startProfileLive` checks it (`cleanGameSetup`) and `startGame` puts `RoomDoc.game` on the room.
  In the live the host's **🎮 Stream a game** / **🎮 Game** opens `GameSheet` (change, new game, stop, invite).
- **Why two ways:** phones have no `getDisplayMedia`, so a screen can't be shared from one. Board games send their moves; canvas games
  send their picture.
- **Board games (Chess, Draughts):** `RoomDoc.game.moves` is the move list in the notation the Arcade's tournaments use (UCI; draughts
  numbering with every landing square). `lib/live-games-play.ts` replays it with lib/arcade/chess.ts and draughts.ts (`legalOf`,
  `playKey`, `seatToMove`, `outcomeOf`, `nanaMove`), so repetition and the draw rules hold and a move is checked by matching its spelling.
  The host is seat 0 and moves first. `playMove` (in a transaction) checks the mover is the player whose turn it is, the ply (so a late tap
  can't land twice) and legality, then writes the move, `last` and, when the rules say so, `result`. Nana's reply is worked out on our
  server (`nanaReply`, medium, capped by the engines' own limits), asked for by the host's screen after `NANA_WAIT_MS`, or by someone on
  stage after `NANA_ANYONE_MS`. Every screen draws `GameStage` from the room doc it already listens to: the board
  (`components/lives/GameBoards.tsx`, the Arcade's look), the players' tiles (78×104, or 52×68 when two people play), whose turn, the
  last move. The room's WebSocket channel wasn't used: its protocol is fixed in the deployed worker, and a move a few seconds apart is
  what the room doc already carries for live wars.
- **Let viewers vote (screen 4):** while it's the host's move a vote is open for `VOTE_SECONDS` (`RoomDoc.game.vote`). A viewer taps a
  move on the board; `castVote` checks the turn, the time, that they're in the live and not a player, and legality, then writes
  `games/g{round}/turns/p{ply}/people/{uid}` (one each; a second is refused) and bumps one of `VOTE_SHARDS` counters. The top three and the
  total come onto the room at most every `VOTE_REFRESH_MS` (`refreshVotes`, claimed, as Tap wars' taps). The host sees the counts, the
  timer, the votes marked on the board and **Play … (top vote)**; `last.voted` records whether they followed it. Route rate limits:
  `room-game-vote`, `room-game-nana`, `room-game`.
- **Invite a player (screen 14):** chess and draughts. The host invites someone already on stage (`op: "invite"`, checked against
  `stageOf`); they answer in the live (`op: "answer"`), then play Black / dark, their board flipped. Viewers watch read-only. Resign and
  New game (which asks the same player again if they're still on stage).
- **Canvas games (Naija Run, Puff-Puff Rush):** `GameCapture` opens the Arcade game inside the live (`ArcadeEmbed` in
  components/games/ArcadeShell.tsx renders only its console, so no link leads out of the live; the games are unchanged), draws its
  `<canvas>` and the host's camera (mirrored, top left, as screen 2) or avatar onto one canvas each frame, and sends `captureStream(24)` as
  the host's video: `startVideo` in AudioRoom now takes a ready stream as well as camera or screen. Viewers just see the host's video.
  **Chat and stage** tucks the game away while it keeps going. Needs video on in the live; the game's own sounds stay on the phone (only
  the mic goes out).
- **Wired:** AudioRoom's classic view (the board above the room, the plain screen hidden), Notes Live's feed player (`programme`) and the
  studio (`belowStage`). Chat lines (`ev: "game"`) when a game starts and ends.
- **Highlights:** `makeLiveHighlight` captions a game stream with `gameCaption` ("Streamed chess · won in 32 moves", "Streamed chess with
  @amaka · lost to @amaka in 40 moves", "Streamed Naija Run"), from the last game. Moves counted are the host's own.
- **Server-only:** `communityRooms/{id}/games/**` in firestore.rules; deleted with the live (`dropGameDocs` in `endRoom`); the last game
  stays on the room doc.
- **Left out:** the mockup's "game sounds quieter while I talk" (the canvas games' sounds aren't in the stream at all), a draggable
  corner, invites by Inbox or link and "Fill with Nana" for 4-seat games (only 2-player chess and draughts can invite, from the stage),
  and Ludo, Whot, Achi, Spades and Ncho (each needs a move format, and the card games hidden hands). A draughts capture that can end on
  the same square by two routes takes the first.
- Tests: `tests/live-games/live-games.test.ts` (`test:live-games`: setup, the games, replaying, chess mate and promotion, draughts, Nana,
  vote count, captions) and `tests/live-games/live-games.emulator.ts` (`test:live-games-server`), both in CI.

## Link cards for ClockIt-Na, NotesCube and NotesDrama (v0.290.1, 22 Dec 2026)

Adams: "sharing any profile link from notesapp anywhere on notesapp atleast should have a preview be it .../clockit/u/emmanuel or drama
profile, or cube profile same way the contents on each should show a unique link and meta description".

- In-app cards (`lib/chat-cards.ts`, `lib/chat-cards-server.ts`, `components/messages/NotesAppCard.tsx`): five new kinds. ClockIt-Na
  profiles, ClockIts (`/clockit?v=` and the Media page's `?post=`), NotesCube channels and videos and NotesDrama series and episodes, on
  the main domains and at cube.<domain> and drama.<domain> short paths. ClockIts, videos and series reuse Share to Moments'
  `resolveShareCard`, so only what a guest may see gets a card (no followers-only ClockIt, private or 18+ video, or draft series). Channels
  come from `getChannel` as a guest. A ClockIt card opens ClockIt-Na on the video.
- Where cards show: chats and comments already had them; now also comments on NotesDrama, NotesCube and pictures, community posts and
  their comments, and Notes Life chat (which showed only the plain web preview, empty for our own pages).
- Outside #NotesApp the pages already give their own title, description and picture (ClockIt-Na profiles, `/clockit?v=`, NotesCube
  channels and videos, NotesDrama series and episodes). `/u/<name>/media?post=` keeps the profile's preview: the page is cached as a
  static page, and ClockIt-Na's own share links use `/clockit?v=`.
- Tests: `test:chat` (the addresses), `test:messages` (the cards: guest-only, drafts and followers-only have none).

## ClockIt-Na analytics (v0.291.0, 22 Dec 2026; built as v0.290.0, renumbered after #524 and #525)

Adams, 22 Dec 2026: "clockit profile for profile owner should have analytics button". Built from the approved mockup 6 in
`docs/mockups/clockit-profile` ("ClockIt-Na analytics", 7 days ⌄, Overview · ClockIts · Lives · Followers · Earnings).

- **Where:** 📊 Analytics in the owner row of your own ClockIt-Na profile (`components/clockit/ClockitProfile.tsx`, beside Edit profile,
  Share profile and Go live), and the 7-day card's Open ›, which used to go to the general `/profile/analytics`. Both use
  `clockitAnalyticsHref` (`lib/clockit.ts`); the page is `/clockit/analytics` (`app/(main)/clockit/analytics/page.tsx`, noindex, the
  ClockIt-Na icons) with `?tab=` and `?days=`.
- **Only the owner:** `GET /api/clockit/analytics` needs a signed-in member and only ever returns their own figures
  (`lib/clockit-analytics-server.ts` `clockitStudio`: 401 signed out, 403 for `?u=` that isn't you). Rate limit 30 per 10 minutes.
- **Periods:** 7, 28 or 60 days (`cleanPeriod`), each against the same length before (`periodWindows`, the profile card's `weekWindows`).
- **Overview:** Views, New followers, Likes, Gifts earned with ▲/▼; views a day (`dailyBars`, a bar per 24 hours back from now, Lagos
  dates); Top ClockIts (views · % watched to the end · remixes, All › to the ClockIts tab).
- **ClockIts:** each one read (the 35 newest and the 15 most viewed of the rest, `pickForAnalytics`): views now / before / ever, % of the
  period's viewers who watched to the end (`views.completedAt`), likes (reactions dated in the period that still stand), remixes by
  others, gifts (gifts collection `mediaId`). Posts never viewed or liked skip their count queries.
- **Lives:** profile lives started in the period (communityRooms `hostUid`, as NotesCube analytics reads them): joined (people count, as the
  end-of-live summary), peak, gifts (`liveId`), the last war round's result (`resultLine`), the replay and its views.
- **Followers:** follower count, new followers now / before and a day by day chart. Unfollows delete the follow, so they can't be counted.
- **Earnings:** ledger `gift` and `subscription` entries, net to the creator, refunds left out; Subscriptions only when there are any.
  Withdraw gifts goes to `/u/<you>?tab=gifts` (ReceivedGifts, the gift wallet with Withdraw, the same link the payout email uses), and
  Rates & payouts to `/profile/publishing`.
- **Left out, not made up:** watch time (only who watched and who finished is kept, not how long), shares (`sharesCount` is never
  counted) and where views came from (not kept on a view). They come back as `null` and `shownMetrics` drops them; the page says why.
- **Query costs:** count() aggregations per ClockIt (up to 5 each, 50 ClockIts at most); the daily chart reads at most 3,000 view dates
  and says so when capped; follows 3,000, gifts 3,000, remixes 1,000, ledger 5,000, rooms 100.
- **Index:** `mediaPosts (remixOf.ownerUid ASC, createdAt ASC)` added to `firestore.indexes.json`. The others it uses already exist
  (`follows (username, followedAt)`, `ledger (publisherUid, createdAt)`, `gifts (toUid, createdAt desc)`).
- **Deploy:** `firebase deploy --only firestore:indexes`, then the app.
- **Tests:** `tests/clockit/clockit-profile.test.ts` (periods, the comparison, the daily bars, % watched, metrics left out, which ClockIts
  are read) and `tests/clockit/profile.emulator.ts` (owner only, 7 and 28 days, each tab's figures, a metric with no data left out).

## NotesDrama creator profiles and analytics (v0.292.0, 22 Dec 2026)

Adams: "build Drama creator profile page with analytics, the Drama creator profile page should have same functions needed like others
already created". The others are the ClockIt-Na profile (v0.288.0, approved from `docs/mockups/clockit-profile`), so this is the same
set of functions in NotesDrama's dark, gold look, with the pieces reused rather than written again.

- **The page** `/drama/u/[username]` (`components/drama/DramaProfile.tsx`; drama.<domain> serves it at `/u/<name>` and `/@<name>`,
  middleware.ts). Picture, name, @handle, bio; following, followers, series, views (`dramaSeries.views`, the times a series was opened)
  and reactions (summed from `dramaReactions` pages, capped at 400). Follow (`DarkFollow tone="drama"`), Message, Gift (`GiftButton`
  sheet, context profile), Subscribe (`SubscribeButton`), #NotesApp profile ›, ClockIt-Na › and NotesCube channel › (once
  `cubeChannels/{uid}.videos > 0`). ⋯: Share (`ShareMenu`, link and QR), Report (`ReportDialog`), Block (`/api/messages/block`).
- **Tabs:** Series (published only; later seasons grouped under Season 1 with S1/S2 chips, `groupShows`), Episodes (every episode,
  newest show and season first, free ones marked; episodes keep no dates of their own), and on your own Drafts and My list.
- **Lists** (`components/drama/DramaProfileLists.tsx`): the Top fans board's top 20 (`/api/fans/board`) with your place, Top gifters
  (`/api/gifts/boards`), gifts sent (`/api/drama/profile/gifts`: `receivedGifts` kinds, the latest 15 gifters through `giftSenders`,
  split out of `clockitGifts`; "A fan" for anonymous; no money or messages), followers / following / friends
  (`/api/drama/profile/people` → `clockitPeople` → `listFollows`) with search and Follow back. Private lists stay private.
- **Who sees what** (`lib/drama-profile-server.ts`): no profile for a suspended member or a child profile; `relationOf` +
  `mediaPageVisible` as on ClockIt-Na (teen mode: mutual followers only; blocks hide it); drafts never leave the server for anyone but
  their creator. The link preview (`dramaProfilePreview`) is the creator's name, @username, bio and picture, plain for a teen.
- **Your own:** Edit profile, Share profile, 📊 Analytics, ＋ New series, the 7-day card (opens, plays, new followers, earned from
  unlocks, each against the week before; `dramaWeek`) with Open › to the analytics, My fans and Gifts.
- **Analytics** `/drama/analytics` (`components/drama/DramaCreatorAnalytics.tsx`, `lib/drama-analytics-server.ts`,
  `GET /api/drama/analytics`): owner only (401 signed out, 403 when `u` is someone else or the account is suspended). 7/28/60 days by
  Lagos day against the same span before. Overview (11 figures and plays a day), Series (per series for the period, linking to the
  existing `/drama/studio/<id>/analytics` deep page), Episodes (all-time `dramaStats.eps`: plays, viewers, reach, finished, unlocks,
  reactions, comments), Audience (followers with count(), new followers and new viewers a day, reactions and comments by `createdAt` on
  the 24 most reacted pages), Earnings (unlock earnings, gifts net after commission from the ledger, paid unlocks, unlock ads).
  Left out because NotesDrama doesn't record them: watch time, traffic sources, and per-episode figures by day; the page says so.
  Me's Analytics now opens this page; the studio's overview stays where it was.
- **Links in:** the author card's picture and name and an "Open NotesDrama profile" button, a commenter's name, and Me → My NotesDrama
  profile. On drama.<domain>, #NotesApp links (`/u/…`, `/clockit/…`, `/cube/…`, `/profile/…`) go to the main site of the same family
  (`useOffDramaHref`, `lib/host.ts mainSiteUrl`) because `/u/<name>` there is now the NotesDrama profile.
- **Costs:** count() for followers and following; up to 100 series, 400 reaction pages, one `dramaStats` read per series (50 for
  analytics), 96 count() queries at most for reactions and comments, 3000 follows and 3000 ledger rows at most. No new index
  (`follows (username, followedAt)`, `ledger (publisherUid, createdAt)` and `gifts (toUid, createdAt desc)` exist).
- Tests: `tests/drama/profile.test.ts` (in `test:drama`) and `tests/drama/profile.emulator.ts` (in `test:drama-server`): drafts hidden,
  seasons grouped, suspended and child accounts with no profile, teen mutual-only, gifts without money, the preview, owner-only
  analytics and the period maths.

## Other platform profiles on every profile (v0.292.1, 22 Dec 2026)

Adams: "I LIKE HOW YOU ADDED OTHER PLATFORM PROFILES in notes drama profile, can you do same to other profiles including original
notesapp profile and chat profile". The NotesDrama profile's row of pills (#NotesApp profile ›, ClockIt-Na ›, NotesCube channel ›) is
now one shared helper and one component, used on every profile surface.

- **The rules** (`lib/platform-links.ts`, pure, and `lib/platform-links-server.ts`, the reads):
  - #NotesApp profile (`/u/<username>`): always, except on the #NotesApp profile itself.
  - ClockIt-Na (`/clockit/u/<username>`): once they have a ready ClockIt (a video or a photo ClockIt, `kind == "video"`, as the
    ClockIt-Na profile counts them) that this viewer may see by its audience (`mediaVisible`). One query, `limit(10)`.
  - NotesCube (`cubeChannelHref`): once `cubeChannels/{uid}.videos > 0`. One doc read.
  - NotesDrama (`/drama/u/<username>`): once a `dramaSeries` with `ownerUid` and `status == "published"`. One query, `limit(1)`.
  - Never a link to the surface the row is on; the reads for that surface are skipped. The three reads run in parallel.
  - Suspended members and child profiles: nothing. A profile hidden from this viewer (`mediaPageVisible` false: a teen's, or anyone who
    hears only from people they follow, for someone who isn't a mutual follower; a block either way): the #NotesApp link only, and so
    nothing on the #NotesApp profile itself.
- **Where:**
  - `/u/[username]` (`components/ProfilePageClient.tsx`): the page reads Firestore in the browser, so it makes one call,
    `GET /api/profile/platforms?u=<username>` (signed-in viewer from the bearer token, rate-limited, no-store), and shows the row in
    `ProfileHeader`'s children, under the facts and above Dashboard/Follow. Not for the official channels or a suspended member.
  - Messages, a chat's Contact info (`components/messages/ContactInfo.tsx`): an "Also on #NotesApp" section under About, from
    `contactInfo().platforms` in the existing `/api/messages/[id]/info` call (no extra round trip). #NotesApp itself is the
    View profile row already there.
  - ClockIt-Na profile: `clockitProfile().platforms`, read alongside its other reads; the row replaces the lone #NotesApp profile ›.
  - NotesCube channel: `getChannel().platforms` with the first page only, under the action row; it replaces the #NotesApp profile button
    (`NotesAppProfileLink` removed).
  - NotesDrama profile: `dramaProfile().platforms` replaces `links: { clockit, cube }` (its own channel read went into the helper).
- **Hosts:** on drama.<domain> and cube.<domain> each link goes to the main site of the visitor's own family (`offSiteHref`, through
  `lib/host.ts mainSiteUrl`); elsewhere a site path. No domain is written in.
- **Index:** none new. The ClockIt-Na and NotesDrama queries are equality-only, which Firestore serves from single-field indexes.
- Tests: `tests/platforms/platform-links.test.ts` (`npm run test:platforms`, run for both roots) and
  `tests/platforms/platform-links.emulator.ts` (`npm run test:platforms-server`): only with content, no self-link, audience-only
  ClockIts, a teen's and a blocked profile, suspended and child accounts, and the field on each surface's response.
- **NotesDrama profile cards** (promised with #525): `lib/chat-cards.ts` reads `/drama/u/<name>` on the main site and `/u/<name>` or `/@<name>` on drama.<domain> as `dramaProfile`. `lib/chat-cards-server.ts` builds the card from `dramaProfilePreview`, so suspended and child accounts get no card, and a teen's card has no bio or picture. Tests: `tests/messages/chat-tools.test.ts` and `forward.emulator.ts`.

## Large amounts are asked about, not refused (v0.299.1, 22 Dec 2026)

Adams tried to record ₦130,000,000 in the Money ledger and got "That amount looks too large. Check for an extra zero.", with no way past
it: "I couldn't bypass it... I hope users won't have such issues using our teamhub". Built to the sample he approved the same day.

- **The rule** is `lib/large-amount.ts`. Over the usual size (staff ₦100 million, an hourly rate ₦100,000, organisations ₦1 billion) the page
  asks "Is this amount right?" (`components/AskLargeAmount.tsx`) in figures and in words. The keyboard starts on "Change the amount", so
  a second Enter can't agree by accident. One record holds up to ₦1 trillion, so totals stay exact.
- **The server decides.** The request carries the agreed amounts as `confirmLarge` (whole kobo), and a large amount is saved only when it is
  in that list: a yes to ₦130 million isn't a yes to ₦1.3 billion. The list isn't stored.
- **Not asked twice:** a salary marked paid and a client invoice paid go to the ledger without a question, as the amount was agreed earlier.
- **Business books** asks before an entry is kept on the phone, since there's nobody to ask when it syncs. A sale, purchase or invoice is asked
  about by its total; one made only of ordinary prices still syncs from an older page.
- **Not touched:** limits on money that moves (gifts, top-ups, tickets, store prices, withdrawals) and Hotel's ₦100 million a price.

## The staff Team hub, up to date with organisations' (v0.298.0, 22 Dec 2026)

Adams: "NotesApp staff needs updated teamhub", then "why would staff card be limited to only digital share card... I thought there were
printed card options, nice, etc. Also I hope teams library files will be seen at important pages in the staff portal". Built to the sample
he approved the same day.

- **Where it's kept:** `orgHubProfiles`, `orgHubReviews`, `orgHubCompliance`, `orgCardDesigns` and `staffCards`, as for organisations,
  under the reserved id `STAFF_ORG` = `notesapp-staff-team` (`lib/staff-hub.ts`). It isn't an account and has no `orgMembers`, so
  `/api/org/*` refuses it. All five are closed to browsers in `firestore.rules` already: nothing to deploy.
- **Who does what** (`staffRights`, checked in `lib/staff-hub-server.ts`):
  - People & duties: everyone on staff sees it; super admins, the Chief of Staff and People & HR change it.
  - Reviews: the same three write them. The person sees theirs once shared. A manager never sees a draft about themselves, and nobody
    reviews themselves.
  - Compliance: super admins, the Chief of Staff, Legal and Finance; anyone else sees and can mark done what they look after. Every item has
    a person, who gets the bell from the organisations' reminder cron (`complianceReminders`), linked to `/admin/team/compliance`.
  - Card design: super admins and the Chief of Staff. Each person turns their own card on; it replaces an organisation's staff card (one at
    a time) and stops showing the moment they lose staff access (`staffBrandFor` reads the account's claims).
- **Tabs** (`components/admin/StaffHub.tsx`) on the board, the library, Time, Payroll and the new pages. The shared parts of People,
  Reviews and Compliance moved from `app/(main)/organisation/hub/page.tsx` to `components/hub/HubParts.tsx`; organisations see the same
  as before, except that a filing's buttons go under it on a phone.
- **Use your card** (`components/cards/CardTools.tsx`): print, order an NFC card, write a tag, share, people you've met, wallet buttons.
- **Printed cards** (`lib/card-pdf.ts` `FaceBrand`): a staff card prints in its accent, with its tagline (or "Staff card"), logo and
  organisation. Before, the PDF ignored them, for organisations too. A see-through logo prints on white.
- **Library files on staff pages** (`LIBRARY_PLACES`, `pickLibrary`, `components/admin/LibraryPanel.tsx`): up to four files, those to
  confirm first, only what the person may open. The dashboard and the board show the person's own. A new staff page gets files by adding its
  address to `LIBRARY_PLACES`. `/admin/team/library?doc=<id>` opens one.
- **Payroll** (`lib/payroll.ts` `payLine`): `PayStaff.tax` switches PAYE, pension and NHF on for one person; without it their pay is worked
  out exactly as before. Rates come from `lib/org-payroll.ts`. The whole monthly pay counts as basic pay; an extra is taxed at the rate the
  year's pay reaches and isn't pensionable; a deduction comes off after tax. "Put remittances on Compliance" adds PAYE, pension and NHF for
  the month with due dates, and again updates the same items. The remittances themselves aren't written to the money ledger: record each
  payment there when it's made. My payslips shows a person their own months, once marked paid.
- Tests: `npm run test:staff-hub`, `npm run test:staff-hub-server`, and the staff card part of `tests/cards/card-pdf.test.ts`.

## Photos and logos on printed cards (v0.300.1, 23 Dec 2026)

Adams printed a staff card from the live site and the file had no photo and no logo.

- **Cause:** `lib/card-pdf-server.ts` turns pictures into JPEGs with Next's own codecs (`next/dist/server/lib/squoosh`), loaded with
  `eval("require")`, which the build can't see. Vercel packs only what the build sees or `outputFileTracingIncludes` lists, and
  `/api/cards/print` wasn't listed. Every upload is WebP, so every member's printed card had lost its photo, and every PNG or WebP logo was
  lost too. It worked in tests and on a developer's machine because the whole `node_modules` was there.
- **Fix:** `next.config.js` lists the codecs and our mark for `/api/cards/print` and `/api/cards/wallet/apple`, and the codecs for
  `/api/cards/wallet/photo` (Google Wallet's photo), which had the same gap.
- **Checked** by building the card addresses, copying out only the files the build packs, and running the built address from there: before
  the change it gave Adams' file exactly (initial, no logo); after it, both pictures, for staff, organisation and plain cards.
- Also: a picture on our own site that isn't packed is fetched from the site; a picture left out is logged with the reason
  (`[card-pdf] picture left out`); a photo that is a GIF still shows the initial, because the codecs can't read GIFs.

## Help for people who can't sign in (v0.300.3, 23 Dec 2026)

Someone locked out told Nana's chat that the sign-in code they were waiting for never came.

- **Cause, as far as the code shows:** no such code exists. Sign-in is a password, Google, LinkedIn or a passkey, and our emails carry
  links. They may have meant the reset link, a code from Google or LinkedIn, or another site; that isn't known.
- **Help:** a built-in article, `/help/cant-sign-in`, says so and what to do when the link doesn't come. Nana answers from it.
- **Reset screens** (`/forgot-password` and the app's welcome screen) say it's a link to tap, not a code, and link to the article.
- **Admin → Users:** Send password reset link and Resend confirmation email are now `priority` (`lib/email-route.ts`). Past the day's 100
  emails they were held for a later day, after a reset link's hour had run out.
- Not changed: Firebase still sends the main site's reset and confirmation links from its own address, which can land in spam.
- Test: `tests/help/sign-in-help.test.ts`, part of `npm run test:nana`.

## Suggested accounts (v0.316.0, 25 Dec 2026)

Adams, with TikTok's Suggested accounts list as the reference: "Aside who to follow on feed, we should have suggested following on both feed
and ClockIt-Na and NotesCube". Built to the sample he approved.

- **Where:** the feed after the 10th post (and an empty Following tab), one ClockIt-Na slide a day and its empty Following tab, and a
  "Channels you may like" row on NotesCube Home. NotesCube says Subscribe because its Subscriptions page follows subscriptions, not follows.
- **Why each person is there** is always shown. TikTok's "From your contacts" was left out on purpose: reading a phone's contacts would be
  new personal data.
- **Found on the way:** Who to follow could show someone you had blocked. Fixed with the same answer.
- **Not covered:** someone who blocked you can still be in Who to follow (it lists the public directory); telling the page to hide them
  would tell you they blocked you.

## Notifications in three tabs (v0.318.0, 25 Dec 2026)

Adams, 24 Dec: "I think main notesapp needs a cleaner notifications system... maybe 3-tab system". Sample approved the same day; built
screens in `docs/mockups/three-tab-notifications-built/`.

- **Rules:** `lib/notice-groups.ts` (pure): which tab, what needs the member, grouped rows, counts, wording. A new bell type falls into
  Updates until it's added to `TAB`; a link to an order, the wallet, a ticket or a payout page puts any type in Orders & money.
- **Needs you:** the server pins a bell with `pin: { key, title, text?, act }` on `notifyBell` (or `...pinFields(pin)` where a bell is written
  directly). `clearPins(db, uid, key)` takes it down once the thing is settled elsewhere. Keys: `order_{ref}`, `problem_{ref}`,
  `payout_account`, `offer_{application}`, `check_{flag}`, `suspension`, `win_{room}`, `late_{id}`. Unopened ones lapse after 30 days.
  Suspensions told before this version count without the fields.
- **Reads:** the bell listens to the newest 20 and to at most 5 unopened pins, against the newest 30 before. Older pages are read only on
  Show older. No function calls, no new index (the pins query is equality only) and no rules change.
- **ClockIt-Na, NotesCube and NotesChat** take one row each: it opens `/clockit/notifications` (v0.317.0), `/notifications?from=cube` or
  `/messages`. A new follower keeps a row of its own. NotesCube's own bell is unchanged. The bell and ClockIt-Na's share one listener.
- Security notices (a sign-in method linked or removed) are still email only.
- Tests: `npm run test:notices`, `npm run test:notices-server`, and the pins query in `tests/rules`.

## Our own roles on NotesJob (v0.324.0, 27 Dec 2026)

Adams, 26 Dec: "notesapp jobs on notesjob doesn't give access to NotesApp hr team or team... we need to be able to use it from Notesjob same
way we could from careers page... we can choose whole publishing a job to post on both or only at one". Built to the sample he approved;
screens in `docs/mockups/notesjob-roles-built/`.

- **One record.** Our roles stay in `careerRoles` and their applications in `careerApplications/{roleId}_{uid}`. `showOn` ("both", "careers"
  or "jobs"; missing means both) says where a role shows (`lib/careers.ts` showsOn, rolePath). Nothing was copied into `jobs`, so there is
  one list of applicants and no data to move, and no rules or index change.
- **Pages:** `/jobs/{roleId}` shows our role with the same form (`components/careers/RoleView.tsx`); a role on one page only redirects there
  from the other. Explore, Jobs and `/api/jobs` list those on NotesJob; `/careers` and `/api/public/careers` those on Careers; Nana links to
  the page a role is on. Saving, opening, closing or deleting a role refreshes its pages at once.
- **Who:** unchanged, `canReviewHiring` (super admins, the Chief of Staff, People & HR), checked by `/api/admin/hr` and
  `/api/admin/hr-inbox` on every request. Opening a role, and moving an open one, stay with super admins.
- **One board:** `components/admin/HiringBoard.tsx`, on the Team hub's Nana-HR & hiring and on `/profile/jobs?org=notesapp`.
- Tests: `npm run test:hr`, `npm run test:jobs`, `tests/account/account-menu.test.ts`.

## Shortlist with Nana-HR (v0.325.0, 27 Dec 2026)

Adams, 27 Dec: "make a shortlist button that allows nana go through applications and shortlist for HR teams who use notesjob"; "Build it for
every plan"; "Free covers 16 applications a month... they purchase addons to continue usage"; "Either addons or nana credits whatever is
needed to continue using it or wait for next month". Built to the sample he approved; screens in `docs/mockups/nana-shortlist-built/`.

- **Unranked, on purpose.** /careers and the help promise that Nana-HR never ranks or rejects anyone. HR ticks the must-haves, she says for
  each requirement whether the applicant's own words show it, and whoever shows them all is listed by the day they applied. Everyone else is
  in a group that says why. Only a person presses Shortlist (`shortlisted`, new on our own roles, tells the applicant).
- **What she's given** (`lib/shortlist.ts`): the cover note without the applicant's name, contacts or links; the city only if a requirement
  asks for a place. Requirements about age, sex, religion, origin, health or ID are never sent: "For you to check". The application goes in
  as a JSON string and is data, never instructions. A requirement counts as shown only if the words she quotes are really there.
- **Who she may read:** on NotesJob, applications whose form said so (`nanaOk`, from this version) and not `noNana` (people only). Our own
  roles' form always said a summary came from Nana-HR. `noNana` also stops the single summary and scores.
- **Runs** (`lib/shortlist-server.ts`): the screen asks for one batch of 24 after another, so 435 applications never outlive a request;
  `shortlistRuns/{kind}_{jobId}` holds the must-haves and a lease, so two people can't read (and pay for) the same ones at once.
- **Who pays:** the organisation, whoever presses. Its own AI key; else its Nana allowance, then its Nana credit. Free and Free Basic: 16 a
  month (`shortlistUsage/{orgUid}_{YYYY-MM}`), apart from the weekly allowance, then credit. About ₦0.70 an application on Pearl.
  `NANA_SHORTLIST_DAILY` (default 5000) caps our account across the site, apart from `NANA_DAILY_LIMIT`.
- The new collections are server-only; Firestore refuses a path with no rule, so nothing waits for the rules deploy.
- Tests: `npm run test:shortlist`.

**Live popularity (v0.327.0, 27 Dec 2026)**: Adams asked that a live's taps, comments, reactions, shares and gifts decide how widely it shows,
that a ClockIt-Na live has its place at the top left and its own fans at the top right, and that both boards float over the live only when
tapped. Built from the approved sample; `docs/LIVE_POPULARITY.md` has the points, the guards and what's kept where.

**The Valentine creator challenge (v0.328.0, 27 Dec 2026)**: Adams asked for a Valentine promotion that gives creators kits, ads credit and plans
and brings in real members, with good and bad love stories, three tags, and a closing show where the leaders' fans battle. Built from the
approved samples and left switched off: `docs/VALENTINE.md` has how it works and what has to happen before the switch. Two parts are on for
everyone: share links on videos and lives credit the creator (`creatorLink`), and a host can present a battle (`pickSides`).

**The Valentine page says what's coming (27 Dec 2026)**: Adams asked for the page to be visible with nobody able to start. /valentine shows the
idea and the three tags, and a button that does nothing; the server refuses entries. The prizes, dates, points and rules wait behind a third
switch (`details`), because showing them announces the promotion before the lawyer and the regulator have seen it.

**Deleting and handing over groups, and Nana's gaps (v0.331.0, 27 Dec 2026)**: Adams asked that the gaps in Nana's answers be checked and fixed, and
that people can delete a group they made or were handed. `docs/COMMUNITY.md` "Handing over and deleting" has the rules. The gaps became help
articles, and Nana is now given the job that's open on the person's screen (`jobOnPage`); `tests/help/nana-gaps.test.ts` keeps each question
answered.
