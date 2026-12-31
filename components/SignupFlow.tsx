"use client";

import { goBack } from "@/lib/return-to";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, signOut, User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { signUpProfile, isUsernameTaken, getAllUsers, getUserByUsername, UserProfile } from "@/lib/users";
import { throwawayError } from "@/lib/throwaway-emails-client";
import { claimInviter, followJournal, startingFollows } from "@/lib/follows";
import { MANDATORY_JOURNALS, MANDATORY_USERNAMES, STARTER_JOURNAL, isReservedUsername } from "@/lib/journals-directory";
import { protectedNameIn, protectedNameMessage } from "@/lib/protected-names";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { badgesOf } from "@/lib/name-badges";
import WorkFields from "@/components/WorkFields";
import type { Work } from "@/lib/profile-work";
import { normalizeRc, ORG_TRIAL_DAYS } from "@/lib/org";
import PageHero from "@/components/PageHero";
import PasswordInput from "@/components/PasswordInput";
import SocialSignIn from "@/components/SocialSignIn";
import { needsCompletion, socialSignInBusy } from "@/lib/social-auth-client";
import { socialHref } from "@/lib/social-links";
import YourPlace, { type MyPlace } from "@/components/YourPlace";
import { placeShort, rings, inRing } from "@/lib/member-place";

// Owner, 31 Dec 2026: "everyone need to follow at least 5 to continue": at least 5 of their own choice, on top of the auto-followed
// journals and the inviter (or @chimdinma). They may pick more.
const OPTIONAL_REQUIRED = 5;

function normalizeUsername(v: string) {
  return v
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 24);
}

