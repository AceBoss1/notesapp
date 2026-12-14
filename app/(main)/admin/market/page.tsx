"use client";

import ContentProductPage from "@/components/admin/ContentProductPage";
import ProductSettings from "@/components/admin/ProductSettings";

// Admin → Content → Notes Market (lib/content-products.ts): items members sell from their shops (storeItems), with views and saves
// (storeStats) and orders (storeOrders). Its settings live in Pricing (Inventory, Logistics network); shops are looked after in Shops.
export default function AdminMarketPage() {
  return (
    <ContentProductPage product="market" blurb="Notes Market lists what members sell from their shops: physical items, downloads and view-only files."
      settings={(user, access) => (
        <ProductSettings user={user} access={access}
          elsewhere={[
            { href: "/admin/shops", label: "Shops", note: "which shops can take orders, and hiding or showing one on the Merch Store page (Customer care, Trust & safety)" },
            { href: "/admin/content-checks", label: "Content checks", note: "AI checks on new items, and the review queue (Trust & safety)" },
            { href: "/admin/pricing#inventory", label: "Pricing → Inventory", note: "the stock add-on's price and trial (super admins)" },
            { href: "/admin/pricing#logistics", label: "Pricing → Logistics network", note: "the delivery partners' add-on and our commission (super admins)" },
            { href: "/admin/payments", label: "Payments", note: "store order payouts and refunds (Finance)" },
          ]} />
      )} />
  );
}
