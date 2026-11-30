import type { MetadataRoute } from 'next';

// Dayloop is on the public internet only so its people can reach it. Search
// engines have no business here.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
