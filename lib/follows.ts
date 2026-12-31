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
import { MANDATORY_JOURNALS, MANDATORY_USERNAMES, STARTER_JOURNAL } from "./journals-directory";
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

// A new account's starting follows (Adams, 31 Dec 2026): the auto-followed journals (lib/journals-directory.ts MANDATORY_JOURNALS),
// then whoever's link brought them, as an ordinary follow they can undo, or @chimdinma (STARTER_JOURNAL, locked as before) when no one
// did. inviter is the username the server recorded from the referral or install link (POST /api/referrals { action: "claim" }).
export async function startingFollows(uid: string, inviter?: string | null): Promise<void> {
  const by = (inviter || "").toLowerCase();
  await Promise.all([
    ...MANDATORY_JOURNALS.map((j) => followJournal(uid, j.username, true)),
    by ? (MANDATORY_USERNAMES.includes(by) ? Promise.resolve() : followJournal(uid, by, false)) : followJournal(uid, STARTER_JOURNAL.username, true),
  ]);
}

// Records who brought a new account (the referral cookie, read by the server) and answers with their username, or null.
export async function claimInviter(idToken: string): Promise<string | null> {
  const r = await fetch("/api/referrals", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` }, body: JSON.stringify({ action: "claim" }) }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) : null;
  return typeof j?.by === "string" && /^[a-z0-9_-]{2,30}$/.test(j.by) ? j.by : null;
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
