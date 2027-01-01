import { getSiteSettingsCached } from "@/lib/settings";
import type { Metadata } from "next";
import ContactForm from "@/components/ContactForm";
import { DiscordIcon, FacebookIcon, LinkedInIcon, MailIcon, NotesAppIcon, TelegramIcon } from "@/components/ContactIcons";
import { DISCORD_LABEL, SITE } from "@/lib/site";
import PageHero from "@/components/PageHero";
import { ROOT_DOMAIN } from "@/lib/host";
import { FEEDBACK_PATH } from "@/lib/feedback";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact #NotesApp, or ask Nana AI and browse the help centre first — bookings and payments help, store orders and parcels, advertising campaigns, organisation accounts and CAC verification, boosts and gifts, reporting a post or account, feedback on your first month, partnerships, press or investment.",
};

export default async function ContactPage() {
  const site = await getSiteSettingsCached();
  return (
    <>
      <PageHero eyebrow="Contact" title={<>Talk to us</>}>
        <p>Help with a booking, payment, payout or refund; a store order, a
        parcel or a delivery problem; an advertising campaign; setting up an
        organisation account, CAC verification or your team; boosts and gifts;
        the gold badge; reporting a post or account (a moment or a conversation can also be reported with the Report button in the app); feedback on how #NotesApp is going; partnerships, press,
        investment — or anything else. Pick the topic in the form below and it
        goes straight to admins, not a shared inbox someone has to remember to
        check. For a parcel, include its ID (it looks like NA-7K2M9QXD) — you
        can also <a href="/track" className="text-crimson underline">track it yourself</a>.</p>
      </PageHero>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 lg:px-8">
      <p className="mt-4 rounded-lg border border-rule bg-paper p-4 text-sm text-slate">
        Quick question? <a href="/nana" className="font-semibold text-crimson underline">Ask Nana AI</a>, our helper, from the chat button on any page, or browse
        the <a href="/help" className="font-semibold text-crimson underline">help centre</a>. She links you to the right page and passes you to a person if she
        can&apos;t help.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-crimson/30 bg-crimson/5 p-4 text-sm text-ink">
        <p><strong>#NotesApp is one month old.</strong> How has it been for you? Five quick questions: what you love, what&apos;s missing, and whether you&apos;d recommend us.</p>
        {/* A full page load, so the form below opens on Feedback even when you're already on this page. */}
        <a href={`${FEEDBACK_PATH}#feedback`} className="btn-primary !px-4 !py-2 text-xs">Give feedback</a>
      </div>
      <div className="card mt-8 grid gap-5 p-7 sm:grid-cols-2">
        <div>
          <p className="font-ui text-sm font-semibold text-ink">Email</p>
          <a href={`mailto:${site.email}`} className="inline-flex items-center gap-2 text-crimson">
            <MailIcon /> {site.email}
          </a>
        </div>
        {site.social.linkedin && (
          <div>
            <p className="font-ui text-sm font-semibold text-ink">LinkedIn</p>
            <a href={site.social.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-crimson">
              <LinkedInIcon /> {site.social.linkedin.replace(/^https?:\/\/(www\.)?/, "")}
            </a>
          </div>
        )}
        {site.social.facebook && (
          <div>
            <p className="font-ui text-sm font-semibold text-ink">Facebook</p>
            <a href={site.social.facebook} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-crimson">
              <FacebookIcon /> {site.social.facebook.replace(/^https?:\/\/(www\.|web\.)?/, "")}
            </a>
          </div>
        )}
        <div>
          <p className="font-ui text-sm font-semibold text-ink">Discord community</p>
          <a href={SITE.discord} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-crimson">
            <DiscordIcon /> {DISCORD_LABEL}
          </a>
        </div>
        <div>
          <p className="font-ui text-sm font-semibold text-ink">Telegram community</p>
          <a href={SITE.telegramCommunity} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-crimson">
            <TelegramIcon /> {SITE.telegramCommunity.replace(/^https?:\/\//, "")}
          </a>
        </div>
        <div>
          <p className="font-ui text-sm font-semibold text-ink">Telegram channel (news)</p>
          <a href={SITE.telegramChannel} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-crimson">
            <TelegramIcon /> {SITE.telegramChannel.replace(/^https?:\/\//, "")}
          </a>
        </div>
        <div>
          <p className="font-ui text-sm font-semibold text-ink">#NotesApp on #NotesApp</p>
          <a href="/u/na-notesapp" className="inline-flex items-center gap-2 text-crimson">
            <NotesAppIcon /> {ROOT_DOMAIN}/u/na-notesapp
          </a>
        </div>
        {site.whatsapp && (
          <div>
            <p className="font-ui text-sm font-semibold text-ink">WhatsApp</p>
            <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" className="text-crimson">
              Message us
            </a>
          </div>
        )}
      </div>

      <div id="feedback" className="scroll-mt-24"><ContactForm /></div>
    </div>
    </>
  );
}

