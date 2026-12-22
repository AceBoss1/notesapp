import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import PeopleMet from "@/components/contacts/PeopleMet";

export const metadata: Metadata = { title: "People I've met", robots: { index: false } };

// My account → People I've met (lib/card-contacts.ts): everyone you've exchanged contacts with on a digital card (/cc/<username>), when
// and how you met, and your own card's counts for the last 30 days.
export default function Page() {
  return (
    <>
      <PageHero eyebrow="My account" title="People I've met" compact>
        Everyone you&apos;ve exchanged contacts with on a digital contact card, newest first, and how often your own card was opened, saved and exchanged.
      </PageHero>
      <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <PeopleMet />
      </section>
    </>
  );
}
