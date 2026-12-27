// "Get help", on the entry screen: a love story can be about someone who hurt them. Nigerian lines, checked on 27 Dec 2026 (the agencies'
// own page or findahelpline.com; docs/VALENTINE.md says to call each one before the challenge opens).
export const HELP_LINES = [
  { name: "Emergency, anywhere in Nigeria", show: "112", tel: "112" },
  { name: "Violence at home or from a partner, 24 hours (Women Safe House Sustenance Initiative)", show: "0812 113 3399", tel: "+2348121133399" },
  { name: "In Lagos, 24 hours (Domestic and Sexual Violence Agency)", show: "08000 333 333", tel: "08000333333" },
  { name: "If you're thinking about ending your life, 24 hours (SURPIN)", show: "0800 078 7746", tel: "08000787746" },
];
export default function Help() {
  return (
    <details id="help" className="rounded-xl2 bg-field px-4 py-3 text-sm leading-relaxed text-ink">
      <summary className="cursor-pointer"><strong>Telling a hard one?</strong> You can change names, hide your face or use only your voice. If someone is hurting you now, tap <strong className="text-crimson underline">Get help</strong> first. You don&apos;t have to post it.</summary>
      <ul className="mt-3 space-y-2 border-t border-rule pt-3">
        {HELP_LINES.map((h) => <li key={h.tel}>{h.name}: <a href={`tel:${h.tel}`} className="whitespace-nowrap font-bold text-crimson underline">{h.show}</a></li>)}
      </ul>
    </details>
  );
}
