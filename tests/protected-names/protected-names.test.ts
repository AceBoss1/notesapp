// Run with:  npm run test:protected-names
// Company and public-body names refused in display names and usernames (lib/protected-names.ts), and the same test in firestore.rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { protectedNameIn, protectedNamesRegex, PROTECTED_NAMES } from "../../lib/protected-names";

// Caught, as a whole word, whatever the case or what separates it.
for (const name of ["DHL", "dhl", "DHL Express", "DHL-Express Nigeria", "dhl_delivery", "Official DHL", "GTBank Support", "EFCC Unit", "MTN Promo", "Paystack"]) {
  assert.ok(protectedNameIn(name), `${name} should be caught`);
}
assert.equal(protectedNameIn("dhl_delivery"), "dhl");
assert.equal(protectedNameIn("Access Bank Plc"), "access bank");
assert.equal(protectedNameIn("NotesApp Support"), "notesapp support");

// Not caught: ordinary names that only contain the letters, or share a word with a bank's name.
for (const name of ["Uba Chinedu", "Sterling Okafor", "Adhla", "dhlx", "Bukola Access", "Kuda Adebayo", "Ade", "Union Okoro", "D.H.L", "", "Firstborn"]) {
  assert.equal(protectedNameIn(name), null, `${name} should not be caught`);
}

// The list is lower case, letters, digits and single spaces only, so the rules' regular expression stays exact.
for (const n of PROTECTED_NAMES) assert.match(n, /^[a-z0-9]+( [a-z0-9]+)*$/, n);

// firestore.rules hold exactly the same list.
const rules = readFileSync("firestore.rules", "utf8");
assert.ok(rules.includes(`'(?s)${protectedNamesRegex()}'`), "firestore.rules protectedName() is out of date: copy protectedNamesRegex() into it");

// And the regular expression agrees with protectedNameIn (JavaScript's engine reads it the same way as RE2 here).
const re = new RegExp(`^${protectedNamesRegex()}$`, "s");
for (const name of ["DHL Express", "dhl_delivery", "Uba Chinedu", "D.H.L", "Access Bank Plc", "access", "gtbank", "my gtbank"]) {
  assert.equal(re.test(name.toLowerCase()), protectedNameIn(name) !== null, name);
}
console.log("protected names: ok");
