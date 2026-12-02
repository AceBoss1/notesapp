import type { Metadata } from "next";
import CubeUpload from "@/components/cube/CubeUpload";

// Uploading a NotesCube video (owner, 2 Dec 2026): pick, check, send to Stream with progress, fill in the details, publish when ready.
export const metadata: Metadata = { title: "Upload a video", robots: { index: false, follow: false } };

export default function CubeUploadPage() {
  return <CubeUpload />;
}
