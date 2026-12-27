// Temporary: made-up lives for the screenshots (emulators only).
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) process.exit(1);
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore(); db.settings({ ignoreUndefinedProperties: true });
const svg = (s: string) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const face = (l: string, c: string) => svg(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${c}"/><text x="60" y="80" font-family="sans-serif" font-size="58" font-weight="700" fill="#fff" text-anchor="middle">${l}</text></svg>`);
const poster = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="780" height="1688" viewBox="0 0 390 844"><rect width="390" height="844" fill="#2b0812"/><path d="M60,0 L190,620 L10,620Z" fill="#4a1020"/><path d="M330,0 L400,620 L200,620Z" fill="#4a1020"/><g transform="translate(0,-122)"><ellipse cx="200" cy="640" rx="230" ry="46" fill="#5c1428"/><path d="M96,640 C98,500 130,432 200,432 C270,432 302,500 306,640Z" fill="#b3123f"/><rect x="180" y="392" width="40" height="56" rx="18" fill="#6b3a22"/><ellipse cx="200" cy="346" rx="52" ry="62" fill="#7c4529"/><path d="M140,352 C132,270 168,250 202,250 C240,250 270,274 260,354 C254,318 236,300 200,300 C164,300 148,318 140,352Z" fill="#160a0a"/><path d="M282,610 L236,420" stroke="#7c4529" stroke-width="30" stroke-linecap="round"/><rect x="216" y="372" width="22" height="58" rx="10" fill="#1b1b1f" transform="rotate(-16 227 400)"/><circle cx="220" cy="374" r="15" fill="#d9d9de"/></g></svg>`);
const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), DAY = 86_400_000;
const HOSTS = [
  { id: "live_tobi", uid: "h_tobi", u: "tobilaughs", n: "Tobi Laughs", c: "#b35c00", cat: "Comedy", title: "Things Lagos landlords say", pts: 6210, w: 1610 },
  { id: "live_zainab", uid: "h_zainab", u: "zainabtalks", n: "Zainab Talks", c: "#2b3a8c", cat: "Faith", title: "Sunday reflections", pts: 5340, w: 1322 },
  { id: "live_ada", uid: "h_ada", u: "adasings", n: "Ada Sings", c: "#7a0328", cat: "Music", st: "Lagos", title: "Sunday night requests", pts: 4860, w: 1240 },
  { id: "live_efe", uid: "h_efe", u: "mamaefe", n: "Mama Efe", c: "#3d5a45", cat: "Food", st: "Lagos", title: "Cooking ofada with me", pts: 132, w: 18 },
  { id: "live_chidi", uid: "h_chidi", u: "chidiplays", n: "Chidi Plays", c: "#5c534e", cat: "Gaming", title: "Road to division one", pts: 3905, w: 980 },
  { id: "live_kola", uid: "h_kola", u: "djkola", n: "DJ Kola", c: "#a6093d", cat: "Music", st: "Lagos", title: "Afrobeats set", pts: 2480, w: 610 },
  { id: "live_ife", uid: "h_ife", u: "ifestrings", n: "Ife Strings", c: "#8a4a1f", cat: "Music", title: "Violin covers", pts: 1115, w: 240 },
];
const FANS: [string, string, string, number, string?][] = [["f_kemi", "Kemi", "#7a0328", 1420, "vvip"], ["f_uche", "Uche", "#2b3a8c", 990, "vip"], ["f_bola", "Bola", "#3d5a45", 640, "premium"], ["f_zara", "Zara", "#a6093d", 312], ["f_femi", "Femi", "#5c534e", 268], ["f_ike", "Ike", "#8a4a1f", 240], ["f_halima", "Halima", "#2b3a8c", 197], ["f_sade", "Sade", "#b35c00", 170], ["f_musa", "Musa", "#3d5a45", 141], ["f_tari", "Tari", "#7a0328", 107], ["u_reader", "Demo Reader", "#5c534e", 86]];
(async () => {
  const b = db.batch(), auth = getAuth(), soon = iso(now + DAY);
  for (const h of HOSTS) {
    b.set(db.doc(`users/${h.uid}`), { uid: h.uid, username: h.u, displayName: h.n, avatar: face(h.n[0], h.c), bio: "", role: "reader", accountTier: "pro", createdAt: iso(now - 90 * DAY), suspended: false }); b.set(db.doc(`usernames/${h.u}`), { uid: h.uid });
    b.set(db.doc(`communityRooms/${h.id}`), {
      cid: "", communityName: "", title: h.title, hostUid: h.uid, hostName: h.n, hostBooks: false, speakers: [], hands: {}, joined: { [h.uid]: { name: h.n, avatar: face(h.n[0], h.c), at: iso(now - 42 * 60_000), seen: soon } }, status: "live", mode: ["live_kola", "live_ife"].includes(h.id) ? "p2p" : "relay", countedAt: soon, chatSlow: 0, published: {}, videoOn: {}, handInfo: {}, stageVideo: false, createdAt: iso(now - 42 * 60_000), peak: h.w,
      listening: h.w, likes: 742, stageMode: "approve", mods: {}, invites: {}, micMuted: {}, poster: h.id === "live_ada" ? poster : face(h.n[0], h.c),
      profile: { audience: "everyone", hostUsername: h.u, gifts: true, notified: true, guests: true, clockit: true, category: h.cat, ...(h.st ? { state: h.st } : {}) },
    });
    b.set(db.doc(`liveScores/${h.id}`), { points: h.pts, people: Math.min(h.w, 400), at: now + DAY, parts: { comments: Math.round(h.pts * .33), taps: Math.round(h.pts * .29), gifts: Math.round(h.pts * .17), reactions: Math.round(h.pts * .11), shares: Math.round(h.pts * .1) } });
  }
  // DJ Kola's counters too, since their heartbeat adds them up (the host's own view): the same points every minute, for the next hour.
  const m0 = Math.floor(now / 60_000), by: Record<string, Record<string, object>> = {};
  for (let m = m0 - 10; m < m0 + 60; m++) (by[`${Math.floor(m / 10)}_0`] ??= {})[String(m)] = { comments: 82, taps: 72, gifts: 41, reactions: 28, shares: 25 };
  for (const l of ["live_kola", "live_ife"]) for (const [id, d] of Object.entries(by)) b.set(db.doc(`communityRooms/${l}/popShards/${id}`), d);
  for (const [l, n] of [["live_kola", 212], ["live_ife", 60]] as const) for (let i = 0; i < n; i++) b.set(db.doc(`communityRooms/${l}/pop/p${i}`), { w: "full", wAt: now, last: now, act: now + 3_600_000 });
  b.set(db.doc("serverConfig/rooms"), { overrides: { relayListeners: 10_000 } });
  await b.commit();
  const c = db.batch();
  for (const [uid, n, col, pts, tier] of FANS) {
    if (uid !== "u_reader") c.set(db.doc(`users/${uid}`), { uid, username: n.toLowerCase(), displayName: n, avatar: face(n[0], col), role: "reader", accountTier: "standard", createdAt: iso(now - 60 * DAY), suspended: false });
    for (const coll of ["clockitFanScores", "fanScores"]) c.set(db.doc(`${coll}/h_ada_${uid}`), { creatorUid: "h_ada", fanUid: uid, points: pts, day: "2026-12-27", dayCounts: {}, updatedAt: iso(now) });
    if (tier) c.set(db.doc(`subscriptions/${uid}_adasings`), { subscriberUid: uid, username: "adasings", tier, status: "active", currentPeriodEnd: iso(now + 20 * DAY) });
  }
  c.set(db.doc("clockitFanSeeds/h_ada"), { at: iso(now), gifts: 0 });
  const chat: [string, string, string, string?][] = [["f_kemi", "Kemi", "that high note, Ada!"], ["f_uche", "Uche", "watching from Enugu"], ["", "", "@bola gifted @adasings a Jollof Plate 🎁", "gift"], ["f_zara", "Zara", "sing the next one for Lagos"]];
  chat.forEach(([from, name, text, ev], i) => c.set(db.doc(`communityRooms/live_ada/chat/c${i}`), { from, name, avatar: "", text, at: iso(now - (60 - i) * 1000), ...(ev ? { ev } : {}) }));
  c.set(db.doc("liveRanking/top"), { id: "live_tobi", since: now, at: now + DAY, held: { live_tobi: now }, checks: {} });
  await c.commit();
for (const [uid, email, displayName] of [["h_kola", "kola", "DJ Kola"], ["h_ife", "ife", "Ife Strings"], ["f_tari", "tari", "Tari"]]) await auth.createUser({ uid, email: `${email}@demo.notesapp`, password: "demo-password-1", displayName, emailVerified: true }).catch(() => {});
  console.log("seeded lives"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
