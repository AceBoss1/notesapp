"use client";

import Link from "@/components/IntentLink";
import { StaffHubPage, useStaffHub } from "@/components/admin/StaffHub";
import { People, type HubMember, type HubParts } from "@/components/hub/HubParts";

// People & duties for #NotesApp's own staff (lib/staff-hub-server.ts peopleView): everyone's job title, duties and who they report to.
// Everyone on staff sees it; super admins, the Chief of Staff and People & HR change it. Job titles also go on staff cards.
type Data = Pick<HubParts, "manage" | "people" | "profiles">;
const tag = (p: HubMember) => [p.role, p.depts].filter(Boolean).join(", ");

export default function StaffPeoplePage() {
  const hub = useStaffHub<Data>("people");
  const name = (uid: string) => hub.data?.people.find((p) => p.uid === uid)?.name ?? "Someone who has left";
  return (
    <StaffHubPage hub={hub}>
      {hub.data && <People hub={hub.data} busy={hub.busy} act={hub.act} name={name} tag={tag}
        note={<>Everyone on staff sees this list, and job titles show on <Link href="/admin/team/cards" className="text-crimson underline">staff cards</Link>. What each person can open is set on Team access.</>} />}
    </StaffHubPage>
  );
}
