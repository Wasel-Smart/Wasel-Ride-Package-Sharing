#!/usr/bin/env node

/**
 * Edge deploy allowlist check.
 *
 * deploy.yml deploys only the functions listed in
 * supabase/functions/deploy-allowlist.txt. Every other function directory
 * must be classified below with a reason, so a new function cannot silently
 * exist in the repo as undeployed dead code (or get deployed by accident).
 * When a function gains a real production invoker, move it to the allowlist.
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const FUNCTIONS_DIR = 'supabase/functions';
const ALLOWLIST_PATH = join(FUNCTIONS_DIR, 'deploy-allowlist.txt');

const EXCLUDED = {
  // Duplicate implementations of make-server handlers; no production invoker
  // (frontend calls make-server for all of these surfaces).
  'booking-service': 'duplicate of make-server bookings handlers; no direct invoker',
  'trip-service': 'duplicate of make-server trips handlers; no direct invoker',
  'package-service': 'duplicate of make-server packages handlers; no direct invoker',
  'profile-service': 'duplicate of make-server profile handlers; no direct invoker',
  'trust-service': 'duplicate of make-server trust handlers; no direct invoker',
  'phone-service': 'duplicate of make-server phone verification; no direct invoker',
  'mobility-service': 'duplicate of make-server mobility handlers; dead client call removed in mobilityLiveData.ts',
  'cliq-payments': 'no direct invoker; payments owned by make-server',
  'webhooks': 'duplicate; Stripe/provider webhooks owned by make-server per stripe-payments-v2 header',
  // Workers/proxies with no production invoker wired today.
  'corridor-intelligence-worker': 'no invoker found (not reachable from outbox routing table)',
  'event-broker-proxy': 'only referenced by src/platform/*, which no route imports',
  'rate-limited-api': 'generic rate-limit demo surface; no invoker',
  'stripe-setup': 'Stripe Sync vendor-bundle entrypoint; no invoker',
  // 'run-migration' (one-off DDL-over-HTTP helper) was deleted 2026-12-14.
  // If it ever returns, classify it here — never deploy it via CI.
};

const problems = [];

let allowlist = [];
try {
  allowlist = readFileSync(ALLOWLIST_PATH, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
} catch {
  problems.push(`missing ${ALLOWLIST_PATH}`);
}

const dirs = readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('_') && e.name !== 'tests')
  .map((e) => e.name);

for (const name of allowlist) {
  if (!dirs.includes(name)) problems.push(`allowlist entry "${name}" has no function directory`);
  if (Object.prototype.hasOwnProperty.call(EXCLUDED, name)) {
    problems.push(`"${name}" is both allowlisted and excluded`);
  }
}
for (const name of dirs) {
  if (!allowlist.includes(name) && !Object.prototype.hasOwnProperty.call(EXCLUDED, name)) {
    problems.push(`"${name}" is not classified: add it to deploy-allowlist.txt (with a production invoker) or to EXCLUDED in scripts/check-edge-deploy-allowlist.mjs with a reason`);
  }
}
for (const name of Object.keys(EXCLUDED)) {
  if (!dirs.includes(name)) problems.push(`EXCLUDED entry "${name}" has no function directory (stale classification)`);
}

if (problems.length) {
  console.error('Edge deploy allowlist check FAILED:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`Edge deploy allowlist OK: ${allowlist.length} deployed (${allowlist.join(', ')}), ${Object.keys(EXCLUDED).length} excluded with reasons.`);
