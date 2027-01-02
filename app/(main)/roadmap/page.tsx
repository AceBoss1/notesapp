import ValentineStrip from "@/components/valentine/ValentineStrip";
import { APP_HOST, LIFE_HOST, PREP_HOST } from "@/lib/host";
import Link from "@/components/IntentLink";
import NotesLifeCard from "@/components/NotesLifeCard";
import type { Metadata } from "next";
import { GOLD_KIND_LIVE } from "@/lib/badges";
import { CALLS_LIVE, MESSAGES_LIVE, MOMENTS_LIVE } from "@/lib/moments-rules";
import { GROUP_RELAY_MAX } from "@/lib/group-calls";
import { SEATS_MAX, SEATS_MIN } from "@/lib/meetings";
import { MEDIA_LIVE } from "@/lib/media-rules";
import { WALLET_LIVE } from "@/lib/wallet";
import PageHero from "@/components/PageHero";
import { certificateMin, liveTicketUpliftPct, nairaText, ppmUpliftPct } from "@/lib/pricing";
import { GOLD_PRICING } from "@/lib/gold";
import { loadLivePricing } from "@/lib/pricing-server";
import { CHANGELOG } from "@/lib/changelog";
import { ROADMAP_REVIEWED, dayText, justShipped } from "@/lib/roadmap";

export const metadata: Metadata = {
  title: "Roadmap",
  description:
    "What's live and what's next for #NotesApp — NotesCube, ClockIt-Na, NotesDrama, lives for every member, Translate with Nana in eight languages, the journal feed, Explore, Notes Market, free and paid courses with quizzes and certificates in Notes Academy, Your site, the Weekly Digest, messages, free calls, Nana AI, the MCP server, publishing to LinkedIn and X, discount codes and coupons, referrals and affiliates, and giving and event tickets in communities are live; the Enterprise course packages, full white label, Paylony payments and more are next, the Team hub is live for organisations on every plan, and company finance tools, the data room and LinkedIn advertising come as paid add-ons for Business and Enterprise after internal testing.",
};

// The four tools our own team is testing before Business and Enterprise can add them for a fee.

