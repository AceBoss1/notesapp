// Someone locked out and waiting for a code gets the sign-in article from Nana, and the article matches what the site does: links, never
// codes. Run: npm run test:nana → "ALL OK".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { builtInArticles } from "../../lib/kb-articles";
import { pickArticles } from "../../lib/nana-prompt";

const all = builtInArticles();
const first = (q: string) => pickArticles(all, [q])[0]?.slug;
for (const q of [
  "Notesapp has locked me out and I need to log in again. It says it will email me a code but the code never arrives",
  "I can't sign in",
  "the sign in code never came to my email",
  "I am locked out of my account",
]) assert.ok(pickArticles(all, [q]).some((a) => a.slug === "cant-sign-in"), `${q} → ${first(q)}`);
assert.match(all.find((a) => a.slug === "cant-sign-in")!.body, /never email a code/);

const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");
for (const p of ["components/LoginForm.tsx", "app/(main)/forgot-password/page.tsx"]) assert.match(read(p), /a link to tap, not a code/, p);
assert.match(read("app/api/admin/members/route.ts"), /sendEmail\(\{ \.\.\.m, priority: true \}\)/, "staff-sent links are never held for tomorrow");
console.log("ALL OK");
