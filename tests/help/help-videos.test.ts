// Help videos (lib/help-videos.ts): each how-to video belongs to a built-in help article that exists, its .mp4 and poster are in
// public/help/videos, and Nana is told about it with the article, so she can send people to watch it.
// Run: npx -y tsx tests/help/help-videos.test.ts → "HELP VIDEOS OK".
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { HELP_VIDEOS, helpVideo } from "../../lib/help-videos";
import { builtInArticles } from "../../lib/kb-articles";
import { knowledgeBlock } from "../../lib/nana-prompt";

const articles = builtInArticles();
for (const slug of Object.keys(HELP_VIDEOS)) {
  const a = articles.find((x) => x.slug === slug);
  assert.ok(a, `no help article ${slug}`);
  const v = helpVideo(slug)!;
  for (const f of [v.src, v.poster]) {
    const p = join(process.cwd(), "public", f);
    assert.ok(existsSync(p), `missing ${p}`);
    assert.ok(statSync(p).size < 2_000_000, `${p} is too big for the repo`);
  }
  assert.match(knowledgeBlock([a!]), new RegExp(`Video: this page has a short video, "${v.title}"`));
}
assert.equal(helpVideo("no-such-article"), null);
assert.equal(helpVideo("constructor"), null);
const plain = articles.find((x) => !HELP_VIDEOS[x.slug])!;
assert.ok(!knowledgeBlock([plain]).includes("Video:"));
console.log("HELP VIDEOS OK");
