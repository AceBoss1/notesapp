import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
} from "firebase/firestore";
import { db } from "./firebase";
import { MANDATORY_USERNAMES } from "./journals-directory";
import { getJournalCounts } from "./journal-counts";
import { api } from "./moments-client";

// New collection, genuinely #NotesApp-only — Precheks has no concept
// of following an author. Doc id is `${followerUid}_${username}` so a
// follow relationship is get/set/delete-able by id without a query.
const FOLLOWS = "follows";

export type Follow = {
  followerUid: string;
  username: string; // the journal being followed
  followedAt: string;
  mandatory: boolean;
};

function followId(uid: string, username: string) {
  return `${uid}_${username}`;
}

export async function isFollowing(uid: string, username: string): Promise<boolean> {
  const snap = await getDoc(doc(db, FOLLOWS, followId(uid, username)));
  return snap.exists();
}

export async function getFollowedUsernames(uid: string): Promise<string[]> {
  const q = query(collection(db, FOLLOWS), where("followerUid", "==", uid));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data().username as string);
}

// Served from the cached /api/public/journal-stats endpoint (see
// lib/journal-counts.ts) so page views don't each run a Firestore count query.
export async function getFollowerCount(username: string): Promise<number> {
  return (await getJournalCounts(username)).followers;
}

export async function followJournal(
  uid: string,
  username: string,
  mandatory = false
): Promise<void> {
  const follow: Follow = {
    followerUid: uid,
    username,
    followedAt: new Date().toISOString(),
    mandatory,
  };
  await setDoc(doc(db, FOLLOWS, followId(uid, username)), follow);
  if (!mandatory && !MANDATORY_USERNAMES.includes(username)) tellFollowed(username);
}

// The person followed hears about it (lib/clockit-notices-server.ts tellFollows, which checks the follow is there). Follows made close
// together (the sign-up picks, a run down a list of suggestions) go in one call, and never get in the way of following.
let toTell: string[] = [];
let telling: ReturnType<typeof setTimeout> | null = null;
function tellFollowed(username: string) {
  toTell.push(username);
  if (telling) return;
  telling = setTimeout(() => {
    const usernames = Array.from(new Set(toTell));
    toTell = []; telling = null;
    for (let i = 0; i < usernames.length; i += 20) api("/api/notify/follow", { body: { usernames: usernames.slice(i, i + 20) } }).catch(() => {});
  }, 800);
}

// Throws if the target is one of the 3 mandatory journals — free-tier
// members can't unfollow @NotesApp or either founder. (This is also
// enforced in firestore.rules, so a client-side bypass can't work
// either.) Letting paid tiers unfollow these is a documented future
// change, not implemented yet — see docs/BUILD_LOG.md.
export async function unfollowJournal(uid: string, username: string): Promise<void> {
  if (MANDATORY_USERNAMES.includes(username)) {
    throw new Error("This journal is auto-followed for every member and can't be unfollowed yet.");
  }
  await deleteDoc(doc(db, FOLLOWS, followId(uid, username)));
}
