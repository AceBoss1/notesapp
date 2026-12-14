"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";
import { CAPACITY_MAX } from "@/lib/events";

// Admin → Content → Events (lib/content-products.ts): members' and communities' events (lib/events.ts, docs/EVENTS_DISCOVER.md). Its one
// setting is how many invitations a plan sends a week, in Pricing → Event invitations.
export default function AdminEventsPage() {
  return (
    <ContentProductPage product="events" blurb="Events are members' and communities' gatherings, in person, online or both, free or ticketed, listed on Discover when public."
      settings={(user, access) => (
        <ProductSettings user={user} access={access}
          elsewhere={[
            { href: "/admin/pricing#event-invitations", label: "Pricing → Event invitations", note: "invitations and newsletters a week by plan, and the packs that add more (super admins)" },
            { href: "/admin/payments", label: "Payments", note: "ticket payments and refunds (Finance)" },
            { href: "/admin/content-checks", label: "Content checks", note: "AI checks on new events, and the review queue (Trust & safety)" },
          ]}
          facts={[{ label: "Largest capacity an event can set", value: CAPACITY_MAX.toLocaleString("en-GB") }]} />
      )} />
  );
}
