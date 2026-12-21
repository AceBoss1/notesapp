"use client";

import type { User } from "firebase/auth";
import { signUpProfile, isUsernameTaken } from "./users";
import { followJournal } from "./follows";
import { MANDATORY_JOURNALS } from "./journals-directory";
import { quickUsername } from "./book-call";

// The account a booking page makes for someone who signed in with Google or LinkedIn for the first time and ticked "#NotesApp will
// create an account for me" (lib/book-call.ts). The same profile the sign-up steps make (components/SignupFlow.tsx): their name from
// Google or LinkedIn, a free @username made from it (they can change it later in Account settings), the Terms accepted by the tick, and
// the three journals every new account follows. Returns the @username.
export async function quickProfile(user: User): Promise<string> {
  const name = (user.displayName || "").trim() || (user.email || "").split("@")[0] || "Member";
  let username = "";
  for (let n = 0; n < 6 && !username; n++) {
    const u = quickUsername(user.displayName, user.email, n);
    if (!(await isUsernameTaken(u))) username = u;
  }
  if (!username) throw new Error("We couldn't pick a username for you. Finish your account on the sign-up page.");
  try {
    await signUpProfile({ uid: user.uid, email: user.email || "", username, displayName: name });
  } catch (e) {
    // Someone took the name between the check and the write: one more try with digits.
    if (!/already taken/i.test(e instanceof Error ? e.message : "")) throw e;
    username = quickUsername(user.displayName, user.email, 4);
    await signUpProfile({ uid: user.uid, email: user.email || "", username, displayName: name });
  }
  await Promise.all(MANDATORY_JOURNALS.map((j) => followJournal(user.uid, j.username, true))).catch(() => {});
  // Whoever's referral link brought them (an httpOnly cookie the server reads). Non-fatal.
  fetch("/api/referrals", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ action: "claim" }) }).catch(() => {});
  return username;
}
