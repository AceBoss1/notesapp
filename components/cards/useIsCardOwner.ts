"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";

// Whether the signed-in member is the card's owner. The card actions in components/cards show only to them; the server checks again.
export function useIsCardOwner(uid: string): boolean {
  const [mine, setMine] = useState(false);
  useEffect(() => onAuthStateChanged(auth, (u) => setMine(!!u && u.uid === uid)), [uid]);
  return mine;
}
