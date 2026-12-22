"use client";

import { StaffHubPage, useStaffHub } from "@/components/admin/StaffHub";
import { Reviews, type HubParts } from "@/components/hub/HubParts";

// Performance reviews for #NotesApp's own staff (lib/staff-hub-server.ts reviewsView). A draft stays with super admins, the Chief of Staff
// and People & HR; once shared, the person reads it and acknowledges it. The company's weekly review is its own page (/admin/team/review).
type Data = Pick<HubParts, "manage" | "people" | "reviews" | "month"> & { me: string };

export default function StaffReviewsPage() {
  const hub = useStaffHub<Data>("reviews");
  const name = (uid: string) => hub.data?.people.find((p) => p.uid === uid)?.name ?? "Someone who has left";
  return (
    <StaffHubPage hub={hub}>
      {hub.data && (
        <>
          <Reviews hub={hub.data} busy={hub.busy} act={hub.act} name={name} me={hub.data.me} />
          <p className="mt-4 text-xs text-slate">Only the person reviewed and whoever manages reviews (super admins, the Chief of Staff and People &amp; HR) can see one. A draft stays hidden from the person until it&apos;s shared.</p>
        </>
      )}
    </StaffHubPage>
  );
}
