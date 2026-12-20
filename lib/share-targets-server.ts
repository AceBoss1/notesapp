import type { Firestore } from "firebase-admin/firestore";
import { cleanShareRef, certificateCard, cubeCard, dramaCard, courseCard, couponCard, eventCard, itemCard, journalCard, postCard, replayCard, mediaCard, sessionCard, siteServiceCard, profileCard, type ShareCard } from "./share-targets";
import { streamPoster } from "./media-rules";
import { isDiscoverable, isPublicPost, type Community } from "./community";
import { couponCard as openCoupon } from "./discounts-server";
import { visibleVideo } from "./cube/watch-server";
import { toView } from "./cube/core-server";

// Server side of "Share to Moments" / "Share to Journals": the card for an item, built from the item as it is now, or null when it is
// a draft, private, members-only, revoked, ended, switched off or gone (then nothing can be shared from it). Never trusts what the browser says
// about the item: only its kind and id.
export async function resolveShareCard(db: Firestore, refIn: unknown): Promise<ShareCard | null> {
  const ref = cleanShareRef(refIn);
  if (!ref) return null;
  switch (ref.kind) {
    case "journal":
      return journalCard(ref.id, (await db.doc(`notes/${ref.id}`).get()).data());
    case "course":
      return courseCard(ref.id, (await db.doc(`courses/${ref.id}`).get()).data());
    case "certificate": {
      const c = (await db.doc(`certificates/${ref.id}`).get()).data();
      if (!c) return null;
      const learner = c.uid ? (await db.doc(`users/${c.uid}`).get()).data() : undefined;
      return certificateCard(ref.id, c, learner?.username);
    }
    case "coupon": {
      const [seller, code] = ref.id.split("/");
      return couponCard(seller, code, await openCoupon(db, seller, code));
    }
    case "post": {
      const p = (await db.doc(`communityPosts/${ref.id}`).get()).data();
      if (!p?.cid) return null;
      const c = (await db.doc(`communities/${p.cid}`).get()).data() as Community | undefined;
      return postCard(ref.id, p, c, !!c && isDiscoverable(c) && isPublicPost(c, String(p.channel ?? "")));
    }
    case "item": {
      const i = (await db.doc(`storeItems/${ref.id}`).get()).data();
      if (!i?.ownerUid) return null;
      return itemCard(ref.id, i, (await db.doc(`users/${i.ownerUid}`).get()).data());
    }
    case "service": {
      const [username, n] = ref.id.split("~");
      const uid = (await db.doc(`usernames/${username}`).get()).data()?.uid as string | undefined;
      if (!uid) return null;
      const owner = (await db.doc(`users/${uid}`).get()).data();
      if (n === undefined) return sessionCard(username, owner, (await db.doc(`publisherSettings/${uid}`).get()).data()?.session);
      return siteServiceCard(username, Number(n), owner, (await db.doc(`sites/${uid}`).get()).data()?.blocks?.services);
    }
    case "event":
      return eventCard(ref.id, (await db.doc(`events/${ref.id}`).get()).data());
    case "replay":
      return replayCard(ref.id, (await db.doc(`replays/${ref.id}`).get()).data());
    case "media": {
      const p = (await db.doc(`mediaPosts/${ref.id}`).get()).data();
      if (!p?.ownerUid) return null;
      return mediaCard(ref.id, p, (await db.doc(`users/${p.ownerUid}`).get()).data(), p.video?.streamUid ? streamPoster(String(p.video.streamUid)) : undefined);
    }
    case "drama": {
      const [sid, ep] = ref.id.split("~");
      const d = (await db.doc(`dramaSeries/${sid}`).get()).data();
      if (!d?.ownerUid) return null;
      const owner = (await db.doc(`users/${d.ownerUid}`).get()).data();
      if (owner?.suspended === true) return null;
      return dramaCard(sid, ep === undefined ? null : Number(ep), d, owner?.username);
    }
    case "profile": {
      const uid = (await db.doc(`usernames/${ref.id}`).get()).data()?.uid as string | undefined;
      return uid ? profileCard(ref.id, (await db.doc(`users/${uid}`).get()).data()) : null;
    }
    case "cube": {
      // As a guest would see it: private, 18+, a young creator's or a hidden channel's video has no card.
      const seen = await visibleVideo(db, null, ref.id).catch(() => null);
      if (!seen) return null;
      const view = toView(seen.v, seen.owner.channel, null);
      return cubeCard(ref.id, { ...seen.v, thumbnail: view.thumbnail, poster: view.playback?.poster }, seen.owner.channel);
    }
  }
}
