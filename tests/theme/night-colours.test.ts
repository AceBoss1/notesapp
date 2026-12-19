// Night colours (app/globals.css, "Day and Night"): the rules that keep words readable when the page turns maroon.
// Run: npm run test:theme
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const css = readFileSync(join(root, "app", "globals.css"), "utf8");

function* files(dir: string): Generator<string> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}
const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const luminance = (hex: string) => { const n = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.2126 * lin(n[0]) + 0.7152 * lin(n[1]) + 0.0722 * lin(n[2]); };

// 1. Every light background written out by hand (bg-[#FFF4D6], from-[#FFF6E0], bg-[#d8b45a]…) is on the Night list of light fills, so the
//    dark words chosen for it stay dark at Night instead of turning ivory on a pale box.
const missing = new Set<string>();
for (const dir of ["app", "components"]) {
  for (const f of files(join(root, dir))) {
    for (const m of readFileSync(f, "utf8").matchAll(/(?<![\w:-])((?:bg|from)-\[#([0-9a-fA-F]{6})\](?:\/(\d+))?)/g)) {
      const alpha = m[3] ? Number(m[3]) : 100;
      if (alpha < 70 || luminance(m[2]) < 0.3) continue;
      const token = m[1].toLowerCase();
      if (!css.includes(`[class~="${token}" i]`)) missing.add(`${token} (${f.slice(root.length + 1)})`);
    }
  }
}
assert.deepEqual([...missing], [], "add these light backgrounds to the Night list of light fills in app/globals.css");

// 2. The light rose for crimson words is set on the element that draws them and handed back inside it, so crimson buttons in a card with a
//    crimson edge stay crimson (Go live, 19 Dec 2026), and solid crimson fills never take it.
const rose = css.match(/html\[data-theme="night"\] :is\(\[class\*="text-crimson"\][^{]*\{\s*--c-crimson: 247 164 190;/);
assert.ok(rose, "the light rose rule is there");
assert.match(rose![0], /:not\(\[class~="bg-crimson"\], \[class~="bg-crimson-bright"\], \[class~="bg-crimson-deep"\], \.btn-primary\)/, "solid crimson fills keep crimson");
assert.match(css, /\[class\*="text-crimson"\][^{]*\) > :is\(:not\(:is\([^{]*\{\s*--c-crimson: 166 9 61;/, "the children of a rose element get crimson back");

// 3. Light panels made of the ivory around them, and frosted white chips, keep dark words.
assert.match(css, /\[class\*="text-paper"\] :is\(\.bg-paper, \.bg-paper :is\([^{]*\{\s*--c-ink: 26 18 16;/);
for (const t of ["bg-white/90", "bg-white/95", "from-white", "bg-amber-500"]) assert.ok(css.includes(`[class~="${t}"]`), `${t} is a light fill at Night`);

// 4. The Go live page's Stage choice sits on a light panel (StageModeChoice is drawn for light cards).
const live = readFileSync(join(root, "components", "lives", "ProfileLive.tsx"), "utf8");
assert.doesNotMatch(live, /bg-ink[^"]*"><p className="text-xs font-bold">Stage<\/p><StageModeChoice/, "no black box behind the Stage choice");

console.log("NIGHT COLOURS OK");
