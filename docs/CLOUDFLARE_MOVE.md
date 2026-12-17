# Moving #NotesApp from Vercel to Cloudflare, step by step

The owner, 17 Dec 2026: "move the whole site to Cloudflare… gradually start moving things little by little", after the Cloudflare for
Startups credits arrived (US$100,000, Tier 2, 12 months) and Vercel's bill and the site's speed both got worse.

## What the credits pay for (cloudflare.com/startups, read 17 Dec 2026)

- **Covered:** Workers, Durable Objects, Workflows, KV, D1, Queues, Vectorize, Pages, Images, Stream, Cache Reserve, Argo, and R2 up
  to US$5,000 (the Tier 2 cap).
- **Not covered:** Workers AI (for startups joining from 1 December), AI Gateway ("temporarily"), domain registration. Realtime
  (TURN and the audio-room relay), Containers and Email Service aren't on the list.

## Will it be faster?

Partly. Cloudflare has data centres in Lagos and Abuja; Vercel's nearest is Cape Town. So everything that can be served without
asking the database (pictures, scripts, fonts, cached public pages) gets closer to readers. A page that reads Firestore is only as
quick as the trip between where the code runs and where Firestore lives, and moving the code to Cloudflare doesn't move Firestore.
Two things set that trip today: Vercel → Settings → Functions → **Function Region**, and the Firestore database's location (Firebase
console → Firestore → the database's details). They should be the same part of the world; if Vercel runs in Washington (iad1, its
default) and Firestore is in Europe, every page crosses the Atlantic several times.

## Why it can't be one jump

1. **Next.js 14.** Cloudflare's adapter for Next.js (OpenNext) supports Next.js 15 and 16 only. The site is on 14.2.
2. **firebase-admin.** 680 files on the server use it, and it doesn't run on Cloudflare Workers. The server needs a Firestore layer
   that does (Firestore's REST API, or the client SDK with a service-account token) before the app itself can move.
3. **Picture work in functions.** The NotesApp mark and resizing use Next's own codecs (squoosh) inside Vercel functions.

So the plan moves the pieces that don't need any of that first, and ends with the app itself.

## The stages

| # | What moves | What readers notice | What it takes off Vercel | Risk |
|---|---|---|---|---|
| 0 | Function region next to Firestore (owner, Vercel settings) | Every signed-in page quicker if they're far apart | Nothing (speed only) | None; can be changed back |
| 1 | **Pictures**: smaller WebP/AVIF copies from Cloudflare's Lagos data centres (`workers/media-images`, this PR) | Pictures load faster, less data on phones | Nothing directly (pictures already skip Vercel) | Low; undo by removing one route |
| 2 | Scheduled jobs (cron-job.org and Vercel crons → Workers Cron Triggers) and a bot check (Turnstile) on sign-up and forms | Fewer fake accounts | Fewer function runs from crawlers and jobs | Low |
| 3 | The NotesApp mark and picture resizing on upload → a Worker with Cloudflare Images | Uploads finish sooner | The heaviest function time (squoosh) | Medium |
| 4 | Next.js 14 → 15, still on Vercel | Nothing (same site) | Nothing | Medium; tested on staging |
| 5 | A Workers-friendly Firestore layer in place of firebase-admin, route by route, still on Vercel | Nothing | Nothing | High; done in small pieces with tests |
| 6 | The app on Workers at a test address next to Vercel, then the domains switched over | Public pages cached in Lagos | The whole Vercel bill | High; Vercel stays ready to switch back |

Which of stages 2 and 3 comes first should follow Vercel → Usage: whichever line is largest (function duration, image
optimisation, data transfer, ISR writes) is the one to take off first.

## Stage 1 owner steps

`workers/media-images/README.md`: enable Images → Transformations on `notesapp.name.ng`, give the GitHub Actions Cloudflare token
**Workers Routes: Edit** on that zone, then run Actions → **Deploy media images**.
