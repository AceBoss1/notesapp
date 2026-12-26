import { Suspense } from "react";
import type { Metadata } from "next";
import NotificationsClient from "@/components/notifications/NotificationsClient";

export const metadata: Metadata = { title: "Notifications", description: "What's new for you on #NotesApp: people, orders and money, and updates.", robots: { index: false } };

export default function NotificationsPage() {
  return <Suspense><NotificationsClient /></Suspense>;
}
