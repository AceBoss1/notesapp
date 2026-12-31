import type { Metadata } from "next";
import SignupFlow from "@/components/SignupFlow";
import ConnectBanner from "@/components/ConnectBanner";
import { connectMetadata, connectUsername } from "@/lib/connect-card";
import { connectPerson } from "@/lib/connect-card-server";

type Props = { searchParams: { by?: string | string[] } };

// Reached through a member's referral link (/r/<username> → /signup?by=<username>): "Let's connect on #NotesApp" with their name
// and photo, in the preview and above the form (lib/connect-card.ts).
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return connectMetadata(await connectPerson(connectUsername(searchParams.by)), "join") ?? {};
}

export default async function SignupPage({ searchParams }: Props) {
  const person = await connectPerson(connectUsername(searchParams.by));
  return (
    <>
      {person && <div className="px-4 pt-4"><ConnectBanner person={person} note={`@${person.username} invited you. Join free, then follow, message or book them.`} /></div>}
      <SignupFlow />
    </>
  );
}
