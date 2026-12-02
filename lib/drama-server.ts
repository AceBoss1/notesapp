import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { setting } from "@/lib/config";
import { gemModel, realDeps, runAi, type NanaDeps, type SystemBlock } from "./nana-server";
import { memberTier } from "./nana-meter";
import {
  DRAMA_AD_SHARE, DRAMA_PAID_UNLOCKS_LIVE, DRAMA_REFERRER_SHARE, lagosDay, cleanPrices, cleanUnlocks, creatorCut, episodeAccess, partsOf, partPriceKobo, readTarget, recordAd, recordPaid,
  referrerCut, unlockQuote, withinReferrerWindow, type EpisodeAccess,
} from "./drama-unlock";
import { earnInTx, spendInTx, walletDoc } from "./wallet-server";
import { HOLD_DAYS, type Earning } from "./referrals";
import {
  DRAMA_IMAGES_PER_DAY, DRAMA_LIMITS, DRAMA_SCRIPT_MAX, DRAMA_SYSTEM, DRAMA_VIDEO_MAX_SECONDS, clean, isSource, parseScript, cleanStory, dramaPrompt, emptyStory, isAssist, isGenre, isLanguage, mergeStory,
  NANA_STORY_RULE, publishProblem, readDramaReply, scenePrompt, standInStory, toCard,
  type DramaAssist, type DramaCard, type DramaSeries, type DramaStory,
} from "./drama";

// NotesDrama on the server (docs/NOTES_DRAMA.md; the rules are lib/drama.ts). Series live in `dramaSeries/{id}`, server only: pages read
// and write them through /api/drama. A draft is seen by its creator only; a published series by everyone.
//
// Nana: the creator's own connected AI account first, else #NotesApp's Pearl, paid from their Nana allowance and credit (runAi with the
// meter), as Nana's writing help is. Out of both: a clear message, and writing it yourself always works.
// Pictures: Cloudflare Workers AI (CLOUDFLARE_AI_TOKEN, our account), kept in R2 under drama/<series>/. DRAMA_IMAGES_PER_DAY a member a day.
// Voices and translations (ElevenLabs) come later; the series keeps its language so they can be added per scene.

export class DramaError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const COL = "dramaSeries";
const standInAllowed = () => !!setting("NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST");
const PER_MEMBER_DAILY = 40; // Nana story calls a day per member on our account, so a stuck page can't run up calls

export type DramaUser = { uid: string; name: string };
export async function memberName(db: Firestore, uid: string): Promise<string> {
  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  return clean(u.displayName || u.name || u.username, 60) || "A NotesApp creator";
}

function read(id: string, d: Record<string, unknown> | undefined): DramaSeries | null {
  if (!d) return null;
  const story = cleanStory(d);
  return {
    ...story, id, ownerUid: String(d.ownerUid ?? ""), ownerName: String(d.ownerName ?? ""), idea: String(d.idea ?? ""),
    assist: isAssist(d.assist) ? d.assist : "full", status: d.status === "published" ? "published" : "draft", source: isSource(d.source) ? d.source : "idea",
    cover: typeof d.cover === "string" ? d.cover : undefined, createdAt: String(d.createdAt ?? ""), updatedAt: String(d.updatedAt ?? ""),
    publishedAt: typeof d.publishedAt === "string" ? d.publishedAt : undefined, views: Number(d.views) || 0, prices: cleanPrices(d.prices),
    ...(d.nanaAssisted === true ? { nanaAssisted: true } : {}), ...(typeof d.nanaRuleAcceptedAt === "string" ? { nanaRuleAcceptedAt: d.nanaRuleAcceptedAt } : {}),
  };
}
async function mine(db: Firestore, uid: string, id: string): Promise<DramaSeries> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That series wasn't found.");
  const s = read(id, (await db.collection(COL).doc(id).get()).data());
  if (!s || s.ownerUid !== uid) throw new DramaError(404, "That series wasn't found.");
  return s;
}

