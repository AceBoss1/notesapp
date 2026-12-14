import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import { TIERS, formatPercent } from "@/lib/tiers";
import PageHero from "@/components/PageHero";
import { MAX_AFFILIATE_PERCENT } from "@/lib/referrals";
import { loadLivePricing } from "@/lib/pricing-server";

export const metadata: Metadata = {
  title: "Sell physical goods & digital downloads",
  description: "Sell physical goods, digital downloads and view-only video courses from your #NotesApp store: buyers pay on-platform, the money is held until delivery is confirmed, and every parcel gets a tracking ID. Make discount codes and coupons on every plan, and let affiliates promote your products for a share of each sale.",
};

// Shows prices and rates an admin can change: applied on every render and redrawn each minute (the page used to be built once).
export const revalidate = 3600; // an hour (was a minute): prices are rebuilt at once when Admin → Pricing is saved (owner, 14 Dec 2026: fewer requests)

export default async function StoreSellingPage() {
  await loadLivePricing(); // prices and rates as saved in Admin → Pricing, not the built-in defaults
  return (
    <>
      <PageHero eyebrow="Stores" title={<>Sell physical goods and digital downloads from your store</>}>
        <p>Your store at <code>/u/yourname/store</code> sells physical items through #NotesApp checkout — the buyer&apos;s money is held until the parcel arrives, and every
        order gets a parcel ID anyone can track. Your items show in the Store tab of your profile and in <Link href="/shop" className="text-crimson underline">Notes Market</Link>, where every #NotesApp store is in one place. (Stores don&apos;t link out to other shops; your profile link and the links in your posts are where you point people elsewhere.)</p>
      </PageHero>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">

      <h2 className="mt-12 font-display text-2xl text-ink">How a sale works</h2>
      <ol className="mt-4 space-y-3 text-sm text-slate">
        <li className="card p-4"><strong className="text-ink">1. List it.</strong> On your store page, add an item and tick &ldquo;Sell this physical item through #NotesApp checkout&rdquo;. Set the price, your delivery fee and your stock count. Stock goes down with every order (we reserve a buyer&apos;s quantity for 30 minutes while they pay); at zero nobody can order, and people who tapped &ldquo;Notify me&rdquo; get a bell alert when you restock. You need a payout account under Rates &amp; payouts.</li>
        <li className="card p-4"><strong className="text-ink">2. The buyer pays here</strong>, with their delivery address. They get a parcel ID (like <code>NA-7K2M9QXD</code>) by email.</li>
        <li className="card p-4"><strong className="text-ink">3. You dispatch and keep the log.</strong> By courier: enter the courier, tracking number and link — buyers get an &ldquo;Open tracking&rdquo; button. By bike, bus or motor park: record who holds the parcel and where, with their phone number if they agree. Holders can update the location and hand on to the next holder from a short no-login link that stops working the moment the next person confirms they have it. You can also just call them and update it yourself.</li>
        <li className="card p-4"><strong className="text-ink">4. Delivery is confirmed.</strong> Your payout is released when the buyer confirms it arrived, or 7 days after you mark it delivered if they say nothing. If the buyer reports a problem, the money stays held while we review.</li>
      </ol>

      <h2 className="mt-12 font-display text-2xl text-ink">What we take</h2>
      <p className="mt-3 text-sm text-slate">A commission on the item price only — your delivery fee is yours:</p>
      <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        {TIERS.filter((t) => t.canPublish).map((t) => (
          <li key={t.tier} className="card flex items-center justify-between p-3"><span className="text-ink">{t.label}</span><span className="font-mono text-crimson-bright">{formatPercent(t.physicalCommission, t.physicalCommissionFloor)}</span></li>
        ))}
      </ul>

      <h2 className="mt-12 font-display text-2xl text-ink">Digital downloads</h2>
      <p className="mt-3 text-sm text-slate">
        Sell a file instead of a parcel: choose &ldquo;Digital download&rdquo; when you add the item and upload it (PDF, ePub, ZIP, audio, video, Office files, images; up to 200 MB). It is stored privately — only people who pay can download it.
        The buyer gets it the moment they pay, no shipping or tracking, and the sale is <strong className="text-ink">final once they download it</strong> (no refunds). Your share is paid to your bank after a 7-day dispute window. Commission on the price:
      </p>
      <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        {TIERS.filter((t) => t.canPublish).map((t) => (
          <li key={t.tier} className="card flex items-center justify-between p-3"><span className="text-ink">{t.label}</span><span className="font-mono text-crimson-bright">{formatPercent(t.digitalCommission, t.digitalCommissionFloor)}</span></li>
        ))}
      </ul>

      <h2 id="view-only" className="mt-12 font-display text-2xl text-ink">View-only files and video courses</h2>
      <p className="mt-3 text-sm text-slate">
        On Pro and above, choose &ldquo;View only&rdquo; when you add a digital item. Instead of one downloadable file you add <strong className="text-ink">lessons</strong>: videos (hosted on Cloudflare Stream and played only with short-lived, per-buyer links) and PDFs (drawn in the page). One lesson is a single view-only file; several make a course, with a lesson list and the order you set.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate">
        <li>There is no download button and no file link. The buyer&apos;s email is stamped faintly over the video and each PDF page, and right-click and printing are blocked.</li>
        <li><strong className="text-ink">Two devices per purchase</strong>, with as many sessions as the buyer likes on those two. A third device is refused, the buyer sees &ldquo;Blocked attempt #n&rdquo;, and every attempt is counted. A buyer who loses a device can remove it, up to twice in 30 days.</li>
        <li>Like a download, the sale is final once the buyer first opens it. Your share is paid after the usual 7-day window.</li>
        <li>Honest limits: nothing on a screen can be made impossible to copy — someone determined can record their screen. This stops casual saving and sharing, and ties each purchase to one buyer and two devices.</li>
      </ul>
      <p className="mt-3 text-sm text-slate">
        Want to teach a full course, with progress for learners? <Link href="/academy" className="text-crimson underline">Notes Academy</Link> has free courses, with lessons from your own YouTube, and paid courses on Pro and above, with the same fee as your digital items: text lessons and PDFs, and on Business and Enterprise your own uploaded videos.
      </p>

      <h2 id="discount-codes" className="mt-12 scroll-mt-24 font-display text-2xl text-ink">Discount codes and coupons</h2>
      <p className="mt-3 text-sm text-slate">
        On every plan, make codes for your shop items, downloads, courses and booked sessions under <Link href="/profile/discounts" className="text-crimson underline">Account → Discount codes</Link>: a percentage or a naira amount off, for some or all of your products, with optional limits (total uses, uses per member, dates, a minimum order, first order only). Pause one at any time, and see how often each was used and what it took off.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate">
        <li>Buyers choose &ldquo;Have a discount code?&rdquo; at checkout and see what it takes off before they pay. A code never touches your delivery fee.</li>
        <li>Our commission is worked out on what the buyer actually paid.</li>
        <li><strong className="text-ink">Coupons:</strong> tick &ldquo;Show it as a coupon in my shop&rdquo; and buyers see it on your shop and product pages and can save it to My coupons. <strong className="text-ink">Share</strong> gives a link whose preview is the coupon&apos;s card, for WhatsApp, Instagram and the rest.</li>
        <li><strong className="text-ink">Nana&apos;s pick:</strong> at checkout, the coupon that takes the most off (from the buyer&apos;s saved coupons and the ones your store offers) is applied for them. They can remove it or type another code.</li>
        <li>Your coupon works only in your store. Buyers who saved one get a reminder when it ends within 3 days.</li>
      </ul>
      <p className="mt-3 text-sm text-slate">More in the help centre: <Link href="/help/discount-codes" className="text-crimson underline">Discount codes and coupons</Link>.</p>

      <h2 id="affiliates" className="mt-12 scroll-mt-24 font-display text-2xl text-ink">Affiliates</h2>
      <p className="mt-3 text-sm text-slate">
        Set an affiliate share (up to {MAX_AFFILIATE_PERCENT}%) on any shop item, download or paid course under <Link href="/profile/referrals" className="text-crimson underline">Account → Referrals</Link> and it goes on the <Link href="/affiliates" className="text-crimson underline">affiliate marketplace</Link>, where members copy their link and promote it to their audience. They earn your share of every sale through their link; it comes out of your part of the sale, worked out on what the buyer paid. Tick &ldquo;Affiliates can share it&rdquo; on a code and each affiliate gets their own version of it (like TOLU-AMAKA10): buyers get the same discount, and the affiliate earns your share. See <Link href="/help/referrals" className="text-crimson underline">Referrals and affiliates</Link>.
      </p>

      <h2 className="mt-12 font-display text-2xl text-ink">Boost your items</h2>
      <p className="mt-3 text-sm text-slate">
        Any item can be boosted from your store page with the same packages as post boosts — it then rotates in the Boosted strips, including in Notes Market, and at the top of your store page. See <Link href="/boost" className="text-crimson underline">Boost</Link>.
      </p>

      <h2 className="mt-12 font-display text-2xl text-ink">Notes Market</h2>
      <p className="mt-3 text-sm text-slate">
        Every shop that can take an order is listed in <Link href="/shop" className="text-crimson underline">Notes Market</Link>: items on each shopper&apos;s interests first, then the most viewed this week and the newest, with digital items, categories and a list of stores. Buyers can save items with the ♡. To keep your shop out of the list, switch off the listing under <Link href="/profile/publishing" className="text-crimson underline">Rates &amp; payouts</Link>; your shop and its links keep working.
      </p>

      <h2 className="mt-12 font-display text-2xl text-ink">Organisations</h2>
      <p className="mt-3 text-sm text-slate">
        An organisation&apos;s store is run by its owner, who can also give team members store access (<Link href="/organisations" className="text-crimson underline">Organisation team</Link>). The money, payouts and
        liability stay with the organisation either way.
      </p>

      <h2 id="business-books" className="mt-12 font-display text-2xl text-ink">Business books</h2>
      <p className="mt-3 text-sm text-slate">
        For the sales you make in person: walk-in sales with receipts, expenses, stock that goes down with each sale, money owed to you
        with reminders, and profit for a day, a week or a month, beside your online orders, which come in by themselves. Free on Free Basic
        up to a monthly limit; no limit on Pro and above.{" "}
        <Link href="/books" className="font-semibold text-crimson underline">See what it does and start</Link>.
      </p>

      <h2 className="mt-12 font-display text-2xl text-ink">Who&apos;s responsible</h2>
      <p className="mt-3 text-sm text-slate">
        You are the seller and arrange delivery; #NotesApp isn&apos;t the carrier. Holders&apos; phone numbers are shown only to the buyer, to you, or to someone who gives the parcel ID
        <em> and</em> the last four digits of the receiver&apos;s phone number — and only if the holder agreed. Read <Link href="/terms" className="text-crimson underline">Terms 5g</Link>.
      </p>
      <p className="mt-6 text-sm text-slate"><Link href="/track" className="text-crimson underline">Track a parcel</Link> · <Link href="/pricing" className="text-crimson underline">Pricing</Link></p>
    </div>
    </>
  );
}
