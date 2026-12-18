import type { MetadataRoute } from "next";

/** deploy: a private workspace. Nothing here is for search engines. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
