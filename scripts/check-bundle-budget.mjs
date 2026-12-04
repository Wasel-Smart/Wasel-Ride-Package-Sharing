#!/usr/bin/env node
/**
 * Bundle budget gate: run AFTER `npm run build`.
 *
 *   npm run check:bundle
 *   BUNDLE_EAGER_GZIP_KB=250 npm run check:bundle
 *   node scripts/check-bundle-budget.mjs --warn-only
 *
 * "Eager" = what a first visit must download before the app can run: the module
 * entry script in dist/index.html plus every <link rel="modulepreload">.
 * Lazy route chunks are reported for information only.
 *
 * Fails (exit 1) when:
 *   1. the eager graph, gzipped, exceeds the budget, or
 *   2. a heavy library that must stay lazy (three.js, Leaflet, Recharts) leaks
 *      into the eager graph.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const DIST = path.resolve(process.env.BUNDLE_DIST_DIR || 'dist');
const BUDGET_KB = Number(process.env.BUNDLE_EAGER_GZIP_KB || 300);
const WARN_ONLY = process.argv.includes('--warn-only');

// Strings that survive minification and identify a library inside a chunk.
const MUST_STAY_LAZY = [
  { name: 'three.js', signature: 'WebGLRenderer' },
  { name: 'Leaflet', signature: 'leaflet-pane' },
  { name: 'Recharts', signature: 'recharts-wrapper' },
];

const kb = bytes => bytes / 1024;
const fmt = bytes => `${kb(bytes).toFixed(1)} KB`;

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

const indexPath = path.join(DIST, 'index.html');
if (!existsSync(indexPath)) {
  fail(`dist/index.html not found at ${indexPath}. Run "npm run build" first.`);
}

const html = readFileSync(indexPath, 'utf8');

function collect(regex) {
  return [...html.matchAll(regex)].map(match => match[1]).filter(Boolean);
}

const entrySrcs = collect(/<script[^>]*type="module"[^>]*src="([^"]+\.js)"/g);
const preloadHrefs = collect(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+\.js)"/g);
const eagerRefs = [...new Set([...entrySrcs, ...preloadHrefs])];

if (eagerRefs.length === 0) {
  fail('No module entry script found in dist/index.html. Was the build output changed?');
}

function resolveAsset(ref) {
  const clean = ref.split('?')[0].replace(/^\//, '');
  return path.join(DIST, clean);
}

function measure(file) {
  const raw = readFileSync(file);
  return { raw: raw.length, gzip: gzipSync(raw, { level: 9 }).length, text: raw.toString('utf8') };
}

const eager = eagerRefs
  .map(ref => ({ ref, file: resolveAsset(ref) }))
  .filter(item => existsSync(item.file))
  .map(item => ({ ...item, ...measure(item.file) }));

const eagerGzip = eager.reduce((sum, item) => sum + item.gzip, 0);
const eagerRaw = eager.reduce((sum, item) => sum + item.raw, 0);

console.log('\nEager JavaScript (downloaded on first visit)');
console.log('─'.repeat(72));
for (const item of eager.sort((a, b) => b.gzip - a.gzip)) {
  console.log(`${fmt(item.gzip).padStart(10)} gz  ${fmt(item.raw).padStart(10)} raw  ${path.basename(item.file)}`);
}
console.log('─'.repeat(72));
console.log(`${fmt(eagerGzip).padStart(10)} gz  ${fmt(eagerRaw).padStart(10)} raw  TOTAL (budget ${BUDGET_KB} KB gzip)`);

// Information only: the biggest lazy chunks, so the next optimisation target is obvious.
const jsDir = path.join(DIST, 'assets', 'js');
if (existsSync(jsDir)) {
  const eagerNames = new Set(eager.map(item => path.basename(item.file)));
  const lazy = readdirSync(jsDir)
    .filter(name => name.endsWith('.js') && !eagerNames.has(name))
    .map(name => ({ name, size: statSync(path.join(jsDir, name)).size }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 5);
  if (lazy.length > 0) {
    console.log('\nLargest lazy chunks (info only)');
    for (const chunk of lazy) {
      console.log(`${fmt(chunk.size).padStart(10)} raw  ${chunk.name}`);
    }
  }
}

const problems = [];

if (kb(eagerGzip) > BUDGET_KB) {
  problems.push(
    `Eager JS is ${kb(eagerGzip).toFixed(1)} KB gzip, over the ${BUDGET_KB} KB budget. ` +
      'Find what moved into the entry graph with "npm run bundle:analyze".',
  );
}

for (const lib of MUST_STAY_LAZY) {
  const leaked = eager.filter(item => item.text.includes(lib.signature));
  if (leaked.length > 0) {
    problems.push(
      `${lib.name} leaked into the eager graph (${leaked.map(item => path.basename(item.file)).join(', ')}). ` +
        'It must only load through a dynamic import().',
    );
  }
}

if (problems.length > 0) {
  console.error('\nBundle budget violations:');
  for (const problem of problems) {console.error(`  ✗ ${problem}`);}
  if (WARN_ONLY) {
    console.warn('\n(--warn-only) not failing the build.');
    process.exit(0);
  }
  process.exit(1);
}

console.log('\n✓ Bundle budget respected; heavy libraries are lazy.');
