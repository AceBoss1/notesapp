// Your place on the emulator (lib/member-place-server.ts): the whole place is private in places/{uid}, only the shown part reaches
// users/{uid}.place, teens and children are cut back, and removing clears both. Run inside npm run test:place-server.
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/member-place-server");
  await db.doc("users/amaka").set({ username: "amaka" });
  await db.doc("users/teen1").set({ username: "teen1", teen: true });
  await db.doc("users/kid_1").set({ displayName: "Tobi", kid: true, teen: true });

  // State and country shown: the city stays private.
  await S.savePlace(db, "amaka", { country: "NG", state: "Lagos", city: "Ikeja", show: "state" });
  assert.deepEqual((await db.doc("users/amaka").get()).data()?.place, { country: "NG", state: "Lagos" });
  assert.equal((await db.doc("places/amaka").get()).data()?.city, "Ikeja");
  assert.equal((await S.getPlace(db, "amaka"))?.city, "Ikeja");

  // Nobody: nothing public, still saved for looking near.
  await S.savePlace(db, "amaka", { country: "NG", state: "Lagos", city: "Ikeja", show: "none" });
  assert.equal((await db.doc("users/amaka").get()).data()?.place, undefined);
  assert.equal((await S.getPlace(db, "amaka"))?.state, "Lagos");

  // Removing clears both.
  await S.savePlace(db, "amaka", { country: "" });
  assert.equal((await db.doc("places/amaka").get()).exists, false);
  assert.equal(await S.getPlace(db, "amaka"), null);

  // Teens: never public, no city.
  await S.savePlace(db, "teen1", { country: "NG", state: "Oyo", city: "Ibadan", show: "city" });
  assert.equal((await db.doc("users/teen1").get()).data()?.place, undefined);
  assert.deepEqual(await db.doc("places/teen1").get().then((d) => [d.data()?.city, d.data()?.show]), ["", "none"]);

  // Children: refused.
  await assert.rejects(S.savePlace(db, "kid_1", { country: "NG", state: "Lagos" }), /Children/);

  // Turning teen: the place is cut back.
  await S.savePlace(db, "amaka", { country: "NG", state: "Lagos", city: "Ikeja", show: "city" });
  await db.doc("users/amaka").set({ teen: true }, { merge: true });
  await S.trimPlace(db, "amaka");
  assert.equal((await db.doc("users/amaka").get()).data()?.place, undefined);
  assert.equal((await db.doc("places/amaka").get()).data()?.city, "");
  console.log("PLACE SERVER OK");
})().catch((e) => { console.error(e); process.exit(1); });
