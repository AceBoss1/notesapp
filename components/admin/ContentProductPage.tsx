"use client";

import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import type { Access } from "@/lib/admin-access";
import { contentProduct, type ContentProductKey } from "@/lib/content-products";
import ProductOverview from "@/components/admin/ProductOverview";
import AdItems from "@/components/admin/AdItems";
import { AD_ITEM_CONTENT_KEY, AD_ITEM_KINDS } from "@/lib/ad-earnings";

// The frame of a content product's page under Admin → Content (lib/content-products.ts): its name and what it is, its analytics
// (ProductOverview), what each item makes from adverts on the products that carry them (AdItems: journals, NotesCube, ClockIt-Na,
// NotesDrama), then its settings (ProductSettings, passed in) and anything else the product's staff work on (children).
export default function ContentProductPage({ product, blurb, settings, children }: {
  product: ContentProductKey; blurb: React.ReactNode;
  settings?: (user: User, access: Access | null) => React.ReactNode;
  children?: (user: User, access: Access | null) => React.ReactNode;
}) {
  const { user, access, loading } = useAdminAuth();
  const p = contentProduct(product)!;
  const adKind = AD_ITEM_KINDS.find((k) => AD_ITEM_CONTENT_KEY[k] === product);
  if (loading || !user) return <div className="px-6 py-24 text-center text-slate">Loading…</div>;
  return (
    <section className="mx-auto max-w-5xl px-4 py-14">
      <p className="eyebrow text-crimson">Admin · Content</p>
      <h1 className="mt-1 font-display text-4xl text-ink">{p.name}</h1>
      <p className="mt-2 text-sm text-slate">{blurb} <Link href={p.site} className="text-crimson underline">Open {p.name}</Link></p>
      <ProductOverview user={user} product={product} />
      {adKind && <AdItems user={user} kind={adKind} />}
      {settings?.(user, access)}
      {children?.(user, access)}
    </section>
  );
}