// A published series for anyone; a draft only for its creator.
export async function getSeries(db: Firestore, id: string, uid?: string | null): Promise<DramaSeries> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That series wasn't found.");
  const s = read(id, (await db.collection(COL).doc(id).get()).data());
  if (!s || (s.status !== "published" && s.ownerUid !== uid)) throw new DramaError(404, "That series wasn't found.");
  return s;
}
export async function listMine(db: Firestore, uid: string): Promise<DramaCard[]> {
  const q = await db.collection(COL).where("ownerUid", "==", uid).limit(50).get();
  return q.docs.map((d) => read(d.id, d.data())!).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((s) => ({ ...toCard(s), status: s.status }));
}
export async function listPublished(db: Firestore, limit = 30): Promise<DramaCard[]> {
  const q = await db.collection(COL).where("status", "==", "published").orderBy("publishedAt", "desc").limit(limit).get();
  return q.docs.map((d) => toCard(read(d.id, d.data())!));
}
export async function countView(db: Firestore, id: string): Promise<void> {
  if (/^[\w-]{1,64}$/.test(id)) await db.collection(COL).doc(id).update({ views: FieldValue.increment(1) }).catch(() => undefined);
}

export type CreateInput = { idea?: unknown; genre?: unknown; language?: unknown; assist?: unknown; episodes?: unknown; source?: unknown; script?: unknown; title?: unknown; agree?: unknown };
// Three ways in (owner, 2 Dec 2026: "while Nana can help, users can drop finished stories or even finished short video series"):
//   idea:  Nana develops it at the chosen level (or not at all, with assist "none");
//   story: the creator's finished story, laid out as written (parseScript); then Nana fills the gaps or polishes it only if asked;
//   video: finished episodes, uploaded one by one in the editor (videoStart / videoDone); Nana isn't needed.
export async function createSeries(db: Firestore, user: DramaUser, input: CreateInput, deps: NanaDeps = realDeps()): Promise<{ series: DramaSeries; notice?: string }> {
  const source = isSource(input.source) ? input.source : "idea";
  const idea = clean(input.idea, DRAMA_LIMITS.idea);
  const script = typeof input.script === "string" ? input.script.slice(0, DRAMA_SCRIPT_MAX + 1) : "";
  let assist: DramaAssist = isAssist(input.assist) ? input.assist : source === "idea" ? "full" : "none";
  if (source === "idea" && !idea && assist !== "none") throw new DramaError(400, "Tell Nana your idea first, even one line: who, where, and what goes wrong.");
  if (source === "story" && script.trim().length < 40) throw new DramaError(400, "Paste your story or script first.");
  if (script.length > DRAMA_SCRIPT_MAX) throw new DramaError(400, `That story is too long to paste in one go (up to ${DRAMA_SCRIPT_MAX.toLocaleString("en-GB")} characters). Paste the first episodes, then add the rest in the editor.`);
  if (source === "story" && (assist === "full" || assist === "outline")) assist = "fill"; // a finished story is never rewritten from scratch
  if (source === "video") assist = "none";
  if (assist !== "none" && input.agree !== true) throw new DramaError(400, `Agree to the NotesDrama story rule first: ${NANA_STORY_RULE}`);
  const recent = await db.collection(COL).where("ownerUid", "==", user.uid).limit(60).get();
  if (recent.size >= 50) throw new DramaError(429, "You have 50 series. Delete a draft you don't need to start another.");
  const now = deps.now().toISOString();
  const ref = db.collection(COL).doc();
  const want = Math.min(DRAMA_LIMITS.episodes, Math.max(1, Math.round(Number(input.episodes) || 5)));
  let story = emptyStory(isGenre(input.genre) ? input.genre : "family", isLanguage(input.language) ? input.language : "en");
  const title = clean(input.title, DRAMA_LIMITS.title);
  if (title) story.title = title;
  if (source === "story") story = parseScript(script, story);
  if (source === "video") story.episodes = Array.from({ length: want }, (_, i) => ({ title: `Episode ${i + 1}`, hook: "", scenes: [] }));
  const series: DramaSeries = {
    ...story, id: ref.id, ownerUid: user.uid, ownerName: user.name, idea: source === "story" ? clean(script, DRAMA_LIMITS.idea) : idea, assist, source, status: "draft", createdAt: now, updatedAt: now, views: 0,
    ...(assist !== "none" ? { nanaRuleAcceptedAt: now } : {}),
  };
  const { id: _id, ...doc } = series;
  await ref.set(doc);
  if (assist === "none") return { series };
  // A pasted story is saved as written first, so a busy Nana never loses it.
  if (source === "story") return develop(db, user.uid, ref.id, assist, deps, undefined, true).catch((e) => ({ series, notice: `Your story is saved as you wrote it. Nana couldn't help just now: ${e instanceof Error ? e.message : "try again from the editor"}` }));
  return develop(db, user.uid, ref.id, assist, deps, want, true);
}

