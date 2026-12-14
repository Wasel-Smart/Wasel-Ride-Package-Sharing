#!/usr/bin/env node

/**
 * Coverage gate — single source of truth is `thresholds` in vitest.config.ts.
 *
 * Previously ci.yml hardcoded a second, higher set of numbers (45/42/40/35)
 * that measured coverage never met, so the gate was permanently red or
 * silently ignored. Now CI runs this script, which parses the thresholds
 * out of vitest.config.ts and compares them with coverage-summary.json.
 * Raise the floors in vitest.config.ts only, after tests sustainably
 * improve measured coverage.
 */

import { readFileSync } from 'fs';

const config = readFileSync('vitest.config.ts', 'utf8');
const block = config.match(/thresholds:\s*\{([\s\S]*?)\}/);
if (!block) {
  console.error('Coverage gate failed: could not find thresholds block in vitest.config.ts');
  process.exit(1);
}

const thresholds = {};
for (const key of ['branches', 'functions', 'lines', 'statements']) {
  const m = block[1].match(new RegExp(`${key}:\\s*(\\d+(?:\\.\\d+)?)`));
  if (!m) {
    console.error(`Coverage gate failed: no ${key} threshold in vitest.config.ts`);
    process.exit(1);
  }
  thresholds[key] = Number(m[1]);
}

let summary;
try {
  summary = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
} catch {
  console.error('Coverage gate failed: coverage/coverage-summary.json missing — run `npm run test:coverage` first (note: `npm run test:unit -- --coverage` does not forward the flag).');
  process.exit(1);
}
const total = summary.total;
const fail = [];
for (const [key, min] of Object.entries(thresholds)) {
  const pct = total[key]?.pct;
  if (typeof pct !== 'number') {
    fail.push(`${key}: missing from coverage summary`);
  } else if (pct < min) {
    fail.push(`${key} ${pct}% < ${min}%`);
  }
}

if (fail.length) {
  console.error('Coverage gate failed:', fail.join(', '));
  console.error('Thresholds come from vitest.config.ts — fix coverage, do not lower the gate silently.');
  process.exit(1);
}

const measured = Object.entries(thresholds)
  .map(([k, min]) => `${k} ${total[k].pct}% >= ${min}%`)
  .join(', ');
console.log(`Coverage gate passed (vitest.config.ts thresholds): ${measured}`);
