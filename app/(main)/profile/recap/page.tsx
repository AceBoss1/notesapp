import RecapApp from "@/components/recap/RecapApp";

export const metadata = { title: "Your recap · #NotesApp", robots: { index: false } };

// Your month and your year on #NotesApp (components/recap/RecapApp.tsx, lib/recap.ts).
export default function RecapPage() {
  return <RecapApp />;
}
