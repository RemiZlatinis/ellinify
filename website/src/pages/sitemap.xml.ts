import type { APIRoute } from "astro";
import { SITE_URL } from "../config";
import { ROUTES } from "../content/site";

const pages = [
  ROUTES.home,
  ROUTES.games,
  ROUTES.download,
  ROUTES.safety,
  ROUTES.requests,
  ROUTES.credits,
];

// v0.1.7 release date (see STATUS.md) — last meaningful content refresh of every public page.
const LASTMOD = "2026-12-30";

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const GET: APIRoute = () => {
  const urls = pages
    .map((route) => {
      const loc = escapeXml(new URL(route, `${SITE_URL}/`).toString());
      return `  <url><loc>${loc}</loc><lastmod>${LASTMOD}</lastmod></url>`;
    })
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
