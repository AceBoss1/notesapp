import type { Metadata } from "next";
import CameraFilesPage from "@/components/studio/CameraFilesPage";

export const metadata: Metadata = { title: "Camera files · Media Studio Pro", robots: { index: false } };

// /studio/recordings/{roomId}: every camera's file for one show, for the host and producers, for 30 days after it ends
// (lib/camera-recordings.ts). Linked from the show's Camera files tab and from the host's ended-show screen.
export default function Page({ params }: { params: { id: string } }) {
  return <CameraFilesPage roomId={params.id} />;
}
