"use client";

import { StaffHubPage } from "@/components/admin/StaffHub";
import CardTools from "@/components/cards/CardTools";
import StaffCardsTab from "@/components/cards/StaffCardsTab";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Staff cards for #NotesApp's own staff (lib/staff-hub-server.ts staffCardView): one design with the #NotesApp logo, each person's job title
// from People & duties, and everything a member can do with their card (components/cards/CardTools.tsx).
const API = { load: "/api/admin/staff-hub?view=cards", save: "/api/admin/staff-hub" };

export default function StaffCardsPage() {
  const { user, loading } = useAdminAuth();
  return (
    <StaffHubPage hub={{ user, loading, data: user, error: "", msg: "" }}>
      <StaffCardsTab user={user ?? null} org="" api={API} tools={(card, on) => <CardTools card={card} on={on} />}
        intro={<>Matching contact cards for our team: the #NotesApp logo, the job title from People &amp; duties, and each person&apos;s own photo and links. Each person turns theirs on, and it&apos;s then the card they share, print and hand out.</>} />
    </StaffHubPage>
  );
}
