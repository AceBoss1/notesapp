import type { Metadata } from "next";
import SoundClaimForm from "@/components/sounds/SoundClaimForm";

// /sounds/<id>/claim: the claim link every Original sound carries (lib/original-sounds.ts). Open to anyone, signed in or not.
export const metadata: Metadata = { title: "Claim a sound · NotesApp Sounds", robots: { index: false } };

export default function SoundClaimRoute({ params }: { params: { id: string } }) {
  return <section className="mx-auto max-w-[680px] px-4 pb-16 pt-8 sm:px-6"><SoundClaimForm id={params.id} /></section>;
}
