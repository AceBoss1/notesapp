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
      // Meta's indexing crawler (meta-webindexer) is kept off the whole site (Adams, 15 Dec 2026): it fetched page after page and each
      // fetch was a function call we paid for. Only that crawler is named: Facebook's and WhatsApp's link previews (facebookexternalhit)
      // and every other bot follow the rules above. A firewall rule on Vercel blocks it too, for a crawler that ignores this file. The
      // file is the same on every domain we serve.
      { userAgent: "meta-webindexer", disallow: "/" },
    ],
    sitemap: `${SITE.url}/sitemap.xml`,
  };
}
