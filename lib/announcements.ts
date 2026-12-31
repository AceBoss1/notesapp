import { SITE_URL } from "./host";
import { FEEDBACK_PATH } from "./feedback";
import { REVIEWERS_PATH } from "./prep-reviewers";

// Announcements to every member (Admin → Announcements, lib/announcements-server.ts). Pure: the shape, the checks, and how the body
// is written and turned into an email, shared by the composer and the server.
//
// One announcement = a bell to every member and an email to members whose email choices allow announcements (emailPrefs/{uid}:
// `announcements` not false; a member who switched the monthly digest off and never chose here is treated as "no" too). The body is
// plain text with a little markdown: "## " starts a heading, "- " a bullet, **bold**, and bare https:// links. "{name}" becomes the
// member's first name. "{link}" becomes the member's own invite link (/r/<username>), and "{card}" on a line of its own their
// "Let's connect on #NotesApp" card (app/api/og/connect/[username]) linking to it (owner, 31 Dec 2026: the New Year announcement "with the
// users card and link"). Where there's no member (the web page), {link} is the Referrals page and the card line is left out.

export type AnnouncementStatus = "draft" | "sending" | "sent";
export type Announcement = {
  id: string;
  title: string; // the heading on the web page and the admin list
  bell: string; // the bell's words (up to 280 characters)
  subject: string; // the email's subject
  preheader: string; // the grey line inboxes show after the subject
  body: string; // markdown-lite, above
  linkLabel: string; // the email's button and the page's button
  linkUrl: string; // where it goes (a path on #NotesApp or a full https:// link)
  status: AnnouncementStatus;
  createdAt: string; updatedAt: string; createdBy: string;
  seedKey?: string; // the anniversary draft is seeded once
  testSentAt?: string; testSentTo?: string;
  sendStartedAt?: string; sendStartedBy?: string; sentAt?: string;
  cursor?: string | null; // the last member id done, for the next batch
  counts?: { bells: number; emails: number; noEmail: number; skipped: number };
};

export const ANNOUNCEMENT_LIMITS = { title: 120, bell: 280, subject: 150, preheader: 200, body: 12000, linkLabel: 40, linkUrl: 500 };
export const ANNOUNCEMENT_BATCH = 150; // members per batch; the page sends batch after batch, the cron finishes one left half-done
export const ANNOUNCEMENT_BATCH_MS = 35_000; // a batch stops taking new members after this long, well inside the route's 60 seconds
export const announcementPath = (id: string) => `/announcements/${encodeURIComponent(id)}`;

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export type AnnouncementInput = Pick<Announcement, "title" | "bell" | "subject" | "preheader" | "body" | "linkLabel" | "linkUrl">;
export function checkAnnouncement(raw: unknown): { ok: true; value: AnnouncementInput } | { ok: false; error: string } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const L = ANNOUNCEMENT_LIMITS;
  const v: AnnouncementInput = {
    title: line(o.title, L.title), bell: line(o.bell, L.bell), subject: line(o.subject, L.subject), preheader: line(o.preheader, L.preheader),
    body: String(o.body ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, L.body),
    linkLabel: line(o.linkLabel, L.linkLabel), linkUrl: line(o.linkUrl, L.linkUrl),
  };
  if (!v.title) return { ok: false, error: "Give it a title." };
  if (!v.bell) return { ok: false, error: "Write the bell's words." };
  if (!v.subject) return { ok: false, error: "Write the email's subject." };
  if (v.body.length < 20) return { ok: false, error: "Write the email." };
  if (v.linkUrl && !/^\/(?!\/)\S*$/.test(v.linkUrl) && !/^https:\/\/[^\s"'<>]+$/.test(v.linkUrl)) return { ok: false, error: "The link is a path on #NotesApp (/profile/referrals) or a full https:// address." };
  if (v.linkUrl && !v.linkLabel) return { ok: false, error: "Give the link's button some words." };
  return { ok: true, value: v };
}
export const absoluteUrl = (u: string, site = SITE_URL) => (u.startsWith("/") ? `${site.replace(/\/$/, "")}${u}` : u);

// The member's first name for "{name}" (or "there": "Hello there").
export const firstName = (displayName: unknown) => String(displayName ?? "").trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}'-]/gu, "") || "there";
export function personalise(s: string, name: string, username?: string, site = SITE_URL): string {
  const u = /^[a-z0-9_-]{2,30}$/.test(username ?? "") ? username! : "";
  const link = u ? `${site.replace(/\/$/, "")}/r/${u}` : `${site.replace(/\/$/, "")}/referrals`;
  return s.replace(/\{name\}/g, name)
    .replace(/^[ \t]*\{card\}[ \t]*$/gm, u ? `[![Let’s connect on #NotesApp](/api/og/connect/${u})](${link})` : "")
    .replace(/\{link\}/g, link);
}