export async function saveSeries(db: Firestore, uid: string, id: string, raw: unknown, now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const story = cleanStory(r, s);
  // Pictures and videos come only from the server: a scene keeps the picture it had at the same place, an episode its video, never an
  // address the page sent.
  story.episodes.forEach((e, i) => { if (s.episodes[i]?.video && e.video === s.episodes[i].video) return; delete e.video; });
  story.episodes.forEach((e, i) => e.scenes.forEach((sc, j) => {
    const old = s.episodes[i]?.scenes[j];
    if (old?.image && sc.image === old.image) return;
    delete sc.image;
  }));
  const assist = isAssist(r.assist) ? r.assist : s.assist;
  const prices = r.prices !== undefined ? cleanPrices(r.prices) : s.prices ?? cleanPrices(null);
  const updatedAt = now.toISOString();
  const cover = s.cover && story.episodes.some((e) => e.scenes.some((sc) => sc.image === s.cover)) ? s.cover : firstPicture(story);
  await db.collection(COL).doc(id).set({ ...story, assist, prices, updatedAt, cover: cover ?? FieldValue.delete() }, { merge: true });
  return { ...s, ...story, assist, prices, updatedAt, cover };
}
const firstPicture = (s: DramaStory) => s.episodes.flatMap((e) => e.scenes).find((sc) => sc.image)?.image;

// Nana develops the series at the chosen level and the result is saved. `episodes`: how many to aim for (the draft's count, else 5).
// `agreed`: the creator ticked the NotesDrama story rule (NANA_STORY_RULE) with this request; needed once per series.
export async function develop(db: Firestore, uid: string, id: string, level: unknown, deps: NanaDeps = realDeps(), episodes?: number, agreed = false): Promise<{ series: DramaSeries; notice?: string }> {
  if (!isAssist(level) || level === "none") throw new DramaError(400, "Pick how Nana should help.");
  const s = await mine(db, uid, id);
  if (!s.nanaRuleAcceptedAt && !agreed) throw new DramaError(428, `Agree to the NotesDrama story rule first: ${NANA_STORY_RULE}`);
  const want = episodes ?? (s.episodes.length || 5);
  if (level === "polish" && !s.episodes.some((e) => e.scenes.some((sc) => sc.lines.length))) throw new DramaError(400, "There are no lines to polish yet. Ask Nana to fill the gaps, or write a scene first.");
  const now = deps.now();
  let story: DramaStory | null = null, notice: string | undefined;
  const system: SystemBlock[] = [{ type: "text", text: DRAMA_SYSTEM, cache_control: { type: "ephemeral" } }];
  const ran = await runAi(db, deps, now, uid, {
    system, messages: [{ role: "user", content: dramaPrompt(level, s.idea, s, want) }], maxTokens: 8000, model: gemModel("pearl"), effort: "low",
  }, PER_MEMBER_DAILY, { uid, tier: await memberTier(db, uid), gem: "pearl", effort: "low" });
  notice = ran.notice;
  if (ran.completion) {
    story = ran.completion.refused ? null : readDramaReply(ran.completion.text, s);
    if (!story) throw new DramaError(422, ran.completion.refused ? "Nana won't write that one. Try the idea another way." : "Nana's draft didn't come through properly. Please try again.");
  } else if (standInAllowed()) {
    story = standInStory(s.idea, s, want);
  } else {
    throw new DramaError(notice ? 402 : 503, notice ? `${notice} You can keep writing the series yourself.` : "Nana isn't available right now. You can keep writing the series yourself.");
  }
  const merged = mergeStory(level, s, story);
  const saved = await saveSeries(db, uid, id, { ...merged, assist: level }, now);
  const mark = { nanaAssisted: true, nanaRuleAcceptedAt: s.nanaRuleAcceptedAt ?? now.toISOString() };
  await db.collection(COL).doc(id).set(mark, { merge: true });
  return { series: { ...saved, ...mark }, ...(notice ? { notice } : {}) };
}

