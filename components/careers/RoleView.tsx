import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import ApplyForm from "@/components/careers/ApplyForm";
import { DEPT_LABEL } from "@/lib/admin-access";
import { ARRANGEMENT_LABEL, CONSENT_TEXT, FUTURE_TEXT, UNPAID_TEXT, VOLUNTEER_QUESTION, isVolunteer, type CareerRole, type RolePage } from "@/lib/careers";

// One of #NotesApp's own roles, on Careers (/careers/{id}) or on NotesJob (/jobs/{id}): the same role, the same form and one list of
// applicants, whichever page someone applies on (lib/careers.ts ShowOn).
export default function RoleView({ role: r, page }: { role: CareerRole; page: RolePage }) {
  return (
    <>
      <PageHero eyebrow={page === "jobs" ? "NotesJob / #NotesApp" : `Careers / ${DEPT_LABEL[r.dept]}`} title={<>{r.title}</>} compact>
        <p>{r.summary}</p>
      </PageHero>
      <div className="mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.4fr,1fr]">
        <article>
          <p className="text-sm text-ink">{page === "jobs" ? `#NotesApp · ${DEPT_LABEL[r.dept]} · ` : ""}{r.location} · {r.hours} · {ARRANGEMENT_LABEL[r.arrangement]}{r.reportsTo ? ` · reports to ${r.reportsTo}` : ""}</p>
          {r.about && <p className="mt-6 whitespace-pre-wrap text-ink">{r.about}</p>}
          {r.responsibilities.length > 0 && (<><h2 className="mt-8 font-display text-2xl text-ink">What you&apos;ll do</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{r.responsibilities.map((x) => <li key={x}>{x}</li>)}</ul></>)}
          <h2 className="mt-8 font-display text-2xl text-ink">What we&apos;re looking for</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-ink">{r.requirements.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="mt-8 text-sm text-slate">{isVolunteer(r) ? UNPAID_TEXT : "Pay and any stock options are discussed at offer."} {page === "jobs" ? <Link href="/explore?tab=jobs" className="text-crimson underline">All jobs</Link> : <Link href="/careers" className="text-crimson underline">All open roles</Link>}</p>
        </article>
        <aside id="apply" className="card h-fit scroll-mt-20 p-6">
          <h2 className="font-display text-2xl text-ink">Apply</h2>
          <ApplyForm roleId={r.id} roleTitle={r.title} consentText={CONSENT_TEXT} futureText={FUTURE_TEXT} page={page} question={isVolunteer(r) ? VOLUNTEER_QUESTION : undefined} />
        </aside>
      </div>
    </>
  );
}
