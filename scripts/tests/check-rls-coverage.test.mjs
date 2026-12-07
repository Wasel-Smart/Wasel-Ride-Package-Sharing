import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(repoRoot, 'scripts/check-rls-coverage.mjs');

function runChecker({ migration, allowlist = {} }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wasel-rls-gate-'));
  const migrations = path.join(temp, 'migrations');
  const allowPath = path.join(temp, 'allowlist.json');
  fs.mkdirSync(migrations);
  fs.writeFileSync(path.join(migrations, '000_test.sql'), migration);
  fs.writeFileSync(allowPath, JSON.stringify(allowlist));
  try {
    return spawnSync(process.execPath, [checker, migrations, allowPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

test('allowlist cannot exempt a table with RLS disabled', () => {
  const result = runChecker({
    migration: 'CREATE TABLE public.sensitive_records (id uuid primary key);',
    allowlist: { sensitive_records: 'Service-only table; direct client access is intentionally denied.' },
  });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /without ROW LEVEL SECURITY/);
});

test('allowlist can document an intentional deny-all table only when RLS is enabled', () => {
  const result = runChecker({
    migration: [
      'CREATE TABLE public.internal_records (id uuid primary key);',
      'ALTER TABLE public.internal_records ENABLE ROW LEVEL SECURITY;',
    ].join('\n'),
    allowlist: { internal_records: 'Service-only table; direct client access is intentionally denied.' },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('non-allowlisted table with RLS enabled but no policies fails closed', () => {
  const result = runChecker({
    migration: [
      'CREATE TABLE public.orphaned_records (id uuid primary key);',
      'ALTER TABLE public.orphaned_records ENABLE ROW LEVEL SECURITY;',
    ].join('\n'),
  });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /with RLS enabled but no policies/);
});

test('table with RLS enabled and an explicit policy passes', () => {
  const result = runChecker({
    migration: [
      'CREATE TABLE public.user_records (id uuid primary key);',
      'ALTER TABLE public.user_records ENABLE ROW LEVEL SECURITY;',
      'CREATE POLICY user_records_owner ON public.user_records FOR SELECT TO authenticated USING (true);',
    ].join('\n'),
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