// The sign-up form and the follow-5-journals step. `embedded` drops the page header and padding so it fits inside a card (the app address's welcome screen);
// `onSwitch` swaps "Already have an account? Sign in" for an in-place switch; `onStarted` tells the host the account is being created (so it doesn't redirect mid-onboarding).
// `young` (Naija Exam Prep): students under 18 may join; they're asked about teen mode right after (components/exam-prep/TeenCard.tsx).
// `completeUser`: someone signed in with Google or LinkedIn for the first time. They take the same new-account steps (account type,
// name, @username, the Terms and the age line, what they do, then the journals to follow) without an email or password: Google and
// LinkedIn have confirmed the email. Anyone signed in like that without a profile lands here too (lib/member-client.tsx).
export default function SignupFlow({ embedded = false, onSwitch, onStarted, young = false, completeUser }: { embedded?: boolean; onSwitch?: () => void; onStarted?: () => void; young?: boolean; completeUser?: User | null }) {
  const [step, setStep] = useState<"account" | "follow">("account");
  const [completeFor, setCompleteFor] = useState<User | null>(completeUser ?? null);

  // Step 1 — account
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [kind, setKind] = useState<"personal" | "organisation">("personal");
  const [rcNumber, setRcNumber] = useState("");
  // LinkedIn shares no profile link at sign-in, so someone who joins with LinkedIn can add theirs here (optional). It goes in their
  // profile's links, the same as Edit profile, and shows as the LinkedIn icon under their name.
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [work, setWork] = useState<Work>({});
  const router = useRouter();

  // Step 2 — follow onboarding
  const [newUser, setNewUser] = useState<User | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [candidates, setCandidates] = useState<UserProfile[] | null>(null);
  const [allUsers, setAllUsers] = useState<UserProfile[] | null>(null);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [finishing, setFinishing] = useState(false);
  const [mandatoryWritten, setMandatoryWritten] = useState(false);
  // Who to follow, best first (POST /api/suggestions, lib/suggestions-server.ts), asked once the starting follows are written so it can
  // use the inviter's circle: username → why ("Followed by @ada").
  const [suggested, setSuggested] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (step !== "follow" || !newUser || !mandatoryWritten) return;
    newUser.getIdToken().then((t) => fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ for: "people" }) }))
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { people?: { username: string; why: string }[] } | null) => j?.people && setSuggested(new Map(j.people.map((x) => [x.username, x.why]))))
      .catch(() => {});
  }, [step, newUser, mandatoryWritten]);
  // Whoever's referral or install link brought them (null: no one; undefined: not known yet). They follow that person in
  // @chimdinma's place (lib/follows.ts startingFollows).
  const [inviter, setInviter] = useState<string | null | undefined>(undefined);
  const [inviterCard, setInviterCard] = useState<{ displayName: string; avatar: string } | null>(null);
  useEffect(() => {
    if (!inviter) return;
    getUserByUsername(inviter).then((p) => p && setInviterCard({ displayName: p.displayName || "", avatar: p.avatar || "" })).catch(() => {});
  }, [inviter]);

  // Already signed in with Google or LinkedIn, profile not made yet: finish it here.
  useEffect(() => {
    if (completeUser) return;
    return onAuthStateChanged(auth, (u) => {
      if (!u || socialSignInBusy()) return;
      needsCompletion(u).then((n) => { if (n) { setCompleteFor(u); setDisplayName((d) => d || u.displayName || ""); } });
    });
  }, [completeUser]);
  useEffect(() => { if (completeUser?.displayName) setDisplayName((d) => d || completeUser.displayName || ""); }, [completeUser]);

  // "Sign up with Google / LinkedIn": a new account goes on to the steps below; one that already exists is simply signed in.
  async function afterSocial(u: User, needsProfile: boolean) {
    if (needsProfile) { onStarted?.(); setCompleteFor(u); setDisplayName((d) => d || u.displayName || ""); return; }
    if (await goBack(u)) return;
    const next = new URLSearchParams(window.location.search).get("next") || "";
    router.push(next.startsWith("/") && !next.startsWith("//") ? next : "/journals");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!agreed) {
      setError("Please accept the Terms of Service and Privacy Policy to continue.");
      return;
    }
    if (kind === "organisation" && !normalizeRc(rcNumber)) {
      setError("Enter your CAC registration number, e.g. RC1234567 or BN1234567.");
      return;
    }
    const cleanUsername = normalizeUsername(username);
    if (cleanUsername.length < 3) {
      setError("Username must be at least 3 characters (letters, numbers, _).");
      return;
    }
    if (isReservedUsername(cleanUsername)) {
      // Matches firestore.rules' usernames/{username} create rule
      // exactly — this is a friendlier client-side message for the
      // same restriction, not a separate rule of its own.
      setError('Usernames can\'t contain "notesapp" — that\'s reserved for the platform.');
      return;
    }

    // A company's or public body's name (lib/protected-names.ts): said here, before an account is made.
    const protectedHit = protectedNameIn(displayName || cleanUsername) ?? protectedNameIn(cleanUsername);
    if (protectedHit) {
      setError(protectedNameMessage(protectedHit));
      return;
    }

    const viaLinkedIn = !!completeFor && !completeFor.providerData.some((p) => p.providerId === "google.com");
    const linkedinHref = viaLinkedIn && kind !== "organisation" && linkedinUrl.trim() ? socialHref("linkedin", linkedinUrl) : null;
    if (viaLinkedIn && kind !== "organisation" && linkedinUrl.trim() && (!linkedinHref || !/^https:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\//i.test(linkedinHref))) {
      setError("That doesn't look like a LinkedIn profile address. Copy it from your LinkedIn profile (linkedin.com/in/…), or leave it empty.");
      return;
    }

    setLoading(true);
    try {
      if (await isUsernameTaken(cleanUsername)) {
        setError("That username is already taken.");
        setLoading(false);
        return;
      }
      const throwaway = await throwawayError(completeFor ? completeFor.email : email);
      if (throwaway) {
        setError(throwaway);
        setLoading(false);
        return;
      }
      onStarted?.();
      const cred = completeFor ? { user: completeFor } : await createUserWithEmailAndPassword(auth, email, password);
      await signUpProfile({
        uid: cred.user.uid,
        email: completeFor ? completeFor.email || "" : email,
        username: cleanUsername,
        displayName: displayName || cleanUsername,
        work: kind === "organisation" ? { industry: work.industry } : work,
        ...(linkedinHref ? { social: { linkedin: linkedinHref } } : {}),
      });
      // An organisation sends its registration number to the server (clients can't
      // write organisation fields). If that fails, /organisation lets them retry.
      if (kind === "organisation") {
        try {
          await fetch("/api/org", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${await cred.user.getIdToken()}` },
            body: JSON.stringify({ action: "register", rcNumber }),
          });
        } catch (e) {
          console.warn("Organisation registration failed:", e);
        }
      }
      // Whoever's referral link brought them (an httpOnly cookie the server reads). Non-fatal: nothing to claim is the usual case.
      claimInviter(await cred.user.getIdToken()).then(setInviter, () => setInviter(null));
      // Non-fatal: the banner offers a resend if this fails.
      // (Google and LinkedIn have confirmed the email already.)
      if (!cred.user.emailVerified) sendEmailVerification(cred.user).catch((e) => console.warn("Verification email failed:", e));
      setNewUser(cred.user);
      setNewUsername(cleanUsername);
      setStep("follow");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  // The starting follows — the auto-followed journals, then the inviter or @chimdinma — are written the moment step 2 opens, once
  // we know who invited them, not left for the member to opt into (lib/follows.ts startingFollows).
  useEffect(() => {
    if (step !== "follow" || !newUser || mandatoryWritten || inviter === undefined) return;
    startingFollows(newUser.uid, inviter).then(() => setMandatoryWritten(true), (e) => { console.warn("[signup] starting follows", e); setMandatoryWritten(true); });
  }, [step, newUser, mandatoryWritten, inviter]);

  useEffect(() => {
    if (step !== "follow") return;
    getAllUsers()
      .then((all) => { setAllUsers(all); return all; })
      .then((all) =>
        setCandidates(
          all.filter(
            (u) => u.uid !== newUser?.uid && !MANDATORY_USERNAMES.includes(u.username) && u.username !== inviter
          )
        )
      )
      .catch(() => setCandidates([]));
  }, [step, newUser, inviter]);

  // Their place (components/YourPlace.tsx) and the place filter it gives the list: Everyone, their city, state or country.
  // People are found only by the part of their place they chose to show (lib/member-place.ts).
  // Required to continue (owner, 31 Dec 2026: "putting location while signup is mandatory, however they can choose what people can see,
  // can even turn off location from public view totally by selecting nothing"): "Who can see it" keeps Nobody. Children's profiles have
  // no place (allowed: false), so they skip it.
  const [myPlace, setMyPlace] = useState<MyPlace | null>(null);
  const [placeAllowed, setPlaceAllowed] = useState<boolean | undefined>(undefined);
  const [placeOpen, setPlaceOpen] = useState(false);
  useEffect(() => {
    if (step !== "follow" || !newUser) return;
    let live = true;
    newUser.getIdToken().then((t) => fetch("/api/place", { headers: { Authorization: `Bearer ${t}` } })).then((r) => r.json())
      .then((j: { place?: MyPlace | null; allowed?: boolean }) => {
        if (!live) return;
        setPlaceAllowed(j.allowed !== false);
        if (j.place) { setMyPlace(j.place); setRing(0); }
      })
      .catch(() => { if (live) setPlaceAllowed(true); });
    return () => { live = false; };
  }, [step, newUser]);
  const placeDone = placeAllowed === false || !!myPlace;
  const [ring, setRing] = useState(-1); // -1 = everyone
  // Widest first (owner, 31 Dec 2026: "default space should be country then suggesting try a narrower space as in state or city").
  const myRings = useMemo(() => rings(myPlace, { teen: myPlace?.teen }).reverse(), [myPlace]);
  const filtered = useMemo(() => {
    if (!candidates) return [];
    const q = search.trim().toLowerCase();
    const r = myRings[ring];
    const list = (q ? candidates.filter((u) => u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)) : candidates)
      .filter((u) => !r || inRing(u.place, r));
    // Suggested first, in the order suggested; then people with a photo; the rest as they came.
    const rank = new Map(Array.from(suggested.keys()).map((u, i) => [u, i]));
    return list.map((u, i) => ({ u, i })).sort((a, b) => (rank.get(a.u.username) ?? 1e6) - (rank.get(b.u.username) ?? 1e6) || Number(!a.u.avatar) - Number(!b.u.avatar) || a.i - b.i).map((x) => x.u);
  }, [candidates, search, suggested, myRings, ring]);

  // The fourth starting follow: the person who invited them, or @chimdinma when no one did (and nothing extra when the inviter is
  // already one of the auto-followed journals).
  const inviterProfile = inviter ? inviterCard ?? allUsers?.find((u) => u.username === inviter) : undefined;
  const extra = inviter === undefined ? null : !inviter ? { username: STARTER_JOURNAL.username, displayName: STARTER_JOURNAL.displayName, avatar: STARTER_JOURNAL.avatar, note: "" }
    : MANDATORY_USERNAMES.includes(inviter) ? null : { username: inviter, displayName: inviterProfile?.displayName || `@${inviter}`, avatar: inviterProfile?.avatar || "", note: "Invited you" };
  const autoCount = MANDATORY_JOURNALS.length + (extra ? 1 : 0);
  const optionalTarget = Math.min(OPTIONAL_REQUIRED, candidates?.length ?? 0);
  const canContinue = mandatoryWritten && chosen.size >= optionalTarget && placeDone;

  function toggle(username: string) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(username)) {
        next.delete(username);
      } else {
        next.add(username);
      }
      return next;
    });
  }

  async function handleFinish() {
    if (!newUser) return;
    setFinishing(true);
    try {
      await Promise.all(
        [...chosen].map((username) => followJournal(newUser.uid, username, false))
      );
      const me = auth.currentUser;
      // The page that asked (?next=, e.g. Exam Prep's sign-up) comes first; otherwise their new profile.
      const next = new URLSearchParams(window.location.search).get("next") || "";
      const asked = next.startsWith("/") && !next.startsWith("//") ? next : "";
      if (!(me && (await goBack(me)))) router.push(kind === "organisation" ? "/organisation" : asked || `/u/${newUsername}`);
    } finally {
      setFinishing(false);
    }
  }

  const Hero = ({ max, eyebrow, title, children }: { max: string; eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) =>
    embedded ? (
      <div className="text-left">
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="mt-1 font-display text-2xl text-ink">{title}</h2>
        <div className="mt-2 text-sm text-slate">{children}</div>
      </div>
    ) : (
      <PageHero compact max={max} eyebrow={eyebrow} title={title}>{children}</PageHero>
    );

  if (step === "follow") {
    const totalFollowing = autoCount + chosen.size;
    return (
      <>
        <Hero max="max-w-xl" eyebrow="Almost there" title={<>Follow at least {OPTIONAL_REQUIRED} people to continue</>}>
          <p>You've chosen {Math.min(chosen.size, OPTIONAL_REQUIRED)} of {OPTIONAL_REQUIRED}{chosen.size > OPTIONAL_REQUIRED ? ` (${chosen.size} in all)` : ""}, and you're following {totalFollowing}. Your feed starts with #NotesApp and our founder
          {extra?.note ? <>, and {extra.displayName}, who invited you</> : extra ? <>, and {extra.displayName}</> : null}.</p>
        </Hero>
        <section className={embedded ? "text-left" : "mx-auto max-w-xl px-4 py-10"}>

        <div className="mt-6 grid gap-3">
          {[...MANDATORY_JOURNALS, ...(extra ? [extra] : [])].map((j) => (
            <div key={j.username} className="card flex items-center gap-3 p-4">
              <Avatar src={j.avatar} alt={j.displayName} size={40} />
              <div className="flex-1">
                <p className="font-ui text-sm font-semibold text-ink">{j.displayName}<NameBadgeIcons username={j.username} size={13} /></p>
                <p className="font-mono text-xs text-slate">@{j.username}</p>
              </div>
              <span className="rounded-full bg-crimson/10 px-3 py-1 font-mono text-[10px] uppercase tracking-wideish text-crimson-bright">
                {"note" in j && j.note ? `✓ ${j.note}` : "✓ Auto-followed"}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-10">
          <p className="eyebrow">
            Choose at least {optionalTarget}{optionalTarget < OPTIONAL_REQUIRED ? " (that's everyone else here so far)" : ""}
          </p>
          {myRings.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Who to show">
              {[{ label: "Everyone" }, ...myRings].map((r, i) => (
                <button key={r.label} type="button" onClick={() => setRing(i - 1)} aria-pressed={ring === i - 1}
                  className={`rounded-full border px-3 py-1.5 font-ui text-xs font-semibold ${ring === i - 1 ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`}>
                  {i > 0 && "📍 "}{r.label}
                </button>
              ))}
              <button type="button" onClick={() => setPlaceOpen((o) => !o)} className="font-ui text-xs text-slate underline">Change</button>
            </div>
          ) : null}
          {(placeOpen || (placeAllowed === true && !myPlace)) && (
            <div className="mt-3 rounded-xl border border-crimson/40 bg-card p-4" data-signup-place>
              {!myPlace && (
                <p className="mb-3 text-sm text-ink"><span className="font-semibold">📍 Where are you?</span> <span className="text-slate">Needed to continue, so we can show you people near you. You choose who sees it: pick &ldquo;Nobody&rdquo; to keep it off your profile completely.</span></p>
              )}
              <YourPlace heading={false} onSaved={(p) => { setMyPlace(p); setPlaceOpen(false); setRing(p ? 0 : -1); /* their country first */ }} />
              {myPlace && <button type="button" onClick={() => setPlaceOpen(false)} className="mt-2 font-ui text-xs text-slate underline">Keep it as it is</button>}
            </div>
          )}
          {ring >= 0 && ring < myRings.length - 1 && (
            <p className="mt-2 text-xs text-slate">Try a narrower place: {myRings.slice(ring + 1).map((r, i) => (
              <span key={r.label}>{i > 0 && " or "}<button type="button" onClick={() => setRing(ring + 1 + i)} className="font-semibold text-crimson underline">{r.label}</button></span>
            ))}.</p>
          )}
          {ring >= 0 && filtered.length === 0 && candidates && candidates.length > 0 && (
            <p className="mt-3 text-sm text-slate">Nobody here shows {myRings[ring]?.label} yet. Try a wider place, or Everyone.</p>
          )}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search journals by name or @username"
            className="mt-3 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
          />

          {candidates === null ? (
            <p className="mt-6 text-sm text-slate">Loading…</p>
          ) : candidates.length === 0 ? (
            <p className="mt-6 text-sm text-slate">
              No other journals to follow yet — more professionals are
              joining soon. You can continue with just the {autoCount} above.
            </p>
          ) : (
            <div className="mt-4 grid gap-3">
              {filtered.map((u) => {
                const isChosen = chosen.has(u.username);
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => toggle(u.username)}
                    className={`card flex items-center gap-3 p-4 text-left transition-colors disabled:opacity-40 ${
                      isChosen ? "border-crimson bg-crimson/5" : "hover:border-crimson"
                    }`}
                  >
                    <Avatar src={u.avatar} alt={u.displayName} size={40} />
                    <div className="flex-1">
                      <p className="font-ui text-sm font-semibold text-ink">{u.displayName}<NameBadgeIcons username={u.username} size={13} badges={badgesOf(u)} /></p>
                      <p className="font-mono text-xs text-slate">@{u.username}{placeShort(u.place) && <span className="ml-2 font-ui text-crimson">📍 {placeShort(u.place)}</span>}</p>
                      {suggested.get(u.username) && <p className="mt-0.5 font-ui text-[11px] text-crimson">{suggested.get(u.username)}</p>}
                    </div>
                    <span
                      className={`font-ui text-xs font-semibold ${
                        isChosen ? "text-crimson-bright" : "text-slate"
                      }`}
                    >
                      {isChosen ? "✓ Following" : "Follow"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          onClick={handleFinish}
          disabled={!canContinue || finishing}
          className="btn-primary mt-10 w-full disabled:opacity-40"
        >
          {finishing ? "Setting up your feed…" : "Continue"}
        </button>
        {!placeDone && placeAllowed !== undefined && <p className="mt-2 text-center text-xs text-slate">Add your place above to continue (you can choose Nobody for who sees it).</p>}
      </section>
      </>
    );
  }

  return (
    <>
    <Hero max="max-w-sm" eyebrow={completeFor ? "Almost there" : "Join #NotesApp"} title={completeFor ? <>Finish your account</> : <>Create your account</>}>
      {completeFor ? (
        <p className="!text-base">Choose your @username and accept the Terms to start using #NotesApp.</p>
      ) : (
        <p className="!text-base">Comment on journals, like your favorites, and get your own @username.</p>
      )}
    </Hero>
    <section className={embedded ? "text-left" : "mx-auto max-w-sm px-4 py-10"}>
      {completeFor ? (
        <p className="mt-6 rounded-xl border border-rule bg-card px-4 py-3 text-sm text-slate">
          Signed in as <span className="font-semibold text-ink">{completeFor.email || completeFor.displayName || "you"}</span>{" "}
          with {completeFor.providerData.some((p) => p.providerId === "google.com") ? "Google" : "LinkedIn"}.{" "}
          <button type="button" onClick={() => { signOut(auth).catch(() => {}); setCompleteFor(null); }} className="font-semibold text-crimson-bright">Not you?</button>
        </p>
      ) : (
        <>
          <SocialSignIn verb="Sign up" onSignedIn={afterSocial} className="mt-8" />
          <div className="mt-6 flex items-center gap-3 text-xs text-slate" aria-hidden="true"><span className="h-px flex-1 bg-rule" />or with your email<span className="h-px flex-1 bg-rule" /></div>
        </>
      )}
      <form onSubmit={handleSubmit} className="mt-6 grid gap-5">
        <fieldset>
          <legend className="eyebrow">Account type</legend>
          <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
            {([["personal", "Personal", "A person — write, read, book."], ["organisation", "Organisation", `A company, NGO, church or school. ${ORG_TRIAL_DAYS}-day free Business trial.`]] as const).map(([k, label, hint]) => (
              <label key={k} className={`card cursor-pointer p-3 ${kind === k ? "!border-crimson" : ""}`}>
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                <span className="font-ui font-semibold text-ink">{label}</span>
                <span className="mt-1 block text-xs text-slate">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block">
          <span className="eyebrow">{kind === "organisation" ? "Organisation name" : "Display Name"}</span>
          <input
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
          />
        </label>
        {kind === "organisation" && (
          <label className="block">
            <span className="eyebrow">CAC registration number</span>
            <input
              required
              value={rcNumber}
              onChange={(e) => setRcNumber(e.target.value)}
              placeholder="RC1234567"
              className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-mono outline-none focus:border-crimson"
            />
            <span className="mt-1 block text-xs text-slate">We check it against the CAC register. Until we do, your channel shows an &ldquo;unverified organisation&rdquo; notice. Use a work email you can verify.</span>
          </label>
        )}
        <label className="block">
          <span className="eyebrow">Username</span>
          <div className="mt-2 flex items-center border border-rule bg-card focus-within:border-crimson">
            <span className="pl-4 text-slate font-mono">@</span>
            <input
              required
              value={username}
              onChange={(e) => setUsername(normalizeUsername(e.target.value))}
              className="w-full px-2 py-3 font-mono outline-none bg-transparent"
            />
          </div>
        </label>
        {completeFor && kind !== "organisation" && !completeFor.providerData.some((p) => p.providerId === "google.com") && (
          <label className="block">
            <span className="eyebrow">Your LinkedIn profile (optional)</span>
            <input
              value={linkedinUrl}
              onChange={(e) => setLinkedinUrl(e.target.value)}
              placeholder="linkedin.com/in/yourname"
              inputMode="url"
              className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body outline-none focus:border-crimson"
            />
            <span className="mt-1 block text-xs text-slate">LinkedIn doesn&apos;t share your profile link with us. Add it to show the LinkedIn icon on your profile; anyone can see it. You can change it later in Edit profile.</span>
          </label>
        )}
        {!completeFor && (
          <>
            <label className="block">
              <span className="eyebrow">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
              />
            </label>
            <label className="block">
              <span className="eyebrow">Password</span>
              <PasswordInput
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-2 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
              />
            </label>
          </>
        )}
        <WorkFields value={work} onChange={setWork} orgOnly={kind === "organisation"} inputClass="mt-1 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none" />
        <label className="flex items-start gap-3 text-sm text-slate">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
          <span>
            {young ? "I agree to the" : "I'm 18 or older and agree to the"}{" "}
            <a href="/terms" target="_blank" className="text-crimson-bright underline">Terms of Service</a> and{" "}
            <a href="/privacy" target="_blank" className="text-crimson-bright underline">Privacy Policy</a>.
            {young && " Under 18? We'll turn on teen mode and ask a parent or guardian to confirm."}
          </span>
        </label>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="rounded-full bg-crimson text-paper font-ui font-semibold px-6 py-3 hover:bg-crimson-bright transition-colors disabled:opacity-50"
        >
          {loading ? "Creating account…" : completeFor ? "Finish" : "Sign Up"}
        </button>
      </form>
      {!completeFor && <p className="mt-6 text-sm text-slate">
        Already have an account?{" "}
        {onSwitch ? (
          <button type="button" onClick={onSwitch} className="text-crimson-bright font-semibold">Sign in</button>
        ) : (
          <a href="/login" className="text-crimson-bright font-semibold">Sign in</a>
        )}
      </p>}
    </section>
    </>
  );
}
