import Link from "@/components/IntentLink";
import { inGroups, type VolunteerGroup } from "@/lib/volunteer-roles";

export type GroupedRole = { id: string; href: string; title: string; summary: string; location: string; group?: VolunteerGroup; seedKey?: string };

// The roles inside a call for volunteers, by experience and skill (lib/volunteer-roles.ts). In full on the call's own page (a line on each), as names
// to tap in the call's card on Careers.
export default function VolunteerRoles({ roles, full = false }: { roles: GroupedRole[]; full?: boolean }) {
  return (
    <div className={full ? "space-y-8" : "mt-4 grid gap-4 sm:grid-cols-2"}>
      {inGroups(roles).map((g) => (
        <section key={g.id} aria-label={g.label}>
          {full ? <h2 className="font-display text-2xl text-ink">{g.label}</h2> : <h4 className="font-ui text-sm font-semibold text-ink">{g.label}</h4>}
          {full && <p className="mt-1 text-sm text-slate">{g.hint}</p>}
          <ul className={full ? "mt-3 grid gap-3 sm:grid-cols-2" : "mt-2 flex flex-wrap gap-1.5"}>
            {g.roles.map((r) => full ? (
              <li key={r.id}>
                <Link href={r.href} className="card block h-full p-5 hover:border-crimson">
                  <span className="block font-display text-xl text-ink">{r.title}</span>
                  <span className="mt-1 block text-sm text-ink">{r.summary}</span>
                  <span className="mt-2 block text-xs text-slate">{r.location}</span>
                  <span className="mt-2 block font-ui text-sm font-semibold text-crimson">See the role and apply</span>
                </Link>
              </li>
            ) : (
              <li key={r.id}><Link href={r.href} className="inline-block rounded-full border border-rule bg-card px-3 py-1 font-ui text-xs font-semibold text-crimson hover:border-crimson">{r.title}</Link></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