// ---- the body as plain text (the email's text part, the bell page's fallback) ----
// A picture on its own line: ![words](/images/...), or [![words](/images/...)](link) to make it a link. Only pictures on our own site
// (owner, 25 Dec 2026: the challenge graphic in the Christmas email). The plain-text email leaves the picture out.
const PICTURE = /^(?:\[)?!\[([^\]]*)\]\((\/images\/[\w/.-]+\.(?:png|jpe?g|gif|webp)|\/api\/og\/connect\/[a-z0-9_-]{2,30})\)(?:\]\(((?:\/|https:\/\/)[^\s)]*)\))?$/;
export function bodyText(body: string): string {
  return body.split("\n").filter((l) => !PICTURE.test(l.trim())).map((l) => l.replace(/^##\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---- the body as HTML (inside the branded email, and on /announcements/[id]) ----
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export type BodyStyle = { p: string; h: string; ul: string; li: string; a: string };
export const EMAIL_STYLE: BodyStyle = {
  p: "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1A1210;",
  h: "margin:24px 0 10px;font-size:19px;line-height:1.3;color:#7A0328;font-weight:800;",
  ul: "margin:0 0 16px;padding-left:22px;",
  li: "margin:0 0 8px;font-size:16px;line-height:1.55;color:#1A1210;",
  a: "color:#A6093D;font-weight:600;text-decoration:underline;",
};
function inline(s: string, style: BodyStyle): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/https?:\/\/[^\s<]+/g, (m) => {
      const trail = m.match(/[.,;:!?)]+$/)?.[0] ?? "";
      const url = trail ? m.slice(0, -trail.length) : m;
      return `<a href="${url}" style="${style.a}">${url.replace(/^https?:\/\//, "")}</a>${trail}`;
    });
}
export function bodyHtml(body: string, style: BodyStyle = EMAIL_STYLE): string {
  const out: string[] = [];
  for (const block of body.trim().split(/\n{2,}/)) {
    const lines = block.split("\n");
    let para: string[] = [], list: string[] = [];
    const flush = () => {
      if (para.length) out.push(`<p style="${style.p}">${para.map((l) => inline(l, style)).join("<br>")}</p>`);
      if (list.length) out.push(`<ul style="${style.ul}">${list.map((l) => `<li style="${style.li}">${inline(l, style)}</li>`).join("")}</ul>`);
      para = []; list = [];
    };
    for (const l of lines) {
      const pic = l.trim().match(PICTURE);
      if (pic && (l.trim().startsWith("[") === !!pic[3])) {
        flush();
        const img = `<img src="${esc(absoluteUrl(pic[2]))}" width="560" alt="${esc(pic[1])}" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:8px;margin:0 0 16px;">`;
        out.push(pic[3] ? `<a href="${esc(absoluteUrl(pic[3]))}" style="text-decoration:none;">${img}</a>` : img);
      }
      else if (/^##\s+/.test(l)) { flush(); out.push(`<h2 style="${style.h}">${inline(l.replace(/^##\s+/, ""), style)}</h2>`); }
      else if (/^-\s+/.test(l)) { if (para.length) { const p = para; para = []; out.push(`<p style="${style.p}">${p.map((x) => inline(x, style)).join("<br>")}</p>`); } list.push(l.replace(/^-\s+/, "")); }
      else { if (list.length) flush(); para.push(l); }
    }
    flush();
  }
  return out.join("\n");
}

// ---- The first draft: #NotesApp's one-month anniversary (owner, 1 Nov 2026) ----
// Facts from lib/changelog.ts (every release in October 2026 and 1 November), the rewards from lib/referrals.ts, what's coming from
// the roadmap's "not live" list. The 50 members with no ads is the owner's own figure.
export const ANNIVERSARY_SEED = "anniversary-2026-11";
// The links in this draft name naapp.tech, our new primary home (owner, 2 Nov 2026), whatever NEXT_PUBLIC_ROOT_DOMAIN is set to.
// Old notesapp.name.ng links keep working (lib/host.ts serves both families).
export const NEW_HOME = "naapp.tech";
const HOME_URL = `https://www.${NEW_HOME}`;
const HOME_PREP_URL = `https://prep.${NEW_HOME}`;
export const ANNIVERSARY_DRAFT: AnnouncementInput = {
  title: "#NotesApp is one month old",
  bell: "#NotesApp is one month old today 🎉 50 of you found us with no ads, and we have a new home: naapp.tech. See what we built in October, what's coming in November, and how to help.",
  subject: "#NotesApp is one month old: thank you, and what's next",
  preheader: "50 members in our first month, with no ads. What we built in October, what's coming in November, and two ways to help.",
  linkLabel: "Get your referral link",
  linkUrl: "/profile/referrals",
  body: `Hello {name},

We launched #NotesApp on 1 October. Today we're one month old, and we want to say thank you.

In our first month, 50 of you joined. No ads, no marketing: just people finding us and telling a friend. That means a lot to us.

## Our new home: naapp.tech

#NotesApp now lives at ${HOME_URL}. Old links on notesapp.name.ng keep working, so nothing you've shared breaks, but please bookmark the new one.

## What we built in October

- **Notes Market**: sell physical items and digital downloads, with a basket on your own site and reviews from verified buyers.
- **Notes Academy**: teach free or paid courses, add quizzes, and give learners certificates they can share on LinkedIn.
- **Naija Exam Prep**: free JAMB, WAEC and NECO practice questions with full explanations, timed mocks, and packs that work with no data.
- **Community**: a home for your church, school, NGO or club, with Spaces, private Circles and live audio rooms.
- **Events and giving**: paid tickets with a QR code for every guest, and giving in communities with a receipt for every gift.
- **Bookings**: set your price and weekly hours, and people book and pay for a 1:1 session with you in Naira. They get a confirmation and reminders 24 hours and 1 hour before, can reschedule or cancel under your refund policy, and you're paid out once the session is done.
- **Messages**: group chats, voice notes, and free voice and video calls, including group calls of up to 6 people.
- **Your own site**: every plan now has one, with ready-made kits for your trade.
- **Discount codes and coupons** for your shop, downloads, courses and sessions, and Nana applies the best coupon for you at checkout.
- **Nana AI**, our helper on every page, for answers, writing help and course cover art, and **Notes Life**, our free life game set in Abuja.

## Recognised, and backed

In October #NotesApp won **Special Recognition at the Build With NKENNEAi Hackathon** for our Kiswahili journals, translation and speech.

With thanks to the programmes that support us: Claude Startups (Anthropic), Moda and Granola. Together their credits and free plans are worth up to $11,920. It is a ceiling: what we use will be less.

## What's coming in November

This month we start advertising and marketing #NotesApp. Many more people are about to hear about us for the first time.

Before they do, invite the people you care about yourself:

- **Your referral link** is under Account → Referrals. A friend who joins with it gets their first month of a plan free (on a yearly plan, one month off). Your username is also your referral code: they can type it under "Have a discount code?" on the pricing page.
- **You earn 20%** of what they pay for their plan, for 12 months from their first payment.
- **Sell or teach?** Set an affiliate share of up to 50% on your items, downloads or courses, and they go on the affiliate marketplace for members to promote. Anyone can share a link from ${HOME_URL}/affiliates and earn that share of every sale.
- **Take your earnings** as cash to your bank account (from ₦2,000) or as NotesApp Credit with 10% more. Earnings wait 7 days (14 for delivered shop items) so payments can clear.

It isn't only about the rewards. When you invite a friend, a sister, a cousin or a colleague, you're giving them a place to sell, teach, learn and be found. You're doing them good.

And the honest bit: as the ads go out, your friends and family will find us anyway. If you don't invite them, someone else will, and they'll get the rewards. So share your link first.

On our roadmap, coming soon (not live yet):

- The #NotesApp apps for iOS and Android, being prepared now.
- Notes Life in a new pixel look, and an HD look with your own avatar.
- The #1MillionNairaNotesAppChallenge for influencers.
- WhatsApp reminders alongside email and the bell.

New and open now: **Business books** for sellers. Record walk-in sales and expenses, track stock and money owed to you, see your profit, and import your existing records from Excel and other tools. Free on Free Basic: ${HOME_URL}/books

## Volunteers wanted: review Naija Exam Prep questions

Every Naija Exam Prep question is checked by a person before students see it. If you're a teacher, an examiner, a graduate in a subject or a strong student, we'd love your help. Choose your subjects and sign up: ${HOME_PREP_URL}${REVIEWERS_PATH}

Reviewers can also join the Naija Exam Prep Reviewers community, a private place to talk through questions with other reviewers. Joining is optional.

## Tell us how we did

You've had #NotesApp for a month. What do you love? What's missing or broken? It takes two minutes: ${HOME_URL}${FEEDBACK_PATH}

Thank you for being here at the start. We're only getting going.

Emmanuel Adams
Founder, #NotesApp`,
};

// ---- Christmas 2026 (owner, 25 Dec 2026: "Create Christmas announcement highlighting what we have built and thanking the organic 2k
// followers... tell them to watch out for the challenge January... in notifications as well as sent via cloudflare email", signed as
// he asked). What we built is the About page's "New" line; the challenge wording is /challenge's own; the 2,000 is the owner's figure.
// Written once into Admin → Announcements as a draft: the owner sends himself a test, then sends it (bulk email goes through Cloudflare
// within the month's 3,000, lib/email-route.ts).
export const CHRISTMAS_SEED = "christmas-2026";
export const CHRISTMAS_DRAFT: AnnouncementInput = {
  title: "Merry Christmas from #NotesApp",
  bell: "Merry Christmas from #NotesApp 🎄 2,000 of you now follow us, with no ads. Thank you! See what we built this year, and get ready: the #1MillionNairaNotesAppChallenge starts 1 January 2027.",
  subject: "Merry Christmas from #NotesApp 🎄 Thank you, 2,000 strong",
  preheader: "2,000 followers with no ads. What we built for you this year, and the ₦1m challenge starting 1 January.",
  linkLabel: "Get ready for the challenge",
  linkUrl: "/challenge",
  body: `Hello {name},

Merry Christmas from all of us at #NotesApp! 🎄

We launched on 1 October. Less than three months later, 2,000 of you follow us, with no ads and no paid marketing: just people finding us and telling a friend. Thank you. Every journal, sale, course, live and chat on #NotesApp is yours.

## What we built for you this year

- **NotesCube** for long videos and premieres, **ClockIt-Na** for short videos, and **NotesDrama** for short drama series.
- **Notes Live**: going live for every member, with gifts, and lives anyone can watch without an account. **Media Live Studio PRO** gives your live a professional finish.
- **NotesChat**: chats, voice notes and free calls, chat lock and disappearing messages, and a NotesChat button for your website.
- **Notes Market**, **Notes Academy** and **Naija Exam Prep**: sell, teach and practise, all paid in Naira.
- **TeamHub** with payroll for organisations, **NotesJob** for hiring, and **Business books** for sellers.
- **NotesCycle** and **NotesCalendar** to plan your days, and **Discover events** with paid tickets and QR check-in.
- **Notes Tasks**: paid tasks from verified organisations and members, with the reward held before you start.
- **Notes Arcade**, free games you can play without signing in, and **Translate with Nana** in eight languages.
- **NotesApp Ventures**, our open call for ideas, and emoji packs with Afro culture drawings and flags.

## Watch out in January: the #1MillionNairaNotesAppChallenge

[![#1MillionNairaNotesAppChallenge](/images/brand/challenge-email.jpg)](/challenge)

The #1MillionNairaNotesAppChallenge for influencers starts on **1 January 2027**. Bring your audience to #NotesApp, go live, and open a ₦1,000,000 giveaway for you and for the followers who show up. Following an influencer who enters? Show up to their lives: followers share in the prize too. Read how it works and get ready now: ${HOME_URL}/challenge

## One gift you can give this Christmas

Invite a friend, a sister, a cousin or a colleague. Your referral link is under Account → Referrals, and you earn 20% of what they pay for their plan for 12 months.

From our family to yours: Merry Christmas and a happy, prosperous New Year.

Emmanuel Adams
President, NotesApp Inc
CEO/CTO, NotesApp Technologies Ltd
http://notesapp.name.ng | http://naapp.tech`,
};

// ---- Boxing Day 2026 (owner, 25 Dec 2026): "the Christmas announcements should be renamed boxing day and themed around what boxing
// day is and the gifts notesapp has boxed for creators.. same message, rethemed." The Christmas draft's facts, challenge and signature,
// with what we built as gift boxes. Its own seed, so it is written once as a new draft beside the Christmas one (which the owner can
// delete); "over 2,000" is the owner's own wording from his edit of the Christmas bell.
export const BOXING_DAY_SEED = "boxing-day-2026";
export const BOXING_DAY_DRAFT: AnnouncementInput = {
  title: "Happy Boxing Day from #NotesApp",
  bell: "Happy Boxing Day from #NotesApp 🎁 Over 2,000 of you follow us, with no ads. Thank you! We've boxed up gifts for creators: open them, and get ready for the #1MillionNairaNotesAppChallenge on 1 January 2027.",
  subject: "Happy Boxing Day from #NotesApp 🎁 The gifts we've boxed for you",
  preheader: "Boxing Day is for giving back. Here's everything we've boxed up for creators this year, and the ₦1m challenge starting 1 January.",
  linkLabel: "Get ready for the challenge",
  linkUrl: "/challenge",
  body: `Hello {name},

Happy Boxing Day from all of us at #NotesApp! 🎁

Boxing Day, the day after Christmas, is when people box up gifts for the ones who made their year: the people who work, serve and show up for them all year round. For us, that's you.

We launched on 1 October. Less than three months later, over 2,000 of you follow us, with no ads and no paid marketing: just people finding us and telling a friend. Thank you. Every journal, sale, course, live and chat on #NotesApp is yours.

## The gifts we've boxed for creators this year

- **A box for video:** **NotesCube** for long videos and premieres, **ClockIt-Na** for short videos, and **NotesDrama** for short drama series.
- **A box for going live:** **Notes Live** for every member, with gifts, and lives anyone can watch without an account. **Media Live Studio PRO** gives your live a professional finish.
- **A box for your people:** **NotesChat**, with chats, voice notes and free calls, chat lock and disappearing messages, and a NotesChat button for your website.
- **A box for earning:** **Notes Market**, **Notes Academy** and **Naija Exam Prep** to sell, teach and practise, all paid in Naira.
- **A box for getting paid to help:** **Notes Tasks**, paid tasks from verified organisations and members, with the reward held before you start.
- **A box for business:** **TeamHub** with payroll for organisations, **NotesJob** for hiring, and **Business books** for sellers.
- **A box for your days:** **NotesCycle** and **NotesCalendar** to plan them, and **Discover events** with paid tickets and QR check-in.
- **A box for fun:** **Notes Arcade**, free games you can play without signing in, and **Translate with Nana** in eight languages.
- **A box for big ideas:** **NotesApp Ventures**, our open call for ideas, and emoji packs with Afro culture drawings and flags.

## The biggest box opens in January: the #1MillionNairaNotesAppChallenge

[![#1MillionNairaNotesAppChallenge](/images/brand/challenge-email.jpg)](/challenge)

The #1MillionNairaNotesAppChallenge for influencers starts on **1 January 2027**. Bring your audience to #NotesApp, go live, and open a ₦1,000,000 giveaway for you and for the followers who show up. Following an influencer who enters? Show up to their lives: followers share in the prize too. Read how it works and get ready now: ${HOME_URL}/challenge

## One gift you can box up today

Invite a friend, a sister, a cousin or a colleague. Your referral link is under Account → Referrals, and you earn 20% of what they pay for their plan for 12 months.

From our family to yours: a happy Boxing Day, and a happy, prosperous New Year.

Emmanuel Adams
President, NotesApp Inc
CEO/CTO, NotesApp Technologies Ltd
http://notesapp.name.ng | http://naapp.tech`,
};

// The New Year 2027 announcement (owner, 25 Dec 2026: "Abuja was not built in a day..."; the owner's own words, with their picks of what we
// launched filled in, and their point that Abuja grew because everyone played their part). The graphic is our own drawing: a 1981 masterplan
// becoming the #NotesApp skyline in January 2027 (public/images/brand/new-year-2027-email.jpg; the portrait for social is new-year-2027-social.jpg).
// Owner, 31 Dec 2026: add each member's own card and link, and that they can earn by inviting friends and family ({card} and {link}, above;
// the figures are the referral share in lib/referrals.ts: 20% of a friend's Pro plan, ₦5,000 a month, for 12 months).
export const NEW_YEAR_SEED = "new-year-2027";
export const NEW_YEAR_DRAFT: AnnouncementInput = {
  title: "Happy New Year from #NotesApp",
  bell: "Happy New Year from #NotesApp 🎆 Abuja was not built in a day, and neither is #NotesApp. Vision drew the map; people built the city. Thank you for building with us. The best is still under construction.",
  subject: "Happy New Year from #NotesApp 🎆 Abuja was not built in a day",
  preheader: "In 1981 it was land, vision and a masterplan. Today it's a capital city, built by everyone who played their part. That's how we're building #NotesApp.",
  linkLabel: "Join the challenge",
  linkUrl: "/challenge",
  body: `Hello {name},

[![Abuja was not built in a day. Neither is #NotesApp.](/images/brand/new-year-2027-email.jpg)](/challenge)

In 1981, it was land, vision and a masterplan. But today, January 2027, it is a capital city.

But Abuja didn't flourish because one leader saw a vision. It flourished because everyone believed in that vision and played their part: the planners and engineers, the builders and artisans, the traders who opened the first shops, the families who moved in when it was still dust and cranes. Vision drew the map. People built the city.

That is how we are building #NotesApp.

We drew the plan. But the city is being built by you: the creator who posted when nobody was watching, the teacher who put up the first course, the seller who opened a shop on day one, the organisation that posted a paid task, the member who invited a friend. Every one of you is laying a brick.

What you have seen so far is only the foundation. In 2027 and beyond, there is more in stock: more products, more opportunities, and more ways for Africa to publish, book, learn, work and get paid.

## From October to December 2026, we launched

- **NotesCube**, **ClockIt-Na** and **NotesDrama**, for long videos, short videos and drama series
- **Notes Live**, so every member can go live and receive gifts, with **Media Live Studio PRO** for a professional finish
- **NotesChat**, with chats, voice notes and free calls
- **Notes Market**, **Notes Academy** and **Naija Exam Prep**, to sell, teach and practise, all paid in Naira
- **Notes Tasks**, paid tasks with the reward held before you start
- **TeamHub**, **NotesJob** and **Business books**, for workplaces, hiring and sellers
- **NotesCycle**, **NotesCalendar** and **Discover events**, to plan your days and sell tickets

And in three months, over 2,000 of you came to follow us, with no ads: just people who believed and told a friend.

We are not just launching apps. We are building a digital city, together.

## To every creator on #NotesApp

We see you. We see the late-night posts, the lives with five viewers, the course nobody has bought yet, the shop still waiting for its first order. Don't relent. Rome wasn't built in a day, and neither was Abuja. Every journal, every video, every live is a brick. One day, jungle must mature for the hustler, and your day is coming. Keep creating.

And the #1MillionNairaNotesAppChallenge has begun: bring your people and build with us. ${HOME_URL}/challenge

## Invite your friends and family, and earn every month

Everyone who joins #NotesApp through your link follows you from day one. And when a friend you invited takes Pro, you earn ₦1,000 every month from their plan, for a whole year. Invite 25 friends on Pro and that's ₦25,000 a month. Your referral milestones pay Bonus Credits too, up to ₦25,000 when 100 friends join.

This is how your link looks when you share it:

{card}

Your link: {link}

Happy New Year from all of us at #NotesApp.

Remember, the best is still under construction.

Emmanuel Adams
President, NotesApp Inc
CEO/CTO, NotesApp Technologies Ltd
http://notesapp.name.ng | http://naapp.tech

#NotesApp #HappyNewYear #2027 #BuildingInAfrica`,
};
