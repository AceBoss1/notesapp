"use client";
import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { accessFromClaims, canReviewHiring } from "@/lib/admin-access";

// The signed-in member for the Notes Jobs screens (undefined while loading, null when signed out), and an authorised fetch.
export function useAuthUser() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return user;
}
// Whether they review hiring for #NotesApp itself: only for showing the way in; /api/admin/hr checks it on every request.
export function useReviewsHiring(user: User | null | undefined) {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    let live = true;
    setYes(false);
    user?.getIdTokenResult().then((t) => { if (live) setYes(canReviewHiring(accessFromClaims(t.claims))); }).catch(() => {});
    return () => { live = false; };
  }, [user]);
  return yes;
}
export async function jobsApi<T>(user: User | null | undefined, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = body ? { "Content-Type": "application/json" } : {};
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  const r = await fetch(url, { method: body ? "POST" : "GET", headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong");
  return j as T;
}
