import PageHero from "@/components/PageHero";
import type { Metadata } from "next";
import Link from "@/components/IntentLink";
import { TIERS, formatPercent, badgeIncluded, canSellViewOnly, BADGE_PRICE_KOBO, getTierConfig } from "@/lib/tiers";
import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, VIDEO_WEEKLY_LIMIT } from "@/lib/video-rules";
import { GOLD_PRICING } from "@/lib/gold";
import { BOOST_PACKAGES, GIFT_MAX_KOBO, GIFT_MIN_KOBO } from "@/lib/boost-config";
import { GOLD_KIND_LIVE } from "@/lib/badges";
import UpgradeButton from "@/components/UpgradeButton";
import TrialButton from "@/components/TrialButton";
import EventsPricing from "@/components/pricing/EventsPricing";
import { LIMITS, formatNaira } from "@/lib/booking-time";
import { limitTable, type LimitTable } from "@/lib/limits";
import { onPlans } from "@/lib/courses";
import { canHaveTeam } from "@/lib/org";
import { getAdminDb } from "@/lib/firebase-admin";
import { getLimitTable } from "@/lib/limits-server";
import { CALLS_LIVE, MESSAGES_LIVE, MOMENTS_LIVE } from "@/lib/moments-rules";
import { MEDIA_LIVE, secondsText } from "@/lib/media-rules";
import { WALLET_LIVE } from "@/lib/wallet";
import { academyApiFrom, certificateMin, enterpriseCoursesPrice, enterpriseFrom, logisticsAddonPrice, logisticsTrialDays, planPrice, planRate, pct, breakEven , inventoryAddonPrice, inventoryTrialDays, booksCaps, seatPacksConfig, nairaText, coversPerDay, nanaResetText, yearlyFreeText, COMMISSION_ROW_LABEL, commissionCell, mergeCells } from "@/lib/pricing";
import { loadLivePricing } from "@/lib/pricing-server";
import { getFanSettings } from "@/lib/fans-server";
import { FAN_LIVE, tierRangeKobo, type SubTier } from "@/lib/fans";
const tierText = (t: SubTier) => { const r = tierRangeKobo(t); return `${formatNaira(r.minKobo)} – ${formatNaira(r.maxKobo)}`; };
import { ROOT_DOMAIN } from "@/lib/host";
import { UNVERIFIED_GIFT_CAP_KOBO, bandsText } from "@/lib/giving";
import { GIFT_SETTINGS, enabledGifts, giftRange } from "@/lib/gift-catalogue";
import { TICKET_PRICE_MIN_KOBO } from "@/lib/tickets";
import { CREDIT_BONUS, MAX_AFFILIATE_PERCENT, MIN_CASH_KOBO, PLAN_MONTHS, PLAN_SHARE } from "@/lib/referrals";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "#NotesApp's tier ladder — Free Standard for readers, Free Basic through Enterprise for publishers, with transparent ad revenue share and commission at every level, course pricing for Notes Academy, and the Enterprise course packages.",
};

// These numbers are set by the admin team and can change: each render first applies the saved prices and rates (loadLivePricing; without
// it the page showed whatever this server instance last loaded, often the built-in defaults), and the page is redrawn every minute.
export const revalidate = 3600; // an hour (was a minute): prices are rebuilt at once when Admin → Pricing is saved (owner, 14 Dec 2026: fewer requests)

