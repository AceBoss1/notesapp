"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";
import DramaSeedsCard from "@/components/admin/DramaSeedsCard";
import { DRAMA_IMAGES_PER_DAY, DRAMA_LIMITS, DRAMA_SEASONS_MAX, DRAMA_VIDEO_MAX_SECONDS } from "@/lib/drama";
import { DEFAULT_EPISODE_PRICE_KOBO, DRAMA_AD_SHARE, DRAMA_CREATOR_SHARE, DRAMA_PARTS, PART_DISCOUNT } from "@/lib/drama-unlock";

const pct = (n: number) => `${Math.round(n * 100)}%`;

// Admin → NotesDrama (owner, 14 Dec 2026: "So it can host general analytics as well as settings... same with other content products").
// One page per content product under Content (components/admin/ContentProductPage.tsx): Analytics, then Settings (NotesDrama has no
// admin switches yet, so the rules fixed in lib/drama.ts and lib/drama-unlock.ts are listed), then Seeds (components/admin/
// DramaSeedsCard.tsx, lib/drama-seeds.ts: long dramas loaded as one show in seasons), which shows only for super admins and the owner.
export default function AdminDramaPage() {
  return (
    <ContentProductPage product="drama" blurb="NotesDrama holds members' audio and picture dramas in episodes and seasons, written with Nana or pasted in, free in part and unlocked with ads or Credit."
      settings={(user, access) => (
        <ProductSettings user={user} access={access}
          none="NotesDrama has no admin switches yet. Its rules are fixed in the app, below; each creator sets their own episode and part prices."
          elsewhere={[
            { href: "/admin/ad-share", label: "Ad share", note: "the monthly NotesDrama statements for unlock ads, reviewed and paid there (Finance)" },
          ]}
          facts={[
            { label: "Creator's share of each paid unlock", value: pct(DRAMA_CREATOR_SHARE) },
            { label: "Creator's share of unlock ads", value: `${pct(DRAMA_AD_SHARE)} unless changed under Ads and earnings below` },
            { label: "Episode price until the creator sets one", value: `₦${(DEFAULT_EPISODE_PRICE_KOBO / 100).toLocaleString("en-GB")}` },
            { label: "A whole part costs", value: `${pct(PART_DISCOUNT)} of its episodes bought one by one` },
            { label: "Parts a series is split into", value: `${DRAMA_PARTS} (the first is free)` },
            { label: "Episodes a season, at most", value: `${DRAMA_LIMITS.episodes}` },
            { label: "Seasons a show, at most", value: `${DRAMA_SEASONS_MAX}` },
            { label: "Longest video episode", value: `${DRAMA_VIDEO_MAX_SECONDS / 60} minutes` },
            { label: "Scene pictures a member can draw a day", value: `${DRAMA_IMAGES_PER_DAY}` },
          ]} />
      )}>
      {(user) => <DramaSeedsCard user={user} />}
    </ContentProductPage>
  );
}
