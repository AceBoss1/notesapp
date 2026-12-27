// Temporary: made-up creators and stories for the Valentine screenshots (emulators only). `seed.ts` hides the pages; `seed.ts on` shows them.
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) process.exit(1);
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore(); db.settings({ ignoreUndefinedProperties: true });
const face = (l: string, c: string) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${c}"/><text x="60" y="80" font-family="sans-serif" font-size="58" font-weight="700" fill="#fff" text-anchor="middle">${l}</text></svg>`).toString("base64")}`;
const now = Date.now(), DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString();
const V = (d: string) => `2027-02-${d}`; // the challenge's own days: the pages are drawn as on 12 February 2027
const CONT = ["v_tunde", "v_kunle", "v_ada", "v_bisi"];
(async () => {
  if (process.argv[2] === "on") { await db.doc("serverConfig/valentine").set({ shown: true, open: true, million: true, judges: ["judgeamina", "judgeobi", "judgesade"], show: { singer: "", roomId: "", contenders: CONT, champion: "" } }); process.exit(0); }
  if (process.argv[2] === "champion") { await db.doc("serverConfig/valentine").set({ show: { champion: "v_ada" } }, { merge: true }); await db.doc("users/v_ada").update({ fansChampion: "Valentine 2027" }); process.exit(0); }
  await db.doc("serverConfig/valentine").set({ shown: false, open: false });
  const b = db.batch(), auth = getAuth();
  const P: [string, string, string, string, string?][] = [["v_tunde", "tundetells", "Tunde", "#2b3a8c"], ["v_kunle", "kunlecooks", "Kunle", "#3d5a45"], ["v_ada", "adaeze", "Adaeze", "#a6093d", "ada"], ["v_bisi", "bisivlogs", "Bisi", "#8a4a1f"], ["v_judge", "judgeamina", "Amina", "#5c534e", "judge"],
    ["v_host1", "lovedidwhat", "Love did what?", "#7a0328", "host1"], ["v_host2", "lovelive", "Love did what?", "#7a0328", "host2"], ["v_fan", "kemi", "Kemi", "#b35c00", "fan"], ["v_boss", "boss", "Admin", "#5c534e", "boss"]];
  for (const [uid, u, n, c] of P) { b.set(db.doc(`users/${uid}`), { uid, username: u, displayName: n, avatar: face(n[0], c), bio: "", role: "reader", accountTier: "pro", createdAt: iso(now - 90 * DAY), suspended: false }); b.set(db.doc(`usernames/${u}`), { uid }); }
  // Where each creator stands. Adaeze is fourth of the rising creators, with one story in and two more ready to enter.
  const E = (uid: string, username: string, rising: boolean, n: [number, number, number, number], waiting = 0, held = 0) => b.set(db.doc(`valentineEntrants/${uid}`), { uid, username, enteredAt: V("06T10:00:00Z"), followersAtEntry: rising ? 120 : 2400, rising, watched: n[0], liked: n[1], commented: n[2], members: n[3], waiting, held, points: n[0] + n[1] + n[2] * 2 + n[3] * 25, reachedAt: V("10T10:00:00Z"), countedAt: V("12T08:00:00Z") });
  E("v_tunde", "tundetells", false, [260, 94, 49, 10], 4, 12); E("v_kunle", "kunlecooks", false, [231, 80, 30, 7], 2, 1); E("v_ada", "adaeze", true, [148, 51, 21, 6], 3, 2);
  E("v_bisi", "bisivlogs", true, [190, 60, 40, 7], 1); E("v_r1", "efemusic", true, [170, 66, 31, 6]); E("v_r2", "zaraskits", true, [165, 58, 27, 6]);
  for (let i = 0; i < 58; i++) E(`v_x${i}`, `creator${i}`, true, [90 - i, 20, 6, i % 4]);
  const S = (id: string, uid: string, username: string, title: string, tags: string[], marks: number[][] = [], status = "in") => b.set(db.doc(`valentineEntries/clockit_${id}`), { id: `clockit_${id}`, kind: "clockit", ref: id, uid, username, title, tags, at: V("06T10:00:00Z"), promisedAt: V("06T10:05:00Z"), status, keptGone: false, marks: Object.fromEntries(marks.map((m, i) => [`j${i}`, { story: m[0], honesty: m[1], use: m[2] }])) });
  S("s1", "v_ada", "adaeze", "I moved to Abuja for him. He forgot to tell his wife.", ["NaLoveDoAm"], [[37, 27, 22], [36, 28, 23]]); S("s2", "v_tunde", "tundetells", "She waited nine years. We married last month.", ["ForMyDayOnes", "NaMyPersonBeThis"], [[34, 26, 21]]); S("s3", "v_bisi", "bisivlogs", "I sold my phone to buy her a birthday cake", ["NaLoveDoAm"]);
  const post = (id: string, title: string, caption: string) => b.set(db.doc(`mediaPosts/${id}`), { ownerUid: "v_ada", ownerUsername: "adaeze", kind: "video", audience: "everyone", status: "ready", title, caption, createdAt: V("11T10:00:00Z") });
  post("p1", "I learnt to drive so I could leave him", "It took three weeks. #NaLoveDoAm"); post("p2", "My best friend paid my rent for a year", "She never told anyone. #ForMyDayOnes");
  b.set(db.doc("valentineRequests/r1"), { id: "r1", entry: "clockit_s1", entryTitle: "I moved to Abuja for him. He forgot to tell his wife.", ownerUid: "v_ada", ownerUsername: "adaeze", name: "Example person", contact: "person@example.com", why: "I'm the wife in this story. People at work know it's me from the street she names.", at: V("12T07:00:00Z"), dueAt: V("13T07:00:00Z"), status: "open" });
  // The closing show's live, once for the phone and once for the computer, with two contenders on stage.
  for (const [id, uid, u] of [["val_phone", "v_host1", "lovedidwhat"], ["val_desktop", "v_host2", "lovelive"]]) {
    const in_ = (n: string, c: string) => ({ name: n, avatar: face(n[0], c), at: iso(now - 9e5), seen: iso(now + DAY) });
    b.set(db.doc(`communityRooms/${id}`), { cid: "", communityName: "", title: "Love did what? Live", hostUid: uid, hostName: "Love did what?", hostBooks: false, speakers: ["v_ada", "v_bisi"], hands: {}, joined: { [uid]: in_("Love did what?", "#7a0328"), v_ada: in_("Adaeze", "#a6093d"), v_bisi: in_("Bisi", "#8a4a1f") },
      status: "live", mode: "p2p", format: "taps", countedAt: iso(now + DAY), chatSlow: 0, published: {}, videoOn: {}, handInfo: {}, stageVideo: true, createdAt: iso(now - 20 * 60_000), peak: 640, listening: 612, likes: 1804, stageMode: "approve", mods: {}, invites: {}, micMuted: {}, poster: "",
      profile: { audience: "everyone", hostUsername: u, gifts: true, notified: true, guests: true, clockit: true } });
  }
  await b.commit();
  for (const [uid, , n, , e] of P) if (e) { await auth.createUser({ uid, email: `${e}@demo.notesapp`, password: "demo-password-1", displayName: n, emailVerified: true }); if (e === "boss") await auth.setCustomUserClaims(uid, { admin: true, adminRole: "super" }); }
  console.log("seeded valentine"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
