"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { firstUrl } from "@/lib/linkify";
import { parseCardLink } from "@/lib/chat-cards";
import { KNOWN_ROOTS } from "@/lib/host";
import NotesAppCard from "@/components/messages/NotesAppCard";

// The card of the first #NotesApp link in a comment (owner, 21 Dec 2026: "sharing the booking link on notesapp platform be it comment or
// chat should show a preview with button to book"): a Book a call link gets its card with Book a call, and a profile, journal, item,
// course or replay link gets theirs, as in a chat (components/messages/NotesAppCard.tsx). Nothing for any other link or none.
export default function OwnLinkCard({ text }: { text: string }) {
  const url = firstUrl(text || "");
  const ours = !!url && !!parseCardLink(url, KNOWN_ROOTS);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => (ours ? onAuthStateChanged(auth, setUser) : undefined), [ours]);
  if (!ours || !url) return null;
  return <div className="max-w-md"><NotesAppCard url={url} user={user} /></div>;
}
