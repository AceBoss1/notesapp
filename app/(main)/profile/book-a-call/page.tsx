import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import BookingLinkSettings from "@/components/book/BookingLinkSettings";

export const metadata: Metadata = { title: "Book a call link", robots: { index: false } };

// My account → Book a call link (lib/book-call.ts): a link people open to book a short call with you, that previews on LinkedIn,
// WhatsApp and X with your photo, name and title in #NotesApp's colours.
export default function Page() {
  return (
    <>
      <PageHero eyebrow="My account" title="Book a call link" compact>
        A link people open to book a short call with you, free. Share it on LinkedIn, WhatsApp or X, or pin it to your LinkedIn profile&apos;s Featured section: it shows your photo, your name and the title you write here.
      </PageHero>
      <section className="mx-auto max-w-3xl px-6 py-10">
        <BookingLinkSettings />
      </section>
    </>
  );
}
