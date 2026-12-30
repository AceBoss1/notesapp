# Settings (environment variables)

Made from `lib/config.ts` by `npm run docs:settings`: change the list there, not here. Set them in Vercel → Settings →
Environment Variables (mark secrets Sensitive), then redeploy: `NEXT_PUBLIC_*` values are built into the pages.

## Addresses

| Setting | Secret | What it does |
|---|---|---|
| `NEXT_PUBLIC_ROOT_DOMAIN` | no | The primary address (lib/host.ts): notesapp.name.ng when unset, naapp.tech after the move. Emails, share links, webhooks, sign-in callbacks and search engines use it; every domain on the Vercel project still shows the site under its own name. See docs/DOMAIN_SWITCH.md. |
| `NEXT_PUBLIC_CUBE_OWN_ADDRESS` | no | on: NotesCube moves to its own address, cube.<domain> (cube.notesapp.name.ng, cube.naapp.tech), and /cube on the main site and the app is sent there. Off or unset: NotesCube opens at /cube on every domain (www.notesapp.name.ng/cube, www.naapp.tech/cube, app.<domain>/cube). Turn it on only after cube.<domain> is added to the Vercel project (with its DNS record) and to Firebase Auth's authorised domains, then redeploy. |
| `NEXT_PUBLIC_SITE_URL` | no | Only for local development and previews (localhost, *.vercel.app); ignored on the live site, which always uses https://www.<root>. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | no | Public contact address (footer, legal pages, status). Default hello@notesapp.name.ng; change it once mail works on the new domain. |

## Firebase

| Setting | Secret | What it does |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | no | Firebase web config. |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | no | Firebase web config. |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | no | Firebase web config. |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | no | Firebase web config. |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | no | Firebase web config. |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | no | Firebase web config. |
| `NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST` | no | Development, CI and screenshots only: host:port of the Firestore emulator for the browser (127.0.0.1:8080). Never set on the live site. |
| `FIRESTORE_EMULATOR_HOST` | no | Development, CI and tests only: the server's Firestore emulator (host:port). While it is set, AI content checks never call the AI (posts are published and queued for a re-check), so tests and local runs never reach the network. Never set on the live site. |
| `FIREBASE_AUTH_EMULATOR_HOST` | no | Development, CI and tests only: the server's Auth emulator (host:port), read by the Firebase admin library. With the Firestore emulator on and this unset, there is no sign-in system to ask, so nothing looks an account up. Never set on the live site. |
| `NEXT_PUBLIC_AUTH_EMULATOR_HOST` | no | Development, CI and screenshots only: host:port of the Auth emulator for the browser (127.0.0.1:9099); the server reads FIREBASE_AUTH_EMULATOR_HOST. Never set on the live site. |
| `NEXT_PUBLIC_FIRESTORE_DATABASE_ID` | no | Which Firestore database the site uses: (default) when unset. Set it to a restored database's id (Admin → Backups) only to switch the whole site over after a recovery, once that database has the rules and indexes (HANDOVER, "Restoring"); then redeploy. |
| `NEXT_PUBLIC_FIREBASE_AUTH_ON_SITE` | no | on: Google sign-in by redirect (phones, in-app browsers) runs through each site's own address (/__/auth, proxied to the Firebase auth domain) instead of the Firebase auth domain, so browsers that block third-party storage (Safari, in-app browsers) can finish it. Needs every https://<host>/__/auth/handler added to the Google OAuth client's redirect URIs first (docs/OWNER_SETUP.md, "Sign in with Google and LinkedIn"). |
| `NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` | no | OAuth web client id (Google Cloud → APIs & Services → Credentials) for the owner's Google sign-in on Admin → Backups, which switches on recovery, schedules backups and restores with the owner's own Google rights. |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | **yes** | Service-account JSON as one line; every server route needs it. |
| `GOOGLE_APPLICATION_CREDENTIALS` | no | Local only: path to a service-account file, instead of FIREBASE_SERVICE_ACCOUNT_KEY. |

## Sign-in

| Setting | Secret | What it does |
|---|---|---|
| `LINKEDIN_LOGIN_CLIENT_ID` | no | Optional: a separate LinkedIn app for Sign In with LinkedIn (product "Sign In with LinkedIn using OpenID Connect"). Unset: the publishing app (LINKEDIN_CLIENT_ID/SECRET) is used. The LinkedIn button appears when either pair is set. |
| `LINKEDIN_LOGIN_CLIENT_SECRET` | **yes** | The secret of LINKEDIN_LOGIN_CLIENT_ID's app. |