// ── Scene pictures (Cloudflare Workers AI) ──
export type DrawDeps = { fetch: typeof fetch; store: (key: string, bytes: Buffer, type: string) => Promise<string>; now: () => Date };
const DEFAULT_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export function dramaImageConfig(): { token: string; account: string; model: string } | null {
  const token = (setting("CLOUDFLARE_AI_TOKEN") || "").trim();
  const account = (setting("CLOUDFLARE_ACCOUNT_ID") || setting("R2_ACCOUNT_ID") || "").trim();
  const model = (setting("DRAMA_IMAGE_MODEL") || "").trim() || DEFAULT_IMAGE_MODEL;
  if (!token || !account || !/^@?[\w.-]+(\/[\w.-]+)*$/.test(model) || model.split("/").some((seg) => /^\.+$/.test(seg))) return null;
  return { token, account, model };
}
const r2Ready = () => !!(setting("R2_ACCOUNT_ID") && setting("R2_ACCESS_KEY_ID") && setting("R2_SECRET_ACCESS_KEY") && setting("NEXT_PUBLIC_R2_PUBLIC_URL"));
export const realDrawDeps = (): DrawDeps => ({
  fetch: (url, init) => fetch(url, init),
  now: () => new Date(),
  store: async (key, bytes, type) => {
    if (!r2Ready()) throw new DramaError(503, "Pictures can't be kept here: the media storage isn't set up.");
    const { getR2Client, R2_BUCKET, r2PublicUrl } = await import("./r2");
    await getR2Client().send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: bytes, ContentType: type, CacheControl: "public, max-age=31536000, immutable" }));
    return r2PublicUrl(key);
  },
});
const dayOf = (now: Date) => new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10); // Lagos day

