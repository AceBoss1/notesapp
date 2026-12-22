"use client";

import Link from "@/components/IntentLink";
import { StaffHubPage, useStaffHub } from "@/components/admin/StaffHub";
import { Compliance, type HubParts } from "@/components/hub/HubParts";

// #NotesApp's own filings and renewals, each with a date and a person (lib/staff-hub-server.ts complianceView). Super admins, the Chief of
// Staff, Legal and Finance manage the list; anyone else sees what they look after. Reminders: the same cron as organisations'.
// What each regulated activity needs (the licences register) stays on /admin/traction.
type Data = Pick<HubParts, "manage" | "people" | "compliance"> & { me: string };

export default function StaffCompliancePage() {
  const hub = useStaffHub<Data>("compliance");
  const name = (uid: string) => hub.data?.people.find((p) => p.uid === uid)?.name ?? "Someone who has left";
  return (
    <StaffHubPage hub={hub}>
      {hub.data && <Compliance hub={hub.data} busy={hub.busy} act={hub.act} name={name} me={hub.data.me} nobody="Me" empty={hub.data.manage ? "Nothing on the list yet." : "You don't look after any filings."}
        intro={hub.data.manage
          ? <>Our own filings and renewals, each with a date and a person: the CAC annual return, PAYE and pension, a licence or a permit. The person gets a bell a week before and again if it&apos;s late. PAYE, pension and NHF come here from <Link href="/admin/team/payroll" className="text-crimson underline">Payroll</Link>.</>
          : <>The filings and renewals you look after. You get a bell a week before each one is due, and again if it&apos;s late.</>} />}
    </StaffHubPage>
  );
}
