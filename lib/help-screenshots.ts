// Screenshots shown in a help article, under its text, to show each step (owner, 25 Dec 2026: "i love help articles having screenshots to
// explain... going forward every help article should have screenshots if it helps"). Keyed by help article slug, like the how-to videos
// (lib/help-videos.ts), so a staff edit of the article's text keeps its pictures. Files live in public/help/screenshots/<article>/.
// Pure and client-safe.
export type HelpShot = { src: string; caption: string; width: number; height: number };

export const HELP_SCREENSHOTS: Record<string, HelpShot[]> = {
  "ad-match": [
    { src: "/help/screenshots/ad-match/offer.webp", caption: "The offer on Boost and Advertise: tap Claim ad match and your 30 days start. Sample member.", width: 585, height: 828 },
    { src: "/help/screenshots/ad-match/claimed.webp", caption: "Once claimed: how much has been matched, the days left and what can still come back. Sample member.", width: 585, height: 672 },
    { src: "/help/screenshots/ad-match/wallet.webp", caption: "Your wallet: each boost or advert that came back, and until when you can use it. A boost paid with Bonus Credits doesn't count. Sample member.", width: 585, height: 704 },
    { src: "/help/screenshots/ad-match/boost.webp", caption: "On a computer: Boost, with ₦40,000 of ₦100,000 matched. Sample member.", width: 900, height: 633 },
    { src: "/help/screenshots/ad-match/card-claim.webp", caption: "The Ad match card in your feed before you claim: Claim ad match opens the offer on Boost. Sample member.", width: 585, height: 600 },
    { src: "/help/screenshots/ad-match/card-room.webp", caption: "After claiming: how much is still to match, and the days you have left to spend.", width: 585, height: 600 },
    { src: "/help/screenshots/ad-match/card-bonus.webp", caption: "Matched Bonus Credits waiting, and until when. It comes first when they end within 5 days.", width: 585, height: 600 },
    { src: "/help/screenshots/ad-match/card-opens.webp", caption: "Tapping the card opens Boost on the Ad match offer.", width: 585, height: 996 },
    { src: "/help/screenshots/ad-match/card-computer.webp", caption: "The card in the journal feed on a computer.", width: 900, height: 593 },
  ],
  "your-place": [
    { src: "/help/screenshots/your-place/edit.webp", caption: "Edit profile → Your place: country, state and city or town, and what shows on your profile. Sample member.", width: 900, height: 704 },
    { src: "/help/screenshots/your-place/profile.webp", caption: "What others see: only the part you chose, here Lagos State, Nigeria. Sample member.", width: 585, height: 620 },
    { src: "/help/screenshots/your-place/signup-required.webp", caption: "Joining: your place is needed to continue. You still choose what shows on your profile, or Nobody. Sample member.", width: 585, height: 1478 },
    { src: "/help/screenshots/your-place/signup.webp", caption: "Joining: after you add your place, the people to follow start with your country, and you can try a narrower place. Sample members.", width: 585, height: 996 },
    { src: "/help/screenshots/your-place/signup-ikeja.webp", caption: "The same list narrowed to Ikeja: only people who show Ikeja on their profile. Sample members.", width: 585, height: 996 },
    { src: "/help/screenshots/your-place/feed-near.webp", caption: "Feed → Near you: starts with your country; Try a narrower place picks your state or city. Sample members.", width: 900, height: 883 },
    { src: "/help/screenshots/your-place/people-near.webp", caption: "Explore → People near you, narrowed to Ikeja: Ikeja first, then the rest of Lagos State, then Nigeria. Sample members.", width: 537, height: 990 },
    { src: "/help/screenshots/your-place/events-near.webp", caption: "Events → Featured events near you, on Lagos State: events in Ikeja, Lagos and Epe, with online events in their own section. Sample events.", width: 900, height: 577 },
    { src: "/help/screenshots/your-place/jobs-near.webp", caption: "Explore → Jobs near you: starts with your country; remote jobs show with every place. Sample jobs.", width: 585, height: 1170 },
    { src: "/help/screenshots/your-place/communities-near.webp", caption: "Communities on Lagos State: Lagos State first, then the rest of Nigeria, then everywhere. Sample communities.", width: 585, height: 1170 },
    { src: "/help/screenshots/your-place/arcade-state.webp", caption: "A Notes Arcade leaderboard on Lagos State: players who show Lagos State, with you highlighted. The 🤖 column stays everyone's. Sample players.", width: 585, height: 611 },
    { src: "/help/screenshots/your-place/life-near.webp", caption: "Notes Life → Billionaires List → Near you: Lagos State: real players who show Lagos State on their profile. Sample players.", width: 585, height: 916 },
    { src: "/help/screenshots/your-place/trending-near.webp", caption: "Trending on Lagos State: when Lagos runs out, the list carries on across Nigeria and says so. Sample journals.", width: 585, height: 996 },
    { src: "/help/screenshots/your-place/trending-near-computer.webp", caption: "Trending on a computer: Everywhere, Nigeria and Lagos State after the tabs. Sample journals.", width: 900, height: 335 },
    { src: "/help/screenshots/your-place/trending-communities.webp", caption: "Communities on Trending, on Lagos State: communities set in Lagos first, then the rest of Nigeria, with a note where it carries on. Sample communities.", width: 585, height: 996 },
    { src: "/help/screenshots/your-place/where-based.webp", caption: "Where are you based? For you asks once if you joined before places. Nothing is saved until you tap Save my place; Not now asks once more after 30 days.", width: 585, height: 1293 },
  ],
  "analytics": [
    { src: "/help/screenshots/analytics/where-they-are.webp", caption: "Analytics → Where they are → Followers, by state, with the top city and Boost in Ikeja. Sample members.", width: 585, height: 1051 },
    { src: "/help/screenshots/analytics/customers-cities.webp", caption: "Customers by city, as shares. Places with fewer than 5 people are grouped into Other places. Sample customers.", width: 900, height: 392 },
  ],
  "place-targeting": [
    { src: "/help/screenshots/place-targeting/picker.webp", caption: "Boost → Where should your boost reach? Focus on a place: half to members who show Ikeja, half to people elsewhere.", width: 900, height: 621 },
    { src: "/help/screenshots/place-targeting/wider.webp", caption: "Under 100 members show Epe, so it suggests Lagos State instead. Sample counts.", width: 585, height: 1222 },
    { src: "/help/screenshots/place-targeting/results.webp", caption: "Boost performance: how many showings and clicks came from the place. Sample boost.", width: 900, height: 331 },
  ],
  "referrals": [
    { src: "/help/screenshots/referrals/shared.webp", caption: "Your referral link shared on WhatsApp: Connect with your name on #NotesApp, with your picture. Sample member.", width: 476, height: 424 },
    { src: "/help/screenshots/referrals/card.webp", caption: "The \"Let's connect on #NotesApp\" picture: your name, @username and photo, or your initials if you have none.", width: 1200, height: 630 },
    { src: "/help/screenshots/referrals/signup.webp", caption: "What your friend sees above the sign-up form when they open your link.", width: 585, height: 996 },
    { src: "/help/screenshots/referrals/follows.webp", caption: "Your friend's first follows: #NotesApp, NotesApp, our founder and you, marked Invited you. Then they pick at least 5 more. Sample member.", width: 585, height: 1280 },
  ],
  "invite-link": [
    { src: "/help/screenshots/invite-link/install.webp", caption: "Your invite link opens the install steps with who invited them at the top. Sample member.", width: 585, height: 996 },
  ],
  "share-your-new-job": [
    { src: "/help/screenshots/share-your-new-job/offer.webp", caption: "After you save: choose the kind of news, see your card, add a few words, then Post it or Not now. Sample person and company.", width: 585, height: 1266 },
    { src: "/help/screenshots/share-your-new-job/feed.webp", caption: "The post in the feed, in Night. The pattern behind the card changes with the theme.", width: 585, height: 985 },
    { src: "/help/screenshots/share-your-new-job/page.webp", caption: "The post's own page, with likes, comments and one-tap congratulations.", width: 585, height: 1478 },
    { src: "/help/screenshots/share-your-new-job/profile.webp", caption: "Work news on your profile. The three dots have Delete post.", width: 585, height: 985 },
  ],
  "watch-a-big-live": [
    { src: "/help/screenshots/watch-a-big-live/live.webp", caption: "A big live: tap the play button to watch. The same live's other channels and the comments are below it. Sample words.", width: 585, height: 1827 },
    { src: "/help/screenshots/watch-a-big-live/full.webp", caption: "When NotesApp is full: the same live on our other channels, or try again.", width: 585, height: 1376 },
    { src: "/help/screenshots/watch-a-big-live/waiting.webp", caption: "Nigeria Decides 2027 between lives: both votes, and when our live opens. It starts there by itself.", width: 585, height: 1377 },
  ],
  "studio-callers": [
    { src: "/help/screenshots/studio-callers/waiting.webp", caption: "The Callers tab: who can call in, the safety questions, where it's heavy, and each caller with what you can do for them. Sample people.", width: 540, height: 1161 },
    { src: "/help/screenshots/studio-callers/call-in.webp", caption: "What a viewer sees after tapping Call in: video and sound, sound only or video only.", width: 540, height: 700 },
    { src: "/help/screenshots/studio-callers/updates.webp", caption: "Updates from people waiting and from your team. Show on screen marks one as provisional.", width: 540, height: 1026 },
    { src: "/help/screenshots/studio-callers/on-screen.webp", caption: "An update on the lower third, marked Provisional, with an election reporter's badge beside a name.", width: 1280, height: 593 },
    { src: "/help/screenshots/studio-callers/state-desk.webp", caption: "A state lead's desk on their phone: only Lagos, with someone put forward to the producers. Sample people.", width: 540, height: 1098 },
    { src: "/help/screenshots/studio-callers/feed-phone.webp", caption: "What the phone that flies the drone shows after scanning the producer's code. Sample show.", width: 540, height: 1398 },
    { src: "/help/screenshots/studio-callers/sizes.webp", caption: "In a live approved for 720p: each camera's size, the switch that puts all viewers on 480p, and a camera's menu. Sample people.", width: 1280, height: 557 },
  ],
  "report-for-a-show": [
    { src: "/help/screenshots/report-for-a-show/join.webp", caption: "Your private link: your state, where you'll be, your device and any planned stops.", width: 540, height: 886 },
    { src: "/help/screenshots/report-for-a-show/waiting.webp", caption: "Your place in the line, with Send an update. With safety questions on, how it is and I'm in danger are there too.", width: 540, height: 360 },
    { src: "/help/screenshots/report-for-a-show/badge.webp", caption: "Get your reporter badge: an ID check by Dojah, and your host's approval.", width: 540, height: 692 },
    { src: "/help/screenshots/report-for-a-show/state-desk.webp", caption: "A state lead's desk: a reporter in danger at the top, and the reporters to ring.", width: 540, height: 997 },
    { src: "/help/screenshots/report-for-a-show/sending.webp", caption: "In a live approved for 720p, your screen says what you're sending and what it uses.", width: 540, height: 1002 },
  ],
  "stay-safe-reporting": [
    { src: "/help/screenshots/stay-safe-reporting/questions.webp", caption: "How is it where you are? Three answers, seen only by the producers, and I'm in danger below.", width: 540, height: 1149 },
    { src: "/help/screenshots/stay-safe-reporting/hidden.webp", caption: "On air hidden, by sound: viewers see only \"Reporter in Kano\". A producer's message shows without a sound.", width: 540, height: 969 },
  ],
  "studio-standby-moments": [
    { src: "/help/screenshots/studio-standby-moments/standby.webp", caption: "The Standby tab: presenters, commentators and party representatives. Party C has had less time than the others.", width: 540, height: 783 },
  ],
  "studio-camera-recordings": [
    { src: "/help/screenshots/studio-camera-recordings/computer.webp", caption: "The Camera files tab on a computer: record every camera, where the files are kept, how long, and a download for each camera.", width: 1280, height: 836 },
    { src: "/help/screenshots/studio-camera-recordings/phone.webp", caption: "On a phone: switch it on, choose our server or each phone, and see how many days are left.", width: 540, height: 919 },
  ],
  "studio-talkback": [
    { src: "/help/screenshots/studio-talkback/computer.webp", caption: "The Talkback tab on a computer: talking to Camera 6, quick cues, and a camera answering.", width: 1280, height: 708 },
    { src: "/help/screenshots/studio-talkback/phone-producer.webp", caption: "On the producer's phone: choose who hears you and hold Talk.", width: 540, height: 919 },
    { src: "/help/screenshots/studio-talkback/phone-camera.webp", caption: "On a camera's phone: who is talking, the cue in big letters, Got it and Hold to answer.", width: 540, height: 919 },
  ],
  "comments-every-platform": [
    { src: "/help/screenshots/comments-every-platform/computer.webp", caption: "A YouTube comment on air, marked \"on YouTube\", with Comments from other platforms in the Comments tab.", width: 1280, height: 694 },
    { src: "/help/screenshots/comments-every-platform/phone.webp", caption: "On a phone: YouTube connected, Facebook waiting for Meta, and each comment's mark.", width: 540, height: 919 },
  ],
  "camera-names": [
    { src: "/help/screenshots/camera-names/computer.webp", caption: "No names on the cameras. A name saved in Banners → Names is on screen; Take off removes it.", width: 1280, height: 836 },
    { src: "/help/screenshots/camera-names/phone-names.webp", caption: "Banners → Names on a phone: saved names, each with Show, and the camera it goes with.", width: 540, height: 919 },
    { src: "/help/screenshots/camera-names/labels.webp", caption: "Backstage, your team sees each camera's label, the person and when it joined. Viewers never do.", width: 1280, height: 300 },
  ],
  "studio-suites": [
    { src: "/help/screenshots/studio-suites/computer.webp", caption: "The Score tab on a computer: the scoreboard and the running order, with the board in the picture.", width: 1280, height: 836 },
    { src: "/help/screenshots/studio-suites/phone-picture.webp", caption: "What viewers see on a phone: the score, the half and the clock at the top.", width: 540, height: 919 },
    { src: "/help/screenshots/studio-suites/phone-score.webp", caption: "The Score tab on a phone.", width: 540, height: 919 },
  ],
  "studio-sound": [
    { src: "/help/screenshots/studio-sound/computer.webp", caption: "The Sound tab on a computer: Same-room sound on, each person's mic, volume and sync.", width: 1280, height: 836 },
    { src: "/help/screenshots/studio-sound/phone.webp", caption: "The same Sound tab on a phone.", width: 540, height: 919 },
  ],
  "several-cameras": [
    { src: "/help/screenshots/several-cameras/computer.webp", caption: "On a computer: the programme on top, your Preview under it with TAKE, and everyone backstage below.", width: 1280, height: 836 },
    { src: "/help/screenshots/several-cameras/phone-preview.webp", caption: "On a phone: Preview builds the next shot while two people are on air and six wait backstage.", width: 540, height: 919 },
    { src: "/help/screenshots/several-cameras/phone-qr.webp", caption: "Tap Phone to show the QR code. Another phone scans it and joins backstage as a camera.", width: 540, height: 919 },
  ],
  "add-your-bank-account": [
    { src: "/help/screenshots/add-your-bank-account/payout-account.webp", caption: "Rates & payouts, Payout account: your bank, your account number, then Verify & save.", width: 540, height: 429 },
  ],
  "delete-your-account": [
    { src: "/help/screenshots/delete-your-account/blocked.webp", caption: "If something is still open, it says what to finish first.", width: 540, height: 540 },
    { src: "/help/screenshots/delete-your-account/confirm.webp", caption: "Type your username and your password. This can't be undone.", width: 540, height: 692 },
  ],
  "after-you-apply": [
    { src: "/help/screenshots/after-you-apply/status.webp", caption: "Your job search: each application with its status, and Messages for writing with the hiring team.", width: 540, height: 381 },
  ],
  "delete-a-group-chat": [
    { src: "/help/screenshots/delete-a-group-chat/settings.webp", caption: "Group settings: the owner sees Make owner beside each member, and Delete group at the end.", width: 540, height: 1101 },
    { src: "/help/screenshots/delete-a-group-chat/delete.webp", caption: "It says what goes and what's kept. Type the group's name to turn the button on.", width: 540, height: 1169 },
    { src: "/help/screenshots/delete-a-group-chat/hand-over.webp", caption: "Make owner: they own the group straight away, and you stay an admin.", width: 540, height: 1169 },
    { src: "/help/screenshots/delete-a-group-chat/leaving.webp", caption: "Leaving a group you own: choose who takes over first, or delete it.", width: 540, height: 1169 },
    { src: "/help/screenshots/delete-a-group-chat/computer.webp", caption: "On a computer, tap Manage at the top of the group.", width: 1280, height: 654 },
  ],
  "delete-a-community": [
    { src: "/help/screenshots/delete-a-community/admin.webp", caption: "The end of the Admin tab, which only the owner sees.", width: 540, height: 665 },
    { src: "/help/screenshots/delete-a-community/offered.webp", caption: "Once you've offered it, you can take the offer back until they answer.", width: 540, height: 665 },
    { src: "/help/screenshots/delete-a-community/offer.webp", caption: "What the member you chose sees on the community's page.", width: 540, height: 706 },
    { src: "/help/screenshots/delete-a-community/delete.webp", caption: "Deleting: what goes, what's kept, and the community's name to type.", width: 540, height: 1169 },
    { src: "/help/screenshots/delete-a-community/computer.webp", caption: "The same on a computer.", width: 1280, height: 300 },
  ],
  "go-live-media-studio-pro": [
    { src: "/help/screenshots/go-live-media-studio-pro/ways.webp", caption: "Go live has two ways in: Go live now (free, as before) or Go live with Media Studio Pro.", width: 540, height: 919 },
    { src: "/help/screenshots/go-live-media-studio-pro/graphics.webp", caption: "Setting up off air on a phone: the steps along the top, each ticked when it's ready.", width: 540, height: 919 },
    { src: "/help/screenshots/go-live-media-studio-pro/computer.webp", caption: "On a computer: the checklist beside the step you're on. Here, the graphics a Wedding suite started.", width: 1280, height: 847 },
    { src: "/help/screenshots/go-live-media-studio-pro/preview.webp", caption: "Preview as a viewer: the picture as it will go out. Nobody else sees it until you press Go on air.", width: 1280, height: 847 },
  ],
  "studio-screens-obs": [
    { src: "/help/screenshots/studio-screens-obs/links.webp", caption: "Screens, in the studio: a private link for OBS with its steps, and one for an LED screen.", width: 540, height: 1035 },
    { src: "/help/screenshots/studio-screens-obs/control.webp", caption: "The window on the event's computer: the cameras and their keys. Sample people.", width: 1280, height: 560 },
    { src: "/help/screenshots/studio-screens-obs/hall.webp", caption: "What the hall sees on the LED screen. Sample people.", width: 1280, height: 720 },
    { src: "/help/screenshots/studio-screens-obs/offline.webp", caption: "When the internet drops, a plugged-in camera takes the live's place.", width: 1280, height: 600 },
  ],
  "live-facebook-youtube": [
    { src: "/help/screenshots/live-facebook-youtube/where.webp", caption: "Go live → Where it goes out: Facebook, YouTube and Another stream address sit under #NotesApp, ClockIt-Na, NotesCube and LinkedIn.", width: 540, height: 919 },
    { src: "/help/screenshots/live-facebook-youtube/form.webp", caption: "Tap Add key: where to find the key on that platform, and a box to paste it. It's kept encrypted.", width: 540, height: 919 },
    { src: "/help/screenshots/live-facebook-youtube/chosen.webp", caption: "Once saved, only the last four characters show. Tick it to send this live there too.", width: 540, height: 919 },
    { src: "/help/screenshots/live-facebook-youtube/computer.webp", caption: "The same on a computer.", width: 1280, height: 847 },
  ],
  "live-popularity": [
    { src: "/help/screenshots/live-popularity/corners.webp", caption: "A live on ClockIt-Na: its points and place at the top left, and the creator's top fans at the top right.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/popular-lives.webp", caption: "Tap the points: Popular lives opens over the live, which keeps playing. The live you're in is marked, and a small, very active one shows as Rising.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/category.webp", caption: "Choose the category or state to see the lives there only.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/fans.webp", caption: "Tap the cup: the creator's top fans on ClockIt-Na, and your own place under them.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/go-live.webp", caption: "Going live: choose what it's about. Showing your state is off unless you choose it.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/your-points.webp", caption: "Hosts: tap your points to see what brought them in.", width: 540, height: 1099 },
    { src: "/help/screenshots/live-popularity/computer.webp", caption: "The same on a computer.", width: 1280, height: 806 },
  ],
  "notifications": [
    { src: "/help/screenshots/notifications/people.webp", caption: "People: who liked, commented, mentioned you or sent a gift. Needs you sits above every tab.", width: 540, height: 1246 },
    { src: "/help/screenshots/notifications/orders-and-money.webp", caption: "Orders & money: sales, deliveries, bookings, payouts and your wallet.", width: 540, height: 1246 },
    { src: "/help/screenshots/notifications/updates.webp", caption: "Updates: events, communities, jobs and news.", width: 540, height: 1246 },
    { src: "/help/screenshots/notifications/computer.webp", caption: "On a computer, the bell opens a panel. See all notifications opens the page.", width: 1280, height: 860 },
  ],
  "clockit-na": [
    { src: "/help/screenshots/clockit-na/notifications-activity.webp", caption: "ClockIt-Na's notifications: tap the bell at the top. Likes on one video are counted together, and Like and Reply work right there.", width: 540, height: 1169 },
    { src: "/help/screenshots/clockit-na/notifications-filter.webp", caption: "Tap Activity to choose what shows: everything, Likes and saves, Comments or Mentions.", width: 540, height: 1169 },
    { src: "/help/screenshots/clockit-na/notifications-reply.webp", caption: "Tap Reply to answer a comment without leaving the page.", width: 540, height: 1169 },
    { src: "/help/screenshots/clockit-na/notifications-followers.webp", caption: "New followers, each with Follow back, and suggested accounts under them.", width: 540, height: 1169 },
    { src: "/help/screenshots/clockit-na/notifications-computer.webp", caption: "The same on a computer.", width: 1280, height: 800 },
  ],
  "notes-jobs": [
    { src: "/help/screenshots/notes-jobs/jobs.webp", caption: "Explore, Jobs: our own roles at #NotesApp come first, then big recruitments, then every open job.", width: 540, height: 1973 },
    { src: "/help/screenshots/notes-jobs/unizik-jobs.webp", caption: "A big recruitment: search its jobs, or choose a kind of job, a rank or a faculty.", width: 540, height: 1170 },
    { src: "/help/screenshots/notes-jobs/unizik-job.webp", caption: "One of its jobs. Apply opens that job on the employer's own portal.", width: 540, height: 1803 },
    { src: "/help/screenshots/notes-jobs/work-chips.webp", caption: "Jobs near you: each job says Remote, Hybrid or On-site. Tap the kinds you want, or Anywhere in the world for every country.", width: 585, height: 1230 },
    { src: "/help/screenshots/notes-jobs/work-chips-computer.webp", caption: "The same on a computer.", width: 900, height: 363 },
    { src: "/help/screenshots/notes-jobs/card-title.webp", caption: "The NotesJob card: roles opened this week like the job title on your profile. Sample member.", width: 585, height: 600 },
    { src: "/help/screenshots/notes-jobs/card-near.webp", caption: "See jobs near you: roles opened this week in your state, with the towns they're in.", width: 585, height: 568 },
    { src: "/help/screenshots/notes-jobs/card-match.webp", caption: "You're a match: three or more open roles fit you. See matches opens Jobs for you.", width: 585, height: 600 },
    { src: "/help/screenshots/notes-jobs/card-menu.webp", caption: "Tap ⋮ for Not interested (hidden for 30 days) or Why am I seeing this?.", width: 585, height: 710 },
    { src: "/help/screenshots/notes-jobs/roles-like.webp", caption: "Tapping the card opens Jobs on Roles like your job title.", width: 585, height: 996 },
    { src: "/help/screenshots/notes-jobs/card-computer.webp", caption: "The card in the journal feed on a computer.", width: 900, height: 593 },
    { src: "/help/screenshots/notes-jobs/past-jobs.webp", caption: "Past jobs: where a job goes when it closes. Sample jobs under UNIZIK's.", width: 540, height: 1077 },
    { src: "/help/screenshots/notes-jobs/work-settings.webp", caption: "Your job search: tick how you can work, choose how far you'd go (up to anywhere in the world), and whether your profile says Open to work.", width: 585, height: 1690 },
    { src: "/help/screenshots/notes-jobs/open-to-work.webp", caption: "On your profile: Open to work, how you can work and your state at most. Never your city.", width: 585, height: 996 },
    { src: "/help/screenshots/notes-jobs/hires-from.webp", caption: "Posting a remote job: Hires from says whether anyone in the world can apply, or only people in your country.", width: 585, height: 690 },
    { src: "/help/screenshots/notes-jobs/role.webp", caption: "Tap a role to read it. The form to apply is on the same page.", width: 540, height: 1169 },
    { src: "/help/screenshots/notes-jobs/apply.webp", caption: "Applying: a short note, links if you have them, and your agreement to how your application is kept.", width: 540, height: 1169 },
    { src: "/help/screenshots/notes-jobs/shortlist-must.webp", caption: "Shortlist with Nana-HR: tick the must-haves. It says what she reads and what it uses before you start.", width: 540, height: 1169 },
    { src: "/help/screenshots/notes-jobs/shortlist.webp", caption: "Who to look at first, listed by the day they applied, with everyone else in a group that says why.", width: 540, height: 1169 },
    { src: "/help/screenshots/notes-jobs/shortlist-why.webp", caption: "See why: each requirement with the applicant's own words. Only a person can press Shortlist.", width: 540, height: 1169 },
  ],
  "nana-hr": [
    { src: "/help/screenshots/nana-hr/your-jobs.webp", caption: "Your jobs on NotesJob with #NotesApp chosen: the same roles and applications as in the Team hub.", width: 540, height: 1169 },
    { src: "/help/screenshots/nana-hr/where-it-shows.webp", caption: "Where should it show? Careers and NotesJob, Careers only or NotesJob only.", width: 540, height: 1169 },
  ],
  "noteschat-button": [
    { src: "/help/screenshots/noteschat/website-button.webp", caption: "The NotesChat button on a business's own website, in the bottom corner.", width: 1280, height: 760 },
    { src: "/help/screenshots/noteschat/website-chat-desktop.webp", caption: "A visitor taps it, reads your greeting, types a message and taps Continue in NotesChat.", width: 1280, height: 760 },
    { src: "/help/screenshots/noteschat/website-chat-phone.webp", caption: "The same on a phone.", width: 540, height: 1200 },
    { src: "/help/screenshots/noteschat/inbox.webp", caption: "The message reaches your NotesChat inbox. A visitor who isn't signed in leaves a name and number, with a WhatsApp link to reply.", width: 1370, height: 900 },
  ],
};

export const helpScreenshots = (slug: string): HelpShot[] => (Object.prototype.hasOwnProperty.call(HELP_SCREENSHOTS, slug) ? HELP_SCREENSHOTS[slug] : []);
