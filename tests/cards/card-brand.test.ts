// Staff card designs (lib/card-brand.ts): every accent keeps the white name, the gold role and the gold trim readable, and a design from
// a form is cleaned (an accent outside the palette is refused). Run: npm run test:cards → "CARD BRAND OK".
import assert from "node:assert/strict";
import { ACCENTS, CardDesignError, DEFAULT_DESIGN, TAGLINE_LEN, accentOf, cleanDesign, contrast, faceBackground, isAccent, rgb } from "../../lib/card-brand";

assert.equal(ACCENTS[0].id, "crimson", "#NotesApp crimson comes first and is the default");
assert.equal(DEFAULT_DESIGN.accent, "crimson");
assert.equal(new Set(ACCENTS.map((a) => a.id)).size, ACCENTS.length);
assert.ok(ACCENTS.length >= 5 && ACCENTS.length <= 8, "a small fixed palette");
for (const a of ACCENTS) {
  for (const bg of [a.deep, a.mid, a.bright]) {
    assert.ok(contrast("#FFFFFF", bg) >= 4.5, `${a.id}: white text on ${bg} is ${contrast("#FFFFFF", bg).toFixed(2)}`);
    assert.ok(contrast(a.light, bg) >= 3, `${a.id}: the role's gold on ${bg} is ${contrast(a.light, bg).toFixed(2)}`);
  }
  assert.ok(contrast(a.trim, a.deep) >= 3, `${a.id}: the gold trim on the deep corner`);
  assert.equal(a.trim, "#E2B659", `${a.id} keeps the #NotesApp gold`);
  assert.match(faceBackground(a), new RegExp(`${a.deep}.*${a.mid}.*${a.bright}`));
}
assert.equal(Math.round(contrast("#000000", "#FFFFFF")), 21);
assert.equal(rgb("#7A0328"), "rgb(122, 3, 40)");
assert.equal(accentOf("nope").id, "crimson");
assert.equal(accentOf("navy").label, "Navy");
assert.equal(isAccent("teal"), true); assert.equal(isAccent("#ff00ff"), false);

assert.deepEqual(cleanDesign({}), { accent: "crimson", tagline: "", showLogo: true });
assert.deepEqual(cleanDesign({ accent: "navy", tagline: "  Moving   Lagos \n forward ", showLogo: false }), { accent: "navy", tagline: "Moving Lagos forward", showLogo: false });
assert.throws(() => cleanDesign({ accent: "#ff00ff" }), CardDesignError);
assert.throws(() => cleanDesign({ accent: "red" }), /colours/);
assert.throws(() => cleanDesign({ tagline: "x".repeat(TAGLINE_LEN + 1) }), /characters/);
assert.equal(cleanDesign({ tagline: 42 }).tagline, "");
console.log("CARD BRAND OK");