const ITEMS: { title: string; tag: string; body: string; detail: string; link?: { href: string; label: string } }[] = [
  {
    title: "Notifications in three tabs",
    tag: "Live · Everyone",
    body: "Live now: the bell sorts what's new into People, Orders & money, and Updates. What you shouldn't miss, like a delivery to confirm or a payout on hold, waits in Needs you above every tab until you open it.",
    detail: "Likes on the same journal are one row with everyone's names, and ClockIt-Na, NotesCube and NotesChat take one row each. On a phone the bell opens a full page, on a computer a panel, and older notifications are a tap away.",
    link: { href: "/notifications", label: "See your notifications →" },
  },
  {
    title: "NotesChat button for your site and any website",
    tag: "Live · Business",
    body: "Live now: NotesChat has its own page (notesapp.name.ng/noteschat), its own mark of two speech bubbles with na on the brand page, emoji and stickers, and help articles now show screenshots. TeamHub, NotesJob, Notes Live, MLS PRO, Business books, NotesCycle, NotesCalendar, NotesApp Ventures and Notes Market have their own logos too, shown in the menus, side menu and phone tabs (a line logo, and the full logo on the page you're on), and ClockIt-Na has a new look. Anya, our smart glasses, has its logo: anya drawn as a face wearing glasses. Notes Tasks has its logo too: a clipboard with a tick for the task done and a gold Naira coin for the reward held before you start. A chat button on every #NotesApp site and on Business, Enterprise and organisation pages, on by default. Visitors type a message and continue in NotesChat; anyone not on #NotesApp can sign in with Google or leave their name and number, which lands in your NotesChat inbox with a WhatsApp link.",
    detail: "Put the same button on Bumpa, Shopify, Wix, WordPress or any website with one line from Your site, or share the link (notesapp.name.ng/chat/yourname) in a bio or on a flyer. Choose the greeting, crimson or your site's colour, and the side. An organisation's admins answer its chats by switching to it: Messages shows the organisation's inbox and replies go as the organisation.",
    link: { href: "/profile/site", label: "Set up your button →" },
  },
  {
    title: "Your month and your year on #NotesApp",
    tag: "Live · Creators",
    body: "Live now: a recap of your month, and of your year, with your views on journals, your profile, ClickIt-Na and NotesCube, new followers, reactions, what you published and the accounts you followed, plus your top three. Only you see it until you share it.",
    detail: "Share it as a picture, or make a 15 or 30 second video in your browser from your own pictures with a #NotesApp sound you choose, then download it or share it to WhatsApp, Instagram, TikTok or ClickIt-Na. A bell tells you when your recap is ready, two days before the month ends, and on 30 December for the year. It keeps counting until the last day.",
    link: { href: "/profile/recap", label: "See your recap →" },
  },
  {
    title: "Digital contact cards",
    tag: "Live · Networking",
    body: "Live now: a complimentary card in #NotesApp's look with your photo, role and organisation, the links you added, a crimson QR code with our na mark and Book a call when your link is on. Share it in any chat; scanning it opens your digital card at naapp.tech/cc/your-name, with Save contact for phones and Exchange contacts, which adds you both to People I've met.",
    detail: "Write your card to an NFC tag from Chrome on Android, or order a #NotesApp NFC card or sticker pack from the Merch Store; print it as a business card or an A4 sheet of ten; add it to Apple or Google Wallet (switched on once our Wallet keys are set). People I've met shows how often your card was opened from its QR code, an NFC tap or a link. Organisations on Business and Enterprise give their staff matching cards from the Team hub.",
    link: { href: "/messages", label: "Share your card →" },
  },
  {
    title: "NotesCube: long videos, audio and lives",
    tag: "Live · Video",
    body: "Live now: #NotesApp's own video platform for creators across Africa. Upload videos, films and episodes, or audio such as podcasts, sermons and mixes, up to 4 hours, and watch with captions made from what's said, a short summary and chapters under each video, smarter search with Up next, Watch later, playlists, history you can pause, Incognito and a You page. Schedule a live or a premiere with a cover and a link, so people can like, comment, share and tap Remind me before it starts, and public live replays are posted to your channel. Anyone can watch free videos without an account.",
    detail: "Creators get Studio analytics, gifts and subscribers, and sponsored breaks show “Sponsored ads coming up” first, with no adverts for children or on videos made for kids. 18+ videos are kept from guests, kids and teens, and child accounts come from your #NotesApp Family page. Your analytics show the sponsored breaks on each video, and creators earn an ad share in the monthly statements once it's switched on for NotesCube.",
    link: { href: "/cube", label: "Open NotesCube →" },
  },
  {
    title: "👌 ClockIt-Na: short videos, full screen",
    tag: "Live · Video",
    body: "Live now: short videos one at a time, full screen, in For you, Following and Trending. Record in clips with a timer and looks, or upload, add a NotesApp Sound, and turn on subtitles that light up word by word as you speak. Post one photo or up to 10 with a sound and transitions. Remix as a Duet, top and bottom, picture in picture, a Stitch (up to 5 seconds of theirs first) or sound only, and swap places with the original. Every video shows its date, and Share has Download video when the creator allows it. Comment, like a comment, save, share, go live from ClockIt-Na, and watch in picture-in-picture or full screen. The bell at the top opens ClockIt-Na's own notifications: Activity, with a filter for likes and saves, comments or mentions, Like and Reply right there, and New followers with Follow back. Views from people without an account count too.",
    detail: "ClockIt-Na has its own tab in the bar along the bottom of your phone, on Explore and on Trending, and a Live row shows who is live now. A sponsored slide comes after every 5 videos. Lives go out to ClockIt-Na unless you untick it, and a recorded live leaves a short highlight there that links to the full live on NotesCube. Going live from ClockIt-Na offers Fan wars, Tap wars and a Gifting challenge, for you or for two people you present, and a war's highlight goes to both creators. Each creator has a ClockIt-Na profile with their videos, lives, remixes, sounds, top fans, gifts and follow lists, and your own shows your last 7 days and how many of your 3 ClockIt-Na pins you've used (apart from your Media's pins). Pin, Unpin (with a swap when all 3 are used) and Delete are in ⋯ on each of your videos, however old. Next: streaming a game and playing a friend live.",
    link: { href: "/clockit", label: "Open ClockIt-Na →" },
  },
  {
    title: "NotesDrama: short drama series for your phone",
    tag: "Live · Drama",
    body: "Live now: short drama series in seasons, with Listen mode reading every line aloud in a voice for each character, sound effects and background music where the story calls for them, and a cover for every episode. Write a series yourself or with as much help from Nana as you want. Part 1 is free; later episodes unlock with a few short ads or NotesApp Credit, and creators earn 60% of paid unlocks and of the ad money. Discover, Top charts, Library and Me sit in a tab bar along the bottom, and you can unlock with ads without an account.",
    detail: "Stories can be in English, Nigerian Pidgin, Yorùbá, Igbo, Hausa, Kiswahili or French, and Translate with Nana shows any episode's lines in your language. Likes, reactions, comments, Save, Share to Moments and Journals, and Auto unlock are live, and every writer has a NotesDrama profile (their series and seasons, fans leaderboard, gifts, followers, Follow, Message and Gift) with their own analytics over 7, 28 or 60 days. Next, in 2027: co-writers on a series (below).",
    link: { href: "/drama", label: "Open NotesDrama →" },
  },
  {
    title: "Lives for every member",
    tag: "Live · Lives",
    body: "Live now: every member can go live from their profile, from ClockIt-Na and from NotesCube, free. Hosts can step away and come back: the live keeps going with their picture and mic off, a Back bar is on every page, and they can join another live and use their camera there meanwhile. Public lives show in the Feed, Explore and a Live row in ClockIt-Na, anyone can watch one without an account, and replays show in the Feed and on NotesCube. Our biggest lives, like election coverage, get a page built for up to 100,000 people at a time, which points to the same live on our other channels when it's full. Both 2027 elections share one address, notesapp.name.ng/NigeriaDecides2027. It can show the live in YouTube's own player too, for any number of people. Schedule a free live ahead with a cover and a link, watch in picture-in-picture or full screen, and report a live from its menu. Lives climb by popularity: points from viewers' taps, comments, reactions, shares and gifts decide which show first, with a place kept for small lives that are rising. Members in teen mode can watch.",
    detail: "Paid lives with tickets and Notes Live Studio (below) build on the same lives. Lives go out to ClockIt-Na unless you untick it, with comments marked by where they came from, and a recorded live leaves a short highlight on ClockIt-Na that links to the full live on NotesCube. Next: the #1MillionNairaNotesAppChallenge.",
    link: { href: "/lives", label: "See who's live →" },
  },
  {
    title: "Translate with Nana, in eight languages",
    tag: "Live · AI",
    body: "Live now: tap ✨ Translate with Nana to read #NotesApp in English, Pidgin, Yorùbá, Igbo, Hausa, Kiswahili, Luganda or French. It works on journals that are free to read, chats (turn on Translate messages for a chat), voice notes (with a transcript), NotesCube titles, summaries, chapters and captions, ClockIt-Na captions and NotesDrama episodes. Show original takes you back.",
    detail: "Once a journal is translated into a language, the next reader gets it straight away. Long NotesCube videos and films translate their captions part by part while you keep watching. NotesDrama's voice still reads the original lines.",
    link: { href: "/help/translate-with-nana", label: "How Translate with Nana works →" },
  },
  {
    title: "Book a call link",
    tag: "Live · Booking",
    body: "Live now: a free link people open to book a short voice or video call with you, with your own title, a line about it, the length and the times you take calls. Shared on LinkedIn, WhatsApp or X, or pinned to your LinkedIn Featured section, it shows a #NotesApp card with your photo, name and title. Someone new ticks a box agreeing that #NotesApp makes an account for them and continues with Google or LinkedIn, with no sign-up form.",
    detail: "The booking arrives in Messages as a call card with reminders and Join, and the two of you can call around that time even if you don't follow each other. Find it in your menu under Business and jobs → Book a call link.",
    link: { href: "/profile/book-a-call", label: "Set up your link →" },
  },
  {
    title: "Share your new job",
    tag: "Live · Profiles",
    body: "Live now: save a new role or workplace on your profile and #NotesApp offers you a card to post, with your picture, your role and where you work, on our own pattern in Day and Night. Choose New job, Promotion or Where I work, add a few words if you like, and people can like it, comment or congratulate you in one tap.",
    detail: "Nothing is posted unless you tap Post it, and you can delete it any time. Your workplace's logo shows when it's a Business or Enterprise organisation on #NotesApp and has you on its team.",
    link: { href: "/help/share-your-new-job", label: "How it works →" },
  },
  {
    title: "Notes Academy: courses on #NotesApp",
    tag: "Courses",
    body: "Live now: free and paid courses, quizzes, co-tutors, organisations teaching as themselves, likes, saves and reviews, and certificates. Any publisher can teach free courses, with lessons from their own YouTube that play inside #NotesApp, plus text lessons; on Pro and above, courses can be paid, with PDFs too, and Business and Enterprise upload their own videos. Tutors can add quiz lessons (multiple choice, with a pass mark); a quiz counts as done once the learner passes it. Learners keep their progress, and finishers get a certificate anyone can check and add to LinkedIn. Next: the Enterprise packages.",
    get detail() { return `Free courses are free to publish and to take. Certificates on free courses are paid: the learner pays from ${certificateMin()} plus the margin the teacher sets. Paid courses carry text lessons, PDFs and YouTube on Pro, and uploaded videos on Business and Enterprise, kept private and played only for learners who paid, with the viewer's @username and email drawn faintly over the video. Learners keep a paid course on up to 2 devices and can get a refund within 7 days if they haven't started it. Up to 4 co-tutors can teach a course, each paid their share at their own plan's fee, and a paid course can include its certificate in the price. Our fee on paid courses is the same as on digital store items. For organisations, two packages sit on top of Enterprise: Enterprise Courses, and the Enterprise Academy API for a white-label academy of their own. Prices are on the pricing page. Next: "Live Field Reporting: Elections and Public Events", a free course by Emmanuel Adams for anyone who wants to report with their phone.`; },
    link: { href: "/academy", label: "Visit Notes Academy →" },
  },
  {
    title: "Naija Exam Prep: JAMB, WAEC and NECO practice",
    tag: "Courses",
    body: `Live now at ${PREP_HOST}, part of Notes Academy: free practice questions in every subject (7 for JAMB, 18 for WAEC and NECO; a starter bank of 4,090 now going through review, up to 70 a subject for JAMB and 100 for WAEC and NECO) with full explanations, timed mocks marked on the spot, and a pack per exam (every subject, 12 months) that works offline. Students can ask a parent or sponsor to pay with a link, and under-18s use it in teen mode.`,
    detail: "Every question is original and checked by a reviewer before it's published; reviewers join by invite link for the subjects they know. Next: access codes and class boards for schools, Nana as a study helper, and more subjects.",
    link: { href: "/exam-prep", label: "Open Naija Exam Prep →" },
  },
  {
    title: "Notes Life: a life game on NotesApp",
    tag: "Social",
    body: `Live now, first playable: a browser game at ${LIFE_HOST} that you play with your NotesApp sign-in. Start in a room in Wuse, Abuja with N$ 100,000, keep your needs up, work general and Chef Adams jobs, take deal calls, eat at Chef Adams, relax at Candellux Imperial, walk Wuse Market (Zone 4) and Aminu Kano Crescent (Wuse II) doing errands for the neighbours, wait at the bus stand for Emerald Ezurukam's convoy, invite friends for Bonus Credits and climb the Billionaires List. Also live: NEPA power cuts with itel Energy's Power GO Pro, Power Tank 1000, solar and generators; a fridge, microwave and food that spoils; jobs at itel Energy and Candellux; owning a Chef Adams or itel outlet (Become a Partner); billboards on the roads; a city picker (Abuja open); the new Candellux with its pool, swimming lessons, pool bar, VIP bar and gym; shawarma, pizza and smoothies at Chef Adams; chatting with friends inside the game for Social; Digital Witch courses, certificates and tech jobs with its founder Cynthia Okeh as #1 on the list; residents (computer players) and seeing real players at the same place; and paying at every counter with a tap of your Paylony CardTap card (game money only). Next: real players working at outlets other players own, Lagos and Port Harcourt, the market street with real NotesApp stores, and calling friends from your game phone.`,
    detail: "Your NotesApp profile picture is your portrait in the game. Notesville Naira is game money: earn it from jobs and deals, or buy it with NotesApp Credit (₦1 = N$ 100). It can't be cashed out. Inviting a friend who finishes their first shift gives you both ₦250 in Bonus Credits. Planned later: your own shop stall, events at the Candellux conference hall, and paid calls from NotesApp Credit.",
    link: { href: "/life", label: "Play Notes Life →" },
  },
  {
    title: "Notes Arcade: free games",
    tag: "Live · Games",
    body: "Live now: Ludo (1 or 2 dice, 2 v 2 yards and knockout), Whot, Ace of Spades, Ncho and Aka-Hausa (2 or 4 players), Achi, Chess, Draughts (African 10×10 by default), Naija Landlord, Naija Run, Puff-Puff Rush and Snake, against the computer at the level you choose. New: Block Industry, falling bricks in Simple and coloured blocks to fit into a shape, around stones, in Hard and Wizard (24 puzzles); and Calabash, a bat and a ball against a wall of bricks, with stones and sliding bars in Hard and bricks sealed in a calabash in Wizard. Anyone can play without signing in; members who sign in keep their progress and N$. It installs as its own app, Notes Arcade, and sponsors can book its advert spots. Nana is built in and free: she shows the move she'd play and why, explains each computer move, and coaches you after each run in the action games. She works from the game's own engine in your browser, sits out tournaments, and you can switch her off per game.",
    detail: "Also live: tournaments for every board and card game, where every entrant plays the same deal (prize tournaments for adults 18+, practice tournaments for teens, with sponsors' adverts in the game while theirs is on), and a leaderboard under every game. Next: player-to-player games with friends, playing groups, messages and calls. N$ is game money: no game pays out real naira.",
    link: { href: "/arcade", label: "Open Notes Arcade →" },
  },
  {
    title: "NotesApp Ventures: Rewrite the Playbook",
    tag: "Live · Ventures",
    body: "Live now: pitch a feature, product or business for emerging markets. Applications are rolling, a person reads every pitch, and each quarter we pick a set number to build with their founders, with our engineers, platform and guidance, for equity and a board seat on terms that fit the project.",
    detail: "Pitches are confidential. Nana can pressure-test a pitch privately before it's sent. Up to three pitches a quarter; everyone who pitches gets perks.",
    link: { href: "/ventures", label: "Pitch your idea →" },
  },
  {
    title: "Notes Life: a pixel look and an HD look with a city map",
    tag: "Social",
    body: "Coming soon. Two looks to choose from, with the same game: a light pixel-art look (characters and places in pixel art, smooth on any computer or phone), and an HD look where you choose your own look in a dressing room, chat beside the scene, work jobs with a timer, and travel on an illustrated Abuja map where you can buy properties with game money.",
    detail: "Today the HD / LOW RES button already makes the game lighter on computers. The pixel look and the HD look come in steps, starting with the room and the Wuse street.",
    link: { href: "/life", label: "Play Notes Life →" },
  },
  {
    title: "Install NotesApp on your phone or computer",
    tag: "App",
    body: `Live now: the app address (${APP_HOST}) has its own welcome screen with sign-in and sign-up built in, and a Download button that says Download on mobile, PC or Mac and opens the steps for your device. Notifications reach the installed app on phones and computers (on an iPhone or iPad, once #NotesApp is on your Home Screen). Next: working offline for reading.`,
    detail:
      "NotesApp installs from your browser: Add to Home Screen on iPhone and Android, Install in Chrome or Edge on a computer, Add to Dock in Safari on a Mac. No store and nothing extra to download. The install page at /install shows the steps for the device and browser you are using.",
    link: { href: "/install", label: "How to install →" },
  },
  {
    title: "Media Live Studio PRO by NotesApp (MLS PRO): a broadcast studio for your live",
    tag: "Social",
    body: "Live now: the studio is called MLS PRO by NotesApp for short, with the same logo, and its several-camera mode is MLS PRO multi-camera mode. 720p in lives by approved accounts, with 480p or 720p for viewers to choose, 720p from reporters' phones, each camera's size shown to the producer, and a second report in a quarter of the picture; the finished picture on an event's LED screen in 1080p for approved accounts, or handed to OBS for YouTube, Facebook and LinkedIn; a drone's or a phone's screen sent straight from the flying phone, with no laptop, and trimmed by the producer; a DJI drone sending straight from DJI Fly, switched on for shows that need it; a lead for each state, who sees only that state's reporters on their phone and puts the best ones forward to the producers; safety questions for reporters, who can go on air hidden or say they're in danger with one tap; an ID-checked badge for 2027 volunteer election reporters; presenters, commentators and party guests on standby, with each party's time counted; and saved moments, to trim, download or play again in quiet hours, always marked Recorded earlier. Callers, with a waiting line for hundreds, reporters you can ring from the studio, private links for volunteers, updates sent straight to the producer, and WhatsApp calls, a phone line or a drone's screen as extra cameras (try it on /studio/callers). Every camera's own recording, full quality and without graphics, kept on our server (within your plan's space for each show) or on each phone, and downloadable for 30 days. Talkback, so producers can talk to cameras and presenters and send big-letter cues that viewers never hear. Comments from your YouTube live in the same chat as #NotesApp, ClockIt-Na and NotesCube, each marked (Facebook switches on once Meta approves). Cameras without names, with names saved ahead and shown when needed. Suites with their own running order, and scoreboards for football, basketball, boxing and wrestling. Same-room sound, a volume for each person and automatic sync with a slider per camera in MLS PRO. Up to 9 cameras on air and 12 waiting backstage in an MLS PRO live, any phone joining as a camera by scanning a QR code, and Preview then TAKE for the producer, on a laptop or a phone (try it on /studio?pro=1). Go live with MLS PRO, to set your show up off air (graphics, a suite for weddings, church, sports, news or podcasts, camera and sound checks, where it goes out and your team) and go on air with everything ready. Send your live to Facebook, YouTube or any stream address at the same time, with your own stream key (kept encrypted), and switch between the front and back camera on a phone. Open to every host: your logo, a lower third with the headline and the speaker's name, a scrolling ticker, subtitles, viewers' comments on air, intro and outro clips, a sponsor spot and screen sharing, with roles for an editor and moderators. Everyone watching sees the same picture. Get every graphic ready before you go on air (only you and your editors see it), then put it on air in one tap.",
    detail: "Automatic subtitles from what each speaker says are already in the studio. LinkedIn Live isn't connected yet. Next, MLS PRO becomes its own product, for anyone to subscribe to with their #NotesApp account: any phone as a camera by QR code or a guest seat for one camera, up to 9 cameras on stage and 12 waiting backstage, producing and editing from a phone, sound for cameras in the same hall with automatic sync, and suites for events and weddings, football, boxing, basketball, wrestling, news and podcasts.",
    link: { href: "/studio", label: "Try the studio →" },
  },
  {
    title: "More networks for social publishing",
    tag: "Social",
    body: "Live now: connect LinkedIn and X once and publish an excerpt from your own post, with a link back to the full journal on #NotesApp. You see and can change the words first (Nana can write them for you), and nothing goes out until you press Post. Facebook, Instagram and TikTok follow, each on its own rules.",
    detail:
      "The sharing menu on every post (WhatsApp, X, Facebook, LinkedIn, copy link) works without connecting anything. Connected posting: LinkedIn (a link card with the post's picture) and X (the text and link). Facebook only lets apps post to Pages and reviews every app, Instagram needs a professional account linked to a Page, TikTok is mostly video and keeps posts private until it has audited the app, and WhatsApp has no posting service. LinkedIn connections last about 60 days before you reconnect.",
  },
  {
    title: "Team hub for organisations: live on every plan",
    tag: "Teams · Live",
    body: "Live for organisations on every plan, on the seats the plan has (v0.218.0): each person's duties and who they report to, SOPs and policies everyone acknowledges (and reads again when the wording changes), clock in and clock out with a monthly register, performance reviews shared with the person and acknowledged by them, a compliance list of filings and renewals with reminders a week before and when late, and payroll (v0.219.0) with PAYE on the 2026 tax bands, pension, NHF, payslips and remittances on the compliance list. Our own team runs #NotesApp on a fuller version (a work board, milestones, meetings, a money ledger and team messages); those parts come to organisations next.",
    detail:
      "Seats: the owner alone on Free Basic and Pro, four on Business, as many as you agree on Enterprise. Extra seats come as packs of 3, 5 or 9 (v0.220.0), priced per pack and never per person: Business can run 7, 9 or 13 seats, and Free Basic and Pro can add 3. Team messaging builds on group chats, which are already live.",
    link: { href: "/teams", label: "See the team hub page →" },
  },
  {
    title: "AI notetaker and your own AI assistant (MCP)",
    tag: "AI",
    body: "Already here: Nana AI answers questions about #NotesApp and helps with your drafts, posts for LinkedIn and X, and messages (connect your own AI account on the Nana page). Live: the #NotesApp MCP server, so AI assistants such as Claude and ChatGPT can find creators, journals, store items and courses, show open session times and share booking links; and Connect NotesApp, so you can let your own assistant work on your account with your permission: read your bookings and posts, save drafts, ask to publish, reply about bookings, edit store items and mark orders shipped, with publishing and price changes always asking you and no money ever moving through it. Nana's inbox and Nana's jobs (Business and Enterprise) prepare booking replies, customer answers, journal drafts, shipping nudges and a Monday summary for you to approve. Still to come, two AI jobs wired together into one loop: an AI notetaker that follows you into a booked session and writes it up, and your own AI assistant — connected straight to your #NotesApp data — that turns raw material into a finished draft in your voice.",
    detail:
      "Part 1 — capture: connect a transcription notetaker (Otter.ai, Fireflies, Read AI) to your bookings. Realistically, this means calendar auto-join (the notetaker joins any meeting on your calendar with a video link — no per-meeting invite needed) plus a real Zoom/Google Meet link #NotesApp generates at booking time. Part 2 — draft: connect Claude, Gemini, or ChatGPT to your #NotesApp account via MCP (Model Context Protocol). Drop a raw idea, or hand it that meeting summary, and it reads your own past notes for context — your topics, structure, phrasing — and finishes the draft as if you'd researched and written it yourself, not in generic AI voice. Build order matters: ship the read-only tools (search_my_notes, get_note) well before the write tool (create_draft) — let people trust an AI reading their notes before handing out write access, with token scoping, rate limits, and revocation as day-one requirements for that write tool specifically. This is steps 7–9 of the Value Loop (Capture → Refine → Publish Again), automated end to end: session → transcript → draft, ready to review and publish.",
  },
  {
    title: "Voice: listen to journals, Nana that speaks, voice transcripts",
    tag: "AI",
    body: "Planned: a Listen button on every journal that reads it aloud in a natural voice, so readers can listen while commuting or on a low-data connection (and visually impaired readers can follow along). After that, Nana reading her answers aloud, and booked sessions turned into searchable text and drafts. Already live: a transcript on every voice note in Messages (with Translate with Nana), and NotesDrama's Listen mode, which reads each episode aloud.",
    detail:
      "Why: most of our members are on phones with costly data, and many write and read in Nigerian English and Pidgin, so we will test voices and accents with real journals before switching it on for everyone. Listening would be a choice the reader makes, never automatic, and publishers could switch it off for their own posts. Session transcripts would build on the voice-note transcripts and on the AI notetaker described above. Narrated lessons for paid courses come later. The Listen button for journals isn't built yet, and has no date.",
  },
  {
    title: "Client-driven session management",
    tag: "Booking",
    body: "Booking, Paystack payment, per-publisher rates, email reminders, client rescheduling (free, up to twice, 24 hours or more ahead), cancellation under a published refund policy, \"report a problem\" after a session, and automatic payouts 24 hours after a session ends are all live. What's left is WhatsApp reminders.",
    detail:
      "WhatsApp reminders alongside email and the bell, with SMS when WhatsApp doesn't arrive, for clients and publishers: a paid add-on the publisher switches on (email and bell reminders stay free). They come with Send-Na (below), which builds the WhatsApp and SMS channel once for bookings, events and codes. Everything else in this item is built: see the booking policy on the booking pages and in the Terms.",
  },
  {
    title: "Send-Na by NotesApp: email, WhatsApp and SMS, priced in Naira",
    tag: "Messaging · Coming soon",
    body: "An email service for Nigerian builders and businesses, priced and paid in Naira with no dollar card and no exchange-rate surprises: a ₦15,000 plan stays ₦15,000. Receipts, sign-in codes (and later wallet codes) and newsletters from one dashboard, on separate routes so a newsletter never delays a password reset, and when email is slow or ignored, the message goes by WhatsApp or SMS instead.",
    detail:
      "First, our own email, sign-in codes and WhatsApp booking reminders move onto it. Then it becomes an add-on on every NotesApp plan: members send receipts, booking messages and newsletters from their own domain, with WhatsApp and SMS for Community and Events reminders, and wallet codes later. After that, a public platform for developers: an API, SDKs for Node.js, Python, PHP and Go, an SMTP relay, test keys that work before your domain is verified, a timeline for every message (queued, delivered, opened, clicked or bounced, with the exact error), the SPF, DKIM and DMARC records written for you, and send tools on our MCP server for AI agents. Planned prices: Free, 3,000 emails a month with no card (and the first 3,000 free on every plan); Pearl ₦1,500, Emerald ₦12,500 and Ruby ₦40,000 a month, the same as an add-on on NotesApp. Prices change at most once a year, with notice.",
  },
  {
    title: "Gold badge — endorsements and identity checks",
    tag: "Trust",
    get body() { return `The gold ✔ is live: apply on the verification badges page, an admin reviews it, and approved accounts subscribe (${nairaText(GOLD_PRICING.personal.monthlyKobo)}/month personal, ${nairaText(GOLD_PRICING.corporate.monthlyKobo)}/month organisation, the same on every plan). Identity-checked gold — NIN and live face check for people, CAC for organisations, through Dojah, with a one-off non-refundable deposit — is built too, and its results now reach us automatically.`; },
    detail:
      "Identity-check results arrive from Dojah by signed webhook and show next to the application (we store only pass/fail, never ID data); an admin still approves, and applicants get a bell notification and an email when their application is decided. An organisation whose corporate identity check passes is marked registration-confirmed when its gold subscription starts. Coming: approving fully passed checks automatically (built, switched off until we've watched real results).",
  },
  {
    title: "Full white label for Enterprise",
    tag: "Enterprise",
    body: "Live today: Enterprise sites run on the member's own domain with the footer “Your name, powered by” and the #NotesApp icon, with sign-in and sign-up in a window in the member's name and logo (it still says plainly that it is a NotesApp account) and password-reset and confirmation emails sent in the member's name. Next, so that nothing visitors touch says #NotesApp: checkout and bookings that open as a popup on their site, and a sending address on their own domain.",
    detail:
      "Today: Google sign-in isn't offered in the window (someone who signed up with Google chooses “Forgot your password” to set one), and the sender address on those emails is still ours, with the member's name on it. Checkout: Paystack's inline popup instead of a redirect — the popup still shows #NotesApp's name, which we'll confirm with Paystack before promising otherwise. Email: each Enterprise domain becomes a verified sending domain (SPF and DKIM records the member adds), so emails come from, for example, bookings@theirbrand.com. A sweep of error pages and leftover #NotesApp wording follows. The rest of the Enterprise plan is also still to come: unlimited team seats provisioned per account, a dedicated support channel with a service-level agreement, field-team Tap-to-Pay, and syncing sales into accounting tools such as QuickBooks and Xero.",
  },
  {
    title: "Group calls in group chats",
    tag: "Social",
    body: `Live now: free calls in a group chat, up to ${GROUP_RELAY_MAX.audio} people talking or ${GROUP_RELAY_MAX.video} on video. Everyone in the group is rung with Join, and anyone can tap Join call while it's going. A small call goes phone to phone, and as more people join it moves onto our relay by itself; either way it's end-to-end encrypted, so nobody else, us included, can listen in.`,
    detail: "Tap someone's picture in the call to see your safety code with them; if the codes match on both phones, nobody else can listen in. One-to-one calls show the same code, and on a computer you can share your screen. When the network changes mid-call, a call reconnects by itself: a new direct path first, the relay only if that fails. Also live: schedule a voice or video call from any chat or group, with a reminder before it starts, and picture-in-picture or full screen during a call. Bigger meetings for many people on video come later.",
  },
  {
    title: "Community and Events",
    tag: "Social",
    body: "Live: a community for churches, NGOs, schools, clubs and associations, run by the organisation's own admins, like a Facebook group with a channel. Public and members-only Spaces, a General announcement channel where admins post and members react and comment, and private Circles on Business. Events for every account: RSVP (Going or Interested), reminders a day and an hour before, repeating events, and Join live links to YouTube Live, Facebook Live, Zoom or Google Meet. Giving to a community, and paid event tickets with QR check-in at the door.",
    detail: "Free up to 200 members; Business has unlimited members and private Circles. Members and roles (owner, admins, moderators, members), joining open, by approval or by invite link. The owner can hand it to another member, who accepts first, or delete it. Members-only posts never appear in Explore, search, link previews, the Monthly Digest, Nana or the MCP server. Giving and paid event tickets with QR check-in are live, both with no commission, only a charge like a bank transfer. Later, in this order: bigger Circles, then our own live streaming as a paid add-on. No date yet.",
    link: { href: "/community", label: "See Community →" },
  },
  {
    title: "Paid lives",
    tag: "Live · Lives",
    body: "Live now: schedule a live of your own with tickets. Set a date and time, a poster and three prices: early bird until a date you pick, normal until the start, and late for the first minutes of the live, then no more tickets. Sell to everyone, or only to your Premium-and-up or VIP-and-up subscribers, who get the discount you set for their tier. Choose the recording when you schedule it: off, for safety only, or recorded with a replay. Only ticket holders get in, and they're reminded a day, an hour and at the start.",
    get detail() { return `#NotesApp takes your normal rate plus ${liveTicketUpliftPct()}% of it on each ticket, fixed when the ticket is bought. You're paid after the live ends and the problem window has passed, like a session. If you cancel or never start, every ticket is refunded to NotesApp Credit automatically. Only the moderators you name moderate a paid live. Members in teen mode can't sell tickets.`; },
    link: { href: "/lives/paid", label: "See paid lives →" },
  },
  {
    title: "Pay-per-minute sessions",
    tag: "Live · Sessions",
    body: "Live now: publishers set a price per minute for voice calls and for video calls, and who can book: everyone, or their own Premium, VIP or VVIP subscribers. You book one of their times and hold some minutes from your NotesApp Credit. The call is metered by #NotesApp, not by either phone: after a short free grace you pay per started minute, unused minutes come back when the call ends, and when your minutes run out you're asked to add more.",
    get detail() { return `#NotesApp takes the publisher's normal rate plus ${ppmUpliftPct()}% of it, fixed when the session is booked, on what the call used. Publishers are paid after the call ends and the problem window has passed, like a session. Calls go phone to phone, through a relay only when a network needs one. Bonus Credits can't be used. Members in teen mode can't sell or book pay-per-minute sessions.`; },
    link: { href: "/help/pay-per-minute", label: "How pay-per-minute works →" },
  },
  {
    title: "Online status and followers lists",
    tag: "Social",
    body: "Live now: see who is online, and when someone was last online, on Messages and on profiles, between people who follow each other. Every profile shows who follows them, who they follow and their total views, with each platform's own count: ClockIt-Na, NotesCube, NotesDrama, pictures, and journals, shop and courses.",
    detail:
      "It works both ways: if you turn your online visibility off, you stop appearing to others and you can't see anyone else's either. The same goes for the lists: people can open a followers or following list only if they have made their own public, and anyone who hides theirs can't see others'. Both are switches in your privacy settings (Profile, Account) and in your message settings, and both start on. Online status updates about every three minutes.",
  },
  {
    title: "Nana helps you reply",
    tag: "AI",
    body: "Planned: Nana suggests a reply to a comment on your post, or a response to a post you are reading, in your own voice. You edit it and press send yourself; nothing is posted for you.",
    detail:
      "Nana already helps with drafts, posts for LinkedIn and X, and messages. This adds replies, using your own past posts to match how you write. As with the rest of Nana, your text is sent to the AI only when you press the button, and you can connect your own AI account on the Nana page.",
  },
  {
    title: "More for the team hub: tasks, payments, messages and a staff library",
    tag: "Teams · Paid add-on",
    body: `In internal testing with our own team: payments to be made with who must make them and by when; payroll under Accounts; a message hub; and a staff library for the handbook, SOPs and staff materials, where you upload files and see who has opened and who has confirmed each document (👁). Work items have owners, due dates and reminders, and can be given to departments, such as engineering and product. The duties, SOPs and policies, attendance, reviews, compliance and payroll parts are live for organisations; the rest comes to them after our internal testing.`,
    detail:
      "Our own team uses it first, as with the rest of the hub. Messages stay in the hub, and the ones marked for email are sent by email too. Policies can ask staff to confirm they have read them. Payroll stays visible only to finance and the owner. The legal team can now be given access and maintains the library with care and product.",
  },
  {
    title: "Company finance tools: runway, acquisition cost, burn and cap table",
    tag: "Company · Paid add-on",
    body: "For our own team first: a runway calculator that shows how long the cash lasts as you hire, counting the free software plans and credits you have been given; a calculator for what it costs to win a customer and what they pay back; burn and revenue analytics; and a record of who owns what, with vesting schedules.",
    detail:
      "These sit in the team hub next to the money ledger, and only the owner and senior admins can open the ownership records. The figures can also feed the investor data room. We build the analytics first because the ledger already holds the numbers. We are building and testing them with our own team; once internal testing is done they will be offered as paid add-ons for Business and Enterprise. No price or date yet.",
  },
  {
    title: "Investor and partner data room",
    tag: "Company · Paid add-on",
    body: "A private data room for investors and partners, with separate logins by category. Files open in a viewer that shows each person's name and email across the pages, and they can't be downloaded. Live traction and revenue figures come straight from the dashboards.",
    detail:
      "People ask for access with a short form, and the owner approves or adds them. Every opening is logged. A watermark and a signed NDA deter sharing; nobody can stop someone photographing a screen, and we say so. We are building and testing it with our own team first; once internal testing is done it will be offered as a paid add-on for Business and Enterprise. No price or date yet.",
  },
  {
    title: "Advertise on LinkedIn from #NotesApp",
    tag: "Ads · Paid add-on",
    body: "For Business and Enterprise: boost one of your posts on LinkedIn from inside #NotesApp, using your own LinkedIn ad account, and see the campaign's numbers next to your #NotesApp numbers. LinkedIn has approved our access to its Advertising API (development tier), so we are building and testing it internally now. Once internal testing is done (and LinkedIn has reviewed our app), it will be offered as a paid add-on for Business and Enterprise. No price or date yet.",
    detail:
      "How it would work: you connect your LinkedIn ad account, pick a post, set a budget and audience, and LinkedIn bills you directly; #NotesApp never holds your ad money. Reporting comes back to your dashboard. Later steps, each its own approval and its own privacy review: sending sign-ups back to LinkedIn so campaigns can be measured, and bringing in LinkedIn leads. We would only list audiences you create from your own followers with your consent. It will be a paid add-on for Business and Enterprise, not on Free or Pro. LinkedIn ads cost more per click than most platforms, so it suits members selling to companies and professionals; our own boosts remain the lower-cost way to be seen on #NotesApp.",
  },
  {
    title: "Domain sales and DNS management",
    tag: "Enterprise",
    body: "Search, register and manage domains, including .ng and .com.ng, and edit DNS records without leaving #NotesApp, through our domain partner Whogohost (now go54), a gold partnership. For Business and Enterprise, with you as the registrant.",
    detail:
      "Registration asks for four sets of contact details (registrant, admin, technical and billing). We suggest what we already have, ask before using it, request anything missing, and offer to copy a finished form into the next. Then renew, lock, nameservers, transfer codes and a DNS records editor, and a one-step connection to your #NotesApp site. It starts once Whogohost confirms the search, pricing and DNS calls.",
    link: { href: "/domains", label: "See the domains page →" },
  },
  {
    title: "NotesApp Credit and Bonus Credits",
    tag: "Live · Payments",
    body: "Live: a prepaid wallet you top up once and spend across #NotesApp, so you don't have to enter card details every time. Use it for boosts, the verification badge, ad campaigns, gifts, and items and sessions in other members' shops. Notesville Naira in Notes Life can be bought from it too. New: ad match, where what you spend on boosts and adverts comes back as Bonus Credits to boost again, up to ₦100,000. Next: paid calls.",
    detail:
      "Top up from ₦1,000 to ₦500,000 through Paystack. Top-ups of ₦5,000 and more add Bonus Credits (₦250 on ₦5,000, ₦700 on ₦10,000, ₦2,000 on ₦20,000, ₦6,000 on ₦50,000 or more), which last 90 days, are spent first, and only on boosts, badges and advert banners (and paid calls, when they come). NotesApp Credit can't be sent to other members and can't be cashed out; sellers and publishers are still paid to their bank accounts, never into a balance. Paying for a shop item or session from the wallet works like paying by card: your money is held until the item is delivered or the session has happened, then the seller is paid, and refunds go back to your wallet. Bonus amounts can change, and are always shown before you pay. Ad match (claim it on Boost or Advertise): for 30 days, what you pay for boosts and adverts from your own credit or a card comes back as Bonus Credits when each one finishes, up to ₦100,000; those last 30 days and pay for boosts and adverts only, and what you pay with Bonus Credits doesn't count.",
    link: { href: "/profile/wallet", label: "Open your wallet →" },
  },
  {
    title: "Paylony payments and Tap-to-Pay",
    tag: "Payments",
    body: "Live: top up your NotesApp Credit wallet with Paylony CardTap, a tap of your bank card on an Android phone, at CardTap's own fee (1%, at most ₦1,000), and every counter payment in Notes Life. Next: Paylony as the main payment provider for one-off payments and payouts, with an admin switch to fall back to Paystack. Then Tap-to-Pay: team members' Android phones taking contactless card payments at a pop-up or a customer's door.",
    detail:
      "Build order: a provider layer that handles every payment and payout through one interface, the admin switch with an automatic fallback, a Paylony webhook, Paylony payouts, then Tap-to-Pay for the team seats on Business and Enterprise, which needs an NFC-capable mobile app.",
  },
  {
    title: "#1MillionNairaNotesAppChallenge for influencers",
    tag: "Growth",
    body: "Reach 100k views and 10k new followers (people who join #NotesApp through you) to qualify, then bring 2,000 registered members into a single live to open a ₦1,000,000 giveaway for that live automatically: ₦250,000 in Bonus Credits for your followers (₦5,000 to ₦25,000 each), ₦250,000 in NotesApp Credit for you, and ₦500,000 you can withdraw straight away, plus a free month of the identity-checked gold ✔ badge for you, and a free month of the maroon ✔ for each follower you pick. Prizes have a 30-day claim window.",
    detail:
      "Coming soon. Going live is already open to every member, and every kind of live will count (from your profile, ClockIt-Na, NotesCube or a community). The challenge opens with its own announcement. The first 10 influencers to qualify each month are paid, and each influencer can win once. Full rules, including how views, followers and live audiences are counted and checked, are confirmed before launch.",
    link: { href: "/challenge", label: "See the challenge page for the details →" },
  },
  {
    title: "Payments across Africa",
    tag: "Payments",
    body: "Paystack keeps cards and subscriptions, and stands behind payouts as the backup. Paylony takes bank transfers (your own account number for wallet top-ups and payments) and Tap2Pay. Flutterwave comes as #NotesApp opens in Kenya (from January 2027, with a pilot in December), then Ghana: shilling and cedi prices, M-Pesa and mobile money, and more African currencies after.",
    detail: "No member needs to do anything: plans and saved cards stay as they are. Each country gets prices in its own currency, set by us rather than converted at checkout, and payouts to local banks or mobile money. Dollar payments come with NotesApp Inc, our US company.",
  },
  {
    title: "Getting paid across borders",
    tag: "Payments",
    body: "Being explored, with no date yet: a Kenyan student paying a Nigerian tutor, a buyer abroad paying a Lagos stylist, payouts to Ghana, without the earnings being lost to exchange rates and slow transfers on the way. Payment companies across Africa are moving money between countries over faster settlement networks (including dollar stablecoins), and we'd use a licensed partner's network for that.",
    detail: "You'd still pay and be paid in your own currency, to your bank or mobile money: no crypto to hold or manage. We won't hold crypto ourselves, and nothing changes until lawyers confirm what's allowed in each country.",
  },
  {
    title: "NotesDrama: write a drama together",
    tag: "Social · 2027",
    body: "Planned for 2027: the creator of a NotesDrama series invites co-writers, who write and edit episodes with them in the studio. Every co-writer is credited on the drama and on its author card, and shares what the series earns from ads and unlocks.",
    detail: "It follows the way co-authors already work on journals: an invite with an access level and a share that the co-writer agrees to, set while the series is a draft. Today a series has one creator.",
  },
  {
    title: "Mobile apps — iOS and Android",
    tag: "Apps",
    body: "#NotesApp isn't complete until it runs as a real app on the devices people use: iOS and Android apps for reading, publishing, booking sessions, getting paid, and managing your journal from your phone. Being prepared now: the apps wrap the same #NotesApp you use on the web, so every update reaches them the same day, and they follow NotesApp Inc, our US company, which will hold the App Store and Google Play accounts. Nigeria first, then Kenya and Ghana.",
    detail:
      "Planned with the apps: push notifications (messages, calls, bookings, reminders, gifts, new posts), the camera and the share sheet, Sign in with Apple, Face ID or fingerprint for the wallet, bookings and shop orders paid through Paystack and Paylony, offline drafts and Exam Prep packs, and — for ads — Google AdMob and other app ad networks, which only run inside mobile apps and sit alongside the NotesApp banners labelled \"Sponsored\". Tablet and desktop-installable (PWA) versions follow the phone apps.",
  },
  {
    title: "Trust, safety & account basics",
    tag: "Foundations",
    body: "The unglamorous pieces that real money needs: password reset and email verification, a bookings dashboard for both sides, a clear cancellation and refund policy, and terms and privacy consent before payment.",
    detail:
      "Already in place: reports on moments and conversations reviewed by our team (anything marked nudity or violence within 24 hours), suspensions for a set time that lift on their own, with appeals, rate-limiting on payment and upload endpoints, admin access through Firebase custom claims, automated Firestore security-rules tests, a public status page, a custom media domain, and private storage for paid downloads. Also live: downloading your data or deleting your account yourself, and built-in error monitoring.",
  },
];

