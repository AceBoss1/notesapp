import ShopItemView from "@/components/ShopItemView";

// Rendered on the first visit to each address, then served from Vercel's cache and refreshed in the background
// (see `revalidate`), instead of running a function on every view.
export const revalidate = 86400; // a day (was 5 minutes): this page is a shell; what it shows loads live in the browser
export async function generateStaticParams() {
  return [];
}

export default function Page() {
  return <ShopItemView />;
}
