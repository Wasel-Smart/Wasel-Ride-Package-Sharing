import { readFileSync } from 'node:fs';

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node scripts/verify-production-supabase-env.mjs <env-file>');
  process.exit(2);
}

const variables = Object.fromEntries(
  readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*(?:export\s+)?([^#=\s]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map(([, key, rawValue]) => [key, rawValue.replace(/^(['"])(.*)\1$/, '$2')]),
);

const expectedProjectUrl = 'https://ztsuuvetsiufqzeabfbr.supabase.co';
let failed = false;

const urlMatches = variables.VITE_SUPABASE_URL === expectedProjectUrl;
console.log(`VITE_SUPABASE_URL: ${urlMatches ? 'correct live project' : variables.VITE_SUPABASE_URL ? 'mismatch' : 'missing'}`);
failed ||= !urlMatches;

for (const name of ['VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
  const value = variables[name] ?? '';
  const matches = value.startsWith('sb_publishable_') && value.length > 'sb_publishable_'.length;
  console.log(`${name}: ${matches ? 'valid publishable key format' : value ? 'invalid or legacy key format' : 'missing'}`);
  failed ||= !matches;
}

process.exitCode = failed ? 1 : 0;
