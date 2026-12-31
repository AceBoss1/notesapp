import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { deleteReview } from "./reviews-server";
import { removeDomain } from "./domains";
import { eraseAuthLinks } from "./social-auth-server";
import { growthDocsFor } from "./growth-server";
import { eraseCardContacts } from "./card-contacts-server";
import { eraseSeen } from "./account-signals-server";

// Server-only. A member's data rights under the Nigeria Data Protection Act: get a copy of what we
// hold about them (export) and have their account erased (deletion). Money records are different:
// payments, payouts and orders are kept (anonymised) because tax and dispute rules require it.
const clean = (data: FirebaseFirestore.DocumentData) => {
  const { expireAt, ...rest } = data;
  void expireAt;
  return rest;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = { id: string } & Record<string, any>;
async function docs(db: Firestore, col: string, field: string, uid: string, limit = 1000): Promise<Row[]> {
  const snap = await db.collection(col).where(field, "==", uid).limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...clean(d.data()) }));
}

// Everything we hold that is about this person, in one JSON-able object.
export async function collectExport(db: Firestore, uid: string, email: string) {
  const profile = (await db.doc(`users/${uid}`).get()).data();
  const username = profile?.username as string | undefined;
  const comments = await db.collectionGroup("comments").where("authorUid", "==", uid).limit(1000).get();
  const payout = (await db.doc(`payoutAccounts/${uid}`).get()).data();
  // Other people's personal details (a seller's customers) are left out of what a seller receives.
  const strip = <T extends Record<string, unknown>>(rows: T[], keys: string[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
  return {
    exportedAt: new Date().toISOString(),
    account: { uid, email, ...(profile ? clean(profile) : {}) },
    notes: await docs(db, "notes", "authorUid", uid),
    comments: comments.docs.map((d) => ({ id: d.id, ...clean(d.data()) })),
    following: await docs(db, "follows", "followerUid", uid),
    wallet: (await db.doc(`wallets/${uid}`).get()).data() ?? null,
    paymentPhone: (await db.doc(`paymentContacts/${uid}`).get()).data()?.phone ?? null, // the phone you gave for CardTap top-ups (never public)
    walletActivity: await docs(db, "walletTx", "uid", uid),
    notesLife: { player: (await db.doc(`lifePlayers/${uid}`).get()).data() ?? null, save: (await db.doc(`lifeSaves/${uid}`).get()).data() ?? null, statement: await docs(db, "lifeTx", "uid", uid) },
    followers: username ? strip(await docs(db, "follows", "username", username), ["followerUid"]).length : 0,
    notifications: await docs(db, "notifications", "recipientUid", uid, 500),
    bookingsAsClient: await docs(db, "bookings", "clientUid", uid),
    bookingsAsPublisher: strip(await docs(db, "bookings", "publisherUid", uid), ["clientEmail", "clientUid"]),
    payments: strip(await docs(db, "payments", "uid", uid), ["email"]),
    earnings: await docs(db, "ledger", "publisherUid", uid),
    subscriptions: await docs(db, "subscriptions", "subscriberUid", uid),
    storeItems: await docs(db, "storeItems", "ownerUid", uid),
    savedItems: await docs(db, "storeFavorites", "uid", uid), // items you saved with the heart
    storeReviews: await docs(db, "storeReviews", "uid", uid), // reviews you wrote
    recommendationsWritten: await docs(db, "recommendations", "authorUid", uid),
    recommendationsReceived: await docs(db, "recommendations", "subjectUid", uid),
    storeOrdersAsBuyer: await docs(db, "storeOrders", "buyerUid", uid),
    storeOrdersAsSeller: strip(await docs(db, "storeOrders", "sellerUid", uid), ["address", "buyerEmail", "buyerUid"]),
    digitalPurchases: await docs(db, "digitalPurchases", "buyerUid", uid),
    digitalSales: strip(await docs(db, "digitalPurchases", "sellerUid", uid), ["buyerEmail", "buyerUid"]),
    merchOrders: await docs(db, "merchOrders", "uid", uid),
    adCampaigns: await docs(db, "adCampaigns", "uid", uid),
    boosts: await docs(db, "boosts", "publisherUid", uid),
    giftsSent: await docs(db, "gifts", "fromUid", uid),
    giftsReceived: await docs(db, "gifts", "toUid", uid),
    teamMemberships: await docs(db, "orgMembers", "memberUid", uid),
    badgeApplication: (await db.doc(`badgeRequests/${uid}`).get()).data() ?? null,
    publisherSettings: (await db.doc(`publisherSettings/${uid}`).get()).data() ?? null,
    bookingLink: (await db.doc(`bookingLinks/${uid}`).get()).data() ?? null, // your Book a call link (lib/book-call.ts)
    peopleMet: (await db.collection(`cardContacts/${uid}/met`).get()).docs.map((d) => d.data()), // exchanged on a digital card (lib/card-contacts.ts)
    contactCardCounts: await docs(db, "cardStats", "uid", uid), // your card's daily opens, saves and exchanges
    showTeams: strip(await docs(db, "studioCrew", "uid", uid), ["code"]), // the shows' teams you joined: your place, device and planned stops (lib/studio-crew.ts)
    electionReporter: (await db.doc(`electionReporters/${uid}`).get()).data() ?? null, // your identity check for the election reporter's badge: a pass or a fail
    showMoments: strip(await docs(db, "studioMoments", "by", uid), ["hostUid"]), // moments you saved in the studio (lib/studio-moments.ts)
    showAirTime: strip(await docs(db, "studioAir", "uid", uid), []), // your minutes on air as a standby guest in someone's show
    showLinks: strip(await docs(db, "studioCrewLinks", "hostUid", uid), ["code"]), // the private links you made for your own shows
    volunteerPack: await db.doc(`volunteerPacks/${uid}`).get().then((d) => { const p = d.data(); return p?.openedAt ? { openedAt: p.openedAt, parts: p.parts ?? {} } : null; }), // the volunteers' appreciation pack (lib/field-reporting-server.ts)
    electionObserver: (await db.doc(`electionObservers/${uid}`).get()).data() ?? null, // enrolling to report the election (lib/election-observers.ts)
    viewingCentre: (await db.doc(`viewingCentres/${uid}`).get()).data() ?? null, // a viewing centre you signed up (lib/viewing-centres.ts)
    videoUploads: await docs(db, "videoUploads", "uid", uid),
    workPosts: await docs(db, "workPosts", "ownerUid", uid), // your new-job posts (lib/work-posts.ts)
    workComments: (await db.collectionGroup("workComments").where("uid", "==", uid).limit(1000).get()).docs.map((d) => ({ ...clean(d.data()), id: d.id })), // what you wrote on others'
    moments: await docs(db, "moments", "ownerUid", uid), // only the ones still live; expired ones are already gone
    messagesSent: await sentMessages(db, uid), // direct messages and group messages you wrote
    socialAccounts: await socialAccountsOf(db, uid), // LinkedIn / X accounts you connected (never the access tokens)
    signInLinks: await docs(db, "authLinks", "uid", uid), // Google and LinkedIn accounts you sign in with (lib/social-auth-server.ts)
    jobApplications: strip(await docs(db, "jobApplications", "uid", uid), ["hrReadAt", "hrReadBy"]), // Notes Jobs: the jobs you applied for (lib/jobs-server.ts); the firm's read stamp stays with the firm
    jobSettings: (await db.doc(`jobSeekers/${uid}`).get()).data() ?? null, // "I need a job" and your city
    jobsPosted: await docs(db, "jobs", "orgUid", uid), // an organisation's jobs
    applicationMessages: await docs(db, "appReplies", "applicantUid", uid), // the conversations on your job applications (lib/app-replies-server.ts)
    interviews: await docs(db, "interviews", "applicantUid", uid), // your job interview bookings (lib/interviews-server.ts)
    signInLog: await docs(db, "authAudit", "uid", uid), // when sign-in methods were linked or unlinked
    nanaChats: await docs(db, "nanaChats", "uid", uid), // your conversations with Nana AI
    aiConnection: await aiConnectionOf(db, uid), // whether you connected your own AI account (never the key)
    apiKeys: strip(await docs(db, "apiKeys", "uid", uid), ["hash"]),
    webhookEndpoints: strip(await docs(db, "webhookEndpoints", "uid", uid), ["secret"]),
    customDomains: await docs(db, "customDomains", "uid", uid),
    payoutAccount: payout ? { bankName: payout.bankName, accountName: payout.accountName, accountLast4: payout.accountLast4 } : null,
  };
}

// The messages this person wrote (not what others wrote to them).
async function sentMessages(db: Firestore, uid: string) {
  const convs = await db.collection("conversations").where("participants", "array-contains", uid).limit(200).get();
  const out: Row[] = [];
  for (const c of convs.docs) {
    const msgs = await c.ref.collection("messages").where("from", "==", uid).limit(1000).get();
    for (const m of msgs.docs) out.push({ id: m.id, conversationId: c.id, ...clean(m.data()) });
  }
  return out;
}

// Connected LinkedIn / X accounts and what we posted to them for this person. The saved tokens are never included.
async function aiConnectionOf(db: Firestore, uid: string) {
  const d = (await db.doc(`aiConnections/${uid}`).get()).data();
  return d ? { provider: d.provider, last4: d.last4, connectedAt: d.createdAt } : null;
}
async function socialAccountsOf(db: Firestore, uid: string) {
  const conns = await Promise.all(["linkedin", "x"].map((p) => db.doc(`socialConnections/${uid}_${p}`).get()));
  return {
    connections: conns.filter((c) => c.exists).map((c) => { const d = c.data()!; return { provider: d.provider, name: d.name, handle: d.handle || null, connectedAt: d.connectedAt, expiresAt: d.expiresAt }; }),
    posts: await docs(db, "socialPosts", "uid", uid),
  };
}

const OPEN_STORE = ["paid", "dispatched", "delivered", "disputed"];
const OPEN_MERCH = ["preordered", "printed", "shipped"];

// Reasons the account can't be deleted yet, in plain language. Empty = fine to delete.
export async function deletionBlockers(db: Firestore, uid: string, opts: { isAdmin?: boolean } = {}): Promise<string[]> {
  const out: string[] = [];
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (opts.isAdmin) out.push("This is an admin account — ask another admin to remove admin access first.");

  const unpaid = (await docs(db, "ledger", "publisherUid", uid)).filter((l) => ["held", "disputed", "transferring"].includes(String(l.status)));
  if (unpaid.length) out.push(`${unpaid.length} earning${unpaid.length === 1 ? "" : "s"} haven't been paid out yet. They are paid automatically after their hold; delete once they have.`);

  const openOrders = [...(await docs(db, "storeOrders", "sellerUid", uid)), ...(await docs(db, "storeOrders", "buyerUid", uid))].filter((o) => OPEN_STORE.includes(String(o.status)));
  if (openOrders.length) out.push(`${openOrders.length} store order${openOrders.length === 1 ? " is" : "s are"} still open (not yet confirmed or resolved).`);
  const openMerch = (await docs(db, "merchOrders", "uid", uid)).filter((o) => OPEN_MERCH.includes(String(o.status)));
  if (openMerch.length) out.push(`${openMerch.length} merch order${openMerch.length === 1 ? " hasn't" : "s haven't"} been delivered yet.`);

  const now = Date.now();
  const upcoming = [...(await docs(db, "bookings", "clientUid", uid)), ...(await docs(db, "bookings", "publisherUid", uid))].filter((b) => b.status === "confirmed" && new Date(String(b.startsAt)).getTime() > now);
  if (upcoming.length) out.push(`${upcoming.length} upcoming session${upcoming.length === 1 ? "" : "s"} — cancel them first (refunds follow the booking policy).`);

  const plans = await Promise.all(["tierSubscriptions", "badgeSubscriptions", "goldSubscriptions"].map((c) => db.doc(`${c}/${uid}`).get()));
  const activePlans = plans.filter((p) => p.exists && p.data()?.status === "active");
  const activeSubs = (await docs(db, "subscriptions", "subscriberUid", uid)).filter((s) => s.status === "active");
  if (activePlans.length || activeSubs.length) out.push("You have active paid plans or subscriptions — cancel them first so you're not billed again.");

  const wallet = (await db.doc(`wallets/${uid}`).get()).data();
  if (Number(wallet?.creditKobo) > 0) out.push(`You have ₦${(Number(wallet!.creditKobo) / 100).toLocaleString("en-NG")} of NotesApp Credit left. Spend it first, or contact us to have unspent top-ups refunded to your card (Bonus Credits can't be refunded).`);
  const ads = (await docs(db, "adCampaigns", "uid", uid)).filter((c) => ["in_review", "live"].includes(String(c.status)));
  if (ads.length) out.push("An ad campaign is still running or in review.");
  const boosts = (await docs(db, "boosts", "publisherUid", uid)).filter((b) => b.status === "active" && new Date(String(b.endsAt)).getTime() > now);
  if (boosts.length) out.push("A paid boost is still running.");

  const coWritten = (await docs(db, "notes", "authorUid", uid)).filter((n) => Array.isArray(n.coAuthorUids) && n.coAuthorUids.length > 0);
  if (coWritten.length) out.push(`${coWritten.length} post${coWritten.length === 1 ? " has" : "s have"} co-authors — remove the co-authors first (a post shared with other people can't be erased with you).`);

  // Members would be left in a community nobody could run or delete (lib/community-owner-server.ts).
  const run = await docs(db, "communities", "ownerUid", uid);
  if (run.length) out.push(`You own ${run.length === 1 ? `the community ${String(run[0].name ?? "")}` : `${run.length} communities`}. Hand ${run.length === 1 ? "it" : "each one"} to another member or delete it first, in its Admin tab.`);

  if (u?.accountKind === "organisation") {
    const members = await db.collection("orgMembers").where("orgUid", "==", uid).limit(1).get();
    if (!members.empty) out.push("Your organisation still has team members — remove them first.");
  }
  return out;
}

async function deleteAll(db: Firestore, refs: FirebaseFirestore.DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}
async function updateAll(db: Firestore, snaps: FirebaseFirestore.QueryDocumentSnapshot[], data: Record<string, unknown>) {
  for (let i = 0; i < snaps.length; i += 400) {
    const batch = db.batch();
    snaps.slice(i, i + 400).forEach((s) => batch.update(s.ref, data));
    await batch.commit();
  }
}

const GONE = "[deleted]";
const ANON_ADDRESS = (city: unknown, state: unknown) => ({ fullName: GONE, phone: "", street: "", city: city ?? "", state: state ?? "" });

// Erases the account's personal data. Run deletionBlockers() first. Returns counts for the log.
// The caller removes the Firebase Authentication user afterwards.
export async function eraseAccount(db: Firestore, uid: string, deleteFile: (key: string) => Promise<void> = async () => {}, deleteMedia: (key: string) => Promise<void> = async () => {}) {
  const counts: Record<string, number> = {};
  const u = (await db.doc(`users/${uid}`).get()).data();
  const username = u?.username as string | undefined;

  // --- content and relationships: deleted ---
  await db.doc(`places/${uid}`).delete(); // their saved place (lib/member-place.ts)
  const notes = await db.collection("notes").where("authorUid", "==", uid).get();
  // Videos on their posts (and uploads never attached to a post) live in the media bucket: remove the files too.
  const uploads = await db.collection("videoUploads").where("uid", "==", uid).get();
  const videoKeys = new Set<string>([...notes.docs.map((n) => n.data().videoKey as string | undefined), ...uploads.docs.map((u) => u.data().key as string | undefined)].filter((k): k is string => !!k));
  for (const k of Array.from(videoKeys)) await deleteMedia(k).catch(() => {});
  await deleteAll(db, uploads.docs.map((d) => d.ref));
  counts.videos = videoKeys.size;
  for (const n of notes.docs) await db.recursiveDelete(n.ref); // includes the post's own comments and likes
  counts.notes = notes.size;
  const comments = await db.collectionGroup("comments").where("authorUid", "==", uid).get();
  await deleteAll(db, comments.docs.map((d) => d.ref));
  counts.comments = comments.size;

  // Moments (and anyone's reshares of them) go with their files. Messages: the ones this person wrote are deleted; a thread
  // nobody else wrote in goes entirely, and one the other member wrote in stays for them, without the deleted member's words.
  const moments = await db.collection("moments").where("ownerUid", "==", uid).get();
  let momentCount = 0;
  for (const m of moments.docs) {
    const d = m.data();
    const reshares = await db.collection("moments").where("resharedFrom.rootMomentId", "==", m.id).get();
    for (const r of reshares.docs) await db.recursiveDelete(r.ref);
    if (d.ownsMedia && !d.reported) for (const k of [d.imageKey, d.videoKey, d.audioKey]) {
      if (!k) continue;
      // A moment's video on Cloudflare Stream (v0.143.0) is "stream:<uid>".
      if (String(k).startsWith("stream:")) { const { deleteVideo, streamConfigured } = await import("./stream"); if (streamConfigured()) await deleteVideo(String(k).slice(7)).catch(() => {}); }
      else await deleteMedia(String(k)).catch(() => {});
    }
    await db.recursiveDelete(m.ref);
    momentCount++;
  }
  counts.moments = momentCount;
  // Media (lib/media-server.ts): their posts, the pictures in the bucket and the videos on Cloudflare Stream, and their usage and settings.
  const media = await db.collection("mediaPosts").where("ownerUid", "==", uid).get();
  for (const m of media.docs) {
    const d = m.data();
    for (const p of (d.pictures as { key: string; cleanKey?: string }[] | undefined) ?? []) { await deleteMedia(String(p.key)).catch(() => {}); if (p.cleanKey) await deleteMedia(String(p.cleanKey)).catch(() => {}); }
    if (d.video?.streamUid) {
      const { deleteVideo, streamConfigured } = await import("./stream");
      if (streamConfigured()) await deleteVideo(String(d.video.streamUid)).catch(() => {});
    }
    await db.recursiveDelete(m.ref);
  }
  // New-job posts, and their likes and comments on other people's (lib/work-posts-server.ts).
  counts.workPosts = await (await import("./work-posts-server")).eraseWorkPosts(db, uid);
  // Their NotesApp mark profiles on Stream (lib/media-mark-server.ts), then the record of them.
  if ((await db.doc(`mediaWatermarks/${uid}`).get()).exists) {
    const { streamConfigured, deleteWatermarkProfile } = await import("./stream");
    const { dropMarkProfiles } = await import("./media-mark-server");
    if (streamConfigured()) await dropMarkProfiles(db, uid, { dropWatermark: deleteWatermarkProfile }).catch(() => {});
    await db.doc(`mediaWatermarks/${uid}`).delete().catch(() => {});
  }
  // Their comments on other people's Media posts and ClockIt-Na videos (lib/media-comments-server.ts), and each post's count.
  const mediaComments = await db.collectionGroup("mediaComments").where("uid", "==", uid).get();
  for (const c of mediaComments.docs) {
    const post = c.ref.parent.parent;
    if (post && c.data().removed !== true) await post.update({ commentsCount: FieldValue.increment(-1) }).catch(() => {});
  }
  await deleteAll(db, mediaComments.docs.map((d) => d.ref));
  await deleteAll(db, ["mediaUsage", "mediaSettings", "clockitPrefs"].map((c) => db.doc(`${c}/${uid}`)));
  counts.media = media.size;
  // The Valentine creator challenge (lib/valentine-server.ts): their entries and counts.
  await (await import("./valentine-server")).dropValentine(db, uid).catch((e) => console.error("[account] valentine", e));
  // Passkeys: the account's sign-in keys go with it (lib/passkeys-server.ts).
  const passkeys = await db.collection("passkeys").where("uid", "==", uid).get();
  await deleteAll(db, passkeys.docs.map((d) => d.ref));
  counts.passkeys = passkeys.size;
  // Google and LinkedIn sign-in links and their log (lib/social-auth-server.ts).
  counts.authLinks = await eraseAuthLinks(db, uid);
  // The phone given for CardTap top-ups (lib/cardtap-topup-server.ts).
  await db.doc(`paymentContacts/${uid}`).delete().catch(() => {});
  // Notes Jobs (lib/jobs-server.ts): your applications, settings and invitations; an organisation's jobs and the applications to them.
  const jobRefs = [
    ...(await db.collection("jobApplications").where("uid", "==", uid).get()).docs.map((d) => d.ref),
    ...(await db.collection("jobInvites").where("uid", "==", uid).get()).docs.map((d) => d.ref),
    ...(await db.collection("jobApplications").where("orgUid", "==", uid).get()).docs.map((d) => d.ref),
    ...(await db.collection("jobs").where("orgUid", "==", uid).get()).docs.map((d) => d.ref),
    ...(await db.collection("appReplies").where("applicantUid", "==", uid).get()).docs.map((d) => d.ref), // conversations on your applications
    ...(await db.collection("appReplies").where("orgUid", "==", uid).get()).docs.map((d) => d.ref), // and on an organisation's
    ...(await db.collection("interviews").where("applicantUid", "==", uid).get()).docs.map((d) => d.ref), // interview bookings
    ...(await db.collection("interviews").where("orgUid", "==", uid).get()).docs.map((d) => d.ref),
    ...(await db.collection("shortlistRuns").where("orgUid", "==", uid).get()).docs.map((d) => d.ref), // an organisation's shortlists and its month's count
    ...(await db.collection("shortlistUsage").where("orgUid", "==", uid).get()).docs.map((d) => d.ref),
    db.doc(`jobSeekers/${uid}`),
  ];
  await deleteAll(db, jobRefs);
  counts.jobs = jobRefs.length - 1;
  const convs = await db.collection("conversations").where("participants", "array-contains", uid).get();
  for (const c of convs.docs) {
    const mine = await c.ref.collection("messages").where("from", "==", uid).get();
    for (const m of mine.docs) for (const f of (m.data().attachments as { key: string }[] | undefined) ?? []) await deleteFile(String(f.key)).catch(() => {}); // files they sent
    await deleteAll(db, mine.docs.map((d) => d.ref));
    const last = await c.ref.collection("messages").orderBy("createdAt", "desc").limit(1).get();
    // A group goes on without them: they leave it (another member becomes admin if they were the only one), and it is deleted only when nobody is left.
    if (c.data().kind === "group") {
      const g = c.data();
      const left = (g.participants as string[]).filter((p) => p !== uid);
      if (!left.length) { await db.recursiveDelete(c.ref); continue; }
      const admins = ((g.adminUids as string[] | undefined) ?? []).filter((a) => a !== uid);
      const l = last.empty ? null : last.docs[0].data();
      await c.ref.update({
        participants: left, adminUids: admins.length ? admins : [left[0]], [`unread.${uid}`]: FieldValue.delete(), [`readMarker.${uid}`]: FieldValue.delete(),
        ...(l ? { lastMessage: { from: l.from, text: String(l.text || "📎").slice(0, 120), at: l.createdAt }, lastMessageAt: l.createdAt } : { lastMessage: FieldValue.delete() }),
      });
      continue;
    }
    if (last.empty) await db.recursiveDelete(c.ref);
    else { const l = last.docs[0].data(); await c.ref.update({ lastMessage: { from: l.from, text: String(l.text || "📎").slice(0, 120), at: l.createdAt }, lastMessageAt: l.createdAt }); }
  }
  counts.conversations = convs.size;
  const usage = await db.collection("momentUsage").where("uid", "==", uid).get();
  await deleteAll(db, usage.docs.map((d) => d.ref));

  const items = await db.collection("storeItems").where("ownerUid", "==", uid).get();
  for (const it of items.docs) {
    const f = (await db.doc(`storeFiles/${it.id}`).get()).data();
    if (f?.key) await deleteFile(String(f.key)).catch(() => {});
    await db.doc(`storeFiles/${it.id}`).delete();
  }
  await deleteAll(db, items.docs.map((d) => d.ref));
  counts.storeItems = items.size;

  const own = async (col: string, field: string, value: string) => (await db.collection(col).where(field, "==", value).get()).docs;
  for (const d of await own("customDomains", "uid", uid)) await removeDomain(d.id).catch(() => {});
  const toDelete = [
    ...(await own("follows", "followerUid", uid)),
    ...(username ? await own("follows", "username", username) : []),
    ...(await own("notifications", "recipientUid", uid)),
    ...(await own("mediaCommentLikes", "uid", uid)), // comments they liked on ClockIt-Na
    ...(await own("stockWatches", "uid", uid)),
    ...(await own("storeFavorites", "uid", uid)), // what you saved
    ...(await own("storeFavorites", "ownerUid", uid)), // saves of your own items
    ...(await own("storeStats", "ownerUid", uid)), // views and save counts of your items
    ...(await db.doc(`viewTotals/${uid}`).get().then((d) => (d.exists ? [d] : []))), // your total views (lib/view-totals-server.ts)
    ...(await own("orgMembers", "memberUid", uid)),
    ...(await own("orgInvites", "inviteeUid", uid)),
    ...(await own("apiKeys", "uid", uid)),
    ...(await own("webhookEndpoints", "uid", uid)),
    ...(await own("webhookDeliveries", "uid", uid)),
    ...(await own("recommendations", "authorUid", uid)), // recommendations you wrote
    ...(await own("recommendations", "subjectUid", uid)), // and the ones written about you
    ...(await own("customDomains", "uid", uid)),
    ...(await own("socialPosts", "uid", uid)), // what we posted to their LinkedIn / X
    ...(await own("socialStates", "uid", uid)),
    ...(await own("nanaChats", "uid", uid)), // chats with Nana AI while signed in
    ...(await own("walletTx", "uid", uid)),
    ...(await own("lifeTx", "uid", uid)), // Notes Life: the Notesville Naira statement, the player, the save and its restore points
    ...(await own("lifeSavePoints", "uid", uid)),
    ...(await Promise.all([`lifePlayers/${uid}`, `lifeSaves/${uid}`, `lifePresence/${uid}`].map((x) => db.doc(x).get()))).filter((d) => d.exists), // their wallet statement (the payments behind it are kept, anonymised, below)
    ...(await db.doc(`wallets/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the wallet itself (empty by now: see deletionBlockers)
    ...(await own("messageRequests", "from", uid)), // edit/delete requests waiting for consent
    ...(await db.doc(`chatPins/${uid}`).get().then((d) => (d.exists ? [d] : []))), // pinned chats
    ...(await own("calls", "callerUid", uid)), // call records (who, voice or video, when, how long); the line in the conversation goes with the messages
    ...(await own("calls", "calleeUid", uid)),
    ...(await db.doc(`groupCreates/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the last group they started (stops a double tap making two)
    ...(await db.doc(`granolaConnections/${uid}`).get().then((d) => (d.exists ? [d] : []))), // a connected Granola account (encrypted tokens)
    ...(await db.doc(`aiConnections/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the encrypted key of a connected AI account
    // My Cycle (lib/cycle-server.ts eraseCycle): her check-ins, settings, answer, notes and private chat with Nana, all of it.
    ...(await own("cycleLogs", "uid", uid)),
    ...(await Promise.all([`cycleProfiles/${uid}`, `cycleNotes/${uid}`, `cycleChats/${uid}`].map((x) => db.doc(x).get()))).filter((d) => d.exists),
    // Notes Planner (lib/planner-server.ts erasePlanner): the interview, the plan, ticks, reviews and choices, all of it.
    ...(await own("plannerDays", "uid", uid)),
    ...(await own("plannerReviews", "uid", uid)),
    ...(await db.doc(`plannerPlans/${uid}`).get().then((d) => (d.exists ? [d] : []))),
    ...(await db.doc(`siteSetups/${uid}`).get().then((d) => (d.exists ? [d] : []))), // Nana sets up your site: answers, draft, the site before
    // A Media Studio Pro show's team (lib/studio-crew-server.ts): their place in others' teams, and their own team, links and groups.
    ...(await own("studioCrew", "uid", uid)),
    ...(await own("studioCrew", "hostUid", uid)),
    ...(await own("studioAir", "uid", uid)),
    ...(await own("studioMoments", "by", uid)),
    ...(await own("studioMoments", "hostUid", uid)),
    ...(await db.doc(`studioQuiet/${uid}`).get().then((d) => (d.exists ? [d] : []))),
    ...(await own("studioAir", "hostUid", uid)),
    ...(await own("studioCrewLinks", "hostUid", uid)),
    ...(await db.doc(`electionReporters/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the election reporter's badge (lib/election-badge-server.ts)
    ...(await db.doc(`studioCrewGroups/${uid}`).get().then((d) => (d.exists ? [d] : []))),
    ...(await db.doc(`electionObservers/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the election observers' portal
    ...(await own("electionObserversLog", "uid", uid)),
    ...(await Promise.all(["viewingCentres", "viewingTurns"].map((c) => db.doc(`${c}/${uid}`).get()))).filter((d) => d.exists), // viewing centres; the people who went on air there keep their own link to be taken out
    ...(await own("viewingCentresLog", "uid", uid)),
    ...(await db.doc(`volunteerPacks/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the volunteers' appreciation pack; its phone fingerprint stays until the pack closes
    ...(await db.doc(`bookingLinks/${uid}`).get().then((d) => (d.exists ? [d] : []))), // the Book a call link (lib/book-call.ts)
    ...(await Promise.all(["linkedin", "x"].map((p) => db.doc(`socialConnections/${uid}_${p}`).get()))).filter((d) => d.exists), // their saved access tokens
  ];
  for (const r of await own("storeReviews", "uid", uid)) await deleteReview(db, uid, r.id).catch(() => {}); // takes the stars off the item totals too
  // The files of the moments they saved, and of those saved in their own shows (lib/studio-moments-server.ts).
  for (const d of toDelete) if (d.ref.parent.id === "studioMoments" && d.get("url")) { const k = String(d.get("url")); await deleteMedia(k.slice(k.indexOf("/studio/") + 1)).catch(() => {}); }
  await deleteAll(db, toDelete.map((d) => d.ref));
  counts.relationships = toDelete.length;
  await deleteAll(db, ["badgeRequests", "suspensions", "tierSubscriptions", "badgeSubscriptions", "goldSubscriptions", "payoutAccounts", "publisherSettings", "presence"].map((c) => db.doc(`${c}/${uid}`)));
  counts.relationships += await eraseCardContacts(db, uid); // People I've met (both sides) and the card's counts (lib/card-contacts-server.ts)
  await deleteAll(db, growthDocsFor(db, uid)); // growth measurement: the channel that brought them, first values and returns
  await eraseSeen(db, uid); // the scrambled devices and sign-up network (lib/account-signals-server.ts)

  // --- money and order records: kept for tax and disputes, with the personal details removed ---
  await updateAll(db, await own("payments", "uid", uid), { email: GONE });
  await updateAll(db, await own("bookings", "clientUid", uid), { clientEmail: GONE });
  for (const o of await own("storeOrders", "buyerUid", uid)) await o.ref.update({ buyerEmail: GONE, address: ANON_ADDRESS(o.data().address?.city, o.data().address?.state) });
  for (const o of await own("merchOrders", "uid", uid)) await o.ref.update({ email: GONE, address: ANON_ADDRESS(o.data().address?.city, o.data().address?.state) });
  await updateAll(db, await own("digitalPurchases", "buyerUid", uid), { buyerEmail: GONE });
  await updateAll(db, await own("adCampaigns", "uid", uid), { email: GONE });
  await updateAll(db, await own("parcels", "buyerUid", uid), { buyerPhoneLast4: "" });

  // --- identity: free the username, remove the profile ---
  if (username) await db.doc(`usernames/${username}`).delete();
  await db.doc(`users/${uid}`).delete();
  return counts;
}
