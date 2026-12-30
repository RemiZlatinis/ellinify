import type { APIRoute } from "astro";
import { SITE_URL } from "../config";

export const GET: APIRoute = () => {
  // /downloads/ holds payload zips for the app/catalog mirrors — not crawlable content.
  const body = `User-agent: *\nAllow: /\nDisallow: /downloads/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
