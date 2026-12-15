import type { Firestore } from "firebase-admin/firestore";
import type { CubePlaylist, CubeVideoView } from "./types";
import { CUBE_PLAYLISTS_MAX, CUBE_PLAYLIST_VIDEOS_MAX, CubeError, cleanPlaylistTitle, type CubeViewer } from "./rules";
import { visibleVideo, visibleViews } from "./watch-server";

// The member's own playlists (Adams, 15 Dec 2026: "Check features on YouTube and add", with YouTube's Library of playlists beside Watch
// later and Liked videos). cubePlaylists/{uid}/lists/{id} holds { title, videoIds, createdAt, updatedAt }, written only here. A playlist
// is private to the member who made it, like Watch later: nobody else can read it, so its title needs no content check. Each video is
// checked again as the member sees it now when the list is shown (watch-server.ts visibleViews), so one made private drops out.

type Stored = { title: string; videoIds: string[]; createdAt: string; updatedAt: string };
const lists = (db: Firestore, uid: string) => db.collection(`cubePlaylists/${uid}/lists`);
const validId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);

async function own(db: Firestore, viewer: CubeViewer, id: unknown): Promise<{ ref: FirebaseFirestore.DocumentReference; p: Stored }> {
  if (!validId(id)) throw new CubeError(404, "That playlist isn't there.");
  const ref = lists(db, viewer.uid).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new CubeError(404, "That playlist isn't there.");
  return { ref, p: snap.data() as Stored };
}

const summary = (id: string, p: Stored, thumbnail?: string, has?: boolean): CubePlaylist => ({
  id, title: p.title, count: p.videoIds.length, createdAt: p.createdAt, updatedAt: p.updatedAt,
  ...(thumbnail ? { thumbnail } : {}), ...(has === undefined ? {} : { has }),
});

// My playlists, the most recently changed first, each with the picture of its newest video I can still see. With ?video=, each says
// whether that video is in it (the watch page's Save list).
export async function myPlaylists(db: Firestore, viewer: CubeViewer, videoId?: unknown): Promise<{ playlists: CubePlaylist[] }> {
  const snap = await lists(db, viewer.uid).limit(CUBE_PLAYLISTS_MAX).get();
  const rows = snap.docs.map((d) => ({ id: d.id, p: d.data() as Stored })).sort((a, b) => b.p.updatedAt.localeCompare(a.p.updatedAt));
  const firsts = await visibleViews(db, viewer, Array.from(new Set(rows.map((r) => r.p.videoIds[0]).filter(Boolean))));
  const pic = new Map(firsts.map((v) => [v.id, v.thumbnail || v.playback?.poster]));
  const vid = validId(videoId) ? videoId : undefined;
  return { playlists: rows.map((r) => summary(r.id, r.p, pic.get(r.p.videoIds[0]), vid ? r.p.videoIds.includes(vid) : undefined)) };
}

export async function createPlaylist(db: Firestore, viewer: CubeViewer, input: { title?: unknown; videoId?: unknown }, now = new Date()): Promise<{ playlist: CubePlaylist }> {
  const title = cleanPlaylistTitle(input.title);
  const count = (await lists(db, viewer.uid).count().get()).data().count;
  if (count >= CUBE_PLAYLISTS_MAX) throw new CubeError(400, `You can have up to ${CUBE_PLAYLISTS_MAX} playlists. Delete one to make another.`);
  const videoIds: string[] = [];
  const first = input.videoId;
  if (first !== undefined && first !== null && first !== "") {
    if (!validId(first)) throw new CubeError(404, "That video isn't available.");
    await visibleVideo(db, viewer, first);
    videoIds.push(first);
  }
  const at = now.toISOString();
  const p: Stored = { title, videoIds, createdAt: at, updatedAt: at };
  const ref = lists(db, viewer.uid).doc();
  await ref.set(p);
  return { playlist: summary(ref.id, p, undefined, videoIds.length ? true : undefined) };
}

// One playlist of mine with its videos, as I may see them now.
export async function getPlaylist(db: Firestore, viewer: CubeViewer, id: unknown): Promise<{ playlist: CubePlaylist; videos: CubeVideoView[] }> {
  const { ref, p } = await own(db, viewer, id);
  const videos = await visibleViews(db, viewer, p.videoIds);
  return { playlist: summary(ref.id, p, videos[0]?.thumbnail || videos[0]?.playback?.poster), videos };
}

export async function renamePlaylist(db: Firestore, viewer: CubeViewer, id: unknown, title: unknown, now = new Date()): Promise<{ playlist: CubePlaylist }> {
  const { ref, p } = await own(db, viewer, id);
  const next = { ...p, title: cleanPlaylistTitle(title), updatedAt: now.toISOString() };
  await ref.update({ title: next.title, updatedAt: next.updatedAt });
  return { playlist: summary(ref.id, next) };
}

export async function deletePlaylist(db: Firestore, viewer: CubeViewer, id: unknown): Promise<{ deleted: true }> {
  const { ref } = await own(db, viewer, id);
  await ref.delete();
  return { deleted: true };
}

// Put a video in a playlist of mine (newest first, as YouTube adds to the top of Watch later) or take it out. In one transaction, so two
// quick taps on two phones can't lose a video.
export async function setInPlaylist(
  db: Firestore, viewer: CubeViewer, id: unknown, input: { videoId?: unknown; saved?: unknown }, now = new Date(),
): Promise<{ saved: boolean; count: number }> {
  if (typeof input.saved !== "boolean") throw new CubeError(400, "Save or unsave.");
  if (!validId(input.videoId)) throw new CubeError(404, "That video isn't available.");
  const videoId = input.videoId, saved = input.saved;
  const { ref } = await own(db, viewer, id);
  if (saved) await visibleVideo(db, viewer, videoId);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data() as Stored | undefined;
    if (!p) throw new CubeError(404, "That playlist isn't there.");
    const rest = p.videoIds.filter((x) => x !== videoId);
    if (saved && rest.length >= CUBE_PLAYLIST_VIDEOS_MAX) throw new CubeError(400, `A playlist can hold up to ${CUBE_PLAYLIST_VIDEOS_MAX} videos.`);
    const videoIds = saved ? [videoId, ...rest] : rest;
    tx.update(ref, { videoIds, updatedAt: now.toISOString() });
    return { saved, count: videoIds.length };
  });
}
