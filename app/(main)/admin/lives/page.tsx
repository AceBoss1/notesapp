"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";
import RecordingSettingsPanel from "@/components/admin/RecordingSettingsPanel";
import LivesNowPanel from "@/components/admin/LivesNowPanel";
import { hasDept } from "@/lib/admin-access";
import { LIVE_AHEAD_MAX_DAYS, LIVE_AHEAD_MIN_MS, LIVE_OPEN_EARLY_MS, LIVE_PRICE_MAX_KOBO, LIVE_PRICE_MIN_KOBO, LIVE_RESUME_MS } from "@/lib/live-tickets";

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

// Admin → Content → Notes Live (lib/content-products.ts): members' scheduled, ticketed lives (liveEvents, lib/live-tickets.ts). Its
// settings are the audio room ones it runs on (Admin → Limits → Audio rooms: paid lives, guests, Live mode), the plan switches for
// recording and replays, and live recording (its own panel and API, as on Admin → Limits).
export default function AdminLivesPage() {
  return (
    <ContentProductPage product="lives" blurb="Notes Live is members' own scheduled, ticketed lives: early bird, normal and late tickets, run in an audio room with video when the host turns it on."
      settings={(user, access) => (
        <ProductSettings user={user} access={access} limitGroups={["Audio rooms and live"]} roomGroups={["paid", "pop", "guests", "live", ""]}
          elsewhere={[
            { href: "/admin/recordings", label: "Live recordings", note: "every live recording, for safety review (Trust & safety)" },
            { href: "/admin/pricing#gifts", label: "Pricing → Gifts", note: "the commission on tickets (super admins)" },
            { href: "/admin/payments", label: "Payments", note: "ticket payments and refunds (Finance)" },
          ]}
          facts={[
            { label: "Ticket prices", value: `${naira(LIVE_PRICE_MIN_KOBO)} to ${naira(LIVE_PRICE_MAX_KOBO)}` },
            { label: "Scheduled at least", value: `${LIVE_AHEAD_MIN_MS / 60_000} minutes ahead, at most ${LIVE_AHEAD_MAX_DAYS} days` },
            { label: "The host can open the room early by", value: `${LIVE_OPEN_EARLY_MS / 60_000} minutes` },
            { label: "A live that dropped can be reopened for", value: `${LIVE_RESUME_MS / 60_000} minutes` },
          ]}>
          {(hasDept(access, "moderation") || hasDept(access, "product")) && <LivesNowPanel user={user} />}
          {hasDept(access, "product") && <div className="mt-6"><RecordingSettingsPanel user={user} /></div>}
        </ProductSettings>
      )} />
  );
}
