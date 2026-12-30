import type { Metadata } from "next";
import BigScreen from "@/components/viewing/BigScreen";

// Outside the site's own frame: this page is the whole screen in a hall.
export const metadata: Metadata = { title: "The big screen", robots: { index: false, follow: false } };
export default function Page() { return <BigScreen />; }
