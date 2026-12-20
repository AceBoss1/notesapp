"use client";

import { useEffect, useState } from "react";
import { challengePromoActive } from "@/lib/challenge-promo";
import { useChallengeStatus } from "@/lib/challenge-client";
import ChallengePanel from "@/components/ChallengePanel";

// Home-page hero for the #1MillionNairaNotesAppChallenge. Appears by itself once the Independence Day hero has expired; says "Now on"
// once an admin has opened the challenge (Admin → Growth → Challenge).
export default function ChallengeHero() {
  const [show, setShow] = useState(false);
  const live = useChallengeStatus()?.open === true;
  useEffect(() => setShow(challengePromoActive()), []);
  if (!show) return null;
  return <ChallengePanel variant="hero" live={live} />;
}