type Row = { label: string; href?: string; render: (t: (typeof TIERS)[number], L: LimitTable) => string; show?: boolean };
// The courses row, from the plan switches and numbers set in Admin → Limits (the defaults in lib/tiers.ts and lib/limits.ts).
function courseRow(t: (typeof TIERS)[number], L: LimitTable): string {
  const learn = `Take free courses, or buy paid ones by card, bank transfer or wallet; a certificate on a free course costs from ${certificateMin()}`;
  const free = L.freeCourses[t.tier] > 0, paid = L.paidCourses[t.tier] > 0, video = paid && L.courseVideoUploads[t.tier] > 0;
  if (!t.canPublish || (!free && !paid)) return t.canPublish ? `${learn}. Teaching courses comes with an upgrade` : learn;
  const fee = formatPercent(t.digitalCommission, t.digitalCommissionFloor);
  const kinds = !paid
    ? `Free courses, free to publish, with lessons from your own YouTube. Learners pay from ${certificateMin()} plus your margin for the certificate`
    : `${free ? "Free and paid courses" : "Paid courses"}, paid ones with text lessons, PDFs and YouTube${video ? ", and your own uploaded videos" : ""}, for the same fee as your digital items (${fee})`;
  const caps = [`up to ${L.coursesPerMember[t.tier]} courses${canHaveTeam(t.tier) ? ` (${L.coursesPerOrganisation[t.tier]} as an organisation, with co-tutors)` : ""}`];
  if (paid && L.courseStorageGB[t.tier] > 0) caps.push(`${L.courseStorageGB[t.tier]} GB of PDFs`);
  if (video && L.courseVideoHours[t.tier] > 0) caps.push(`${L.courseVideoHours[t.tier]} hours of uploaded video`);
  const extra = t.tier === "enterprise" ? `. Two packages on top of Enterprise: Enterprise Courses (${enterpriseCoursesPrice()}/month) and the Enterprise Academy API (from ${academyApiFrom()}/month plus usage)` : "";
  return `${kinds}; ${caps.join(", ")}${extra}`;
}
// No setting holds the certificate minimum yet (docs/COURSES.md, decision 3), so it is written here once.
const TEAM_HUB_NOTE = "Organisations get the Team hub: duties, SOPs and policies, attendance, reviews, payroll and compliance";
// Extra team seats as packs (lib/seat-packs.ts), quoted from Admin → Pricing when the page renders.
const seatPackNote = (tier: string) => {
  const p = seatPacksConfig();
  return tier === "business"
    ? `Need more? Add a pack: 3 seats for ${nairaText(p.smallMonthlyKobo)}, 5 for ${nairaText(p.mediumMonthlyKobo)} or 9 for ${nairaText(p.largeMonthlyKobo)} a month, never a charge per person.`
    : `Organisations can add 3 seats for ${nairaText(p.smallMonthlyKobo)} a month, which also lets them have a team.`;
};
const YOUR_SITE = "Your site: every kit, the Clean, Legacy, Aurora or Maroon look with your colours, your sections, Journals, Shop, Courses and Track, and About and Contact pages.";
// Giving's charges, like a bank transfer: "₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above" (lib/giving.ts).
// Event tickets carry the same bands per ticket (lib/tickets.ts).
const GIVING_CHARGES = bandsText(formatNaira);
const SHARE = `${Math.round(PLAN_SHARE * 100)}%`;
const mins = (s: number) => (s % 60 === 0 ? `${s / 60} minute${s === 60 ? "" : "s"}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

const ROWS: Row[] = [
  { label: "Can publish?", render: (t) => (t.canPublish ? "Yes" : "No — read & engage only") },
  {
    label: "Can co-author?",
    href: "/coauthoring",
    render: (t) =>
      !t.canPublish
        ? "Accept an invite once you have Free Basic"
        : t.tier === "pro" || t.tier === "business" || t.tier === "enterprise"
          ? "Yes — lead posts with up to 4 co-authors (view or edit the draft), or join one"
          : "Join as a co-author when invited",
  },
  {
    label: "Ad revenue share",
    href: "/advertise",
    render: (t) =>
      t.adRevenueShare === null ? "—" : t.adRevenueShare === 0 ? "0% (ads run, no share)" : `${(t.adRevenueShare * 100).toFixed(0)}% of the ad revenue on your pages if you opt in — paid monthly after review`,
  },
  {
    // One rate for all three (lib/tiers.ts sessionAndUnlockCommission). Community giving and event tickets are not in it: they have no
    // commission, only a flat charge (the "Giving in communities" and "Paid event tickets" rows).
    label: COMMISSION_ROW_LABEL,
    href: "/help/commission-rates",
    render: (t) => commissionCell(t),
  },
  {
    label: "Verified badge ✔",
    href: "/badges",
    render: (t) => (badgeIncluded(t.tier) ? "Included free" : `Add-on: ${formatNaira(BADGE_PRICE_KOBO)}/month`),
  },
  {
    label: "Paid 1:1 sessions",
    href: "/booking",
    render: (t) => (t.canPublish ? `You set the price: ${formatNaira(LIMITS.sessionMinKobo)} – ${formatNaira(LIMITS.sessionMaxKobo)}` : "Book & pay only"),
  },
  {
    label: "Monthly subscriptions: Premium, VIP and VVIP",
    render: (t) => (t.canPublish ? `You set each tier's price: Premium ${tierText("premium")}, VIP ${tierText("vip")}, VVIP ${tierText("vvip")} a month · Top fans, badges and live entrances` : "Subscribe & unlock only"),
  },
  {
    label: "Gifts from readers",
    href: "/gifts",
    render: (t) => (t.canPublish ? `Receive ${enabledGifts().length} animated gifts (${formatNaira(giftRange().minKobo)} – ${formatNaira(giftRange().maxKobo)}) or any amount from ${formatNaira(GIFT_MIN_KOBO)} – ${formatNaira(GIFT_MAX_KOBO)}, on your profile, every post and lives · reach ${formatNaira(GIFT_SETTINGS.daily.targetKobo)} in a day from ${GIFT_SETTINGS.daily.minSenders}+ people to be pinned in Top gifted today` : "Send gifts, including animated gifts"),
  },
  {
    label: "Post boosts",
    href: "/boost",
    render: (t) => (t.canPublish ? `From ${formatNaira(BOOST_PACKAGES[0].priceKobo)} · no commission · undelivered impressions refunded` : "—"),
  },
  {
    label: "Discount codes & coupons",
    href: "/help/discount-codes",
    render: (t) => (t.canPublish ? "Make codes for your products, show them as coupons and share them as cards · commission on what the buyer paid" : "Use codes and save coupons; Nana applies the best one at checkout"),
  },
  {
    label: "Referrals",
    href: "/help/referrals",
    render: () => `A friend's first month of a plan free; you earn ${SHARE} of their plan payments for ${PLAN_MONTHS} months`,
  },
  {
    label: "Affiliate marketplace",
    href: "/affiliates",
    render: (t) => `Promote products for a share of each sale${t.canPublish ? `; set your own share (up to ${MAX_AFFILIATE_PERCENT}%) on yours` : ""} · cash from ${formatNaira(MIN_CASH_KOBO)}, or Credit with ${Math.round(CREDIT_BONUS * 100)}% more`,
  },
  {
    label: "Payouts to your bank",
    render: (t) => (t.canPublish ? "Sessions after they happen · subscriptions & gifts after 7 days · event tickets after the event" : "—"),
  },
  {
    label: "Physical goods sold in your store",
    href: "/store-selling",
    render: (t) => (t.canPublish ? `NotesApp takes ${formatPercent(t.physicalCommission, t.physicalCommissionFloor)} of the item price (delivery fee is yours) — buyer's money is held until delivery is confirmed` : "—"),
  },
  {
    label: "Digital downloads sold in your store",
    href: "/store-selling",
    render: (t) => (t.canPublish ? `NotesApp takes ${formatPercent(t.digitalCommission, t.digitalCommissionFloor)} of the price — instant download after payment, final once downloaded (no refunds)` : "—"),
  },
  {
    label: "View-only files & video courses",
    href: "/store-selling#view-only",
    render: (t) => (t.canPublish ? (canSellViewOnly(t.tier) ? "Yes — sell PDFs and video lessons that buyers watch or read here, with no download, on up to 2 devices" : "Upgrade to Pro — downloads only") : "—"),
  },
  {
    label: "Courses in Notes Academy",
    href: "/academy",
    render: (t, L) => courseRow(t, L),
  },
  {
    label: "Quizzes on courses",
    href: "/help/academy",
    render: (t) => (t.canPublish ? "Add quizzes with a pass mark to any course, free or paid; marked straight away" : "Take quizzes, marked straight away; try again as often as you like"),
  },
  {
    label: "Course covers by Nana",
    href: "/academy/teach",
    render: (t) => {
      const n = coversPerDay(t.tier === "basic" ? "basicDaily" : t.tier === "pro" ? "proDaily" : t.tier === "business" ? "businessDaily" : t.tier === "enterprise" ? "enterpriseDaily" : "freeDaily");
      return !t.canPublish || n <= 0 ? "—" : `${n} a day for your courses, free or paid (each edit counts one); Nana's design uses your Nana allowance`;
    },
  },
  {
    label: "Nana's jobs and inbox",
    href: "/help/nanas-inbox",
    render: (t, L) => (L.nanaOperator[t.tier] > 0
      ? `Nana prepares booking replies, customer answers, journal drafts, shipping nudges and a Monday summary in your voice, for you to approve (up to ${L.nanaJobsPerDay[t.tier]} a day, from your Nana allowance); she never publishes or moves money`
      : "Requests from AI assistants you connect arrive in Nana's inbox; Nana's own jobs come with Business and Enterprise"),
  },
  {
    label: "Connect AI assistants (Claude, ChatGPT…)",
    href: "/help/connect-an-ai-assistant",
    render: (t, L) => (L.agentConnect[t.tier] > 0 ? "Choose what each may see and do and whether it asks you first; publishing and price changes always ask; no assistant moves money; every action logged in Console" : "—"),
  },
  {
    label: "Links out to other shops",
    render: (t) => (t.canPublish ? "Only your one profile link and links inside your posts — stores sell through #NotesApp checkout" : "—"),
  },
  {
    label: "Video on posts",
    render: (t) =>
      t.canPublish
        ? `One video per post (MP4 or WebM, up to ${VIDEO_MAX_SECONDS / 60} minutes and ${Math.round(VIDEO_MAX_BYTES / 1048576)} MB), played in our own player · ${VIDEO_WEEKLY_LIMIT[t.tier]} uploads a week`
        : "Watch videos on any post",
  },
  {
    label: "Team seats",
    href: "/organisations",
    render: (t) => (!t.canPublish ? "—" : t.tier === "business" ? `4 — the owner plus 3 team members (clerk, rider, supervisor). ${seatPackNote("business")} ${TEAM_HUB_NOTE}` : t.tier === "enterprise" ? `As many as you need, agreed with us. ${TEAM_HUB_NOTE}` : `1 — the owner. ${seatPackNote(t.tier)} ${TEAM_HUB_NOTE}`),
  },
  {
    label: "Parcel tracking & escrow",
    href: "/store-selling",
    render: (t) => (t.canPublish ? "Buyer's money held until delivery · parcel ID · no-login hand-over links for riders and drivers" : "—"),
  },
  {
    label: "Paid event tickets",
    href: "/help/event-tickets",
    render: (t) => (t.canPublish ? `From ${formatNaira(TICKET_PRICE_MIN_KOBO)}, a QR code each, check-in at the door · no commission: a charge per ticket like giving (${GIVING_CHARGES}), plus the card charge at cost` : "Buy tickets, each with its own QR code"),
  },
  {
    label: "Giving in communities",
    href: "/community#giving",
    render: () => `No commission: a charge like a bank transfer (${GIVING_CHARGES}), plus the card charge at cost by card · up to ${formatNaira(UNVERIFIED_GIFT_CAP_KOBO)} a gift until verified`,
  },
  {
    label: "Business books",
    href: "/help/business-books",
    render: (t) => (!t.canPublish ? "—" : t.tier === "basic" ? `Free: ${booksCaps().freeEntries} walk-in sales and expenses a month (online orders never count), up to ${booksCaps().freeCustomers} customers owing, profit and loss for the day and week, receipts, WhatsApp reminders, CSV import (${booksCaps().freeImportRows} rows a file) and export` : "No limits: sales, expenses and customers owing, profit and loss for the day, week and month, receipts, reminders, CSV import (5,000 rows a file, undo for 24 hours) and export"),
  },
  {
    label: "Business books staff (cashier, manager)",
    href: "/help/business-books",
    render: (t) => (!t.canPublish ? "—" : t.tier === "enterprise" ? "Cashiers and managers, as many as agreed with us" : t.tier === "business" ? `Up to ${booksCaps().staffSeatsBusiness} cashiers and managers: cashiers record sales and payments only, managers everything but settings and staff` : t.tier === "pro" && booksCaps().staffSeatsPro > 0 ? `Up to ${booksCaps().staffSeatsPro} ${booksCaps().staffSeatsPro === 1 ? "cashier or manager" : "cashiers and managers"}` : "— (Business and Enterprise)"),
  },
  {
    label: "Customers paying what they owe online",
    href: "/help/business-books",
    render: (t) => (!t.canPublish ? "—" : booksCaps().debtCommission === "none" ? "Pay now on their statement link, by card or transfer; no commission" : "Pay now on their statement link, by card or transfer; your normal commission on store sales"),
  },
  {
    label: "Inventory",
    href: "/help/inventory",
    render: (t) => (!t.canPublish ? "—" : t.tier === "business" || t.tier === "enterprise" ? "Included: stock per item and option, SKUs, cost prices, low-stock alerts, the history of every change, spreadsheet in and out" : `Add-on: ${inventoryAddonPrice()}/month after a free ${inventoryTrialDays()}-day trial`),
  },
  {
    label: "Hotel kit",
    href: "/hotels",
    render: (t) => (!t.canPublish || t.tier === "basic" ? "—" : t.tier === "pro" ? "Hotel Starter: the hotel's website, rooms and online booking, one department's menu and orders, pay online, Business books" : t.tier === "business" ? "Hotel Standard: Starter, plus several departments, the live staff board, the kitchen screen, tills and cash-up, stock, the room bill and staff roles" : "Hotel Grand: Standard, plus several branches in one view, Nana chat ordering, Conversations and monthly reports"),
  },
  {
    label: "Shipments for logistics businesses",
    href: "/logistics",
    render: (t) => (!t.canPublish ? "—" : t.customDomain ? "Book shipments for your customers, rider hand-off links, and a Track page on your own site · list your business in the logistics network so stores can choose you · deliveries are paid by the customer" : `The logistics add-on: ${logisticsAddonPrice()}/month, with a ${logisticsTrialDays()}-day free trial and no card · shipments, rider hand-off links and a listing in the logistics network`),
  },
  {
    label: "Your own site",
    href: "/help/your-site",
    render: (t) =>
      !t.canPublish
        ? "—"
        : t.tier === "basic"
          ? `At ${ROOT_DOMAIN}/s/username: the Personal and Academics kits, the Clean, Scholar and Legacy looks with colour sets, a banner with buttons, hours, prices, gallery, testimonials, team, answers, publications, awards, talks and news, Journals, Shop and Courses`
          : t.tier === "pro"
            ? "Also the 12 business kits (Fashion, Food & baking, Services, Healthcare, Beauty and wellness (spa, massage, hair, nails), Fitness, Events, Electronics, Motor parts, Solar, Real estate), the Aurora and Maroon looks, and your own brand colour"
            : "Every kit, including Schools and Churches/NGOs, and Track, on your own domain too",
  },
  {
    label: "Your own domain",
    render: (t) =>
      !t.canPublish
        ? "—"
        : t.customDomain
          ? t.tier === "business"
            ? `Serve your page, journals and store on notes.yourbrand.com or yourbrand.com — your /u/username page stays the default home, and you can switch back any time. ${YOUR_SITE} Semi white-label: the footer reads “Your name is powered by #NotesApp” and emails go out under #NotesApp's name on your behalf`
            : `Serve your page, journals and store on notes.yourbrand.com or yourbrand.com — your /u/username page stays the default home, and you can switch back any time. ${YOUR_SITE} Full white label: visitors sign in and sign up in a window in your name and logo (still clearly a NotesApp account), and their password and confirmation emails come in your name. Checkout and bookings still open on #NotesApp for now`
          : "With Business and Enterprise; until then your site is at /s/username",
  },
  {
    label: "Files in messages",
    show: MESSAGES_LIVE,
    render: (t, L) => `Send pictures, videos and documents: ${L.messageAttachmentsPerMessage[t.tier]} file${L.messageAttachmentsPerMessage[t.tier] === 1 ? "" : "s"} per message, up to ${L.messageAttachmentMB[t.tier]} MB each`,
  },
  {
    label: "Voice notes",
    show: MESSAGES_LIVE,
    render: (t, L) => `Record and send voice notes of up to ${mins(L.messageVoiceNoteSeconds[t.tier])}`,
  },
  {
    label: "Voice and video calls",
    show: CALLS_LIVE,
    render: () => "Free, with no minute limit, to anyone you follow who follows you back",
  },
  {
    label: "Moments",
    show: MOMENTS_LIVE,
    render: (t, L) =>
      `Pictures and text, up to ${L.momentsPerDay[t.tier]} a day, for 24, 48 or 72 hours · ` +
      (L.momentVideosPerWeek[t.tier] > 0 ? `${L.momentVideosPerWeek[t.tier]} video moments a week (each 90-second part of a longer video counts as one)` : "video moments come with a paid plan"),
  },
  {
    // Media (docs/MEDIA.md): every figure from Admin → Limits, group "Media".
    label: "Media",
    href: "/help/media",
    show: MEDIA_LIVE,
    render: (t, L) =>
      `Videos and pictures on your profile's Media tab, kept until you delete them · ` +
      (L.mediaVideosPerWeek[t.tier] > 0 ? `${L.mediaVideosPerWeek[t.tier]} video${L.mediaVideosPerWeek[t.tier] === 1 ? "" : "s"} a week, up to ${secondsText(L.mediaVideoMaxSeconds[t.tier])} each` : "pictures only (videos come with a paid plan)") +
      ` · ${L.mediaPicturePostsPerDay[t.tier]} picture posts a day · ${L.mediaStorageGB[t.tier] === 0 ? "no storage limit" : `${L.mediaStorageGB[t.tier]} GB of storage`} · every picture and video carries the NotesApp mark`,
  },
  {
    label: "Email for new messages",
    render: (t) => (t.messageEmails ? "Yes: off until you switch it on, at most one email an hour" : "Bell, plus notifications on your device if you turn them on"),
  },
  {
    label: "API & Console",
    href: "/docs",
    render: (t) => (t.canPublish ? (t.apiAccess ? "Server-to-server API, keys and webhooks — enabled per account by our team" : t.customDomain ? "Console for connecting your own domain only — no API" : "—") : "—"),
  },
  ];

