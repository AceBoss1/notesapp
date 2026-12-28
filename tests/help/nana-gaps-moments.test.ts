// Nana and moments ("status" or "story" in other apps), with moments switched on as they are on the live site.
// The questions are ours, reworded, never what a member typed. Run: npm run test:nana → "ALL OK".
import assert from "node:assert/strict";

import { builtInArticles } from "../../lib/kb-articles";
import { pickArticles } from "../../lib/nana-prompt";
import { MOMENTS_LIVE } from "../../lib/moments-rules";

assert.ok(MOMENTS_LIVE, "run with NEXT_PUBLIC_MOMENTS_LIVE=true (npm run test:nana does)");
const all = builtInArticles();
for (const q of ["How do I post on my status?", "How do I put something on my status, not change my picture?", "How do I add a story?"]) {
  const got = pickArticles(all, [q]).map((a) => a.slug);
  assert.ok(got.includes("post-a-moment"), `${q} → ${got.join(", ")}`);
}
console.log("ALL OK");
