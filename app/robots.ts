import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        // The API answers pages and apps, not readers: crawlers fetching it only cost requests (14 Dec 2026). Link previews
        // (Open Graph pictures) are pages, so they stay allowed.
        allow: ["/", "/api/coupons/card"], // a coupon's share picture is served from the API
        disallow: ["/admin", "/api/"],
      },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
