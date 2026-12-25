// Our products' logos in the frame (lib/brand-icons.ts): each one is a brand in lib/brands.ts with the same small picture, both its files
// exist, and the places that belong to a product find it (the sidebar, phone tabs, account menu and Explore use brandIconForHref).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BRANDS } from "../../lib/brands";
import { BRAND_HREFS, BRAND_ICONS, brandIcon, brandIconForHref } from "../../lib/brand-icons";

for (const i of BRAND_ICONS) {
  const b = BRANDS.find((x) => x.slug === i.slug);
  assert.ok(b, `${i.slug} is a brand`);
  assert.equal(i.full, b!.emoji.src, `${i.slug}: the full logo is the brand's emoji picture`);
  for (const f of [i.full, i.line]) assert.ok(existsSync(`public${f}`), `${i.slug}: ${f} exists`);
}
for (const [href, slug] of Object.entries(BRAND_HREFS)) assert.ok(brandIcon(slug), `${href} → ${slug} has a logo`);
assert.equal(brandIconForHref("/shop")?.slug, "notes-market");
assert.equal(brandIconForHref("/academy/some-course")?.slug, "notes-academy");
assert.equal(brandIconForHref("/lives/start")?.slug, "notes-live");
assert.equal(brandIconForHref("/messages?to=ada")?.slug, "noteschat");
assert.equal(brandIconForHref("/journals"), undefined, "plain places keep their line icons");
assert.equal(brandIconForHref("/shopping"), undefined, "only the product's own pages");
console.log("BRAND ICONS OK");