export default async function PricingPage() {
  await loadLivePricing();
  await getFanSettings(getAdminDb()).catch(() => null); // the tier ranges and shares (Admin → Limits → Subscriptions and fans)
  // The admin-set limits; the built-in defaults if they can't be read.
  const L = await (async () => getLimitTable(getAdminDb()))().catch(() => limitTable());
  return (
    <div>
      <PageHero eyebrow="Pricing" title="One ladder, transparent at every rung">
        <p>
        Reading, commenting, booking a session, unlocking a locked
        journal, and buying merch are always free to do. Publishing
        your own journal opens the ladder below — the more you commit
        to the platform, the less commission NotesApp takes on what
        you earn through it.
      </p>
        {WALLET_LIVE && (
        <p className="mt-4 text-sm text-slate">
          Pay without entering your card each time: top up your <Link href="/profile/wallet" className="text-crimson underline">NotesApp Credit wallet</Link> from ₦1,000 (₦5,000 and more adds Bonus Credits), by card or with a tap of your card through Paylony CardTap (its 1% fee, at most ₦1,000, at cost), and use it for boosts, the verification badge, adverts, gifts, shop items and sessions. Credit can&apos;t be cashed out.
        </p>
      )}
      <p className="small">
        Publishers set their own prices — sessions from {formatNaira(LIMITS.sessionMinKobo)} to{" "}
        {formatNaira(LIMITS.sessionMaxKobo)}, monthly subscriptions in three tiers (Premium {tierText("premium")}, VIP {tierText("vip")}, VVIP {tierText("vvip")}). The commission below comes out of each paid session,
        journal subscription and gift to you; you're paid to your verified bank account
        after the session (subscriptions and gifts after a 7-day dispute window). Community giving and event
        tickets have no commission, only a flat charge ({GIVING_CHARGES}). On VIP subscriptions #NotesApp takes the rate below plus {FAN_LIVE.vipUpliftPct}% of it, and on VVIP plus {FAN_LIVE.vvipUpliftPct}% of it.
        Nana AI helps with drafts, posts for LinkedIn and X, and messages on every plan: each plan has a free Nana allowance that refreshes {nanaResetText().replace(/, .*/, "")}, bigger on higher plans, with Pearl on every plan, Emerald on Business and Enterprise and Ruby on Enterprise. Nana credit, bought on the Nana page by card or from your wallet, is used after the allowance and never expires, and questions asked before are answered free. You can also connect your own AI account (<Link href="/nana" className="text-crimson underline">about Nana</Link>).
      </p>
      </PageHero>
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:px-8">
      <ul className="relative z-10 -mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="The plans">
        {TIERS.map((t) => (
          <li key={t.tier} className={`flex flex-col rounded-2xl border p-5 shadow-md ${t.tier === "pro" ? "border-crimson bg-white ring-2 ring-crimson/30" : "border-rule bg-white"}`}>
            <p className="font-ui text-sm font-bold text-ink">{t.label}</p>
            <p className="mt-2 font-display text-2xl leading-tight text-crimson">{t.price}</p>
            {t.priceNote && <p className="mt-1 text-xs text-slate">{t.priceNote}</p>}
            <p className="mt-3 flex-1 text-xs text-slate">
              {!t.canPublish ? "Read, comment, book sessions and buy." : `Paid sessions, subscriptions and gifts: ${formatPercent(t.sessionAndUnlockCommission, t.sessionAndUnlockCommissionFloor)} commission${t.adRevenueShare ? ` · ${Math.round(t.adRevenueShare * 100)}% ad share` : ""}.`}
            </p>
            {t.canPublish && badgeIncluded(t.tier) && <p className="mt-2 text-xs font-bold text-crimson">✔ Verified badge included</p>}
            {(t.tier === "pro" || t.tier === "business") && <p className="mt-2 text-xs text-slate">Try it free for 15 days. When it ends we show you what you kept on it, next to what you&apos;d have kept without it.</p>}
            <a href="#compare" className="mt-4 inline-block rounded-full border border-crimson px-4 py-2 text-center font-ui text-xs font-bold text-crimson hover:bg-crimson hover:text-white">Compare this plan</a>
          </li>
        ))}
      </ul>
      <EventsPricing />
      <div id="compare" className="mt-12 overflow-x-auto rounded-2xl border border-rule shadow-sm scroll-mt-24">
        <table className="w-full min-w-[860px] border-collapse text-left">
          <thead>
            <tr className="bg-crimson text-white">
              <th scope="col" className="sticky left-0 z-10 w-40 bg-crimson px-4 py-4 font-ui text-sm font-bold text-white sm:w-56">
                Feature
              </th>
              {TIERS.map((t) => (
                <th key={t.tier} scope="col" className="px-4 py-4 align-top [&_.btn-primary]:!bg-paper [&_.btn-primary]:!text-crimson-deep [&_.text-crimson]:!text-white">
                  <p className="font-ui text-sm font-bold text-white">{t.label}</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-pink-200">{t.price}</p>
                  {t.priceNote && <p className="mt-1 max-w-[11rem] text-xs font-normal text-white/75">{t.priceNote}</p>}
                  {(t.tier === "pro" || t.tier === "business") && <><UpgradeButton tier={t.tier} label={t.label} /><TrialButton tier={t.tier} label={t.label} /></>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.filter((row) => row.show !== false).map((row) => (
              <tr key={row.label} className="border-t border-rule bg-white even:bg-paper">
                <td className="sticky left-0 z-10 bg-inherit px-4 py-3.5 font-ui text-[13px] font-semibold text-[#372f2b] shadow-[1px_0_0_#E7DAD3]">
                  {row.href ? (
                    <Link href={row.href} className="underline decoration-rule underline-offset-4 hover:text-crimson">{row.label}</Link>
                  ) : (
                    row.label
                  )}
                </td>
                {mergeCells(TIERS.map((t) => row.render(t, L))).map((c) => (
                  <td key={TIERS[c.from].tier} colSpan={c.span} className={`px-4 py-3.5 align-top text-[13px] text-[#372f2b]${c.span > 1 ? " text-center" : ""}`}>
                    {c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="mt-14 overflow-hidden rounded-2xl text-paper" style={{ backgroundImage: "linear-gradient(160deg, #1A1210 0%, #2a0a14 100%)" }} aria-label="What #NotesApp takes">
        <div className="px-6 py-10 sm:px-10">
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-pink-300">What #NotesApp takes</p>
          <h2 className="mt-3 max-w-2xl font-display text-3xl sm:text-4xl">Each rung takes a smaller cut of what you earn.</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TIERS.filter((t) => t.canPublish).map((t) => (
              <div key={t.tier} className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <p className="font-ui text-sm font-bold text-paper/80">{t.label}</p>
                <p className="mt-2 font-display text-4xl text-white">{formatPercent(t.sessionAndUnlockCommission, t.sessionAndUnlockCommissionFloor)}</p>
                <p className="text-xs text-paper/60">on paid sessions, journal subscriptions and gifts to you</p>
                <p className="mt-3 text-xs text-paper/75">Physical goods {formatPercent(t.physicalCommission, t.physicalCommissionFloor)} · Digital {formatPercent(t.digitalCommission, t.digitalCommissionFloor)}{t.adRevenueShare ? ` · ${Math.round(t.adRevenueShare * 100)}% ad share` : ""}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="card p-6">
          <p className="font-ui text-sm font-bold text-ink">How to move up the ladder</p>
          <p className="mt-2 text-sm text-slate">
            Free Standard → Free Basic is a self-serve application from
            your own profile (Rates &amp; payouts), reviewed by an admin — no payment
            involved. Pro ({planPrice("pro")}/month) and Business ({planPrice("business")}/month) are
            paid plans you can start right from this table — monthly or
            yearly{yearlyFreeText("pro") ? ` (${yearlyFreeText("pro")})` : ""}, renewing automatically through
            Paystack. Cancel any time under Rates &amp; payouts: you keep the
            plan until the period you paid for ends, with no partial
            refunds. Have a code? Choose &ldquo;Have a discount code?&rdquo; under Pro or Business: a #NotesApp plan code comes off your first payment
            (a month or a year), and a member&apos;s referral code gives you the first month free (a month off a yearly plan); the plan then renews at
            its usual price (<Link href="/help/discount-codes" className="text-crimson underline underline-offset-2">how codes work</Link>). Enterprise starts at {enterpriseFrom()}/month with rates agreed with us —{" "}
            <Link href="/contact" className="text-crimson underline underline-offset-2">
              contact us
            </Link>
            . As a rule of thumb, Pro pays for itself once
            you earn about {breakEven("pro")} a month through sessions, subscriptions
            and gifts (its commission is {+((getTierConfig("basic").sessionAndUnlockCommission as number) * 100 - (getTierConfig("pro").sessionAndUnlockCommission as number) * 100).toFixed(1)} points lower than Free Basic&apos;s);
            Business does at about {breakEven("business")} a month. On store sales the gap is wider still: Free Basic takes {planRate("basic", "physical")} of physical items and {planRate("basic", "digital")} of downloads, Pro {planRate("pro", "physical")} and {planRate("pro", "digital")}, Business {planRate("business", "physical")} and {planRate("business", "digital")}, Enterprise from {pct(getTierConfig("enterprise").physicalCommissionFloor ?? 0.01)} and {pct(getTierConfig("enterprise").digitalCommissionFloor ?? 0.015)}.
          </p>
        </div>
        <div className="card p-6">
          <p className="font-ui text-sm font-bold text-ink">
            Why stores don&apos;t link out
          </p>
          <p className="mt-2 text-sm text-slate">
            A store item is a physical good sold through #NotesApp checkout: the buyer&apos;s money is held until delivery is confirmed, every parcel
            gets a tracking ID, and disputes go through us. A link to someone else&apos;s checkout can&apos;t offer any of that, so the only links out
            are your profile link and the links you put in your posts. <Link href="/store-selling" className="text-crimson underline">How selling works</Link>.
          </p>
          <p className="mt-5 font-ui text-sm font-bold text-ink">Gold badge: the same on every plan</p>
          <p className="mt-2 text-sm text-slate">
            The gold ✔ is not part of the ladder: it costs the same whether you are on Free Basic or Enterprise, and you apply for it from your profile.
            Endorsed gold means we reviewed your public work and back you. Identity-checked gold means you passed an ID check
            (identity checks are {GOLD_KIND_LIVE.identity ? "open now" : "coming soon"}). Either way it is {formatNaira(GOLD_PRICING.personal.monthlyKobo)} a month for a person
            or {formatNaira(GOLD_PRICING.corporate.monthlyKobo)} a month for an organisation, and you can cancel any time and keep it until the period you paid for ends.{" "}
            <Link href="/badges" className="text-crimson underline">See the gold badge</Link>.
          </p>
        </div>
      </div>

      <section className="card mt-6 p-6" aria-labelledby="courses-pricing">
        <p id="courses-pricing" className="font-ui text-sm font-bold text-ink">Courses in Notes Academy</p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate">
          <li><strong className="text-ink">Covers made with Nana</strong> for any course, free or paid: {coversPerDay("basicDaily")} a day on Free Basic, {coversPerDay("proDaily")} on Pro, {coversPerDay("businessDaily")} on Business and {coversPerDay("enterpriseDaily")} on Enterprise. Each new cover and each edit counts one, and Nana&apos;s design comes from your Nana allowance (then credit).</li>
          <li><strong className="text-ink">Free courses are free to publish</strong> {onPlans("freeCourses", L)}, with lessons from your own YouTube that play inside #NotesApp, and free for learners to take.</li>
          <li><strong className="text-ink">Certificates on free courses are paid:</strong> the learner pays from {certificateMin()}, plus the margin you set. We keep {certificateMin()} and our usual commission on your margin; the rest of the margin is yours.</li>
          <li><strong className="text-ink">Paid courses</strong>, with the same fee as your digital items (Pro {planRate("pro", "digital")}, Business {planRate("business", "digital")}): text lessons, PDFs and YouTube {onPlans("paidCourses", L)}, and your own uploaded videos too {onPlans("courseVideoUploads", L)}. How many courses, and any cap on PDF storage or video hours, is in the table above. Lessons stay private and play only for learners who paid, on up to two devices, with each viewer&apos;s details drifting across the video. Learners can get a refund within 7 days if they haven&apos;t started.</li>
          <li><strong className="text-ink">Co-tutors and organisations:</strong> teach alone, invite co-tutors who can view or also edit the course, with their share of each sale (each paid at their own plan&apos;s fee, agreed by them before they&apos;re listed), or teach as your organisation with your team.</li>
        </ul>
        <p className="mt-3 text-sm"><Link href="/academy" className="text-crimson underline underline-offset-2">Visit Notes Academy →</Link></p>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2" aria-label="Enterprise course packages">
        <div className="card p-6">
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">On top of Enterprise</p>
          <p className="mt-2 font-ui text-sm font-bold text-ink">Enterprise Courses</p>
          <p className="mt-1 font-display text-2xl text-crimson">{enterpriseCoursesPrice()}/month</p>
          <p className="mt-2 text-sm text-slate">Courses hosted on #NotesApp under your brand: your logo on certificates, cohorts and bulk invites, set amounts of learners, storage and video hours, and your own tutors added as team members. No API needed.</p>
        </div>
        <div className="card p-6">
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">On top of Enterprise</p>
          <p className="mt-2 font-ui text-sm font-bold text-ink">Enterprise Academy API</p>
          <p className="mt-1 font-display text-2xl text-crimson">From {academyApiFrom()}/month <span className="font-ui text-sm text-slate">+ usage</span></p>
          <p className="mt-2 text-sm text-slate">Your own white-label academy built on our API and webhooks: your tutors, enrolment, and progress and certificate webhooks, billed partly by learners and video hours.</p>
        </div>
        <p className="text-xs text-slate sm:col-span-2">
          The regular Enterprise plan stays at {enterpriseFrom()}/month for anyone who takes neither package.{" "}
          <Link href="/contact?topic=courses" className="text-crimson underline underline-offset-2">Talk to us about courses for your team or customers</Link>.
        </p>
      </section>

      <section className="card mt-6 border-dashed p-6" aria-labelledby="add-ons">
        <p id="add-ons" className="font-ui text-sm font-bold text-ink">Coming as paid add-ons for Business and Enterprise after internal testing</p>
        <p className="mt-2 text-sm text-slate">Our own team is using these now. Once our internal testing is done, Business and Enterprise accounts can add them for a fee. No prices yet.</p>
        <ul className="mt-3 grid grid-cols-1 gap-2 text-sm text-slate sm:grid-cols-2">
          <li><Link href="/teams" className="font-semibold text-ink underline decoration-rule underline-offset-4 hover:text-crimson">More for the Team hub</Link>: a work board, meetings, a money ledger, a staff library and team messages.</li>
          <li><strong className="text-ink">Company finance tools</strong>: a runway calculator, acquisition cost, burn and revenue analytics, and a cap table with vesting.</li>
          <li><strong className="text-ink">Investor and partner data room</strong>: private, watermarked documents and live figures for the people you let in.</li>
          <li><strong className="text-ink">Advertise on LinkedIn from #NotesApp</strong>: boost a post on LinkedIn from your own ad account, with the campaign stats here.</li>
        </ul>
        <p className="mt-3 text-sm"><Link href="/roadmap" className="text-crimson underline underline-offset-2">See them on the roadmap →</Link></p>
      </section>

      <div className="card mt-6 p-6">
        <p className="font-ui text-sm font-bold text-ink">Learn more about each product</p>
        <ul className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          {[
            ["/booking", "Paid sessions & bookings"],
            ["/gifts", "Gifts"],
            ["/boost", "Boost a post (packages and prices)"],
            ["/coauthoring", "Co-authoring and earnings splits"],
            ["/help/discount-codes", "Discount codes and coupons — for your products, and #NotesApp's own"],
            ["/affiliates", "The affiliate marketplace — promote products for a share of each sale"],
            ["/community", "Community — giving with named funds and receipts"],
            ["/events", "Events — paid tickets with QR check-in"],
            ["/lives/paid", "Paid lives — tickets with early bird, normal and late prices, and subscriber discounts"],
            ["/help/pay-per-minute", "Pay-per-minute sessions — voice and video calls with publishers, paid by the minute from NotesApp Credit"],
            ["/badges", "Verification badges — verified and gold, with prices"],
            ["/shop", "Notes Market — every #NotesApp store in one place"],
            ["/academy", "Notes Academy — free and paid courses, and certificates anyone can verify"],
            ["/merchstore", "Official #NotesApp merch"],
            ["/advertise", "Advertise — banner campaigns and ad share"],
            ["/store-selling", "Sell physical goods & digital downloads — checkout, delivery hold, parcel tracking, instant downloads"],
            ["/domains", "Domains — search, register and manage, with DNS (coming soon, Business and Enterprise)"],
            ["/teams", "Team hub (a paid add-on for Business and Enterprise after internal testing)"],
            ["/help", "Help centre — answers about everything above, and Nana AI"],
            ["/organisations", "Organisations — free 15-day Business trial, CAC verification"],
          ].map(([href, label]) => (
            <li key={href}>
              <Link href={href} className="text-crimson underline underline-offset-2">{label} →</Link>
            </li>
          ))}
        </ul>
      </div>

      </div>
    </div>
  );
}
