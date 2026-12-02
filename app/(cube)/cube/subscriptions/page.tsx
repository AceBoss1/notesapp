import type { Metadata } from "next";
import { CubeSubscriptions } from "@/components/cube/CubeLists";

// The member's NotesCube subscriptions (owner, 2 Dec 2026): their channels and the latest from them. Guests are asked to sign in.
export const metadata: Metadata = { title: "Subscriptions", robots: { index: false, follow: false } };

export default function CubeSubscriptionsPage() {
  return <CubeSubscriptions />;
}
