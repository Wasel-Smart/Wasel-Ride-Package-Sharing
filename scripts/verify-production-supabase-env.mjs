import { readFileSync } from 'node:fs';

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node scripts/verify-production-supabase-env.mjs <env-file>');
  process.exit(2);
}

const variables = Object.fromEntries(
  readFileSync(filePath, 'utf8')
    .split(/\\r?\\n/)
    .map((line) => line.match(/^\\s*(?:export\\s+)?([^#=\\s]+)\\s*=\\s*(.*?)\\s*$/))
    .filter(Boolean)
    .map(([, key, rawValue]) => [key, rawValue.replace(/^(['\"])(.*)\\1$/, '$2')]),
);

// Keep the project identity public and stable, but never pin an API key in source.
const ACTIVE_SUPABASE_PROJECT_REF = 'abkppuprydocccriuitk';
const expectedUrl = `https://${ACTIVE_SUPABASE_PROJECT_REF}.supabase.co`;
const urlMatches = variables.VITE_SUPABASE_URL === expectedUrl;
console.log(`VITE_SUPABASE_URL: ${urlMatches ? 'correct' : variables.VITE_SUPABASE_URL ? 'mismatch' : 'missing'}`);

const publishableKey = variables.VITE_SUPABASE_PUBLISHABLE_KEY || variables.VITE_SUPABASE_ANON_KEY || '';
const validPublishableKey = publishableKey.startsWith('sb_publishable_') && !/YOUR_|PASTE_YOUR|PLACEHOLDER/i.test(publishableKey);
console.log(`VITE_SUPABASE_PUBLISHABLE_KEY: ${validPublishableKey ? 'present' : 'missing or invalid format'}`);

let aliasesMatch = true;
for (const name of ['VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
  const value = variables[name];
  if (value && value !== publishableKey) {
    aliasesMatch = false;
    console.log(`${name}: differs from the selected publishable key`);
  }
}
console.log(`Supabase public-key aliases: ${aliasesMatch ? 'consistent' : 'mismatch'}`);

process.exitCode = urlMatches && validPublishableKey && aliasesMatch ? 0 : 1;
