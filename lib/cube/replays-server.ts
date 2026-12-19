import type { Firestore } from "firebase-admin/firestore";
import { publishVideo, refreshVideo, type CubeDeps } from "./studio-server";
import { viewerOf } from "./core-server";

// Replays of public lives on NotesCube (v0.257.0; owner, 18 Dec 2026: "Yes, add them"). When a host publishes a public replay of a profile
// live open to Everyone, lib/live-recording-server.ts replayToCube saves it as a public NotesCube video marked publishWhenReady. This
// publishes each one as soon as it's ready, through the studio's own publishVideo, so the content checks run as for any upload and the
// channel's subscribers get the bell. Run by the cron every 15 minutes (app/api/cron/reminders, job "cubeReplays").
// A video the checks stop, or one that fails or is removed, is let go (publishWhenReady false); the host sees it in their studio.
// One equality filter, so no new index.
export async function publishCubeReplays(db: Firestore, deps: CubeDeps, now = new Date(), limit = 30): Promise<number> {
  const snap = await db.collection("cubeVideos").where("publishWhenReady", "==", true).limit(limit).get();
  let published = 0;
  for (const d of snap.docs) {
    if ((await publishCubeReplay(db, d.id, deps, now).catch((e) => { console.error("[cube] replay publish", d.id, e); return "kept"; })) === "published") published++;
  }
  return published;
}

export async function publishCubeReplay(db: Firestore, id: string, deps: CubeDeps, now = new Date()): Promise<"published" | "waiting" | "dropped"> {
  const ref = db.doc(`cubeVideos/${id}`);
  const v0 = (await ref.get()).data();
  if (!v0 || v0.publishWhenReady !== true) return "dropped";
  const letGo = async () => { await ref.update({ publishWhenReady: false }); return "dropped" as const; };
  if (v0.publishedAt) return letGo();
  if (v0.status === "removed" || v0.status === "failed") return letGo();
  const v = (await refreshVideo(db, id, deps, now)) ?? null;
  if (!v || v.status === "failed") return letGo();
  if (v.status !== "ready") return "waiting";
  const me = await viewerOf(db, String(v0.channelUid), true);
  try {
    await publishVideo(db, me, id, deps, now);
  } catch (e) {
    // Blocked or held by the content checks, or the host can't publish (suspended, a child account): it stays unpublished in the studio.
    await letGo();
    throw e;
  }
  await ref.update({ publishWhenReady: false });
  return "published";
}
