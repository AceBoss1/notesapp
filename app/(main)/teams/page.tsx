import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import { nairaText, seatPacksConfig } from "@/lib/pricing";
import { loadLivePricing } from "@/lib/pricing-server";

export const metadata: Metadata = {
  title: "Team hub for organisations",
  description:
    "Included in every plan for organisations, on your plan's seats: each person's duties, your SOPs and policies with who has read them, attendance, performance reviews, payroll with PAYE, pension and NHF, and a compliance list with reminders.",
};

const LIVE = [
  { title: "Responsibilities", body: "Each person's job title, their duties and who they report to, written down where the whole team can see them." },
  { title: "SOPs and policies", body: "Write how a task is done and the rules you keep. Everyone reads and acknowledges them, and reads them again when you change the wording. You see who hasn't yet." },
  { title: "Attendance", body: "Clock in and clock out each day, with a note. You see who is in today and each person's days and hours for the month." },
  { title: "Performance reviews", body: "Rate each goal from 1 to 5 and write a summary. Share it when it's ready; the person reads it, acknowledges it and can reply." },
  { title: "Compliance", body: "Filings and renewals with a date, such as the CAC annual return or a remittance, that can repeat every month, quarter or year. The owner and the person looking after it get a bell a week before and if it's late." },
  { title: "Payroll and remittances", body: "Set each person's pay once. Each month PAYE, pension and NHF are worked out on the 2026 tax bands, payslips go to everyone on approval, and the remittances land on Compliance with their due dates." },
  { title: "Permissions", body: "The owner and admins run the hub. Everyone else sees the team, the SOPs and policies, and only their own attendance, reviews and payslips. Publishing, the store, HR and Business books are switched on person by person on Team." },
];

const INSIDE = [
  { title: "A work board", body: "Every task in one place: what is moving, what is stuck, and what is waiting on a decision. A plan for today and for the week, with the overdue work first." },
  { title: "Milestones with real numbers", body: "Set a goal such as a number of members or a sales target, and watch progress against it as it happens, without anyone updating a spreadsheet." },
  { title: "A morning summary", body: "Each person gets a short note, by email and in the bell, with what is due, what is blocked and what changed overnight." },
  { title: "A weekly review", body: "The week in numbers and in work, with a place to write what went well, what you learned and what next week is about. The focus lines can turn into next week's tasks." },
  { title: "Comments on every item", body: "Talk about a task where the task is, so the decision and the reason stay together." },
  { title: "Meetings and a team room", body: "Schedule a meeting, give it its own chat room, record the decisions and turn actions into tasks. A team room keeps the everyday conversation in one place." },
  { title: "Money and a staff library", body: "A money ledger with receipts, and bills and renewals with who pays them and by when, and a library for the handbook and staff files that shows who has read what." },
  { title: "Team messages", body: "A message hub for staff, with To, Cc, files and an optional email copy, next to the everyday team room." },
  { title: "Roles that fit the job", body: "People see what their job needs. Someone in customer care does not need to see payments, and finance does not need to see the support inbox." },
];

export const revalidate = 3600; // an hour (was a minute): prices are rebuilt at once when Admin → Pricing is saved (owner, 14 Dec 2026: fewer requests)

export default async function TeamsPage() {
  await loadLivePricing(); // seat pack prices as saved in Admin → Pricing
  const sp = seatPacksConfig();
  return (
    <>
      <PageHero eyebrow="Every plan for organisations · On your plan's seats" title={<>Team hub for organisations</>}>
        <p>Who does what, how it's done, who came in today, how each person is doing, what everyone is paid and what your organisation must file next, all next to the journals, bookings, store and books you already run on #NotesApp.</p>
      </PageHero>
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">

      <section className="mt-2" aria-labelledby="live">
        <h2 id="live" className="font-display text-2xl text-ink">What you get today</h2>
        <p className="mt-2 text-sm text-slate">
          It comes with every plan for organisations, with no charge per person, on the seats your plan has: the owner alone on Free Basic and Pro, four on
          Business (the owner and three team members) and as many as you agree with us on Enterprise. Open it from <Link href="/organisation/hub" className="text-crimson underline underline-offset-2">Organisation → Team hub</Link>.
        </p>
        <p className="mt-2 text-sm text-slate">
          Need more people? Add a seat pack on <Link href="/organisation/team" className="text-crimson underline underline-offset-2">Team</Link>, one price for the pack and never a charge per person:
          3 seats for {nairaText(sp.smallMonthlyKobo)}, 5 for {nairaText(sp.mediumMonthlyKobo)} or 9 for {nairaText(sp.largeMonthlyKobo)} a month, and a year costs 10 months. Business can add any of them, for 7, 9 or 13 seats in all;
          Free Basic and Pro can add the 3-seat pack, which also gives them a team of staff and admins. A pack adds the same number of staff seats to your Business books. <Link href="/help/team-seat-packs" className="text-crimson underline underline-offset-2">How seat packs work</Link>.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {LIVE.map((i) => (
            <div key={i.title} className="card p-6">
              <p className="font-ui text-base font-bold text-ink">{i.title}</p>
              <p className="mt-2 text-sm text-slate">{i.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12" aria-labelledby="inside">
        <h2 id="inside" className="font-display text-2xl text-ink">Still coming</h2>
        <p className="mt-2 text-sm text-slate">Our own team runs #NotesApp on a fuller version of the hub. These parts come to organisations next; until then they are for our staff only.</p>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {INSIDE.map((i) => (
            <div key={i.title} className="card p-6">
              <p className="font-ui text-base font-bold text-ink">{i.title}</p>
              <p className="mt-2 text-sm text-slate">{i.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12" aria-labelledby="who">
        <h2 id="who" className="font-display text-2xl text-ink">Seats and what's next</h2>
        <p className="mt-2 text-sm text-slate">
          Need more people than your plan's seats? Extra seats are coming as an optional add-on, priced per pack and never per person. Group chats, which anyone on #NotesApp can start, are already live, and team messaging builds on them.
        </p>
        <p className="mt-3 text-sm text-slate">
          Coming as paid add-ons for Business and Enterprise after internal testing: company finance tools (runway, acquisition cost, burn and revenue analytics, a cap table with vesting), an investor and partner data room, and advertising on LinkedIn from #NotesApp. See the <Link href="/roadmap" className="text-crimson underline underline-offset-2">roadmap</Link>.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/pricing" className="btn-primary">See plans and team seats</Link>
          <Link href="/roadmap" className="btn-ghost">Back to the roadmap</Link>
          <Link href="/organisation/hub" className="btn-ghost">Open the Team hub</Link>
        </div>
      </section>
    </div>
    </>
  );
}
