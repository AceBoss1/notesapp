import Image from "next/image";
import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import { helpScreenshots } from "@/lib/help-screenshots";

// NotesChat, #NotesApp's messaging, and its chat button for websites (owner, 25 Dec 2026: "create a page for NotesChat and put it on
// footer and help, the page should include chat button for websites"). Its mark is on /brand/noteschat (lib/brands.ts).
export const metadata: Metadata = {
  title: "NotesChat",
  description: "NotesChat is #NotesApp's messaging: chats, groups, files, calls, disappearing messages, your organisation's team inbox and Nana. Add the NotesChat button to your #NotesApp site or any website with one line, and visitors message you in NotesChat.",
};

const IN_IT = [
  { title: "Chats and groups", body: "Message anyone on #NotesApp, or start a group. Send pictures and files, up to 8 at a time and 50 MB each, and reply to a single message." },
  { title: "Encrypted calls", body: "Voice and video calls, one-to-one or in a group, from any chat." },
  { title: "Disappearing messages", body: "Choose 24 hours, 7 days or 90 days, and new messages in that chat disappear for everyone once that time has passed." },
  { title: "Your team inbox", body: "Organisations get one inbox. Admins switch to the organisation, answer as it, and the team can see who wrote each reply." },
  { title: "Nana, pinned at the top", body: "Ask Nana about #NotesApp, or ask her to suggest a reply, summarise a busy chat or translate a message." },
  { title: "You choose who sees you", body: "Show or hide when you're online, and get an email when a message arrives (at most one an hour), or don't." },
];

const SNIPPET = '<script src="https://www.notesapp.name.ng/chat.js" data-user="yourname" async></script>';

export default function NotesChatPage() {
  const shots = helpScreenshots("noteschat-button");
  return (
    <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="flex flex-col items-center gap-8 md:flex-row">
        <Image src="/images/brand/noteschat-app-icon-512.png" alt="The NotesChat icon: two speech bubbles, the front one with na" width={200} height={200} priority className="h-40 w-40 shrink-0 md:h-48 md:w-48" />
        <div>
          <span className="eyebrow">NotesChat</span>
          <h1 className="mt-3 font-display text-4xl text-ink sm:text-5xl">Chat on #NotesApp, and on your own website</h1>
          <p className="mt-4 max-w-2xl text-lg text-slate">NotesChat is where #NotesApp talks: chats, groups and calls with the people you follow, your organisation&apos;s inbox, and a chat button that brings visitors from any website straight into your messages.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/messages" className="btn-primary">Open NotesChat</Link>
            <a href="#button" className="rounded-full border border-rule px-5 py-2.5 font-ui text-sm font-bold text-ink hover:border-crimson">Add the chat button to your website</a>
          </div>
        </div>
      </div>

      <section className="mt-14" aria-labelledby="in-it">
        <h2 id="in-it" className="font-display text-2xl text-ink">What&apos;s in NotesChat</h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {IN_IT.map((d) => <li key={d.title} className="card p-5"><p className="font-ui text-sm font-bold text-ink">{d.title}</p><p className="mt-1 text-sm text-slate">{d.body}</p></li>)}
        </ul>
      </section>

      <section id="button" className="mt-16 scroll-mt-24" aria-labelledby="button-h" data-noteschat-page-button>
        <span className="eyebrow">For your website</span>
        <h2 id="button-h" className="mt-2 font-display text-3xl text-ink">The NotesChat button</h2>
        <p className="mt-3 max-w-3xl text-slate">A round chat button with your greeting, in the corner of your site. Visitors tap it, type a message and tap <b>Continue in NotesChat</b>. Signed in to #NotesApp, the chat opens with you. Not signed in, they can sign in, or leave their name and phone number, and it reaches your inbox with a WhatsApp link so you can reply.</p>

        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          <li className="card p-5"><p className="font-ui text-xs font-bold uppercase tracking-wide text-crimson">On your #NotesApp site</p><p className="mt-2 text-sm text-ink">It&apos;s already on, on Free Basic and above, and on Business, Enterprise and organisation pages. Change the greeting, colour and side, or turn it off, in <Link href="/profile/site" className="text-crimson underline">Your site</Link>.</p></li>
          <li className="card p-5"><p className="font-ui text-xs font-bold uppercase tracking-wide text-crimson">On any other website</p><p className="mt-2 text-sm text-ink">Bumpa, Shopify, Wix, WordPress or your own: copy your line from <Link href="/profile/site" className="text-crimson underline">Your site</Link> and paste it just before <code className="font-mono text-xs">&lt;/body&gt;</code>.</p></li>
          <li className="card p-5"><p className="font-ui text-xs font-bold uppercase tracking-wide text-crimson">As a link</p><p className="mt-2 text-sm text-ink">For your Instagram bio, flyers or a QR code: <span className="font-mono text-xs">notesapp.name.ng/chat/yourname</span> opens the same chat.</p></li>
        </ol>

        <div className="mt-6 rounded-xl border border-rule bg-ink p-5 text-paper">
          <p className="font-ui text-xs font-bold uppercase tracking-wide text-paper/70">The one line (yours has your username)</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-sm">{SNIPPET}</pre>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {shots.map((sh, i) => (
            <figure key={sh.src} className={`card overflow-hidden ${sh.height > sh.width ? "md:row-span-2" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sh.src} alt={sh.caption} width={sh.width} height={sh.height} loading="lazy" className={`block h-auto w-full ${sh.height > sh.width ? "mx-auto max-w-xs" : ""}`} />
              <figcaption className="px-5 py-3 font-ui text-sm text-slate"><span className="font-bold text-crimson">{i + 1}.</span> {sh.caption}</figcaption>
            </figure>
          ))}
        </div>
        <p className="mt-6 text-sm text-slate">Step by step, with screenshots: <Link href="/help/noteschat-button" className="text-crimson underline">The NotesChat button for your site and any website</Link>.</p>
      </section>

      <section className="mt-16 card flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center" aria-labelledby="brand-h">
        <Image src="/images/brand/noteschat-icon-512.png" alt="" width={72} height={72} className="h-16 w-16" />
        <div>
          <h2 id="brand-h" className="font-display text-xl text-ink">The NotesChat mark</h2>
          <p className="mt-1 text-sm text-slate">Two speech bubbles in conversation, the front one with “na”. Download it, with the chat button and app icon, from <Link href="/brand/noteschat" className="text-crimson underline">its brand page</Link>. It&apos;s an emoji (:x-noteschat:) and a sticker in your chats too.</p>
        </div>
      </section>

      <p className="mt-14 text-sm text-slate">Questions? See <Link href="/help/messages" className="text-crimson underline">Messages help</Link>, ask Nana, or <Link href="/contact" className="text-crimson underline">contact the team</Link>.</p>
    </div>
  );
}
