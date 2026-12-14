"use client";
// The Organisations page's buttons (app/(main)/organisations/page.tsx). Everyone sees "Create an organisation account"; a signed-in
// personal account also sees "Make this account an organisation" beside it, which opens /organisation to convert the account it's
// signed in to (owner, 14 Dec 2026: "a logged in account that opens the organisation page should also see it along side create
// organisation account"). An account that is already an organisation sees "Organisation setup" instead.
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import Link from "@/components/IntentLink";
import { auth } from "@/lib/firebase";
import { getUserByUid, type UserProfile } from "@/lib/users";

export default function OrgStartButtons() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  useEffect(() => onAuthStateChanged(auth, async (u) => setProfile(u ? await getUserByUid(u.uid) : null)), []);
  const isOrg = profile?.accountKind === "organisation";
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      {!isOrg && <Link href="/signup" className="btn-primary inline-block">Create an organisation account</Link>}
      {profile && !isOrg && <Link href="/organisation" className="btn-ghost inline-block">Make this account an organisation</Link>}
      {isOrg && <Link href="/organisation" className="btn-primary inline-block">Organisation setup</Link>}
    </div>
  );
}
