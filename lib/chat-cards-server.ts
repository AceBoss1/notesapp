import type { Firestore } from "firebase-admin/firestore";
import type { CardRef, ChatCard } from "./chat-cards";
import { publicLink } from "./book-call-server";
import { BOOK_PATH, kindWords, minutesWords } from "./book-call";
import { resolveShareCard } from "./share-targets-server";
import { getChannel } from "./cube/channels-server";
import { clockitHref, CLOCKIT_NAME } from "./clockit";
import { dramaProfilePreview } from "./drama-profile-server";

// What a #NotesApp link's card shows, from our own data. Only things anyone can see: published journals (a members-only one says so but
// shows nothing of its body), items on sale, published courses and profiles that aren't suspended. Anything else gets no card.
export async function cardFor(db: Firestore, ref: CardRef): Promise<ChatCard | null> {
  if (ref.kind === "journal") {
    const snap = await db.collection("notes").where("slug", "==", ref.id).where("status", "==", "published").limit(1).get();
    const n = snap.docs[0]?.data();
    if (!n) return null;
    return { kind: "journal", href: `/journals/${ref.id}`, title: String(n.title ?? "Journal"), subtitle: `Journal by ${String(n.author ?? "a member")}`, image: String(n.featured_image ?? ""), cta: "Read", ...(n.premium ? { badge: "Members only" } : {}) };
  }
  if (ref.kind === "item") {
    const i = (await db.doc(`storeItems/${ref.id}`).get()).data();
    if (!i || i.sellable !== true) return null;
    return { kind: "item", href: `/shop/${ref.id}`, title: String(i.title ?? "Item"), subtitle: [String(i.price ?? ""), i.kind === "digital" ? "Download" : ""].filter(Boolean).join(" · "), image: String(i.image ?? ""), cta: "Buy" };
  }
  if (ref.kind === "course") {
    const id = (await db.doc(`courseSlugs/${ref.id}`).get()).data()?.courseId;
    const c = id ? (await db.doc(`courses/${id}`).get()).data() : undefined;
    if (!c || c.status !== "published") return null;
    return { kind: "course", href: `/academy/${ref.id}`, title: String(c.title ?? "Course"), subtitle: `Free course · ${Number(c.lessonCount) || 0} lessons · ${String(c.ownerName ?? "")}`, image: String(c.cover ?? ""), cta: "Enrol" };
  }
  if (ref.kind === "replay") {
    // A replay of a live (lib/live-recording.ts): for everyone or the host's subscribers; one kept inside its community has no card.
    const r = (await db.doc(`replays/${ref.id}`).get()).data();
    if (!r || (r.audience !== "public" && r.audience !== "subscribers")) return null;
    return { kind: "replay", href: `/replays/${ref.id}`, title: String(r.title ?? "Replay"), subtitle: `Replay of a live with ${String(r.hostName ?? "a member")}`, image: String(r.hostAvatar ?? ""), cta: "Watch", ...(r.audience === "subscribers" ? { badge: "Subscribers" } : {}) };
  }
  if (ref.kind === "booking") {
    // An open Book a call link (lib/book-call-server.ts publicLink: off links and suspended members are null).
    const l = await publicLink(db, ref.id);
    if (!l) return null;
    return { kind: "booking", href: `${BOOK_PATH}/${l.username}`, title: l.title, subtitle: `${minutesWords(l.minutes)} ${kindWords(l.kind).toLowerCase()} with ${l.displayName}`, image: /default-avatar/.test(l.avatar) ? "" : l.avatar, cta: "Book a call" };
  }
  if (ref.kind === "clockit" || ref.kind === "cube" || ref.kind === "drama") {
    // The same card as Share to Moments (lib/share-targets-server.ts), so only what a guest may see: a followers-only or private ClockIt,
    // a private, 18+ or hidden NotesCube video and a draft series have no card.
    const s = await resolveShareCard(db, { kind: ref.kind === "clockit" ? "media" : ref.kind, id: ref.id });
    if (!s) return null;
    const by = s.creatorUsername ? `@${s.creatorUsername}` : s.creatorName ?? "";
    if (ref.kind === "clockit") return { kind: "clockit", href: clockitHref({ start: ref.id }), title: s.title, subtitle: by ? `${by} on ${CLOCKIT_NAME}` : CLOCKIT_NAME, image: s.image ?? "", cta: "Watch" };
    if (ref.kind === "cube") return { kind: "cube", href: s.path, title: s.title, subtitle: by ? `${by} on NotesCube` : "NotesCube", image: s.image ?? "", cta: "Watch" };
    return { kind: "drama", href: s.path, title: s.title, subtitle: [s.label, s.creatorName ?? by].filter(Boolean).join(" · "), image: s.image ?? "", cta: ref.id.includes("~") ? "Watch" : "Watch series" };
  }
  if (ref.kind === "cubeChannel") {
    // As a guest sees the channel (lib/cube/channels-server.ts): a hidden channel or a young creator's has none.
    const c = (await getChannel(db, null, ref.id, null).catch(() => null))?.channel;
    if (!c) return null;
    const count = `${c.videos.toLocaleString("en-GB")} ${c.videos === 1 ? "video" : "videos"}`;
    return { kind: "cubeChannel", href: `/cube/channel/${c.username}`, title: c.name, subtitle: `@${c.handle} · ${count} on NotesCube`, image: c.avatar ?? "", cta: "View channel" };
  }
  if (ref.kind === "dramaProfile") {
    // As the profile's own link preview shows it (lib/drama-profile-server.ts): no card for suspended or child accounts, and a teen's
    // card carries no bio or picture.
    const p = await dramaProfilePreview(db, ref.id).catch(() => null);
    if (!p) return null;
    const name = p.title.replace(/ \(@[^)]*\) on NotesDrama$/, "");
    return { kind: "dramaProfile", href: `/drama/u/${p.username}`, title: name, subtitle: `@${p.username} on NotesDrama · ${p.description.slice(0, 80)}`, image: p.image ?? "", cta: "View profile" };
  }
  const uid = (await db.doc(`usernames/${ref.id}`).get()).data()?.uid;
  const u = uid ? (await db.doc(`users/${uid}`).get()).data() : undefined;
  if (!u || u.suspended === true) return null;
  if (ref.kind === "clockitProfile") return { kind: "clockitProfile", href: `/clockit/u/${ref.id}`, title: String(u.displayName ?? ref.id), subtitle: `@${ref.id} on ${CLOCKIT_NAME}${u.bio ? ` · ${String(u.bio).slice(0, 80)}` : ""}`, image: String(u.avatar ?? ""), cta: "View profile" };
  return { kind: "profile", href: `/u/${ref.id}`, title: String(u.displayName ?? ref.id), subtitle: `@${ref.id}${u.bio ? ` · ${String(u.bio).slice(0, 80)}` : ""}`, image: String(u.avatar ?? ""), cta: "View profile" };
}
