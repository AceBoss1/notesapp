import type { Metadata } from "next";
import ClockitStudio from "@/components/clockit/ClockitStudio";
import { CLOCKIT_NAME } from "@/lib/clockit";

export const metadata: Metadata = {
  title: `Make a ClockIt · ${CLOCKIT_NAME}`,
  description: "Record or upload a short video for 👌 ClockIt-Na, with looks, words on screen, a NotesApp Sound and remix.",
};

// The ClockIt-Na studio: record (clips, timer, looks, words) or upload, then post as a Media video. ?remix=<post> starts a remix,
// ?song=<id> starts with a NotesApp Sound.
export default function ClockitCreatePage() {
  return <ClockitStudio />;
}
