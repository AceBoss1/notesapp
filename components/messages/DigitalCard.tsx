"use client";

import Link from "@/components/IntentLink";
import { roleLine, type ContactCard } from "@/lib/contact-card";
import { ContactCardFace } from "./ContactCardMessage";

// The digital card page (app/(main)/cc/[username]): the card large, Save contact, then every link with its real address, and the profile.
// Save contact builds a vCard in the browser from what's on the card (name, role, organisation, photo address, links), so a phone adds it
// to its contacts in one tap.
function vcard(c: ContactCard, here: string): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(c.name)}`, `N:${esc(c.name)};;;;`];
  if (c.org) lines.push(`ORG:${esc(c.org)}`);
  if (c.title) lines.push(`TITLE:${esc(c.title)}`);
  if (c.avatar) lines.push(`PHOTO;VALUE=URI:${c.avatar}`);
  lines.push(`URL:${here}`);
  for (const l of c.links) lines.push(`URL;TYPE=${l.label.replace(/[^A-Za-z]/g, "") || "link"}:${l.href}`);
  lines.push("NOTE:Contact card on #NotesApp", "END:VCARD");
  return lines.join("\r\n");
}

export default function DigitalCard({ card }: { card: ContactCard }) {
  const role = roleLine(card);
  const save = () => {
    const blob = new Blob([vcard(card, window.location.href)], { type: "text/vcard" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${card.username}.vcf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-8 sm:py-12">
      <p className="eyebrow text-center">Digital contact card</p>
      <h1 className="mt-1 text-center font-display text-3xl text-ink">{card.name}</h1>
      {role && <p className="mt-1 text-center text-slate">{role}</p>}
      <div className="mt-6 flex w-full justify-center"><ContactCardFace card={card} large /></div>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={save} className="btn-primary">Save contact</button>
        <Link href={card.profilePath} className="btn-ghost">View #NotesApp profile</Link>
      </div>
      <section aria-labelledby="cc-links" className="mt-8 w-full rounded-2xl border border-rule bg-card p-4 sm:p-5">
        <h2 id="cc-links" className="font-ui text-sm font-semibold text-ink">Contact me on</h2>
        <ul className="mt-2 divide-y divide-rule">
          {card.links.map((l) => (
            <li key={l.key} className="flex items-center justify-between gap-3 py-2.5">
              <span className="shrink-0 font-ui text-sm font-semibold text-ink">{l.label}</span>
              <a href={l.href} target={l.key === "notesapp" ? undefined : "_blank"} rel="noopener noreferrer nofollow" className="min-w-0 truncate text-right text-sm text-crimson underline underline-offset-2">{l.href.replace(/^https?:\/\//, "")}</a>
            </li>
          ))}
        </ul>
      </section>
      <p className="mt-6 text-center text-xs text-slate">Make your own: share your contact card from any chat on #NotesApp.</p>
    </main>
  );
}
