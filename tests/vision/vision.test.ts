// The Vision model: who may see it, the cap table the owner enters, and the ownership maths. Every figure here is made up.
import assert from "node:assert/strict";
import { SCENARIOS, applyGates, cleanCapTable, fullyDiluted, issuedShares, personFor, planPct, runModel, type Company } from "../../lib/vision";
import { VisionError, saveCapTable, visionFor } from "../../lib/vision-server";

const near = (a: number, b: number, m?: string) => assert.ok(Math.abs(a - b) < 1e-9, m ?? `${a} is not ${b}`);
const raw = { asOf: "2026-01-31", shares: { emmanuel: "600", emmanuela: "300", pearl: "100" }, authorized: "2,000", plan: 250 };

// Access: the owner, or an email the owner listed. A name or username never opens it.
assert.equal(personFor({ owner: true, email: "o@x.com" }), "emmanuel");
assert.equal(personFor({ email: "P@x.com" }, "", { pearl: "p@x.com" }), "pearl");
assert.equal(personFor({ email: "e@x.com" }, "emmanuela=e@x.com"), "emmanuela");
assert.equal(personFor({ email: "e@x.com" }, "emmanuel=e@x.com,someone=e@x.com"), null, "the list can't make anyone the owner");
assert.equal(personFor({ email: "" }, "pearl=", { pearl: "" }), null);
assert.equal(personFor({ email: "z@x.com", name: "Pearl", username: "emmanuela" } as { email: string }), null);

// The cap table.
const cap = cleanCapTable(raw);
assert.deepEqual([issuedShares(cap), fullyDiluted(cap), planPct(cap)], [1000, 1250, 20]);
for (const bad of [null, {}, { ...raw, asOf: "31 Jan" }, { ...raw, authorized: 999 }, { ...raw, plan: -1 }, { ...raw, plan: "" }, { ...raw, shares: { emmanuel: 1.5, emmanuela: 0, pearl: 0 } }, { ...raw, shares: { emmanuel: 0, emmanuela: 0, pearl: 0 } }])
  assert.throws(() => cleanCapTable(bad), Error);

// Every stage adds up to the whole company, starting from the real split.
for (const s of SCENARIOS) for (const poolAt of ["formation", "preA", "none"] as const) {
  const c: Company = { ...s.company, pool: planPct(cap), poolAt, classB: [true, false, false] };
  const m = runModel(cap, applyGates(c, s.business.users, true).company);
  assert.deepEqual(m.snaps[0].v.slice(0, 4), [0.6, 0.3, 0.1, 0]);
  if (poolAt === "formation") [0.48, 0.24, 0.08, 0.2].forEach((x, i) => near(m.snaps[1].v[i], x));
  for (const x of m.snaps) { near(x.v.reduce((a, b) => a + b, 0), 1, `${s.key} ${x.name} ownership`); near(x.vote.reduce((a, b) => a + b, 0), 1, `${s.key} ${x.name} votes`); }
}

// The server: only the owner saves, only the founders read, and only the owner sees the emails.
(async () => {
  let doc: Record<string, unknown> | undefined;
  const db = { doc: (p: string) => { assert.equal(p, "visionCapTable/current"); return { get: async () => ({ data: () => doc }), set: async (d: Record<string, unknown>) => { doc = d; } }; } } as never;
  const owner = { uid: "o", email: "o@x.com", owner: true }, pearl = { uid: "p", email: "p@x.com", owner: false }, staff = { uid: "s", email: "s@x.com", owner: false };
  assert.equal((await visionFor(db, owner))?.cap, null);
  assert.equal(await visionFor(db, pearl), null);
  await assert.rejects(saveCapTable(db, pearl, { cap: raw }), (e) => e instanceof VisionError && e.status === 403);
  await assert.rejects(saveCapTable(db, owner, { cap: raw, emails: { pearl: "nope" } }), VisionError);
  await assert.rejects(saveCapTable(db, owner, { cap: raw, emails: { pearl: "a@x.com", emmanuela: "A@x.com" } }), VisionError);
  assert.equal(doc, undefined);
  await saveCapTable(db, owner, { cap: raw, emails: { pearl: " P@x.com " } });
  const seen = await visionFor(db, pearl, "emmanuel");
  assert.deepEqual([seen?.viewer, seen?.canSwitch, seen?.people, seen?.cap, seen?.emails], ["pearl", false, [], cap, undefined]);
  assert.equal((await visionFor(db, owner, "emmanuela"))?.viewer, "emmanuela");
  assert.deepEqual((await visionFor(db, owner))?.emails, { pearl: "p@x.com" });
  assert.equal(await visionFor(db, staff), null);
  console.log("ALL OK");
})().catch((e) => { console.error(e); process.exit(1); });
