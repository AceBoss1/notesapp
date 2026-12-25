import type { Metadata } from "next";
import ChatPage from "@/components/chat-button/ChatPage";
import { getAdminDb } from "@/lib/firebase-admin";
import { chatButtonView } from "@/lib/chat-button-server";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { username: string } }): Promise<Metadata> {
  const b = await chatButtonView(getAdminDb(), params.username).catch(() => null);
  return { title: b ? `Chat with ${b.name} · NotesChat` : "NotesChat", description: b?.greeting, robots: { index: false } };
}

// The NotesChat button's chat page (lib/chat-button.ts): from the button on a page or website, or the link in a bio.
export default async function Chat({ params }: { params: { username: string } }) {
  const button = await chatButtonView(getAdminDb(), params.username).catch(() => null);
  return <ChatPage username={params.username} button={button} />;
}
