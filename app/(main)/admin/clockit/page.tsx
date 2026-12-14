"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";
import { FOLLOW_BOOST, HALF_LIFE_HOURS, POOL_SIZE } from "@/lib/clockit";
import { MEDIA_CAPTION_MAX, MEDIA_PICTURES_MAX, MEDIA_PINNED_MAX } from "@/lib/media-rules";
import { MEDIA_COMMENT_MAX } from "@/lib/media-comments";

// Admin → Content → ClockIt-Na (lib/content-products.ts): the short-video feed of Media videos (docs/CLOCKIT.md), with the Media picture
// posts that share its limits. Its settings are the Media rows of Admin → Limits and the Media watermark.
export default function AdminClockitPage() {
  return (
    <ContentProductPage product="clockit" blurb="👌 ClockIt-Na is the full-screen feed of Media videos: For you, Following and Trending. Media picture posts share its limits and watermark, so their numbers are here too."
      settings={(user, access) => (
        <ProductSettings user={user} access={access} limitGroups={["Media"]} watermark
          elsewhere={[
            { href: "/admin/stream", label: "Video storage", note: "tests the Cloudflare Stream connection every video plays through, and clears out unused files (Product & tech)" },
            { href: "/admin/content-checks", label: "Content checks", note: "AI checks on new Media posts and comments, and the review queue (Trust & safety)" },
            { href: "/admin/limits", label: "Re-marking older videos", note: "the job that puts the watermark on videos made before it, at the foot of Admin → Limits" },
          ]}
          facts={[
            { label: "For you and Trending choose from the newest ready videos", value: `${POOL_SIZE.toLocaleString("en-GB")}` },
            { label: "A video's place in For you halves every", value: `${HALF_LIFE_HOURS} hours` },
            { label: "Videos from creators you follow count", value: `${FOLLOW_BOOST}×` },
            { label: "Longest caption", value: `${MEDIA_CAPTION_MAX.toLocaleString("en-GB")} characters` },
            { label: "Longest comment", value: `${MEDIA_COMMENT_MAX} characters` },
            { label: "Pictures in one picture post", value: `${MEDIA_PICTURES_MAX}` },
            { label: "Pinned posts per creator", value: `${MEDIA_PINNED_MAX}` },
          ]} />
      )} />
  );
}