## Bot check (Turnstile)

| Setting | Secret | What it does |
|---|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | no | Cloudflare Turnstile site key (Cloudflare → Turnstile → the widget for our domains, managed mode): the "are you a person" check on posting a comment and on job, careers, Ventures and Partner Network applications (lib/turnstile.ts). Works only together with TURNSTILE_SECRET_KEY; with either unset there is no check. Shown only on our own domains (not members' own domains). docs/CLOUDFLARE_MOVE.md, stage 2. |
| `TURNSTILE_SECRET_KEY` | **yes** | The same Turnstile widget's secret key: the server checks each token with Cloudflare (lib/turnstile-server.ts). If Cloudflare can't be reached the request goes through and the miss is logged, so an outage never locks anyone out. |

## Storage

| Setting | Secret | What it does |
|---|---|---|
| `R2_ACCOUNT_ID` | no | Cloudflare account id for R2 (and Stream, unless CLOUDFLARE_ACCOUNT_ID is set). |
| `R2_ACCESS_KEY_ID` | **yes** | R2 key id. The token must cover both buckets (media and private) with Object Read & Write. |
| `R2_SECRET_ACCESS_KEY` | **yes** | R2 secret. |
| `R2_BUCKET_NAME` | no | Public media bucket (default notesapp-media): images, avatars, post videos. |
| `R2_PRIVATE_BUCKET` | no | Private bucket for paid downloads, message files and live recordings (a name). |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | no | Public URL of the media bucket (https://media.notesapp.name.ng). |
| `NEXT_PUBLIC_MEDIA_IMAGES` | no | on: pictures from the media bucket shown with next/image (avatars, featured images, post pictures) are made smaller by Cloudflare (the media-images worker) instead of Vercel's image optimisation, which Vercel bills for. Turn it on only after the Deploy media images workflow has run and a picture address with ?w=256 answers with the cf-resized header (workers/media-images/README.md); then redeploy. Off or unset: Vercel optimises them as before. docs/CLOUDFLARE_MOVE.md, stage 1. |
| `MEDIA_MARK_URL` | no | The media-mark worker's address (https://notesapp-media-mark.<your-subdomain>.workers.dev), shown after Deploy media mark runs. With MEDIA_MARK_SECRET, the NotesApp mark goes onto uploaded pictures on Cloudflare instead of in a Vercel function; any picture Cloudflare can't take, or any failure, is marked here as before. Unset: marked here. workers/media-mark/README.md. |
| `MEDIA_MARK_SECRET` | **yes** | Proves to the media-mark worker that a marking request comes from the site. The same value as the GitHub secret MEDIA_MARK_SECRET, which Deploy media mark gives the worker. Any long random text. |
| `CLOUDFLARE_STREAM_TOKEN` | **yes** | Cloudflare API token with Stream: Edit, for video lessons of view-only items and courses. Without it only PDF lessons work. |
| `CLOUDFLARE_ACCOUNT_ID` | no | Cloudflare account for Stream (and Workers AI and Email Sending) when it isn't R2_ACCOUNT_ID. |
| `CLOUDFLARE_ANALYTICS_TOKEN` | **yes** | Cloudflare API token with Account Analytics: Read, for the admin dashboard's video-watched number (Stream minutes viewed in 30 days, by country). Without it the dashboard tries CLOUDFLARE_STREAM_TOKEN, and shows how to connect if that can't read analytics. |
| `CLOUDFLARE_AI_TOKEN` | **yes** | Cloudflare API token with Workers AI: Read, for moment captions and automatic subtitles in Notes Live Studio (speech to text), and NotesCube's AI summaries, chapters and smarter search. Without it none of these is offered; trimming pauses and NotesCube's captions (Stream) still work. |
| `CUBE_AI_TEXT_MODEL` | no | Only to change the Workers AI model that writes NotesCube summaries and chapters from a video's captions (default @cf/meta/llama-3.3-70b-instruct-fp8-fast). Uses CLOUDFLARE_AI_TOKEN. |
| `CUBE_AI_EMBED_MODEL` | no | Only to change the Workers AI model that reads what a NotesCube video is about, for smarter search and Up next (default @cf/baai/bge-m3). Changing it means pressing “Catch up older videos” on Admin → Content → NotesCube. |
| `VOICE_NOTE_MODEL` | no | The Workers AI speech model that writes down voice notes for Translate with Nana. Defaults to MOMENT_CAPTIONS_MODEL, else @cf/openai/whisper-large-v3-turbo. |
| `MOMENT_CAPTIONS_MODEL` | no | The Workers AI speech model for moment captions. Defaults to @cf/openai/whisper-large-v3-turbo. |

## Payments

| Setting | Secret | What it does |
|---|---|---|
| `PAYSTACK_SECRET_KEY` | **yes** | Paystack API key (also verifies webhook signatures). |
| `STRIPE_SECRET_KEY` | **yes** | Stripe (NotesApp Inc): readers paying in USD, GBP, EUR and CAD (lib/stripe.ts). sk_test_… in the sandbox, sk_live_… once the account is activated. Never in code or chat. |
| `STRIPE_WEBHOOK_SECRET` | **yes** | Stripe webhook signing secret (whsec_…) for https://<site>/api/stripe/webhook, events checkout.session.completed and charge.refunded. |
| `FLUTTERWAVE_SECRET_KEY` | **yes** | Flutterwave (NotesApp Technologies Ltd): readers paying in African currencies other than the naira, and payouts in them (lib/flutterwave.ts). |
| `FLUTTERWAVE_WEBHOOK_HASH` | **yes** | The secret hash set in Flutterwave → Settings → Webhooks for https://<site>/api/flutterwave/webhook; Flutterwave sends it in the verif-hash header. |
| `PAYLONY_SECRET_KEY` | **yes** | Paylony (virtual accounts and payouts, being added): sk_test_… or sk_live_…. |
| `PAYLONY_WEBHOOK_KEY` | **yes** | Paylony webhook key. |
| `PAYLONY_ENCRYPTION_KEY` | **yes** | Paylony encryption key. |
| `PAYLONY_CARDTAP_TERMINAL_ID` | no | Our CardTap terminal ID (Paylony dashboard): wallet top-ups with CardTap are offered only when this and PAYLONY_SECRET_KEY are set. |
| `AUTO_PAYOUTS` | no | on lets the hourly job send payouts that are due by itself. Unset or anything else pauses it (since v0.262.2; it used to run unless set to off): they then wait for someone to release them in Admin → Payments. |
| `AUTO_PAYOUTS_RUN_CAP_NAIRA` | no | The most, in naira, one automatic payout run may send (for example 2000000). The run stops before going over it and emails Support; the rest wait for the next run or Admin → Payments. Unset: no limit. |
| `ACCOUNT_DATA_KEY` | **yes** | Encrypts stored bank details, Granola and social tokens, connected AI keys and My Cycle (and signs its unlock cookie): base64 of 32 random bytes, made once. Without it My Cycle stays off. |

## Hotel kit

| Setting | Secret | What it does |
|---|---|---|
| `MONIEPOINT_WEBHOOK_SECRET` | **yes** | Moniepoint card machines (the Hotel kit's card-machine link add-on): the secret Moniepoint shows when the webhook https://<site>/api/hotel/moniepoint is added. Every event is checked against it (HMAC-SHA256 over id, timestamp and body). Without it, and the two below, the add-on shows as not set up yet. |
| `MONIEPOINT_CLIENT_ID` | no | Moniepoint push-payment API client ID (the ERP integration switched on for the business): a till sends the exact amount to the counter's machine. |
| `MONIEPOINT_CLIENT_SECRET` | **yes** | Moniepoint push-payment API client secret. |
| `MONIEPOINT_API_URL` | no | Moniepoint push-payment API base address (from Moniepoint when the integration is switched on). Without it, sales can't be sent to a machine, but machine payments still arrive by webhook. |
| `MONIEPOINT_AMOUNT_UNIT` | no | naira (the default) or kobo: how Moniepoint's webhook and API state amounts. Check the first real payment against the machine's receipt. |
| `WHATSAPP_APP_SECRET` | **yes** | WhatsApp Cloud API (the Hotel kit's WhatsApp ordering add-on): the Meta app secret; every webhook to https://<site>/api/hotel/whatsapp is checked against it (X-Hub-Signature-256). Without it, the verify token and the access token, the add-on shows as not set up yet. |
| `WHATSAPP_VERIFY_TOKEN` | **yes** | The verify token typed into Meta's webhook settings for https://<site>/api/hotel/whatsapp. |
| `WHATSAPP_ACCESS_TOKEN` | **yes** | A system-user access token with whatsapp_business_messaging, used to send Nana's replies from each hotel's number. |

## Naija Exam Prep

| Setting | Secret | What it does |
|---|---|---|
| `NANA_LITE_URL` | no | Nana Lite (docs/NANA_LITE.md): the address of our Nana Lite worker on Cloudflare (workers/nana-lite), its https://notesapp-nana-lite.<subdomain>.workers.dev address. Unset: Nana Lite is off and Exam Prep shows only the written explanation. |
| `NANA_LITE_MODEL` | no | Which of the three models answers students: phi-3.5-mini-instruct (default), qwen2.5-1.5b-instruct or smollm2-1.7b-instruct (lib/nana-lite.ts LITE_MODELS). |
| `NANA_LITE_KEY` | **yes** | The key the Nana Lite worker requires: the same value as its secret (cd workers/nana-lite && npx wrangler secret put NANA_LITE_KEY). |
| `EXAM_PREP_PASS_KEY` | **yes** | A P-256 private key (PKCS#8 PEM, or its base64) that signs the offline pass for saved packs with paid questions. Make one with: node -e "const{generateKeyPairSync:g}=require('crypto');console.log(g('ec',{namedCurve:'P-256'}).privateKey.export({type:'pkcs8',format:'pem'}))". Without it, only free questions can be saved for offline use. |

## Replay transcripts (NKENNEAi)

| Setting | Secret | What it does |
|---|---|---|
| `NKENNE_API_KEY` | **yes** | NKENNEAi developer API key: only for replay transcripts when REPLAY_TRANSCRIBE names nkenne-english or nkenne-swahili. Translation is Translate with Nana now (19 Dec 2026), not NKENNEAi. |
| `NKENNE_API_URL` | no | NKENNEAi API base address; defaults to https://developers-api.nkenne.ai. |

## Email

| Setting | Secret | What it does |
|---|---|---|
| `RESEND_API_KEY` | **yes** | Resend key; without it emails are skipped (bells still arrive). |
| `EMAIL_FROM` | no | Sender, as #NotesApp <address>. |
| `CLOUDFLARE_EMAIL_API_TOKEN` | **yes** | Cloudflare API token with Email Sending: Edit (Cloudflare Email Service, beta). With it, bulk email (the monthly digest, announcements, the monthly referrals and books reports, a new event to followers, invitation batches, the Monday week ahead) goes through Cloudflare within CLOUDFLARE_EMAIL_MONTHLY_LIMIT, and priority single emails (receipts, booking confirmations, sign-in and verification links) go through Cloudflare once RESEND_DAILY_LIMIT is used up (lib/email-route.ts). Uses the account in CLOUDFLARE_ACCOUNT_ID, else R2_ACCOUNT_ID; the domain in EMAIL_FROM must be onboarded in Cloudflare Email Sending. Unset: everything goes through Resend within RESEND_DAILY_LIMIT, bulk included. docs/CLOUDFLARE_MOVE.md, "Email on Cloudflare". |
| `RESEND_DAILY_LIMIT` | no | How many emails a day go through Resend (default 100, Resend's free plan), counted per Lagos day in serverConfig/emailDaily. Single emails past it are held and sent on a later day within that day's limit (kept 3 days at most; the bell arrives at once), except priority ones, which go through Cloudflare when it's set up. Without Cloudflare, bulk email counts toward it too. 0 sends nothing through Resend. |
| `CLOUDFLARE_EMAIL_MONTHLY_LIMIT` | no | How many emails a month may go through Cloudflare (default 3,000, what Workers Paid includes; past it Cloudflare charges), counted per Lagos calendar month in serverConfig/emailMonthly. Once reached, bulk email stops for the rest of the month (the monthly digest carries on from where it stopped next month). 0 sends nothing through Cloudflare. |
| `SUPPORT_EMAIL` | no | Where support and error alerts go (default the contact address). |
| `REPORTS_EMAIL` | no | Where reports of members and content are emailed. |
| `OWNER_EMAIL` | no | The owner account (the first admin profile if unset). |
| `WEEKLY_DIGEST` | no | on turns the monthly digest on (the first week of each month; the name is from when it was weekly; lib/digest-server.ts), as Admin → Monthly digest's switch does. Preview first with POST /api/admin/digest. |
| `DIGEST_PER_RUN` | no | Monthly digests sent per cron run (default 40), never more than the email room left: with CLOUDFLARE_EMAIL_API_TOKEN set, this month's CLOUDFLARE_EMAIL_MONTHLY_LIMIT; without it, today's RESEND_DAILY_LIMIT, which every other email shares, so keep the digest off until Cloudflare is set up. |
| `EMAIL_LINK_SECRET` | **yes** | Signs one-click unsubscribe links (falls back to CRON_SECRET; without either the digest doesn't send). |

## Scheduled jobs

| Setting | Secret | What it does |
|---|---|---|
| `CRON_SECRET` | **yes** | Bearer secret for /api/cron/reminders, /api/cron/agents and /api/cron/nana-jobs. The cron worker on Cloudflare (workers/cron) sends the same value: keep its Worker secret CRON_SECRET (and the GitHub secret of that name) the same as this one. |
| `DISCORD_CHANGELOG_WEBHOOK_URL` | **yes** | Discord channel webhook (Server Settings → Integrations → Webhooks) for #announcements: each new changelog release is posted once by the cron job (lib/discord.ts). The URL is a password: keep it only here. |

## Shared store

| Setting | Secret | What it does |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` | no | Upstash Redis REST address: rate limits and some caches shared by every server instance (lib/shared-store.ts). Without it each instance counts on its own. |
| `UPSTASH_REDIS_REST_TOKEN` | **yes** | Upstash Redis REST token. |

## AI (Nana)

| Setting | Secret | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | **yes** | Switches Nana's AI on for everyone. Without it Nana answers from the help centre and members can connect their own key. |
| `ANTHROPIC_BASE_URL` | no | Only to send Claude calls through a proxy (default https://api.anthropic.com). |
| `NANA_MODEL` | no | The model behind Pearl, the gem everyone uses (default claude-haiku-5-5; lib/nana-gems.ts). |
| `NANA_MODEL_EMERALD` | no | The model behind Emerald, for Business and Enterprise (default claude-sonnet-5-5). |
| `NANA_MODEL_RUBY` | no | The model behind Ruby, for Enterprise (default claude-opus-5-5). |
| `CONTENT_CHECK_MODEL` | no | The model behind AI content checks (default: the smallest current model; lib/content-checks-ai.ts). Uses ANTHROPIC_API_KEY; without a key posts are published and queued for a re-check. |
| `NANA_BANK_DAYS` | no | How many days Nana keeps a general answer in the answer bank to give again for free (default 7; 0 turns the bank off; lib/nana-bank.ts). |
| `NANA_DAILY_LIMIT` | no | Nana's daily answers across the site. |
| `NANA_SHORTLIST_DAILY` | no | Shortlist with Nana-HR: applications read on #NotesApp's AI account across the site a day (default 5000; lib/shortlist-server.ts). Apart from NANA_DAILY_LIMIT, so a big run never stops Nana's answers. |
| `NANA_CHAT_PER_USER_DAILY` | no | Nana chat answers per member a day. |
| `NANA_ASSIST_DAILY` | no | Writing-help uses per member a day. |
| `NANA_TRANSLATE_DAILY` | no | Translate with Nana: calls on #NotesApp's AI account per member a day (default 300; a long video's captions take a few dozen). What is already kept for a language costs nothing. |
| `AVATAR_IMAGE_PROVIDER` | no | Nana's avatar maker (docs/AVATAR_MAKER.md): which image model draws the avatars and Nana AI portraits: openai, gemini, or cloudflare (Workers AI, free within Cloudflare's daily allowance). Unset: the maker says it isn't set up. |
| `AVATAR_IMAGE_KEY` | **yes** | The API key of AVATAR_IMAGE_PROVIDER's account: an OpenAI API key, a Google AI key, or a Cloudflare API token with the Workers AI permission (the account is CLOUDFLARE_ACCOUNT_ID, else R2_ACCOUNT_ID). |
| `AVATAR_IMAGE_MODEL` | no | Only to change the image model (defaults: gpt-image-1 for openai, gemini-2.5-flash-image for gemini, @cf/black-forest-labs/flux-2-klein-4b for cloudflare; lib/avatar-maker.ts). |
| `DRAMA_IMAGE_MODEL` | no | Only to change the Workers AI model that draws NotesDrama scenes (default @cf/black-forest-labs/flux-1-schnell). Scenes use CLOUDFLARE_AI_TOKEN and CLOUDFLARE_ACCOUNT_ID (else R2_ACCOUNT_ID); without them the studio still writes stories, with no pictures. |

## Identity (Dojah)

| Setting | Secret | What it does |
|---|---|---|
| `DOJAH_APP_ID` | no | Dojah identity checks. |
| `DOJAH_SECRET_KEY` | **yes** | Dojah secret key. |
| `DOJAH_WEBHOOK_SECRET` | **yes** | Dojah webhook secret. |
| `DOJAH_API_BASE` | no | Sandbox only: delete for live. |
| `DOJAH_AUTO_APPROVE` | no | Keep off; true auto-approves a gold application whose every step passed. |
| `NEXT_PUBLIC_DOJAH_WIDGET_PERSONAL` | no | Dojah widget id for people. |
| `NEXT_PUBLIC_DOJAH_WIDGET_CORPORATE` | no | Dojah widget id for organisations. |

## Social publishing

| Setting | Secret | What it does |
|---|---|---|
| `LINKEDIN_CLIENT_ID` | no | Publish to a member's LinkedIn (appears when both LinkedIn values are set; needs ACCOUNT_DATA_KEY). Also used for Sign In with LinkedIn unless LINKEDIN_LOGIN_CLIENT_ID is set. |
| `LINKEDIN_CLIENT_SECRET` | **yes** | LinkedIn app secret. |
| `LINKEDIN_API_VERSION` | no | LinkedIn API version, YYYYMM (default 202606). |
| `META_APP_SECRET` | **yes** | The Meta (Facebook) app's secret: checks the signed requests Meta sends to /api/meta/data-deletion when someone removes #NotesApp from their Facebook settings (lib/meta-deletion.ts). Unset: those requests are refused, and /data-deletion still explains how to delete. |
| `X_CLIENT_ID` | no | Publish to a member's X account (appears when both X values are set). |
| `X_CLIENT_SECRET` | **yes** | X app secret. |

## Domains

| Setting | Secret | What it does |
|---|---|---|
| `WHOGOHOST_RESELLER_EMAIL` | no | Domain reseller API (Whogohost / go54), production only. |
| `WHOGOHOST_API_KEY` | **yes** | Domain reseller API key. |
| `WHOGOHOST_PROXY_URL` | no | Fixed-IP proxy for the reseller API when it needs an allow-listed address. |
| `VERCEL_API_TOKEN` | **yes** | Optional: connect Enterprise custom domains automatically, and the /status check. |
| `VERCEL_PROJECT_ID` | no | The Vercel project, for the above. |
| `VERCEL_TEAM_ID` | no | Only for a team project. |

## Messaging and calls

| Setting | Secret | What it does |
|---|---|---|
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | no | Device notifications (web push) and call ringing: the public key. |
| `VAPID_PRIVATE_KEY` | **yes** | Web push private key. |
| `VAPID_SUBJECT` | no | mailto: address for web push. |
| `NEXT_PUBLIC_FCM_VAPID_KEY` | no | Device notifications through Firebase Cloud Messaging (lib/fcm-server.ts): the Key pair under Firebase console → Project settings → Cloud Messaging → Web Push certificates (public, 87 characters). With it set, devices sign up through Firebase, pushes go out over the FCM HTTP v1 API with FIREBASE_SERVICE_ACCOUNT_KEY (nothing else to set), and devices already on the VAPID keys move over the next time they open #NotesApp. Unset: web push with the VAPID keys, as before. |
| `CALL_PUSH_SECRET` | **yes** | Signs the answer and decline links in call notifications (falls back to the VAPID private key). |
| `CLOUDFLARE_TURN_KEY_ID` | no | Cloudflare TURN relay for calls on strict networks. |
| `CLOUDFLARE_TURN_API_TOKEN` | **yes** | Cloudflare TURN token. |
| `OFFICIAL_MESSAGES_USERNAME` | no | Who #NotesApp's system messages come from (lib/official-messages-server.ts): Notes Arcade tournament winners are told from it and reply there to confirm their details. Default na-notesapp (also when unset; @na-notesapp and naapp.tech/u/na-notesapp work too): the official account itself, whose replies the team reads and answers in Admin → #NotesApp inbox. Or the username of a real member account the team signs in as, to read replies in that account's own Messages instead. |
| `CLOUDFLARE_REALTIME_APP_ID` | no | App ID of the Cloudflare Realtime Serverless SFU app (Realtime → Serverless SFU). With the token, new community audio rooms use the relay, for hundreds of listeners (Admin → Limits → Audio rooms sets how many, and can switch it off); without both, rooms run phone to phone. /status shows whether Cloudflare accepts them. |
| `CLOUDFLARE_REALTIME_APP_TOKEN` | **yes** | App Token (secret) of that same Realtime SFU app. Server-only: browsers never see it. |
| `NEXT_PUBLIC_LIVE_ROOMS_URL` | no | The live-rooms worker's address, wss://notesapp-live-rooms.YOUR-SUBDOMAIN.workers.dev (workers/live-rooms; HANDOVER item 99). With LIVE_ROOMS_SECRET, relay audio rooms opened from then on carry their chat, listener count, raised hands and stage signals over one WebSocket per person to a Cloudflare Durable Object, instead of everyone reading Firestore for every message: for rooms of thousands. Empty: the chat and count go through Firestore as before. |
| `LIVE_ROOMS_SECRET` | **yes** | Shared secret between the site and the live-rooms worker (the same value in both: Vercel, and npx wrangler secret put LIVE_ROOMS_SECRET): signs the 10-minute room tokens and every message between the two. Make one with: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))". Without it the live-rooms worker isn't used. |
| `TURN_URLS` | no | Our own TURN server instead: comma-separated addresses. |
| `TURN_USERNAME` | no | Our own TURN server's username. |
| `TURN_CREDENTIAL` | **yes** | Our own TURN server's password. |

## Live recording

| Setting | Secret | What it does |
|---|---|---|
| `LINKEDIN_LIVE_STREAM_URL` | no | LinkedIn Live: the stream address LinkedIn gives your page for a live (rtmps://…), from LinkedIn's live setup (owner, 2 Dec 2026). With LINKEDIN_LIVE_STREAM_KEY, a live can go out to LinkedIn too, through the room recorder (it needs RECORDER_URL and RECORDER_SECRET). Unset: LinkedIn shows as not connected and can't be chosen. |
| `LINKEDIN_LIVE_STREAM_KEY` | **yes** | LinkedIn Live: the stream key that goes with LINKEDIN_LIVE_STREAM_URL. Never shown anywhere. |
| `YOUTUBE_API_KEY` | **yes** | YouTube comments in Media Studio Pro: a YouTube Data API v3 key (Google Cloud console, an API key restricted to the YouTube Data API). A creator pastes their YouTube live's link and its comments come into the Studio chat marked YouTube. Also checks the YouTube live the election page shows, and reads how many are watching it there. Unset: lives still go out to YouTube, without its comments or its number. |
| `FACEBOOK_LIVE_COMMENTS_TOKEN` | **yes** | Facebook comments in Media Studio Pro: a Page access token from a Meta app approved for live video comments (pages_read_engagement, pages_read_user_content). Unset until Meta approves: lives still go out to Facebook, without its comments. |
| `LINKEDIN_LIVE_COMMENTS_TOKEN` | **yes** | LinkedIn Live comments: an access token with comment read access for your page (LinkedIn's Community Management API, r_organization_social), so comments on the LinkedIn live come into the Studio chat marked LinkedIn. Unset: the live still goes out, without LinkedIn comments. |
| `RECORDER_URL` | no | Address of the room recorder service (services/room-recorder, on Cloud Run: docs/RECORDER.md), like https://room-recorder-xxxx.a.run.app. With RECORDER_SECRET, hosts can switch recording on before a live; without both the switch is hidden. |
| `RECORDER_SECRET` | **yes** | The secret shared with the room recorder (the same value in its RECORDER_SECRET): signs every request between the app and the recorder and the recorder page's room tokens. Make one with: openssl rand -hex 32. |
| `REPLAY_TRANSCRIBE` | no | Transcripts for replays: off (the default), nkenne-english or nkenne-swahili (NKENNEAi speech to text, needs NKENNE_API_KEY; only recordings whose sound file is under 25 MB, about an hour and a half). Without it, Share to Journal drafts without a transcript or Nana summary. |

## Feature switches

| Setting | Secret | What it does |
|---|---|---|
| `NEXT_PUBLIC_MESSAGES_LIVE` | no | Messages, group chats and the Conversation button: off unless set to true (also on when moments are). |
| `NEXT_PUBLIC_MOMENTS_LIVE` | no | Moments: off unless set to true (turns messages on too). |
| `NEXT_PUBLIC_MOMENT_TIDY_LIVE` | no | Moments tidy up (trim the pauses) and captions: off unless set to true. Captions also need CLOUDFLARE_AI_TOKEN. |
| `NEXT_PUBLIC_CALLS_LIVE` | no | Voice and video calls: on whenever messages are, unless set to false. |
| `NEXT_PUBLIC_MEDIA_LIVE` | no | Media (the Media tab on profiles, /u/{username}/media and the /profile/media studio): on unless set to false. Videos also need CLOUDFLARE_STREAM_TOKEN. |
| `NEXT_PUBLIC_WALLET_LIVE` | no | The NotesApp Credit wallet: on unless set to false. |
| `NEXT_PUBLIC_LIFE_LIVE` | no | Notes Life: on unless set to false. |
| `NEXT_PUBLIC_ACADEMY_LIVE` | no | Notes Academy free courses (/academy, teaching, course pages, the Courses tabs, member sites and the digest): on unless set to false, which brings back the opening-soon page. |

## Wallet passes

| Setting | Secret | What it does |
|---|---|---|
| `APPLE_WALLET_PASS_TYPE_ID` | **yes** | Add to Apple Wallet on a contact card (lib/wallet-server.ts): the Pass Type ID, e.g. pass.tech.naapp.card (Apple Developer → Certificates, Identifiers & Profiles → Identifiers → Pass Type IDs). The button shows only when this, APPLE_WALLET_TEAM_ID, APPLE_WALLET_CERT, APPLE_WALLET_KEY and APPLE_WALLET_WWDR_CERT are all set. |
| `APPLE_WALLET_TEAM_ID` | **yes** | The Apple Developer Team ID (10 characters; Apple Developer → Membership details) that owns the Pass Type ID. |
| `APPLE_WALLET_CERT` | **yes** | The Pass Type ID certificate as PEM (or base64 of the PEM). Make it under the Pass Type ID → Create Certificate, open the .cer in Keychain, export it with its key as a .p12, then: openssl pkcs12 -in pass.p12 -clcerts -nokeys -legacy -out cert.pem. |
| `APPLE_WALLET_KEY` | **yes** | The certificate's private key as PEM (or base64 of the PEM): openssl pkcs12 -in pass.p12 -nocerts -nodes -legacy -out key.pem. |
| `APPLE_WALLET_KEY_PASSPHRASE` | **yes** | Only when APPLE_WALLET_KEY is an encrypted PEM: its passphrase. |
| `APPLE_WALLET_WWDR_CERT` | no | Apple's WWDR intermediate certificate (G4) as PEM (or base64 of the PEM), public, from apple.com/certificateauthority (AppleWWDRCAG4.cer; openssl x509 -inform der -in AppleWWDRCAG4.cer -out wwdr.pem). |
| `GOOGLE_WALLET_ISSUER_ID` | **yes** | Add to Google Wallet on a contact card (lib/wallet-server.ts): the Issuer ID from the Google Pay & Wallet Console (pay.google.com/business/console → Google Wallet API). The button shows only when this and GOOGLE_WALLET_SERVICE_ACCOUNT_KEY are set. |
| `GOOGLE_WALLET_SERVICE_ACCOUNT_KEY` | **yes** | A Google Cloud service account's JSON key as one line (Google Cloud → IAM → Service accounts → Keys), with the Google Wallet API enabled on its project and the account added as a user in the Wallet Console. Signs the Save to Google Wallet links. |

## Other

| Setting | Secret | What it does |
|---|---|---|
| `AD_HASH_SALT` | **yes** | Salt for hashing ad-visitor ids (default notesapp). |
| `GRANOLA_MCP_URL` | no | Granola's MCP address for the team hub (default https://mcp.granola.ai/mcp). |
| `LIFE_BONUS_MONTHLY_CAP_NAIRA` | no | Most NotesApp Bonus Credit Notes Life invites can pay out in a month (default 500,000). |
| `VISION_PEOPLE` | no | Who sees the Vision page: email=name pairs (lib/vision-server.ts). |
