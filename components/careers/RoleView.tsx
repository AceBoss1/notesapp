import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import ApplyForm from "@/components/careers/ApplyForm";
import VolunteerRoles from "@/components/careers/VolunteerRoles";
import { DEPT_LABEL } from "@/lib/admin-access";
import { ARRANGEMENT_LABEL, CONSENT_TEXT, FUTURE_TEXT, UNPAID_TEXT, VOLUNTEER_QUESTION, isVolunteer, rolePath, type CareerRole, type RolePage } from "@/lib/careers";
import { CALL_NAME, VOLUNTEER_GROUPS } from "@/lib/volunteer-roles";

// One of #NotesApp's own roles, on Careers (/careers/{id}) or on NotesJob (/jobs/{id}): the same role, the same form and one list of
// applicants, whichever page someone applies on (lib/careers.ts ShowOn).
// roles: the roles inside a call for volunteers, listed first on the call's page, by experience and skill (lib/volunteer-roles.ts).
export default function RoleView({ role: r, page, roles = [] }: { role: CareerRole; page: RolePage; roles?: CareerRole[] }) {
  const group = VOLUNTEER_GROUPS.find((g) => r.partOf && g.id === r.group);
  return (
    <>
      <PageHero eyebrow={r.partOf ? `Volunteer / ${CALL_NAME}` : page === "jobs" ? "NotesJob / #NotesApp" : `Careers / ${DEPT_LABEL[r.dept]}`} title={<>{r.title}</>} compact>
        <p>{r.summary}</p>
      </PageHero>
      {roles.length > 0 && <div className="mx-auto max-w-5xl px-4 pt-12 sm:px-6"><VolunteerRoles full roles={roles.map((x) => ({ ...x, href: rolePath(x, page) }))} /></div>}
      <div className="mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr,1fr]">
        <article>
          {group && <p className="mb-3"><span className="rounded-full bg-crimson/10 px-3 py-1 font-ui text-xs font-semibold text-crimson">{group.label}</span></p>}
          {roles.length > 0 && <h2 className="mb-3 font-display text-2xl text-ink">About volunteering with us</h2>}
          <p className="text-sm text-ink">{page === "jobs" ? `#NotesApp · ${DEPT_LABEL[r.dept]} · ` : ""}{r.location} · {r.hours} · {ARRANGEMENT_LABEL[r.arrangement]}{r.reportsTo ? ` · reports to ${r.reportsTo}` : ""}</p>
          {r.about && <p className="mt-6 whitespace-pre-wrap text-ink">{r.about}</p>}
          {r.responsibilities.length > 0 && (<><h2 className="mt-8 font-display text-2xl text-ink">What you&apos;ll do</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{r.responsibilities.map((x) => <li key={x}>{x}</li>)}</ul></>)}
          <h2 className="mt-8 font-display text-2xl text-ink">What we&apos;re looking for</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{r.requirements.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="mt-8 text-sm text-slate">{isVolunteer(r) ? UNPAID_TEXT : "Pay and any stock options are discussed at offer."} {r.partOf && <><Link href={`/${page}/${r.partOf}`} className="text-crimson underline">All volunteer roles</Link> · </>}{page === "jobs" ? <Link href="/explore?tab=jobs" className="text-crimson underline">All jobs</Link> : <Link href="/careers" className="text-crimson underline">All open roles</Link>}</p>
        </article>
        <aside id="apply" className="card h-fit scroll-mt-20 p-6">
          <h2 className="font-display text-2xl text-ink">{roles.length > 0 ? "Not sure which role fits?" : "Apply"}</h2>
          <ApplyForm roleId={r.id} roleTitle={r.title} consentText={CONSENT_TEXT} futureText={FUTURE_TEXT} page={page} question={isVolunteer(r) ? r.question ?? VOLUNTEER_QUESTION : undefined} />
        </aside>
      </div>
    </>
  );
}
