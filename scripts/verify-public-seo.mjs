import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const sitemap = read('../public/sitemap.xml');
const robots = read('../public/robots.txt');
const structuredData = read('../src/features/home/sections/StructuredData.tsx');
const seoHelpers = read('../src/utils/seo.tsx');

const failures = [];
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};

assert(/<title>[^<]{8,120}<\/title>/i.test(html), 'index.html must provide a descriptive title.');
assert(/<meta\s+name="description"\s+content="[^"]{80,}"\s*\/>/i.test(html), 'index.html must provide a substantive meta description.');
assert(/<link\s+rel="canonical"\s+href="https:\/\/wasel14\.online\/"\s*\/>/i.test(html), 'Homepage canonical must use the apex HTTPS URL.');
assert(/property="og:title"/i.test(html) && /property="og:description"/i.test(html) && /property="og:image"/i.test(html), 'Open Graph title, description and image are required.');
assert(/name="twitter:card"/i.test(html) && /name="twitter:image"/i.test(html), 'Twitter large-image metadata is required.');
assert(/id="wasel-pre-hydration"/i.test(html) && /<h1[\s>]/i.test(html), 'A meaningful pre-hydration heading must be present for non-JS crawlers.');
assert(/href="\/app\/routes"/i.test(html) && /href="\/trust"/i.test(html), 'Pre-hydration content must link to public routes and the Trust Center.');
assert(/@type': 'Organization'/.test(structuredData) && /@type': 'WebSite'/.test(structuredData) && /@type': 'Service'/.test(structuredData), 'Organization, WebSite and Service JSON-LD schemas are required.');
assert(/alternateName: 'واصل'/.test(structuredData), 'Arabic brand name in structured data must be spelled واصل.');
assert(!/upsertHreflang\(/.test(seoHelpers) && !/hreflang="/i.test(html), 'Do not emit duplicate hreflang URLs until localized URLs are distinct.');

const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const lastmods = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1]);
assert(locations.length > 0, 'Sitemap must contain at least one public URL.');
assert(new Set(locations).size === locations.length, 'Sitemap URLs must be unique.');
assert(locations.every((url) => url.startsWith('https://wasel14.online/')), 'Sitemap URLs must use the canonical HTTPS host.');
assert(lastmods.length === locations.length && lastmods.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))), 'Every sitemap URL must have a valid lastmod date.');
assert(/Sitemap:\s*https:\/\/wasel14\.online\/sitemap\.xml/i.test(robots), 'robots.txt must point to the canonical sitemap.');

if (failures.length) {
  console.error('Public SEO checks failed:');
  for (const failure of failures) console.error(` - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Public SEO checks passed: metadata, crawlable shell, structured data, canonical sitemap and robots.txt (${locations.length} URLs).`);
}
