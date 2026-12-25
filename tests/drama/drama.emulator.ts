// NotesDrama against the Firestore emulator: paying to unlock from NotesApp Credit and Bonus Credits (Bonus first), the creator's
// share into their wallet, the inviter's referral earning, refusals (short wallet, own series, already open), and the Nana story rule
// (agreeing before Nana writes). Run: npm run test:drama-server → "DRAMA SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { computeDramaAdShares, countView, createSeries, deleteSeries, dramaAdInviterEarning, dramaAuthor, dramaAnalytics, dramaOverview, develop, drawEpisodeCover, imageDone, imageStart, myList, paidUnlock, recordProgress, removeMedia, saveSeries, setInList, setSeason, listPublished, listMine, watchSeries, watchedAd, dramaAuthorByUsername, getSeries, type MediaDeps } from "../../lib/drama-server";
import { addDramaComment, dramaComments, dramaReactionSummary, reactToDrama, removeDramaComment, type DramaViewer } from "../../lib/drama-reactions-server";
import { setContentCheckDeps } from "../../lib/content-checks-server";
import { episodeListenSeconds } from "../../lib/drama-voice";
import { answerHandover, myHandovers, offerHandover } from "../../lib/drama-handover-server";
import { dramaCard } from "../../lib/share-targets";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp, why?: string) => assert.rejects(p, (e: Error) => re.test(e.message), why);
const now = new Date("2026-12-02T10:00:00Z");
const later = new Date("2027-06-01T00:00:00Z").toISOString();

