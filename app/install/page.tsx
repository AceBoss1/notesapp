import type { Metadata } from "next";
import InstallGuide from "@/components/InstallGuide";
import ConnectBanner from "@/components/ConnectBanner";
import { connectMetadata, connectUsername } from "@/lib/connect-card";
import { connectPerson } from "@/lib/connect-card-server";

type Props = { searchParams: { by?: string | string[] } };

const PLAIN: Metadata = {
  title: "Install NotesApp",
  description: "Install #NotesApp from your browser on a phone, tablet or computer. No store needed. Steps for your device.",
};

// A member's install link (app.<domain>/install?by=<username>, components/InviteLinkCard.tsx) shows "Let's connect on #NotesApp" with
// their name and photo (lib/connect-card.ts); a plain visit keeps the install preview.
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return connectMetadata(await connectPerson(connectUsername(searchParams.by)), "install") ?? PLAIN;
}

// Reachable on the app address (app.notesapp.name.ng/install), linked from its welcome screen's "Download on mobile" button.
export default async function InstallPage({ searchParams }: Props) {
  const person = await connectPerson(connectUsername(searchParams.by));
  return (
    <InstallGuide top={person ? <ConnectBanner person={person} note={`@${person.username} invited you. Install it free, then follow, message or book them.`} /> : undefined} />
  );
}