export async function drawScene(db: Firestore, uid: string, id: string, ep: unknown, sc: unknown, deps: DrawDeps = realDrawDeps()): Promise<{ series: DramaSeries; left: number }> {
  const s = await mine(db, uid, id);
  const e = Number(ep), n = Number(sc);
  const scene = Number.isInteger(e) && Number.isInteger(n) ? s.episodes[e]?.scenes[n] : undefined;
  if (!scene) throw new DramaError(404, "That scene wasn't found. Save your changes and try again.");
  if (!scene.setting && !scene.action) throw new DramaError(400, "Say where the scene happens and what we see, so Nana knows what to draw.");
  const config = dramaImageConfig();
  if (!config) throw new DramaError(503, "Scene pictures aren't switched on yet. Your story is saved; pictures can be added later.");
  const now = deps.now();
  const countRef = db.collection("dramaImageCounts").doc(`${uid}_${dayOf(now)}`);
  const used = Number((await countRef.get()).data()?.count) || 0;
  if (used >= DRAMA_IMAGES_PER_DAY) throw new DramaError(429, `You've drawn ${DRAMA_IMAGES_PER_DAY} scenes today. You can draw more tomorrow.`);
  const prompt = scenePrompt(s, scene);
  const res = await deps.fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.account)}/ai/run/${config.model}`, {
    method: "POST", headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt, steps: 6 }), signal: AbortSignal.timeout(90_000),
  }).catch(() => null);
  if (!res) throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
  let bytes: Buffer | null = null, type = "image/jpeg";
  if (res.ok && /^image\//.test(res.headers.get("content-type") ?? "")) {
    type = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0];
    bytes = Buffer.from(await res.arrayBuffer());
  } else {
    const j = (await res.json().catch(() => ({}))) as { result?: { image?: unknown }; success?: boolean; errors?: { message?: unknown }[] };
    const msg = String(j.errors?.[0]?.message ?? "");
    if (!res.ok || j.success === false) {
      console.error(`[drama] Cloudflare answered ${res.status}`, msg.slice(0, 200));
      if (res.status === 429 || /neuron|daily free alloc|quota|rate limit|capacity/i.test(msg)) throw new DramaError(429, "Nana has drawn all the pictures she can for today. Please try again tomorrow.");
      if (/nsfw|safety|policy|not allowed|blocked/i.test(msg)) throw new DramaError(422, "Nana couldn't draw that scene. Try describing it another way.");
      throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
    }
    if (typeof j.result?.image === "string" && j.result.image.length > 100) bytes = Buffer.from(j.result.image, "base64");
  }
  if (!bytes) throw new DramaError(502, "The picture couldn't be made just now. Please try again in a moment.");
  if (bytes[0] === 0x89) type = "image/png"; else if (bytes[0] === 0xff) type = "image/jpeg"; else if (bytes.slice(8, 12).toString() === "WEBP") type = "image/webp";
  const url = await deps.store(`drama/${id}/${e}-${n}-${now.getTime()}.${type.split("/")[1].replace("jpeg", "jpg")}`, bytes, type);
  const episodes = s.episodes.map((x, i) => (i !== e ? x : { ...x, scenes: x.scenes.map((y, j) => (j !== n ? y : { ...y, image: url, imagePrompt: prompt })) }));
  const updatedAt = now.toISOString();
  const cover = s.cover ?? url;
  await db.collection(COL).doc(id).set({ episodes, cover, updatedAt }, { merge: true });
  await countRef.set({ uid, count: FieldValue.increment(1), lastAt: updatedAt }, { merge: true });
  return { series: { ...s, episodes, cover, updatedAt }, left: Math.max(0, DRAMA_IMAGES_PER_DAY - used - 1) };
}

export async function setPublished(db: Firestore, uid: string, id: string, publish: boolean, now = new Date()): Promise<DramaSeries> {
  const s = await mine(db, uid, id);
  if (publish) {
    const problem = publishProblem(s);
    if (problem) throw new DramaError(400, problem);
  }
  const patch = publish ? { status: "published", publishedAt: s.publishedAt ?? now.toISOString() } : { status: "draft" };
  await db.collection(COL).doc(id).set({ ...patch, updatedAt: now.toISOString() }, { merge: true });
  return { ...s, ...(patch as Partial<DramaSeries>) };
}
export async function deleteSeries(db: Firestore, uid: string, id: string): Promise<void> {
  await mine(db, uid, id);
  await db.collection(COL).doc(id).delete();
}

// ── Finished video episodes (Cloudflare Stream, public playback like Media videos) ──
// The browser asks for an upload address for one episode, posts the file straight to Stream, then says it's done; only then does the
// episode point at the video. An upload that never finishes leaves nothing behind but its `dramaUploads` note, which expires.
export async function videoStart(db: Firestore, uid: string, id: string, ep: unknown, input: { durationSec?: unknown; size?: unknown; name?: unknown }, now = new Date()): Promise<{ uploadId: string; uploadURL: string }> {
  const s = await mine(db, uid, id);
  const e = Number(ep);
  if (!Number.isInteger(e) || !s.episodes[e]) throw new DramaError(404, "That episode wasn't found. Save your changes and try again.");
  const { streamConfigured, createPublicDirectUpload, STREAM_MAX_BYTES } = await import("./stream");
  if (!streamConfigured()) throw new DramaError(503, "Video episodes aren't switched on yet. You can write the series as a story meanwhile.");
  const durationSec = Number(input.durationSec), size = Number(input.size);
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new DramaError(400, "We couldn't read the video's length.");
  if (durationSec > DRAMA_VIDEO_MAX_SECONDS + 1) throw new DramaError(413, `An episode can be up to ${DRAMA_VIDEO_MAX_SECONDS / 60} minutes. Split it into two episodes.`);
  if (!Number.isInteger(size) || size <= 0) throw new DramaError(400, "That file looks empty.");
  if (size > STREAM_MAX_BYTES) throw new DramaError(413, `Videos can be up to ${Math.round(STREAM_MAX_BYTES / 1048576)} MB.`);
  const up = await createPublicDirectUpload(uid, DRAMA_VIDEO_MAX_SECONDS, `NotesDrama: ${s.title} · ep ${e + 1}`.slice(0, 120));
  const ref = db.collection("dramaUploads").doc();
  await ref.set({ uid, seriesId: id, episode: e, streamUid: up.uid, durationSec: Math.round(durationSec), size, createdAt: now.toISOString(), expireAt: new Date(now.getTime() + 2 * 86_400_000) });
  return { uploadId: ref.id, uploadURL: up.uploadURL };
}
export async function videoDone(db: Firestore, uid: string, uploadId: unknown, now = new Date()): Promise<DramaSeries> {
  if (typeof uploadId !== "string" || !/^[\w-]{1,64}$/.test(uploadId)) throw new DramaError(404, "That upload wasn't found.");
  const up = (await db.collection("dramaUploads").doc(uploadId).get()).data();
  if (!up || up.uid !== uid) throw new DramaError(404, "That upload wasn't found.");
  const s = await mine(db, uid, String(up.seriesId));
  const e = Number(up.episode);
  if (!s.episodes[e]) throw new DramaError(404, "That episode wasn't found.");
  const episodes = s.episodes.map((x, i) => (i === e ? { ...x, video: String(up.streamUid) } : x));
  const updatedAt = now.toISOString();
  const { streamPoster } = await import("./media-rules");
  const cover = s.cover ?? streamPoster(String(up.streamUid));
  await db.collection(COL).doc(s.id).set({ episodes, cover, updatedAt, source: s.source === "idea" && !s.episodes.some((x) => x.scenes.length) ? "video" : s.source }, { merge: true });
  await db.collection("dramaUploads").doc(uploadId).delete();
  return { ...s, episodes, cover, updatedAt };
}

// ── Watching: what a viewer may see (lib/drama-unlock.ts) ──
// Locked episodes go to the page with their title and hook only: no scenes, lines or video, so nothing locked reaches the browser.
const unlockRef = (db: Firestore, uid: string, id: string) => db.collection("dramaUnlocks").doc(`${uid}_${id}`);
export type Watch = { series: DramaSeries; access: EpisodeAccess[]; parts: { episodes: number[]; ads: number; priceKobo: number }[]; paidLive: boolean };
export async function watchSeries(db: Firestore, id: string, uid: string | null | undefined, now = new Date()): Promise<Watch> {
  const s = await getSeries(db, id, uid);
  const creator = !!uid && uid === s.ownerUid;
  const u = uid && !creator ? cleanUnlocks((await unlockRef(db, uid, id).get()).data()) : null;
  const n = s.episodes.length;
  const access = s.episodes.map((_, i) => episodeAccess(n, i, u, now, creator));
  const prices = s.prices ?? cleanPrices(null);
  const parts = partsOf(n).map((episodes, p) => ({ episodes, ads: p === 0 ? 0 : (p * (p + 1)) / 2, priceKobo: p === 0 ? 0 : partPriceKobo(prices, episodes.length) }));
  const episodes = s.episodes.map((e, i) => (access[i].state === "open" ? e : { title: e.title, hook: "", scenes: [] }));
  return { series: { ...s, episodes, idea: creator ? s.idea : "" }, access, parts, paidLive: DRAMA_PAID_UNLOCKS_LIVE };
}
// One ad watched for an episode (the page shows it for DRAMA_AD_SECONDS first).
export async function watchedAd(db: Firestore, uid: string, id: string, ep: unknown, now = new Date()): Promise<Watch> {
  const s = await getSeries(db, id, uid);
  const e = Number(ep);
  if (!Number.isInteger(e) || !s.episodes[e]) throw new DramaError(404, "That episode wasn't found.");
  if (s.ownerUid === uid) return watchSeries(db, id, uid, now);
  const ref = unlockRef(db, uid, id);
  await db.runTransaction(async (t) => {
    const u = cleanUnlocks((await t.get(ref)).data());
    const r = recordAd(s.episodes.length, e, u, now);
    if ("error" in r) throw new DramaError(409, r.error);
    t.set(ref, { ...r.unlocks, uid, seriesId: id, updatedAt: now.toISOString() });
    // The creator's ad views for the month's ad share (DRAMA_AD_SHARE): one per finished unlock ad, by Lagos day.
    if (r.unlocks === u) return; // the episode was already open: nothing watched to count
    const day = lagosDay(now);
    t.set(db.doc(`dramaAdViews/${day}_${s.ownerUid}`), { ownerUid: s.ownerUid, day, month: day.slice(0, 7), views: FieldValue.increment(1), bySeries: { [id]: FieldValue.increment(1) } }, { merge: true });
  });
  return watchSeries(db, id, uid, now);
}
// Paying to unlock an episode or a part, from NotesApp Credit and Bonus Credits (lib/drama-unlock.ts): in one transaction the viewer
// pays, the episodes open, the creator's share lands in their wallet, whoever invited the creator gets their referral earning, and
// the sale is kept in dramaSales/{reference}.
export async function paidUnlock(db: Firestore, uid: string, id: string, body: Record<string, unknown>, now = new Date()): Promise<Watch & { paid: { kobo: number; creditKobo: number; bonusKobo: number } }> {
  if (!DRAMA_PAID_UNLOCKS_LIVE) throw new DramaError(503, "Paying to unlock opens soon. Meanwhile, episodes unlock with short ads.");
  const s = await getSeries(db, id, uid);
  if (s.status !== "published") throw new DramaError(409, "This series isn't published.");
  if (s.ownerUid === uid) throw new DramaError(409, "It's your series: you can already watch all of it.");
  const target = readTarget(body);
  if (!target) throw new DramaError(400, "Choose an episode or a part to unlock.");
  // Who invited the creator, if they still earn from it: checked before the transaction (it reads their account).
  const inviter = await dramaInviter(db, s.ownerUid, uid, now);
  const reference = `drama_${uid}_${now.getTime()}`;
  const paid = await db.runTransaction(async (t) => {
    const ref = unlockRef(db, uid, id);
    const [us, buyerW, creatorW] = await Promise.all([t.get(ref), t.get(walletDoc(db, uid)), t.get(walletDoc(db, s.ownerUid))]);
    const u = cleanUnlocks(us.data());
    const q = unlockQuote(s.episodes.length, s.prices ?? cleanPrices(null), target, u, now);
    if ("error" in q) throw new DramaError(409, q.error);
    const label = `NotesDrama: ${s.title}, ${q.label}`;
    const split = spendInTx(t, db, { uid, walletData: buyerW.data(), kobo: q.kobo, bonusAllowed: true, label, kind: "drama_unlock", reference, now });
    const cut = creatorCut(split);
    if (cut.creditKobo + cut.bonusKobo > 0) {
      earnInTx(t, db, { uid: s.ownerUid, walletData: creatorW.data(), creditKobo: cut.creditKobo, bonusKobo: cut.bonusKobo, label: `NotesDrama earnings: ${s.title}`, kind: "drama_earnings", id: `${reference}_creator`, now });
    }
    const invKobo = inviter ? referrerCut(cut.creditKobo) : 0;
    if (inviter && invKobo > 0) {
      const at = now.toISOString();
      const e: Earning = {
        id: `drama_${reference}`, uid: inviter.uid, source: "drama", paymentReference: reference, buyerUid: uid, sellerUid: s.ownerUid, itemId: id,
        title: `${s.title} (NotesDrama, by ${s.ownerName})`, baseKobo: cut.creditKobo, percent: Math.round(DRAMA_REFERRER_SHARE * 100), kobo: invKobo, status: "held",
        releaseAfter: new Date(now.getTime() + HOLD_DAYS.drama * 86_400_000).toISOString(), createdAt: at,
      };
      t.set(db.doc(`referralEarnings/${e.id}`), e);
    }
    t.set(ref, { ...recordPaid(u, target, q.part), uid, seriesId: id, updatedAt: now.toISOString() });
    t.set(db.doc(`dramaSales/${reference}`), {
      reference, seriesId: id, title: s.title, buyerUid: uid, creatorUid: s.ownerUid, target, episodes: q.episodes, kobo: q.kobo,
      creditKobo: split.creditKobo, bonusKobo: split.bonusKobo, creatorCreditKobo: cut.creditKobo, creatorBonusKobo: cut.bonusKobo,
      ...(inviter && invKobo > 0 ? { inviterUid: inviter.uid, inviterKobo: invKobo } : {}), at: now.toISOString(),
    });
    return { kobo: q.kobo, creditKobo: split.creditKobo, bonusKobo: split.bonusKobo };
  });
  return { ...(await watchSeries(db, id, uid, now)), paid };
}

// The month's NotesDrama ad share (DRAMA_AD_SHARE), run by Admin → Ad share with the month's ad revenue per view: one statement per
// creator, adShareStatements/{month}_{uid}_drama (kind "drama", impressions = their series' finished unlock ads), reviewed, approved and
// paid like the rest. A decided statement is never redone.
// Who invited a creator, if they still earn from the creator's NotesDrama (within DRAMA_REFERRER_MONTHS, an adult in good standing, and
// not the buyer themselves). Used by paid unlocks and the monthly ad share.
async function dramaInviter(db: Firestore, creatorUid: string, buyerUid: string | null, now: Date): Promise<{ uid: string; username: string } | null> {
  const inv = (await db.doc(`referrals/${creatorUid}`).get()).data();
  if (!inv?.referredBy || inv.referredBy === buyerUid || inv.referredBy === creatorUid || !withinReferrerWindow(inv.referredAt, now)) return null;
  const u = (await db.doc(`users/${inv.referredBy}`).get()).data();
  if (!u || u.suspended === true || u.teen === true || u.kid === true) return null;
  return { uid: String(inv.referredBy), username: String(inv.referredByUsername ?? "") };
}

// When an admin approves (or rolls over) a NotesDrama ad-share statement, the inviter's share becomes a held referral earning.
export function dramaAdInviterEarning(s: { id: string; uid: string; username: string; month: string; inviterUid?: string; inviterKobo?: number; shareKobo: number }, now: Date): Earning | null {
  if (!s.inviterUid || !(Number(s.inviterKobo) > 0)) return null;
  return {
    id: `dramaad_${s.id}`, uid: s.inviterUid, source: "drama", paymentReference: `adshare_${s.id}`, buyerUid: "platform", sellerUid: s.uid, itemId: s.id,
    title: `NotesDrama ad share, ${s.month} (by @${s.username})`, baseKobo: s.shareKobo, percent: Math.round(DRAMA_REFERRER_SHARE * 100), kobo: Number(s.inviterKobo),
    status: "held", releaseAfter: new Date(now.getTime() + HOLD_DAYS.drama * 86_400_000).toISOString(), createdAt: now.toISOString(),
  };
}

export async function computeDramaAdShares(db: Firestore, month: string, rpmKobo: number, nowIso: string): Promise<{ statements: number; views: number }> {
  const rows = (await db.collection("dramaAdViews").where("month", "==", month).get()).docs.map((d) => d.data());
  const byOwner = new Map<string, { views: number; days: Set<string> }>();
  for (const r of rows) {
    const t = byOwner.get(String(r.ownerUid)) ?? { views: 0, days: new Set<string>() };
    t.views += Number(r.views ?? 0) || 0; t.days.add(String(r.day)); byOwner.set(String(r.ownerUid), t);
  }
  const views = [...byOwner.values()].reduce((n, t) => n + t.views, 0);
  if (!(rpmKobo > 0) || !(views > 0)) return { statements: 0, views };
  let statements = 0;
  for (const [uid, t] of byOwner) {
    const u = (await db.doc(`users/${uid}`).get()).data();
    if (!u || u.suspended) continue;
    const id = `${month}_${uid}_drama`;
    const ref = db.doc(`adShareStatements/${id}`);
    const existing = (await ref.get()).data();
    if (existing && existing.status !== "pending_review") continue;
    const grossKobo = Math.floor(t.views * rpmKobo);
    const shareKobo = Math.floor(grossKobo * DRAMA_AD_SHARE);
    // The inviter's 10% of the creator's share (owner, 2 Dec 2026), from NotesApp's 40%: the creator still gets all of shareKobo.
    const inviter = await dramaInviter(db, uid, null, new Date(nowIso));
    const inviterKobo = inviter ? referrerCut(shareKobo) : 0;
    await ref.set({
      id, uid, username: String(u.username ?? ""), month, kind: "drama",
      impressions: t.views, clicks: 0, rpmKobo, grossKobo, rate: DRAMA_AD_SHARE, shareKobo,
      ...(inviter && inviterKobo > 0 ? { inviterUid: inviter.uid, inviterKobo } : {}),
      flags: t.days.size === 1 && t.views >= 500 ? ["one-day spike in unlock ads"] : [],
      status: "pending_review", createdAt: existing?.createdAt ?? nowIso,
    });
    statements++;
  }
  return { statements, views };
}