async function main() {
  await db.doc("users/u_inv").set({ username: "inviter" });
  await db.doc("referrals/u_cre").set({ uid: "u_cre", referredBy: "u_inv", referredByUsername: "inviter", referredAt: "2026-11-20T00:00:00Z" });
  await db.doc("wallets/u_buy").set({ creditKobo: 500_00, bonusLots: [{ id: "lot1", kobo: 100_00, expiresAt: later, source: "topup" }] });
  const episodes = Array.from({ length: 12 }, (_, i) => ({ title: `Ep ${i + 1}`, hook: "Then.", scenes: [{ setting: "Lagos", action: "Rain.", lines: [{ who: "KEMI", text: "Who is there?" }] }] }));
  await db.doc("dramaSeries/s1").set({
    title: "Jollof Wars", logline: "Two caterers.", genre: "comedy", language: "en", characters: [], episodes, ownerUid: "u_cre", ownerName: "Tobi",
    idea: "", assist: "none", status: "published", source: "story", createdAt: now.toISOString(), updatedAt: now.toISOString(), publishedAt: now.toISOString(),
  });

  // Episode 3 (part 2), ₦100 by default: all from the ₦100 of Bonus Credits.
  const a = await paidUnlock(db, "u_buy", "s1", { episode: 2 }, now);
  assert.deepEqual(a.paid, { kobo: 100_00, creditKobo: 0, bonusKobo: 100_00 });
  assert.equal(a.access[2].state, "open"); assert.equal(a.series.episodes[2].scenes.length, 1, "the unlocked episode comes with its scenes");
  let buyer = (await db.doc("wallets/u_buy").get()).data()!;
  assert.equal(buyer.creditKobo, 500_00); assert.equal(buyer.bonusLots.length, 0);
  let creator = (await db.doc("wallets/u_cre").get()).data()!;
  assert.equal(creator.creditKobo, 0); assert.equal(creator.bonusLots[0].kobo, 60_00, "a Bonus Credits payment pays the creator in Bonus Credits");
  assert.equal((await db.collection("referralEarnings").where("uid", "==", "u_inv").get()).size, 0, "nothing for the inviter from Bonus Credits");

  // The rest of part 2 (episode 4 only now): ₦100 of credit → ₦60 credit to the creator, ₦6 held for the inviter.
  const b = await paidUnlock(db, "u_buy", "s1", { part: 1 }, new Date(now.getTime() + 1000));
  assert.deepEqual(b.paid, { kobo: 100_00, creditKobo: 100_00, bonusKobo: 0 });
  assert.equal(b.access[3].state, "open");
  buyer = (await db.doc("wallets/u_buy").get()).data()!; assert.equal(buyer.creditKobo, 400_00);
  creator = (await db.doc("wallets/u_cre").get()).data()!; assert.equal(creator.creditKobo, 60_00);
  const earned = (await db.collection("referralEarnings").where("uid", "==", "u_inv").get()).docs.map((d) => d.data());
  assert.equal(earned.length, 1); assert.equal(earned[0].kobo, 6_00); assert.equal(earned[0].source, "drama"); assert.equal(earned[0].status, "held");
  assert.equal((await db.collection("dramaSales").where("seriesId", "==", "s1").get()).size, 2);
  assert.equal((await db.collection("walletTx").where("uid", "==", "u_cre").get()).size, 2, "the creator's statement shows both");

  // Refusals.
  await rejects(paidUnlock(db, "u_buy", "s1", { part: 1 }, now), /already unlocked/);
  await rejects(paidUnlock(db, "u_cre", "s1", { episode: 5 }, now), /your series/);
  await rejects(paidUnlock(db, "u_poor", "s1", { episode: 5 }, now), /Not enough in your wallet/);
  await rejects(paidUnlock(db, "u_buy", "s1", {}, now), /Choose an episode/);
  assert.equal((await db.doc("wallets/u_cre").get()).data()!.creditKobo, 60_00, "a refused unlock pays nobody");

  // Ad-unlocks: each finished unlock ad counts for the creator; the month's ad share gives them 60% at the month's revenue per view.
  await db.doc("users/u_cre").set({ username: "tobi" }, { merge: true });
  const w1 = await watchedAd(db, "u_ad", "s1", 2, now);
  assert.equal(w1.access[2].state, "open", "one ad opens a part 2 episode");
  await watchedAd(db, "u_ad", "s1", 3, new Date(now.getTime() + 10_000));
  await watchedAd(db, "u_ad", "s1", 3, new Date(now.getTime() + 20_000)); // already open: not counted again
  const views = (await db.collection("dramaAdViews").where("ownerUid", "==", "u_cre").get()).docs.map((d) => d.data());
  assert.equal(views.length, 1); assert.equal(views[0].month, "2026-12");
  const counted = Number(views[0].views);
  assert.equal(counted, 2, "two finished unlock ads, the repeat not counted");
  assert.equal(views[0].bySeries.s1, 2);
  const item = (await db.doc("adItemStats/drama_s1").get()).data()!; // the series' own count, for Ad share in analytics (lib/ad-earnings.ts)
  assert.equal(item.kind, "drama"); assert.equal(item.ownerUid, "u_cre"); assert.equal(item.impressions, 2); assert.equal(item.days["20261202"].impressions, 2);
  const r = await computeDramaAdShares(db, "2026-12", 50, now.toISOString()); // ₦0.50 a view
  assert.equal(r.statements, 1);
  const st = (await db.doc("adShareStatements/2026-12_u_cre_drama").get()).data()!;
  assert.equal(st.kind, "drama"); assert.equal(st.rate, 0.6); assert.equal(st.impressions, counted);
  assert.equal(st.shareKobo, Math.floor(Math.floor(counted * 50) * 0.6)); assert.equal(st.status, "pending_review");
  // The inviter gets 10% of the creator's share, on top of it (NotesApp's part), once the statement is approved.
  assert.equal(st.inviterUid, "u_inv"); assert.equal(st.inviterKobo, Math.floor(st.shareKobo * 0.1));
  const ie = dramaAdInviterEarning(st as Parameters<typeof dramaAdInviterEarning>[0], now)!;
  assert.equal(ie.id, "dramaad_2026-12_u_cre_drama"); assert.equal(ie.kobo, st.inviterKobo); assert.equal(ie.uid, "u_inv"); assert.equal(ie.status, "held");
  assert.equal(dramaAdInviterEarning({ ...st, inviterUid: undefined } as Parameters<typeof dramaAdInviterEarning>[0], now), null);
  await db.doc("adShareStatements/2026-12_u_cre_drama").update({ status: "approved" });
  await computeDramaAdShares(db, "2026-12", 80, now.toISOString());
  assert.equal((await db.doc("adShareStatements/2026-12_u_cre_drama").get()).data()!.rpmKobo, 50, "a decided statement isn't redone");

  // The Nana story rule: agreed before Nana writes, once per series.
  const me = { uid: "u_w", name: "Writer" };
  await rejects(createSeries(db, me, { source: "idea", idea: "A bus that never arrives", assist: "full" }), /story rule/);
  const own = await createSeries(db, me, { source: "idea", idea: "", assist: "none", title: "Mine" });
  assert.equal(own.series.nanaRuleAcceptedAt, undefined);
  await rejects(develop(db, "u_w", own.series.id, "full"), /story rule/);

  // ── Background music (owner, 14 Dec 2026) ──
  // A song offered for NotesDrama is kept with its title, artist and file from NotesApp Sounds (not the page's); a song not offered
  // is refused; a part outside the song is pulled inside it; music: null takes it off.
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL ??= "https://media.example";
  let ms = await saveSeries(db, "u_w", own.series.id, { ...own.series, music: { song: "highlife-beats-1", from: 10, to: 500, title: "Fake", src: "https://evil.example/x.mp3" } });
  assert.deepEqual(ms.music, { song: "highlife-beats-1", from: 10, to: 96, title: "Highlife Beats 1", artist: "Emmanuel Adams", by: "emmanuel", src: "/songs/highlife-beats-1.mp3", length: 96 });
  assert.equal((await db.doc(`dramaSeries/${own.series.id}`).get()).data()!.music.title, "Highlife Beats 1");
  ms = await saveSeries(db, "u_w", own.series.id, { ...ms, music: { song: "leave-am", from: 0, to: 30 } });
  assert.equal(ms.music, undefined, "a song with a voice that isn't offered for NotesDrama is refused");
  ms = await saveSeries(db, "u_w", own.series.id, { ...ms, music: { song: "highlife-beats-2", from: 0, to: 20 } });
  assert.equal(ms.music?.song, "highlife-beats-2");
  ms = await saveSeries(db, "u_w", own.series.id, { ...ms, music: null });
  assert.equal(ms.music, undefined); assert.equal((await db.doc(`dramaSeries/${own.series.id}`).get()).data()!.music, undefined);

  // ── Progress and analytics (owner, 3 Dec 2026) ──
  // Progress: started and finished episodes, once each; locked episodes refused; the creator's own watching never counts.
  await countView(db, "s1", now); await countView(db, "s1", now);
  assert.equal(await recordProgress(db, null, "s1", 0, false, now), null, "a guest's play counts, with nothing kept");
  await rejects(recordProgress(db, null, "s1", 5, false, now), /locked/);
  let pr = await recordProgress(db, "u_buy", "s1", 0, false, now);
  assert.deepEqual(pr, { seen: [0], done: [], last: 0 });
  pr = await recordProgress(db, "u_buy", "s1", 0, true, now);
  pr = await recordProgress(db, "u_buy", "s1", 0, true, now); // finished again: once
  pr = await recordProgress(db, "u_buy", "s1", 2, false, now); // paid for above
  assert.deepEqual(pr, { seen: [0, 2], done: [0], last: 2 });
  await rejects(recordProgress(db, "u_buy", "s1", 6, false, now), /locked/);
  await recordProgress(db, "u_ad", "s1", 0, false, now); await recordProgress(db, "u_ad", "s1", 1, false, now);
  await recordProgress(db, "u_cre", "s1", 0, false, now);
  const ws = await watchSeries(db, "s1", "u_buy", now);
  assert.deepEqual(ws.progress, { seen: [0, 2], done: [0], last: 2 }, "the watch page gets what this viewer has watched");
  assert.equal((await watchSeries(db, "s1", "u_cre", now)).progress, undefined, "none for the creator");
  // Listen time (Adams, 15 Dec 2026): one value per episode, worked out from the full script, so a locked episode still shows its time.
  const full = (await watchSeries(db, "s1", "u_cre", now)).series;
  assert.deepEqual(ws.listen, full.episodes.map((e) => episodeListenSeconds(e, full.characters, full.sayings ?? [])), "the same times for every viewer");
  const shut = ws.access.findIndex((a) => a.state !== "open");
  assert.ok(shut > 0 && ws.series.episodes[shut].scenes.length === 0 && ws.listen[shut] > 0, "a locked episode is empty but keeps its listen time");
  assert.ok(ws.listen.every((x) => x > 0));
  await rejects(dramaAnalytics(db, "u_buy", "s1", 30, now), /wasn't found/, "only the creator sees the analytics");
  const an = await dramaAnalytics(db, "u_cre", "s1", 30, now);
  assert.equal(an.totals.opens, 2);
  assert.equal(an.totals.people, 2, "two signed-in viewers");
  assert.equal(an.totals.plays, 5, "guest play + 4 member starts");
  assert.equal(an.totals.viewers, 4); assert.equal(an.totals.completes, 1);
  assert.equal(an.episodes[0].viewers, 2); assert.equal(an.episodes[0].plays, 3); assert.equal(an.episodes[0].completes, 1); assert.equal(an.episodes[0].finish, 50);
  assert.equal(an.episodes[2].reach, 50);
  assert.equal(an.totals.paidEpisodes, 1); assert.equal(an.totals.paidParts, 1); assert.equal(an.totals.buyers, 1);
  assert.equal(an.totals.earnedKobo, 120_00, "60% of ₦100 Bonus + 60% of ₦100 credit");
  assert.equal(an.episodes[2].paid, 1); assert.equal(an.episodes[3].paid, 1);
  assert.equal(an.totals.adViews, 2); assert.equal(an.totals.adUnlocks, 2, "both ad-watched episodes opened");
  assert.deepEqual([an.earnings.creditKobo, an.earnings.bonusKobo, an.earnings.sales], [60_00, 60_00, 2]);
  assert.equal(an.days.length, 30); assert.equal(an.days[29].opens, 2); assert.equal(an.days[29].earnedKobo, 120_00);
  assert.equal(an.parts[1].paid, 2); assert.equal(an.parts[1].adUnlocks, 2);
  assert.deepEqual(an.biggestDrop, { from: 1, to: 2, lost: 1 });
  const ov = await dramaOverview(db, "u_cre", now);
  assert.equal(ov.length, 1); assert.equal(ov[0].people, 2); assert.equal(ov[0].last7[6], 5);

  // ── My list: kept per member, shown with how far they got; also in Saved ──
  assert.equal((await watchSeries(db, "s1", "u_buy", now)).inList, false);
  assert.equal((await watchSeries(db, "s1", null, now)).inList, undefined, "nothing for a guest");
  await rejects(setInList(db, "u_buy", "s1", "yes", now), /add or remove/);
  await rejects(setInList(db, "u_buy", "nope", true, now), /wasn't found/);
  assert.deepEqual(await setInList(db, "u_buy", "s1", true, now), { inList: true });
  assert.deepEqual(await setInList(db, "u_buy", "s1", true, now), { inList: true }, "twice: still once");
  assert.equal((await watchSeries(db, "s1", "u_buy", now)).inList, true);
  const ml = await myList(db, "u_buy");
  assert.deepEqual(ml.map((x) => [x.id, x.seen, x.done, x.last]), [["s1", 2, 1, 2]], "the series with how far they got");
  assert.deepEqual(await myList(db, "u_ad"), [], "private to each member");
  await db.collection("dramaSeries").doc("s1").update({ status: "draft" });
  assert.deepEqual(await myList(db, "u_buy"), [], "unpublished since: kept off the list");
  await db.collection("dramaSeries").doc("s1").update({ status: "published" });
  assert.deepEqual(await setInList(db, "u_buy", "s1", false, now), { inList: false });
  assert.deepEqual(await myList(db, "u_buy"), []);


  // ── A finished story keeps every word (owner, 14 Dec 2026: "It only took 4 scenes and trashed the rest") ──
  const prose = ["Episode 1: The Letter", "Yaba, Lagos. Morning."].concat(Array.from({ length: 40 }, (_, i) =>
    `"This is speech number ${i}, and every word of it stays," Ada Obi said. She looked at Tunde Bello. Tunde Bello nodded slowly and waited.`)).join("\n\n");
  const big = await createSeries(db, me, { source: "story", script: prose, title: "Letters" });
  const bigText = big.series.episodes.flatMap((e) => e.scenes.flatMap((sc) => sc.lines.map((l) => l.text))).join(" ");
  for (let i = 0; i < 40; i++) assert.ok(bigText.includes(`speech number ${i},`), `speech ${i} kept`);
  assert.ok(big.series.episodes[0].scenes.length > 8, "more than Nana's 8 scenes");
  assert.equal(big.series.characters.find((c) => c.name === "Ada Obi")?.voice, "female");
  // A whole story pasted as an idea is refused with where it goes, never cut short.
  await rejects(createSeries(db, me, { source: "idea", idea: prose, assist: "full", agree: true }), /My finished story/);

  // ── Uploaded pictures: the cover and a scene; replacing and deleting removes the file; nobody can point a scene at a file of their own ──
  const files = new Map<string, number>(); const gone: string[] = []; const goneVideos: string[] = [];
  const deps: MediaDeps = {
    presign: async (key) => `https://upload.example/${key}`,
    exists: async (key) => (files.has(key) ? { size: files.get(key)!, type: "image/webp" } : null),
    remove: async (key) => { gone.push(key); files.delete(key); },
    removeVideo: async (uid) => { goneVideos.push(uid); },
    publicUrl: (key) => `https://media.example/${key}`,
  };
  const sid = big.series.id;
  await rejects(imageStart(db, "u_other", sid, { kind: "cover" }, { type: "image/webp", size: 10 }, deps), /series wasn.t found/);
  await rejects(imageStart(db, "u_w", sid, { kind: "cover" }, { type: "text/html", size: 10 }, deps), /JPEG/);
  await rejects(imageStart(db, "u_w", sid, { kind: "image", episode: 0, scene: 999 }, { type: "image/webp", size: 10 }, deps), /scene wasn't found/);
  const up1 = await imageStart(db, "u_w", sid, { kind: "image", episode: 0, scene: 1 }, { type: "image/webp", size: 1000 }, deps);
  const key1 = up1.uploadUrl.replace("https://upload.example/", "");
  assert.ok(key1.startsWith(`drama/${sid}/up-`));
  await rejects(imageDone(db, "u_w", up1.uploadId, deps), /didn't arrive/);
  files.set(key1, 1000);
  let sv = await imageDone(db, "u_w", up1.uploadId, deps);
  assert.equal(sv.episodes[0].scenes[1].image, `https://media.example/${key1}`); assert.equal(sv.episodes[0].scenes[1].imageMine, true);
  assert.equal(sv.cover, `https://media.example/${key1}`, "the first picture becomes the cover");
  await rejects(imageDone(db, "u_w", up1.uploadId, deps), /wasn't found/, "an upload is used once");
  const up2 = await imageStart(db, "u_w", sid, { kind: "cover" }, { type: "image/png", size: 500 }, deps);
  const key2 = up2.uploadUrl.replace("https://upload.example/", ""); files.set(key2, 500);
  sv = await imageDone(db, "u_w", up2.uploadId, deps);
  assert.equal(sv.cover, `https://media.example/${key2}`); assert.equal(sv.coverMine, true);
  // Saving can't add a picture from elsewhere, and keeps the creator's own
  const tampered = structuredClone(sv); tampered.episodes[0].scenes[2].image = "https://evil.example/x.jpg"; tampered.cover = "https://evil.example/c.jpg";
  sv = await saveSeries(db, "u_w", sid, tampered);
  assert.equal(sv.episodes[0].scenes[2].image, undefined); assert.equal(sv.cover, `https://media.example/${key2}`);
  assert.equal(sv.episodes[0].scenes[1].imageMine, true);
  // Delete the scene picture: off the scene, file deleted; delete the cover: back to no own cover, file deleted
  sv = await removeMedia(db, "u_w", sid, { kind: "image", episode: 0, scene: 1 }, deps);
  assert.equal(sv.episodes[0].scenes[1].image, undefined); assert.ok(gone.includes(key1));
  sv = await removeMedia(db, "u_w", sid, { kind: "cover" }, deps);
  assert.ok(!sv.coverMine); assert.equal(sv.cover, undefined); assert.ok(gone.includes(key2));
  const stored = (await db.doc(`dramaSeries/${sid}`).get()).data()!;
  assert.equal(stored.cover, undefined); assert.equal(stored.coverMine, undefined);
  await rejects(removeMedia(db, "u_w", sid, { kind: "cover" }, deps), /no cover/);
  await rejects(removeMedia(db, "u_w", sid, { kind: "episode-video", episode: 0 }, deps), /no video/);
  // An episode's own cover (Adams, 15 Dec 2026): uploaded, kept on save, never taken from the page, replaced and deleted with its file.
  await rejects(imageStart(db, "u_w", sid, { kind: "episode-cover", episode: 99 }, { type: "image/webp", size: 10 }, deps), /episode wasn't found/);
  const ec1 = await imageStart(db, "u_w", sid, { kind: "episode-cover", episode: 0 }, { type: "image/webp", size: 300 }, deps);
  const eck1 = ec1.uploadUrl.replace("https://upload.example/", ""); files.set(eck1, 300);
  sv = await imageDone(db, "u_w", ec1.uploadId, deps);
  assert.equal(sv.episodes[0].cover, `https://media.example/${eck1}`); assert.equal(sv.episodes[0].coverMine, true);
  assert.equal(sv.cover, undefined, "an episode cover isn't the series cover");
  const tamperEp = structuredClone(sv); tamperEp.episodes[1] = { ...tamperEp.episodes[1], cover: "https://evil.example/e.jpg", coverMine: true };
  sv = await saveSeries(db, "u_w", sid, tamperEp);
  assert.equal(sv.episodes[0].cover, `https://media.example/${eck1}`, "saving keeps the episode's cover"); assert.equal(sv.episodes[0].coverMine, true);
  assert.equal(sv.episodes[1].cover, undefined, "saving can't point an episode at a picture from elsewhere"); assert.equal(sv.episodes[1].coverMine, undefined);
  // Moving the episode keeps its cover with it.
  const moved = structuredClone(sv); moved.episodes = [moved.episodes[1], moved.episodes[0], ...moved.episodes.slice(2)];
  sv = await saveSeries(db, "u_w", sid, moved);
  assert.equal(sv.episodes[1].cover, `https://media.example/${eck1}`); sv = await saveSeries(db, "u_w", sid, { ...sv, episodes: [sv.episodes[1], sv.episodes[0], ...sv.episodes.slice(2)] });
  const ec2 = await imageStart(db, "u_w", sid, { kind: "episode-cover", episode: 0 }, { type: "image/webp", size: 200 }, deps);
  const eck2 = ec2.uploadUrl.replace("https://upload.example/", ""); files.set(eck2, 200);
  sv = await imageDone(db, "u_w", ec2.uploadId, deps);
  assert.equal(sv.episodes[0].cover, `https://media.example/${eck2}`); assert.ok(gone.includes(eck1), "the cover it replaced is deleted");
  sv = await removeMedia(db, "u_w", sid, { kind: "episode-cover", episode: 0 }, deps);
  assert.equal(sv.episodes[0].cover, undefined); assert.ok(gone.includes(eck2));
  assert.equal((await db.doc(`dramaSeries/${sid}`).get()).data()!.episodes[0].cover, undefined);
  await rejects(removeMedia(db, "u_w", sid, { kind: "episode-cover", episode: 0 }, deps), /no cover/);
  await rejects(drawEpisodeCover(db, "u_w", sid, 99), /episode wasn't found/);
  await rejects(drawEpisodeCover(db, "u_other", sid, 0), /series wasn.t found/);
  // Deleting the series deletes its own files
  const up3 = await imageStart(db, "u_w", sid, { kind: "image", episode: 0, scene: 0 }, { type: "image/webp", size: 10 }, deps);
  const key3 = up3.uploadUrl.replace("https://upload.example/", ""); files.set(key3, 10);
  await imageDone(db, "u_w", up3.uploadId, deps);
  await deleteSeries(db, "u_w", sid, deps);
  assert.ok(gone.includes(key3));
  assert.equal((await db.doc(`dramaSeries/${sid}`).get()).exists, false);

  // Seasons (owner, 14 Dec 2026: "Make them in seasons"): later seasons point at Season 1, show under it, and never on the feed.
  const base = { logline: "Runaways.", genre: "romance", language: "en", characters: [], ownerUid: "u_sea", ownerName: "Ada", idea: "", assist: "none", source: "story",
    createdAt: now.toISOString(), updatedAt: now.toISOString(), episodes: [{ title: "E", hook: "", scenes: [{ setting: "", action: "Go.", lines: [{ who: "A", text: "Hi." }] }] }] };
  for (const [sid2, title, status] of [["r1", "Runaway", "published"], ["r2", "Runaway S2", "published"], ["r3", "Runaway S3", "draft"], ["x1", "Other", "draft"]] as const)
    await db.doc(`dramaSeries/${sid2}`).set({ ...base, title, status, ...(status === "published" ? { publishedAt: now.toISOString() } : {}) });
  await db.doc("dramaSeries/not_mine").set({ ...base, title: "Theirs", ownerUid: "u_other", status: "published", publishedAt: now.toISOString() });
  const s2 = await setSeason(db, "u_sea", "r2", "r1", 2, now);
  assert.equal(s2.seasonOf, "r1"); assert.equal(s2.season, 2);
  await setSeason(db, "u_sea", "r3", "r1", 3, now);
  await rejects(setSeason(db, "u_sea", "x1", "r1", 2, now), /already Season 2/, "two series can't be the same season");
  await rejects(setSeason(db, "u_sea", "x1", "r2", 4, now), /itself Season 2/, "a season points at Season 1, not a later season");
  await rejects(setSeason(db, "u_sea", "r1", "x1", 2, now), /already has later seasons/, "Season 1 of a show can't become a season of another");
  await rejects(setSeason(db, "u_sea", "x1", "not_mine", 2, now), /your own series/, "only the creator's own series");
  await rejects(setSeason(db, "u_sea", "x1", "r1", 1, now), /from 2 to/);
  const viewer = await watchSeries(db, "r2", "u_view", now);
  assert.deepEqual(viewer.seasons?.map((x) => [x.id, x.season]), [["r1", 1], ["r2", 2]], "viewers see published seasons only, in order");
  const owner = await watchSeries(db, "r1", "u_sea", now);
  assert.deepEqual(owner.seasons?.map((x) => x.season), [1, 2, 3], "the creator sees drafts too");
  assert.equal((await watchSeries(db, "x1", "u_sea", now)).seasons, undefined, "a drama without seasons has no picker");
  const feed = await listPublished(db, 50);
  assert.ok(feed.some((c) => c.id === "r1") && !feed.some((c) => c.id === "r2"), "the feed shows Season 1 only");
  assert.equal((await listMine(db, "u_sea")).find((c) => c.id === "r3")?.season, 3);
  // The author card (owner, 14 Dec 2026): the public profile's name, picture and bio, and their published dramas, Season 1s only.
  await db.doc("users/u_sea").set({ username: "ada_writes", displayName: "Ada Obi", avatar: "javascript:alert(1)", bio: "Writes dramas.", email: "ada@example.com" });
  const card = await dramaAuthor(db, "u_sea", "u_view");
  assert.deepEqual([card.name, card.username, card.avatar, card.bio], ["Ada Obi", "ada_writes", null, "Writes dramas."], "a picture address that isn't https is left out");
  assert.deepEqual(card.series.map((c) => c.id), ["r1"], "published Season 1s only: no later seasons, no drafts");
  assert.equal(JSON.stringify(card).includes("ada@example.com"), false, "nothing private");
  await db.doc("users/u_sea").set({ avatar: "https://img.example/ada.png", suspended: true }, { merge: true });
  const held = await dramaAuthor(db, "u_sea", null);
  assert.deepEqual([held.username, held.avatar, held.bio], [null, null, ""], "a suspended account shows its name and dramas only");
  await rejects(dramaAuthor(db, "u_nobody", "u_view"), /wasn't found/, "no card for someone with no published drama");
  await db.doc("dramaSeries/d_only").set({ ...base, title: "Draft only", ownerUid: "u_draft", status: "draft" });
  await rejects(dramaAuthor(db, "u_draft", "u_view"), /wasn't found/);
  assert.deepEqual((await dramaAuthor(db, "u_draft", "u_draft")).series, [], "the creator can open their own card");
  await rejects(dramaAuthor(db, "../users", null), /wasn't found/);
  // Saving a season's story keeps it a season; clearing makes it a drama of its own; deleting Season 1 frees the rest.
  await saveSeries(db, "u_sea", "r2", { ...base, title: "Runaway S2 edited" }, now);
  assert.equal((await db.doc("dramaSeries/r2").get()).data()!.seasonOf, "r1");
  const cleared = await setSeason(db, "u_sea", "r3", "", null, now);
  assert.equal(cleared.seasonOf, undefined); assert.equal((await db.doc("dramaSeries/r3").get()).data()!.season, undefined);
  await deleteSeries(db, "u_sea", "r1", deps);
  assert.equal((await db.doc("dramaSeries/r2").get()).data()!.seasonOf, undefined, "a later season stays, as a drama of its own");


  // A later season waits on the earlier ones (Adams, 14 Dec 2026: "one must have unlocked all previous episodes in previous series of
  // that same series"): its first episode stays open as a taster, the rest wait until every episode of the earlier seasons is open.
  await db.doc("users/u_gate").set({ username: "gate_writer", displayName: "Gate Writer" });
  await db.doc("usernames/gate_writer").set({ uid: "u_gate" });
  const twelve = Array.from({ length: 12 }, (_, i) => ({ title: `G${i + 1}`, hook: "", scenes: [{ setting: "", action: "Go.", lines: [{ who: "A", text: "Hi." }] }] }));
  const gbase = { ...base, ownerUid: "u_gate", ownerName: "Gate", episodes: twelve, status: "published", publishedAt: now.toISOString() };
  await db.doc("dramaSeries/g1").set({ ...gbase, title: "Gate S1" });
  await db.doc("dramaSeries/g2").set({ ...gbase, title: "Gate S2", seasonOf: "g1", season: 2 });
  let gw = await watchSeries(db, "g2", "u_gview", now);
  assert.equal(gw.access[0].state, "open", "episode 1 of a later season is a taster");
  assert.deepEqual(gw.access[1], { state: "season", part: 0, season: 1, seasonId: "g1" }, "the rest wait on Season 1");
  await rejects(watchedAd(db, "u_gview", "g2", 1, now), /Season 1 first/, "no ads for a season that waits");
  await rejects(paidUnlock(db, "u_gview", "g2", { episode: 3 }, now), /Season 1 first/, "and no paying for it either");
  assert.equal((await watchSeries(db, "g2", "u_gate", now)).access[1].state === "season", false, "the creator is never held back");
  const { partsOf } = await import("../../lib/drama-unlock");
  await db.doc("dramaUnlocks/u_gview_g1").set({ uid: "u_gview", seriesId: "g1", ads: {}, partsOpened: {}, paidEpisodes: [], paidParts: partsOf(12).map((_, i) => i) });
  gw = await watchSeries(db, "g2", "u_gview", now);
  assert.notEqual(gw.access[1].state, "season", "Season 1 fully open: Season 2 follows its own rules");
  // The home page shows every season's cover under its drama (Adams, 14 Dec 2026).
  const gcard = (await listPublished(db, 50)).find((c) => c.id === "g1");
  assert.deepEqual(gcard?.seasons?.map((x) => [x.id, x.season, x.episodes]), [["g1", 1, 12], ["g2", 2, 12]]);
  // The NotesDrama tab on a profile looks the creator up by @username.
  const byName = await dramaAuthorByUsername(db, "@Gate_Writer", "u_gview");
  assert.deepEqual(byName.series.map((c) => c.id), ["g1"]);
  await rejects(dramaAuthorByUsername(db, "nobody_here", null), /wasn't found/);

  // Reactions and comments on the cover page and each episode (Adams, 14 Dec 2026: "likes, reaction comments on this cover page as well
  // as on each episode").
  const RV = (uid: string, o: Partial<DramaViewer> = {}): DramaViewer => ({ uid, username: uid, kid: false, suspended: false, emailVerified: true, ...o });
  setContentCheckDeps({
    check: async (items) => items.filter((i) => (i as { text?: string }).text?.includes("BADWORD")).map((i) => ({ category: "violence" as const, confidence: 0.99, item: i.name, reason: "test", context: "none" as const })),
    frames: async () => [], now: () => now,
  });
  await db.doc("users/rx_a").set({ username: "rx_a", displayName: "Rx A" });
  let t = await reactToDrama(db, RV("rx_a"), "g1", 0, "❤️", now);
  assert.deepEqual([t.counts, t.total, t.mine], [{ "❤️": 1 }, 1, "❤️"]);
  t = await reactToDrama(db, RV("rx_a"), "g1", 0, "😂", now);
  assert.deepEqual([t.counts, t.mine], [{ "😂": 1 }, "😂"], "another reaction switches");
  t = await reactToDrama(db, RV("rx_a"), "g1", 0, "😂", now);
  assert.deepEqual([t.counts, t.total, t.mine], [{}, 0, null], "the same again takes it back");
  await reactToDrama(db, RV("rx_a"), "g1", 3, "🔥", now);
  await reactToDrama(db, RV("rx_b"), "g1", 3, "🔥", now);
  const bellsFor = (await db.collection("notifications").where("recipientUid", "==", "u_gate").where("type", "==", "like").get()).size;
  assert.equal(bellsFor, 3, "the creator hears once per person per page: rx_a on the cover, rx_a and rx_b on episode 3");
  const sum = await dramaReactionSummary(db, RV("rx_a"), "g1");
  assert.equal(sum.targets.length, 13, "the cover page and 12 episodes");
  assert.deepEqual([sum.targets[3].counts, sum.targets[3].mine, sum.refusal], [{ "🔥": 2 }, "🔥", null]);
  const guest = await dramaReactionSummary(db, null, "g1");
  assert.match(guest.refusal!, /Sign in/);
  await assert.rejects(reactToDrama(db, RV("rx_a"), "g1", 13, "❤️", now), /isn't there/, "no episode 13");
  await assert.rejects(reactToDrama(db, RV("rx_a"), "g1", 1, "👍", now), /Pick a reaction/);
  await assert.rejects(reactToDrama(db, RV("rx_k", { kid: true }), "g1", 1, "❤️", now), /child profile/);
  const c1 = await addDramaComment(db, RV("rx_a"), "g1", 2, { text: "Who sent the letter?" }, now);
  assert.equal(c1.commentsCount, 1);
  const r1 = await addDramaComment(db, RV("u_gate"), "g1", 2, { text: "Wait for episode 5.", parentId: c1.comment.id }, new Date(now.getTime() + 1000));
  assert.equal(r1.comment.parentId, c1.comment.id); assert.equal(r1.comment.byOwner, true);
  await assert.rejects(addDramaComment(db, RV("rx_c", { emailVerified: false }), "g1", 2, { text: "Hi" }, now), /Verify your email/);
  await assert.rejects(addDramaComment(db, RV("rx_a"), "g1", 2, { text: "BADWORD here" }, now));
  const th = await dramaComments(db, null, "g1", 2, null);
  assert.deepEqual(th.comments.map((x) => x.text), ["Wait for episode 5.", "Who sent the letter?"]);
  await assert.rejects(removeDramaComment(db, RV("rx_b"), "g1", 2, c1.comment.id, now), /Only the person/);
  assert.equal((await removeDramaComment(db, RV("u_gate"), "g1", 2, c1.comment.id, now)).commentsCount, 1, "the creator can take one down");
  await db.doc("dmBlocks/u_gate_rx_b").set({ at: now.toISOString() });
  await assert.rejects(reactToDrama(db, RV("rx_b"), "g1", 1, "❤️", now), /isn't there any more/, "blocked: the drama is out of reach");


  // ── Handing a series over (Adams, 15 Dec 2026) ──
  // u_sea's Handed (h1) with Seasons 2 and 3 goes to another writer, only once they accept; a teen or child can't take it.
  await db.doc("dramaSeries/h1").set({ ...base, title: "Handed", status: "published", publishedAt: now.toISOString() });
  await db.doc("dramaSeries/h2").set({ ...base, title: "Handed S2", status: "published", publishedAt: now.toISOString(), seasonOf: "h1", season: 2 });
  await db.doc("dramaSeries/h3").set({ ...base, title: "Handed S3", status: "draft", seasonOf: "h1", season: 3 });
  await db.doc("users/u_new").set({ username: "new_writer", displayName: "New Writer" }); await db.doc("usernames/new_writer").set({ uid: "u_new" });
  await db.doc("users/u_teen").set({ username: "teen_writer", teen: true }); await db.doc("usernames/teen_writer").set({ uid: "u_teen" });
  await rejects(offerHandover(db, "u_sea", "h2", "@new_writer", now), /Season 1/, "a later season goes with Season 1");
  await rejects(offerHandover(db, "u_view", "h1", "@new_writer", now), /wasn't found/, "only the creator can offer it");
  await rejects(offerHandover(db, "u_sea", "h1", "@teen_writer", now), /can't take over/);
  await rejects(offerHandover(db, "u_sea", "h1", "@nobody_here", now), /no member/);
  const offer = await offerHandover(db, "u_sea", "h1", "@New_Writer", now);
  assert.equal(offer.toUid, "u_new"); assert.equal(offer.seasons, 3);
  await rejects(offerHandover(db, "u_sea", "h1", "@new_writer", now), /already offered/);
  assert.equal((await myHandovers(db, "u_new", now)).incoming.length, 1);
  assert.equal((await getSeries(db, "h1", "u_sea")).ownerUid, "u_sea", "nothing moves before they accept");
  await rejects(answerHandover(db, "u_view", "h1", true, now), /wasn't found/, "only the member it was offered to can answer");
  await answerHandover(db, "u_new", "h1", false, now);
  assert.equal((await myHandovers(db, "u_sea", now)).outgoing.length, 0, "declined: the offer is gone");
  await offerHandover(db, "u_sea", "h1", "new_writer", now);
  await rejects(answerHandover(db, "u_new", "h1", true, new Date(now.getTime() + 15 * 86400000)), /ran out/);
  assert.equal((await db.doc("dramaHandovers/h1").get()).exists, false, "a run-out offer is cleared");
  await offerHandover(db, "u_sea", "h1", "new_writer", now);
  const took = await answerHandover(db, "u_new", "h1", true, now);
  assert.deepEqual(took.moved.sort(), ["h1", "h2", "h3"]);
  for (const sid2 of ["h1", "h2", "h3"]) {
    const x = await getSeries(db, sid2, "u_new");
    assert.equal(x.ownerUid, "u_new"); assert.equal(x.ownerName, "New Writer");
  }
  assert.deepEqual((await watchSeries(db, "h1", "u_new", now)).seasons?.map((x) => x.season), [1, 2, 3], "the seasons stay together");
  await rejects(getSeries(db, "h3", "u_sea"), /wasn't found/, "the old writer no longer sees the draft season");
  assert.ok((await listMine(db, "u_new")).some((c) => c.id === "h1"));
  assert.ok(!(await listMine(db, "u_sea")).some((c) => c.id === "h1"));
  const bells = (await db.collection("notifications").where("type", "==", "drama_handover").get()).docs.map((d) => d.data().recipientUid);
  assert.ok(bells.includes("u_new") && bells.includes("u_sea"), "both writers hear about it");

  // A withdrawn story (lib/drama-withdrawn.ts) is off the site for everyone, its creator included, even if it was published; only delete is left.
  await db.doc("dramaSeries/w1").set({ ...gbase, title: "Yolo Yolo" });
  await db.doc("dramaSeries/w2").set({ ...gbase, title: "YOLO YOLO Season 2", seasonOf: "w1", season: 2 });
  await rejects(getSeries(db, "w1", "u_view"), /wasn't found/, "a reader can't open it");
  await rejects(getSeries(db, "w1", "u_gate"), /wasn't found/, "nor can its creator");
  assert.ok(!(await listPublished(db, 50)).some((c) => c.id === "w1" || c.id === "w2"), "it isn't listed");
  assert.ok(!(await dramaAuthor(db, "u_gate")).series.some((c) => c.id === "w1"), "nor on the writer's page");
  assert.equal(dramaCard("w1", null, (await db.doc("dramaSeries/w1").get()).data()), null, "it can't be shared");
  await rejects(saveSeries(db, "u_gate", "w1", { title: "Yolo Yolo" }), /can't be on NotesDrama/, "it can't be edited");
  await rejects(offerHandover(db, "u_gate", "w1", "@new_writer", now), /can't be on NotesDrama/, "it can't be handed over");
  await rejects(createSeries(db, { uid: "u_gate", name: "Gate" }, { source: "idea", idea: "", assist: "none", title: "Yolo Yolo" }), /can't be on NotesDrama/, "it can't be made again");
  assert.ok((await listMine(db, "u_gate")).some((c) => c.id === "w1"), "its creator still sees it in their studio, to delete it");
  await deleteSeries(db, "u_gate", "w1", deps);
  assert.equal((await db.doc("dramaSeries/w1").get()).exists, false, "and can delete it");

  console.log("DRAMA SERVER OK");
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
