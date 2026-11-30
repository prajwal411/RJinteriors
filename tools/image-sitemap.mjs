// Adds Google image-sitemap entries to the built sitemap(s), after the site is built:
//   node scripts/image-sitemap.mjs [distDir]
// For every <loc> in dist/sitemap*.xml it reads that page's HTML, takes the real photos in
// <main> (largest file from srcset, raster images only; logos, icons and SVG drawings are
// skipped) and lists them under the page, so Google Images and Lens can find them.
// SEO plan, week 2 (photo fixes and image sitemap).
import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] || "dist";
const SKIP = /logo|icon|favicon|mark|badge|avatar|sprite|og[-/]|\.svg(\?|$)/i;

const pick = (re, s) => (s.match(re) || [])[1];

function imagesIn(html, origin) {
  const main = pick(/<main[^>]*>([\s\S]*?)<\/main>/i, html) ?? html;
  const out = new Set();
  for (const tag of main.match(/<img\b[^>]*>/gi) ?? []) {
    let src = pick(/\bsrc="([^"]+)"/i, tag);
    const srcset = pick(/\bsrcset="([^"]+)"/i, tag);
    if (srcset) {
      // Largest candidate: "url 640w, url 1600w"
      const cands = srcset.split(",").map((c) => c.trim().split(/\s+/)).map(([u, w]) => [u, parseInt(w) || 0]);
      cands.sort((a, b) => b[1] - a[1]);
      if (cands[0]?.[0]) src = cands[0][0];
    }
    if (!src || src.startsWith("data:") || SKIP.test(src)) continue;
    if (!/\.(webp|jpe?g|png|avif)(\?|$)/i.test(src)) continue;
    const url = new URL(src.replace(/&amp;/g, "&"), origin + "/").href;
    if (url.startsWith(origin)) out.add(url);
  }
  return [...out];
}

const files = (await readdir(dist)).filter((f) => /^sitemap.*\.xml$/.test(f));
let total = 0;
for (const f of files) {
  const path = join(dist, f);
  let xml = await readFile(path, "utf8");
  if (!/<urlset/.test(xml) || /<image:image>/.test(xml)) continue;
  xml = xml.replace(/<urlset([^>]*)>/, (m, attrs) =>
    attrs.includes("sitemap-image") ? m : `<urlset${attrs} xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">`,
  );
  xml = xml.replace(/<url>([\s\S]*?)<\/url>/g, (block, inner) => {
    const loc = pick(/<loc>([^<]+)<\/loc>/, inner);
    if (!loc) return block;
    const u = new URL(loc);
    const page = join(dist, decodeURIComponent(u.pathname), u.pathname.endsWith("/") ? "index.html" : "");
    const file = existsSync(page) ? page : existsSync(`${page}.html`) ? `${page}.html` : null;
    if (!file) return block;
    return readFileSyncSafe(file, (html) => {
      const imgs = imagesIn(html, u.origin);
      total += imgs.length;
      if (!imgs.length) return block;
      const tags = imgs.map((i) => `<image:image><image:loc>${i.replace(/&/g, "&amp;")}</image:loc></image:image>`).join("");
      return block.replace("</url>", `${tags}</url>`);
    });
  });
  await writeFile(path, xml);
}
console.log(`image-sitemap: ${total} images added across ${files.length} sitemap file(s).`);

import { readFileSync } from "node:fs";
function readFileSyncSafe(file, fn) {
  return fn(readFileSync(file, "utf8"));
}