// Shows prices and rates an admin can change: applied on every render and redrawn each minute (the page used to be built once).
export const revalidate = 3600; // an hour (was a minute): prices are rebuilt at once when Admin → Pricing is saved (owner, 14 Dec 2026: fewer requests)

export default async function RoadmapPage() {
  await loadLivePricing(); // prices and rates as saved in Admin → Pricing, not the built-in defaults
  const latest = CHANGELOG[0];
  const shipped = justShipped(CHANGELOG); // straight from lib/changelog.ts, so this part is never out of date
  return (
    <>
      <PageHero eyebrow="Coming Soon" title={<>What's next for #NotesApp</>}>
        <p>The core loop — publish, book, get paid — is live, and so is a lot around it: NotesCube for long videos, ClockIt-Na for short ones, NotesDrama, lives for every member, Translate with Nana in eight languages, the journal feed with your interests, Explore and Saved, Notes Market, free and paid courses, quizzes and certificates in Notes Academy, Your site for Business and Enterprise, the Weekly Digest, Nana AI and the help centre, the MCP server for AI assistants, publishing to LinkedIn and X, messages and free calls, paid sessions, subscriptions, boosts, gifts, the paid plans, organisation accounts, stores with parcel tracking, discount codes and coupons, referrals and the affiliate marketplace, and giving and paid event tickets in communities. Below is what&apos;s live in each area and what comes next; the list on the right is decided and documented, not yet built. Reviewed {dayText(ROADMAP_REVIEWED)}; the newest release, {latest.version}, came out on {dayText(latest.date)}.</p>
      </PageHero>
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">

      <NotesLifeCard className="mt-10" />
      <ValentineStrip className="mt-6" />

      {/* Fed from the public changelog (lib/roadmap.ts), so the newest releases show here the day they ship. */}
      {shipped.length > 0 && (
        <section className="mt-12" aria-labelledby="just-shipped">
          <p id="just-shipped" className="eyebrow text-center">Just shipped</p>
          <ol className="mt-6 space-y-5">
            {shipped.map((r) => (
              <li key={r.version} className="card p-6">
                <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
                  {r.version} · <time dateTime={r.date}>{dayText(r.date)}</time>
                </p>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-slate">
                  {r.lines.map((line) => <li key={line}>{line}</li>)}
                </ul>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-center text-sm">
            <Link href="/changelog" className="font-semibold text-crimson underline">Every release, with fixes and changes, on the changelog →</Link>
          </p>
        </section>
      )}

      {/* The honest status strip: what's built and working versus what's still planned. */}
      <section className="mt-12 border-y border-rule py-10" aria-labelledby="true-now">
        <p id="true-now" className="eyebrow text-center">What&apos;s actually true right now</p>
        <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2">
          <div>
            <p className="font-ui text-sm font-bold text-ink">✓ Live today</p>
            <ul className="mt-3 space-y-2 text-sm text-slate">
              <li><Link href="/cube" className="text-crimson underline">NotesCube</Link> for long videos, audio and premieres (with Up next that plays on by itself, Autoplay on or off, and Replace video in the studio, which swaps the file and keeps the link), <Link href="/clockit" className="text-crimson underline">ClockIt-Na</Link> for short videos with word-by-word subtitles, and <Link href="/drama" className="text-crimson underline">NotesDrama</Link> for short drama series with Listen mode, all watchable without an account</li>
              <li>Going live for every member, from your profile, ClockIt-Na or NotesCube, with scheduled lives and premieres, replays in the Feed and on NotesCube, popularity points that decide which lives show first, and picture-in-picture and full screen</li>
              <li><Link href="/help/translate-with-nana" className="text-crimson underline">Translate with Nana</Link> in eight languages (English, Pidgin, Yorùbá, Igbo, Hausa, Kiswahili, Luganda and French) on journals, chats, voice notes, NotesCube, ClockIt-Na and NotesDrama</li>
              <li>In Messages: Contact info for every chat, chat lock, disappearing messages (24 hours, 7 days or 90 days), Translate messages, scheduled voice and video calls, and a share sheet with your chats first, then Moments and Journals</li>
              <li>A free <Link href="/profile/book-a-call" className="text-crimson underline">Book a call link</Link> with a #NotesApp card on LinkedIn, WhatsApp and X, and booking with Google or LinkedIn and no sign-up form</li>
              <li><Link href="/help/share-your-new-job" className="text-crimson underline">Share your new job</Link>: a card with your picture, role and workplace, offered when you update your work, with likes, comments and one-tap congratulations</li>
              <li>Journals — real published notes, with a rich-text composer, up to 3 topics each and your own hashtags, and Publish later to schedule one for a day and time</li>
              <li>The journal feed: For you (your <Link href="/interests" className="text-crimson underline">interests</Link> first), Following, Latest and Top · 7d, with Most read, Who to follow and <Link href="/help/suggested-accounts" className="text-crimson underline">Suggested accounts</Link> (also on ClockIt-Na and NotesCube); <Link href="/explore" className="text-crimson underline">Explore</Link> for topics, people and channels, with Market and Academy tabs; and <Link href="/saved" className="text-crimson underline">Saved</Link> for journals, store items, courses and messages kept from chats</li>
              <li>A new look on phones: one light header, and a tab bar along the bottom (Feed, Explore, Market, Academy, Messages, Profile); profiles with Notes, Store and Courses tabs and Follow, Book a session, Conversation and Gift me</li>
              <li><Link href="/shop" className="text-crimson underline">Notes Market</Link>: every #NotesApp store in one place, For you first, then the most viewed and the newest</li>
              <li><Link href="/academy" className="text-crimson underline">Notes Academy</Link>: free courses from any publisher, with lessons from their own YouTube that play right here, and paid courses on Pro and above (uploaded videos on Business and Enterprise); quizzes with a pass mark, marked on the spot; co-tutors, organisations, likes, saves and reviews</li>
              <li><Link href="/certificates" className="text-crimson underline">Certificates</Link> anyone can check by ID or QR code, in the teacher&apos;s academy name and logo, to add to LinkedIn or save as a PDF or picture</li>
              <li><Link href="/help/your-site" className="text-crimson underline">Your own site</Link> from Free Basic at /s/your-name (your own domain on Business and Enterprise): 16 kits: Personal and creators, Academics and researchers, Fashion, Food &amp; baking, Services, Healthcare, Beauty and wellness (spa, massage, hair or nails), Fitness, Events and photography, Electronics, Motor parts, Solar and energy, Real estate, Schools and Churches/NGOs; a cover photo on every look; a full-photo banner, a services menu with times and prices, a Book your appointment tab and a Night background; the Clean, Luxe (a full-photo opening), Scholar (with dark mode), Legacy, Aurora and Maroon looks; Home leading with your shop, services, courses, notes or a mix with colour sets and a white or paper background (your own brand colour on Pro); Publications (imported from Google Scholar, ORCID or a DOI), Awards, Talks on a globe and In the news; a banner with Book, Shop and Call buttons, hours and contacts, prices, a gallery, testimonials, team and answers, in your order; a storefront for your shop with collection links, search, categories, sorting, an announcement bar and a basket to pay for several items at once; your courses opening inside your site; and About and Contact pages</li>
              <li>The #NotesApp Monthly Digest in the first week of each month (with the #1MillionNairaNotesAppChallenge on top, four each from NotesCube, Notes Live highlights and NotesDrama, the month's most watched on ClockIt-Na, and the most viewed in Notes Market and Notes Academy), and a notification when someone @mentions you</li>
              <li>Paid 1:1 sessions on each publisher&apos;s own rate and availability, paid through Paystack, with a bookings dashboard, rescheduling and a clear cancellation policy</li>
              <li>Paid monthly journal subscriptions that unlock premium entries</li>
              <li>Post and store-item boosts (pay for validated impressions) and gifts on every profile and post and to anyone beside their name (a speaker in a live, a commenter, a reviewer, a Media post, a replay), several at once, with animated gifts, a daily &quot;Top gifted today&quot; shelf on Trending and Explore, weekly Top gifted and Top gifters boards, gift points, and received gifts you archive and withdraw from your profile — see <Link href="/boost" className="text-crimson underline">Boost</Link> and <Link href="/gifts" className="text-crimson underline">Gifts</Link></li>
              <li>Your own store with physical goods and instant digital downloads and (Pro and above) view-only files and video courses, sold through #NotesApp checkout with parcel tracking — see <Link href="/store-selling" className="text-crimson underline">Store selling</Link></li>
              <li><Link href="/logistics" className="text-crimson underline">Shipments for logistics businesses</Link>, with a Track page on their own site, and the <Link href="/logistics/network" className="text-crimson underline">logistics network</Link>: stores choose a delivery partner and buyers pay its price at checkout (Business and Enterprise, or the logistics add-on on Free Basic and Pro)</li>
              <li><Link href="/community" className="text-crimson underline">Community</Link> for churches, NGOs, schools and clubs: Clubhouse-style <Link href="/community/audio-rooms" className="text-crimson underline">audio rooms</Link> (a host and up to 4 on stage, members listening, raising hands and typing in the room chat; bigger rooms through our Cloudflare relay, with live video from the stage, a poster and Audio only, and a live chat, count and raised hands built to keep up with thousands of listeners, where the host decides on slow mode), a group-style feed (Write something, Like, Comment, Share), public and members-only <Link href="/community/spaces" className="text-crimson underline">Spaces</Link>, a <Link href="/community/general" className="text-crimson underline">General</Link> announcement channel, private <Link href="/community/circles" className="text-crimson underline">Circles</Link> on Business, admin tools (approvals, join questions, roles, remove and ban, pins, slow mode, insights, View as) and what non-members see, chosen by the admins; and <Link href="/events" className="text-crimson underline">Events</Link> for every account with Going and Interested, reminders, repeats and Join live links (free up to 200 members); <strong className="text-ink">giving</strong> to a community (offerings, tithes and named funds, with charges like a bank transfer and no commission, receipts under <Link href="/giving" className="text-crimson underline">My giving</Link>, paid to the organisation&apos;s bank account) and <strong className="text-ink">paid event tickets</strong> with a QR code each and check-in at the door (<Link href="/tickets" className="text-crimson underline">My tickets</Link>)</li>
              <li><Link href="/hotels" className="text-crimson underline">Hotel kit</Link>: the hotel's website with rooms, availability and booking with holds, orders from every department, a live staff board, a kitchen screen, tills with cash-up, the room bill, branches, Nana chat ordering and monthly reports, on Pro, Business and Enterprise; add-ons for an account number per order and Housekeeping (WhatsApp ordering and the Moniepoint card-machine link are built and wait for their accounts)</li>
              <li><Link href="/help/business-books" className="text-crimson underline">Business books</Link>: walk-in sales and expenses next to your online store, a Customers page for everyone who buys from you (tags, private notes, their whole history), paid store orders flowing in, money owed both ways with reminders (email and bell for members, WhatsApp for everyone else), receipts with a PDF, invoices and proformas your customer opens from a link (an invoice goes straight into money owed), profit and loss for the day, week and month, and import from a spreadsheet, Tralo, Shopify, WooCommerce, Selar, Bumpa, Paystack or a bank statement (with undo) and export, Tell Nana, entry with no signal, a monthly summary email, Cashier and Manager staff, Pay now on statements, and delivery: send a walk-in sale, or a paid online order that had no delivery, with your delivery partner (paid from your wallet or by you), your own rider or yourself, with a tracking link in NotesChat or on WhatsApp and delivery in profit and loss (free on Free Basic up to a monthly limit)</li>
              <li><Link href="/help/inventory" className="text-crimson underline">Inventory</Link>: stock per item and option, SKUs and cost prices, low-stock alerts, the history of every change and a spreadsheet in and out (included on Business; an add-on on Free Basic and Pro)</li>
              <li><Link href="/events" className="text-crimson underline">Discover events</Link> by city and category, calendars to follow, events with covers, themes, approval and guest limits; <Link href="/booking" className="text-crimson underline">meetings</Link> for 2 to 50 seats in a #NotesApp meeting room or your own link; sessions in person, online or the client&apos;s choice; and invitations to your followers and by email</li>
              <li><Link href="/tasks" className="text-crimson underline">Notes Tasks</Link>: paid tasks from verified organisations and members, with the reward held by #NotesApp before work starts, private briefs for accepted workers, anonymous posting and ratings both ways</li>
              <li>Free 15-day trials of Pro and Business (each once, with a paid plan between two trials), and what the trial kept you, from your own payments</li>
              <li>Paid Pro and Business plans through Paystack, and official #NotesApp merch pre-orders in Naira — see <Link href="/pricing" className="text-crimson underline">Pricing</Link> and the <Link href="/merchstore" className="text-crimson underline">Merch store</Link></li>
              <li>Your own domain (Business and Enterprise) and, on Enterprise, the server-to-server API (posts, image uploads, bookings, orders, earnings), Console keys and webhooks — see the <Link href="/docs" className="text-crimson underline">API Docs</Link></li>
              <li>Video on posts — one MP4 or WebM per post (up to 3 minutes and 100 MB), played in our own data-friendly player, with a weekly allowance by plan</li>
              {MEDIA_LIVE && <li>Media, the first part: a Media tab on every profile (and /u/yourname/media) with your videos and pictures, pinned posts and pinned moments (which stay after their 24 to 72 hours while pinned), your site&apos;s pictures and your past profile pictures as an album; a Media studio to post a video (Cloudflare Stream) or up to 10 pictures, choose everyone, followers or subscribers, and allow watermarked picture downloads; Media limits by plan in Admin → Limits; teen mode for mutual followers only</li>}
              {MEDIA_LIVE && <li>The NotesApp mark: every Media picture and video, published video replay, shop item photo, service picture and journal picture carries a faint NotesApp logo and na @username, added as it uploads; only the marked copy is kept, and older ones are re-marked</li>}
              {MEDIA_LIVE && <li>Media video downloads, when the creator allows them: each one carries a see-through @username and NotesApp mark, and the video people watch stays clean</li>}
              {MOMENTS_LIVE && <li>Moments: a picture, a video or text, with an optional voice-over, on your profile picture for 24, 48 or 72 hours. A video over 90 seconds is split into parts (as many as your plan&apos;s weekly video allowance covers); a bar at the top fills in maroon as each moment plays; followers can like, 🔁 re-share or 💬 reply from the Moments row on the Journals page, you can see who watched, you choose whether only your followers or everyone can see yours, and anyone can block or report; anyone with moments up wears a crimson ring on their picture, and tapping it plays them</li>}
              {MESSAGES_LIVE && <li>Direct messages with a live inbox: bold, italic and underline, a ✔ when sent and a ✔✔ with the time when read, pictures, videos and documents attached (how big and how many depends on your plan), voice notes of up to 5 minutes and stickers. Pin up to 3 messages in a chat and up to 3 chats in your inbox, see when someone is typing, and edit or delete your own messages (once a message has been read, the reader is asked first). Notifications on your device (offered when you first use Messages, and on until you turn them off), email on Business and Enterprise (off until you switch it on, at most one an hour), and block and report tools</li>}
              {WALLET_LIVE && <li>The NotesApp Credit <Link href="/profile/wallet" className="text-crimson underline">wallet</Link>: top up once (Bonus Credits on ₦5,000 and more) and pay for boosts, badges, adverts, gifts, shop items and sessions without your card each time</li>}
              {CALLS_LIVE && <li>Free voice and video calls in Messages with anyone you follow who follows you back: straight between your two devices, encrypted and never recorded, with a line in the conversation for every call, a notification for a missed one, and Call back on any call line. A safety code proves a call is end-to-end encrypted, and on a computer you can share your screen. Group calls in group chats: up to {GROUP_RELAY_MAX.audio} people talking or {GROUP_RELAY_MAX.video} on video, end-to-end encrypted too. In a video call you can move or swap your own picture and switch between front and back camera, and calls ring on the installed app even when it isn't open on your screen</li>}
              <li><Link href="/nana" className="text-crimson underline">Nana AI</Link> and the <Link href="/help" className="text-crimson underline">help centre</Link>: ask anything about #NotesApp, from every page and from a conversation pinned in Messages, and get writing help in drafts, shares and messages; three gems (Pearl, Emerald, Ruby) by plan, a free weekly allowance, Nana credit and an answer bank; topic suggestions from your title, and chat summaries and translations</li>
              <li>The #NotesApp MCP server and Connect NotesApp: AI assistants such as Claude and ChatGPT can find creators, journals, store items and courses, and, with your permission, read your account and prepare drafts, booking replies and store changes for you to approve (see the <Link href="/docs" className="text-crimson underline">API Docs</Link>)</li>
              <li>Shortlist with Nana-HR, on every plan: an organisation&apos;s hiring team ticks a job&apos;s must-haves, and Nana-HR reads each application and shows whose own words cover them, with the words themselves. She never ranks, turns down or messages anyone; people decide (<Link href="/help/notes-jobs" className="text-crimson underline">how it works</Link>)</li>
              <li>Volunteer for #NigeriaDecides2027, our live show for the 2027 elections: pick a role by experience and skill, from producers, presenters and the updates team to production assistants, accredited observers and viewing centres outside Nigeria. Calls for volunteers are first on <Link href="/careers" className="text-crimson underline">Careers</Link> and NotesJob, and say plainly that they&apos;re unpaid</li>
              <li>The Ad match card: in your feed and on Explore, &quot;Spend on ads, get it back&quot;, how much is still to match, or matched Bonus Credits waiting with the date they end, each opening Boost.</li>
              <li>#NotesApp on Telegram: our community group (t.me/NotesApp_Community) and news channel (t.me/na_notesapp), on Contact, About, the help centre and the footer; and Telegram as a link members can add to their profile.</li>
              <li>The NotesJob card: once a day in your feed or on Explore, &quot;browse the latest roles&quot; like the job title on your profile, &quot;See jobs near you&quot; or &quot;You&apos;re a match for 3 roles&quot;, each opening NotesJob already filtered. Only you see your name on it.</li>
              <li>Big recruitments on NotesJob: a public notice from an employer that hires for hundreds of jobs at once becomes hundreds of jobs you can search, starting with <Link href="/jobs/at/unizik" className="text-crimson underline">UNIZIK&apos;s 381</Link>. Apply opens that job on the employer&apos;s own portal, and a job that closes moves to <Link href="/jobs/past" className="text-crimson underline">Past jobs</Link> by itself</li>
              <li>Hiring on Notes Jobs: shortlist applicants, score interviews on what the job asks for with your whole hiring team and Nana-HR, send offer letters and contracts the applicant accepts on #NotesApp, and a person you hire is invited to your organisation&apos;s team as staff. Roles at #NotesApp itself open there too, with one application whether you apply on NotesJob or on <Link href="/careers" className="text-crimson underline">Careers</Link> (<Link href="/help/notes-jobs" className="text-crimson underline">how it works</Link>)</li>
              <li>Nana Jobs: connect your own AI (Gemini, Groq, Claude or an OpenAI-compatible API), start from your CV with an honest review, and get a daily shortlist from Notes Jobs, open job feeds and the company boards you watch, with why each fits, the strongest risk and a cover-note helper. It never applies for you (<a href="/nana-jobs" className="underline">how it works</a>)</li>
              <li><Link href="/my-calendar" className="text-crimson underline">My Calendar</Link>: sessions, calls, hotel stays, tickets, events, interviews and money due in one calendar, with Add to my calendar on any entry, a private link your phone&apos;s calendar subscribes to, reminder bells and a Monday week-ahead email</li>
              <li><Link href="/help/notes-planner" className="text-crimson underline">Notes Planner</Link>: a tab in My Calendar where Nana interviews you, then writes your next 12 months (one goal, three numbers, a project a month, daily moves and a Sunday review), private and encrypted, with a gentler version for teens</li>
              <li><Link href="/content-rules" className="text-crimson underline">Content checks</Link>: every photo, video frame and text that other people can see is checked by AI before it is published, with strikes, appeals to a person and a review queue (private messages are not read)</li>
              <li><Link href="/my-cycle" className="text-crimson underline">My Cycle</Link>: a private cycle and wellness companion with period predictions, a daily check-in, food and movement by phase, insights and advice from Nana, locked with your passkey and encrypted, with a teen version that has no fertility features</li>
              <li>Nana&apos;s inbox and Nana&apos;s jobs (Business and Enterprise): booking replies, customer answers, journal drafts, shipping nudges and a Monday summary, in your voice, waiting for your approval</li>
              <li>Publishing a post to your connected LinkedIn and X from the post itself</li>
              <li>Download your data or delete your account yourself, under Account → Your data</li>
              <li><Link href="/profile/analytics" className="text-crimson underline">Analytics</Link> for every member who sells, teaches or publishes: earnings, orders, best sellers, stock running low and visits; customers and a sales download on Pro; visits by page and where visitors came from on Business</li>
              <li>Trending (Notes, Store, Courses, Events, Communities and Publishers) and public events in Explore, a live <Link href="/status" className="text-crimson underline">status page</Link> and a public <Link href="/changelog" className="text-crimson underline">changelog</Link></li>
              <li>Verification badges: the maroon ✔ for accounts in good standing and the <strong className="text-ink">gold ✔ for endorsed accounts</strong>{GOLD_KIND_LIVE.identity ? " and identity-checked accounts" : ""} — see <Link href="/badges" className="text-crimson underline">Verification badges</Link></li>
              <li>Publisher payouts to a verified bank account, released automatically after the session</li>
              <li>Email confirmations and reminders · password reset and email verification</li>
              <li>Day, Night or Auto for the whole app (a ☀ / ☽ / ◐ button in the header), the #NotesApp African pattern behind chats and on empty covers, your own chat background on Pro and above, emoji packs (Afro culture, Faces and Flags free; Summer, Spooky and Celebrate with Pro and above), and flags and maps offered as you type a country — see <Link href="/help/day-night-emojis" className="text-crimson underline">the help article</Link></li>
              <li>Discount codes on every plan for your shop, downloads, courses and sessions, and #NotesApp&apos;s own codes for plans (the first payment), boosts, Nana credit, merch and add-ons; coupons in shops and as shareable cards, My coupons, affiliate codes, and Nana applying the best coupon at every checkout — see <Link href="/help/discount-codes" className="text-crimson underline">Discount codes</Link></li>
              <li><Link href="/profile/referrals" className="text-crimson underline">Referrals</Link> (a friend&apos;s first month of a plan free; 20% of their plan payments to you for 12 months) and the <Link href="/affiliates" className="text-crimson underline">affiliate marketplace</Link>: promote publishers&apos; products for a share of each sale, taken as cash or as Credit with 10% more</li>
              <li>Your invite link on <Link href="/profile/referrals" className="text-crimson underline">Referrals</Link>: an install link with your name, and how many opened it, joined, installed the app and are still active (<Link href="/help/invite-link" className="text-crimson underline">how it&apos;s counted</Link>)</li>
              <li>&ldquo;Let&apos;s connect on #NotesApp&rdquo;: your referral and invite links show <i>Connect with your name on #NotesApp</i> when shared, with a picture of your name and photo, and a Share button sends them</li>
              <li>Invited friends follow you: whoever joins through your referral or install link follows you from day one, along with #NotesApp, NotesApp and our founder. #NigeriaDecides2027 is now in More from #NotesApp too.</li>
              <li>Your place: add your country, state and city in <Link href="/help/your-place" className="text-crimson underline">Edit profile</Link> and choose what shows (city, state and country; state and country; country only; or nobody). When you join, the people to follow start with your country, and you can narrow it to your state or city</li>
              <li>Near you: a Near you tab in the feed, ClockIt-Na and NotesCube, People near you in Explore, and lives from your state first in Notes Live. Each starts with your country, narrows to your state or city, and carries on further out when a place runs short</li>
              <li>Near you in Events, Jobs, Notes Market and Communities: events by where they happen (Lagos State includes Ikeja and Epe) with online events in their own section, jobs by where the work is (remote jobs with every place), things from sellers near you, and communities that add a place. Places now work in every country, not only Nigeria</li>
              <li>Where your audience is: Analytics → Where they are shows where your viewers, followers, customers and engagers come from by country, state and city, as shares with small places grouped. Boosts and adverts can <Link href="/help/place-targeting" className="text-crimson underline">focus on a place</Link>: half the showings go to members who show it, the rest to everyone, and anything left goes to everyone in the last days. Your place is now part of joining, and you still choose who sees it</li>
              <li>Ways of working: every job says remote, hybrid or on-site, and a remote job can hire from anywhere in the world or one country. In <Link href="/help/notes-jobs" className="text-crimson underline">Your job search</Link> tick how you can work and how far you&apos;d go (your city, state, country or anywhere in the world), and show &ldquo;Open to work&rdquo; on your profile, never with your city. Jobs near you filters by each, with Anywhere in the world for every country.</li>
              <li>Leaderboards and Trending near you: every <Link href="/arcade" className="text-crimson underline">Notes Arcade</Link> leaderboard and the Notes Life Billionaires List have chips for Everyone, your country and your state (never a city), for players who show that place. Trending gets place chips (country, state, city) after Everywhere, switched on by our team level by level, and a place with little trending carries on with the next wider one. See <Link href="/help/your-place" className="text-crimson underline">Your place</Link>.</li>
              <li>Places on every Trending tab, and asked once: ClockIt-Na, Replays and Communities on Trending go by place too (by the creator's or host's place, or a community's own), and members who joined before places are asked &ldquo;Where are you based?&rdquo; once in For you, with one reminder after 30 days and never again. Our team can now find members by country, state and city.</li>
              <li>Comments, likes, shares, follow — all real, all working</li>
            </ul>
          </div>
          <div>
            <p className="font-ui text-sm font-bold text-ink">○ On the roadmap, not live</p>
            <ul className="mt-3 space-y-2 text-sm text-slate">
              <li>The two Enterprise course packages</li>
              <li>Notes Life: a pixel look, and an HD look with your own avatar and a city map of Abuja with properties</li>
              <li>Broadcasting to very large audiences for communities (our own live streaming with video is live today)</li>
              <li>WhatsApp reminders alongside email and the bell, with SMS when WhatsApp doesn&apos;t arrive (a paid add-on for publishers)</li>
              <li><strong className="text-ink">Send-Na by NotesApp</strong>: email for developers and businesses, priced in Naira, with WhatsApp and SMS when email is slow (our own email and booking reminders first, then members&apos; own domains, then a public API)</li>
              <li>For logistics providers: API and webhooks on Enterprise, and Nana suggesting delivery rates</li>
              <li><Link href="/books" className="text-crimson underline"><strong>Business books</strong></Link>, next: a Record a purchase sheet, a count-the-drawer screen, profit and loss for any dates, photos of a paper ledger, and SMS once Send-Na is live</li>
              {GOLD_KIND_LIVE.identity ? null : <li>Automatic identity-checked gold badge (all built; NIN + face check for people, CAC for organisations awaiting final tests)</li>}
              <li>Full white label for Enterprise (sign-in, sign-up and emails in the member&apos;s name are live; checkout and bookings on their own site, and their own sending address, are next)</li>
              <li><Link href="/domains" className="text-crimson underline">Domain sales and DNS management</Link> through Whogohost (now go54), for Business and Enterprise</li>
              {!WALLET_LIVE && <li>NotesApp Credit and Bonus Credits</li>}
              <li>Paylony for real-money payments and payouts, and Tap-to-Pay (CardTap already pays in Notes Life, with game money)</li>
              <li><Link href="/challenge" className="text-crimson underline">#1MillionNairaNotesAppChallenge</Link> for influencers (coming soon)</li>
              <li>iOS and Android apps (being prepared, with NotesApp Inc)</li>
              <li>My Calendar, next: writing straight into the phone&apos;s calendar from the #NotesApp app, My Cycle&apos;s predicted period (only ever as &quot;Private&quot;), and two-way sync with Google or Outlook so busy times block your booking slots</li>
              <li>Payments across Africa: Paylony for bank transfers and Tap2Pay, Flutterwave for Kenya (M-Pesa) first, then Ghana, mobile money and other currencies; Paystack keeps cards and subscriptions</li>
              <li><strong className="text-ink">Paid add-ons for Business and Enterprise, after our internal testing:</strong> more for the <Link href="/teams" className="text-crimson underline">Team hub</Link> (a work board, meetings, a money ledger, a staff library) and team messages, company finance tools (runway, acquisition cost, burn, cap table), the investor and partner data room, and advertising on LinkedIn from #NotesApp</li>
              <li>Nana Jobs, phase 2: forward your LinkedIn job-alert emails to your own Nana Jobs address and they&apos;re read too</li>
              <li>AI notetaker; Nana's jobs, phase 2: voice notes turned into journal drafts, restock and pricing suggestions, standing permissions</li>
              <li>Voice: Listen to a journal, Nana that speaks, voice transcripts</li>
              <li>Publishing to Facebook, Instagram and TikTok</li>
              <li>Google ads on the web and AdMob in the apps</li>
              <li>Nana suggests replies</li>
              <li>Meetings for many people on video, and chat on the call screen (under team discussion)</li>
              {!MEDIA_LIVE && <li>Media: your own videos and pictures on your profile</li>}
              {!MOMENTS_LIVE && <li>Moments: pictures, video and text on profile pictures for 24, 48 or 72 hours</li>}
              {!MESSAGES_LIVE && <li>Direct messages</li>}
              {!CALLS_LIVE && <li>Audio and video calls inside messages</li>}
            </ul>
          </div>
        </div>
      </section>

      <div className="mt-12 grid grid-cols-1 gap-6">
        {ITEMS.map((item) => (
          <div key={item.title} className="card p-7">
            <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
              {item.tag}
            </span>
            <h2 className="mt-2 font-display text-2xl text-ink">{item.title}</h2>
            <p className="mt-3 text-slate">{item.body}</p>
            <p className="mt-3 text-sm text-slate/80">{item.detail}</p>
            {item.link && <p className="mt-3 text-sm"><Link href={item.link.href} className="font-semibold text-crimson underline">{item.link.label}</Link></p>}
          </div>
        ))}
      </div>

      <div className="card mt-6 border-dashed p-7">
        <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
          Partly live · the rest under discussion
        </span>
        <h2 className="mt-2 font-display text-2xl text-ink">Audio and video meetings</h2>
        <p className="mt-3 text-slate">
          A booked session can happen inside #NotesApp, with no separate meeting app.
          {CALLS_LIVE ? ` Voice and video calls in Messages are live and free: one-to-one, and in a group chat with up to ${GROUP_RELAY_MAX.audio} people talking or ${GROUP_RELAY_MAX.video} on video.` : ""}
          {" "}What isn&apos;t built yet is marked below, and nothing about it is decided.
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-slate">
          <li><strong className="text-ink">Meetings.</strong> Live: <Link href="/booking" className="text-crimson underline">meetings</Link> of {SEATS_MIN} to {SEATS_MAX} seats open in a #NotesApp meeting room, with video on stage and raised hands{CALLS_LIVE ? ", and a one-to-one session can be a call on #NotesApp" : ""}.</li>
          <li><strong className="text-ink">Transcripts and AI notes.</strong> Not built yet: optional transcription, with an AI note-taker that joins, writes up the session and reports back to the publisher (and, if they choose, the client). This would work alongside the notetaker connections already described above, not replace them.</li>
          <li><strong className="text-ink">Screen sharing and files.</strong> {CALLS_LIVE ? "Live: share your screen from a computer in a one-to-one video call. " : ""}Not built yet: screen sharing for presentations in {CALLS_LIVE ? "group calls and " : ""}meetings, and sharing files in the meeting.</li>
          <li><strong className="text-ink">Meeting chat.</strong> Live in meeting rooms.{CALLS_LIVE ? " Not built yet: chat on the call screen itself." : ""}</li>
          {!CALLS_LIVE && <li><strong className="text-ink">Calls in messages.</strong> Audio and video calls inside direct message conversations.</li>}
        </ul>
      </div>

      <div className="card mt-6 p-7">
        <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
          Stores
        </span>
        <h2 className="mt-2 font-display text-2xl text-ink">Selling physical goods</h2>
        <p className="mt-3 text-slate">
          Live: stores sell through #NotesApp checkout only — buyers pay here, the money is held until they confirm delivery (or 7 days after it&apos;s marked delivered),
          stock is managed (reserved while a buyer pays, sold-out items can&apos;t be ordered, &ldquo;Notify me&rdquo; alerts land in the bell), every parcel gets a tracking ID with courier
          details or a bike/bus/park hand-off log, and an organisation&apos;s owner can give team members store access (admins can add and edit items without it). Next: courier tracking pulled in automatically.
        </p>
        <Link href="/store-selling" className="mt-4 inline-block text-sm text-crimson underline underline-offset-2">
          How selling works →
        </Link>
      </div>

      <div className="card mt-6 p-7">
        <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
          Organisations
        </span>
        <h2 className="mt-2 font-display text-2xl text-ink">Organisation accounts</h2>
        <p className="mt-3 text-slate">
          Live: organisation sign-up with a CAC registration number, a free 15-day Business trial, an &ldquo;unverified organisation&rdquo; notice until we
          confirm the registration, and the maroon ✔ once confirmed. Team members too: the owner, admins and writers publish under the channel&apos;s name (four seats on Business), and can switch to the organisation from the menu to post, comment and upload as it, and
          everything their posts earn goes to the organisation&apos;s single payout account.
        </p>
        <Link href="/organisations" className="mt-4 inline-block text-sm text-crimson underline underline-offset-2">
          How organisation accounts work →
        </Link>
      </div>

      <div className="card mt-6 p-7">
        <span className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">
          Ads
        </span>
        <h2 className="mt-2 font-display text-2xl text-ink">Ad-share program</h2>
        <p className="mt-3 text-slate">
          Free journals carry ads with no revenue share; Pro and
          Business tiers get 25% and 45% respectively, from day one of
          opting in — no follower or view threshold to clear first.
          NotesApp banners, ad tracking (unique views and clicks per publisher), monthly
          ad-share statements with fraud review and a 30-day payout hold, and co-author
          gift splits are built. Advertisers can already buy banner campaigns online (pay with Paystack, reviewed before they run, refunded if we can&apos;t run them or can&apos;t deliver every impression), and video adverts play in NotesCube&apos;s sponsored breaks, ClockIt-Na&apos;s sponsored slides and NotesDrama&apos;s unlock ads, where creators earn 60% of the ad money. Analytics → Ad share shows the ads on each of your journals, videos and series, with your estimated share where you earn one (journals and NotesDrama today; NotesCube and ClockIt-Na creators earn theirs once it&apos;s switched on for those products). Next: Google ads on the web and AdMob in the mobile apps.
        </p>
        <Link
          href="/advertise"
          className="mt-4 inline-block text-sm text-crimson underline underline-offset-2"
        >
          Full details, and buy a campaign, on the Advertise page →
        </Link>
      </div>

      <p className="mt-10 text-sm text-slate">
        Something here you'd want early access to?{" "}
        <Link href="/contact" className="text-crimson underline underline-offset-2">
          Get in touch
        </Link>
        .
      </p>
    </div>
    </>
  );
}
