"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";
import { CUBE_AUDIO_MAX_BYTES, CUBE_COVER_MAX_BYTES, CUBE_DESCRIPTION_MAX, CUBE_MAX_SECONDS, CUBE_TAGS_MAX, CUBE_TITLE_MAX } from "@/lib/cube/types";

const mb = (b: number) => (b >= 1024 ** 3 ? `${b / 1024 ** 3} GB` : `${b / 1024 ** 2} MB`);

// Admin → Content → NotesCube (lib/content-products.ts): long-form video and audio channels (lib/cube/). NotesCube has no admin
// switches yet; what an upload may be is fixed in lib/cube/types.ts, shown here.
export default function AdminCubePage() {
  return (
    <ContentProductPage product="cube" blurb="NotesCube holds long-form videos and audio (podcasts, sermons, mixes) on members' channels, public, unlisted or private."
      settings={(user, access) => (
        <ProductSettings user={user} access={access}
          none="NotesCube has no admin switches yet. What an upload may be is fixed in the app, below."
          elsewhere={[
            { href: "/admin/stream", label: "Video storage", note: "tests the Cloudflare Stream connection NotesCube's videos play through, and clears out unused files (Product & tech)" },
            { href: "/admin/content-checks", label: "Content checks", note: "AI checks on new uploads and comments, and the review queue (Trust & safety)" },
          ]}
          facts={[
            { label: "Longest video or audio", value: `${CUBE_MAX_SECONDS / 3600} hours` },
            { label: "Largest audio file", value: mb(CUBE_AUDIO_MAX_BYTES) },
            { label: "Largest cover picture", value: mb(CUBE_COVER_MAX_BYTES) },
            { label: "Longest title", value: `${CUBE_TITLE_MAX} characters` },
            { label: "Longest description", value: `${CUBE_DESCRIPTION_MAX.toLocaleString("en-GB")} characters` },
            { label: "Tags per upload", value: `${CUBE_TAGS_MAX}` },
          ]} />
      )} />
  );
}
