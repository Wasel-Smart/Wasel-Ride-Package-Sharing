#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./check-observability-config.mjs', import.meta.url));
const baseEnv = {
  PATH: process.env.PATH || '',
  SYSTEMROOT: process.env.SYSTEMROOT || '',
};

const scenarios = [
  {
    name: 'Vercel Preview warns instead of blocking a preview build',
    env: { VERCEL: '1', VERCEL_ENV: 'preview' },
    expectedExit: 0,
    expectedOutput: '--warn-only: exiting 0',
  },
  {
    name: 'Vercel Production blocks missing observability configuration',
    env: { VERCEL: '1', VERCEL_ENV: 'production' },
    expectedExit: 1,
    expectedOutput: 'Production observability is broken',
  },
  {
    name: 'Vercel build with unknown environment fails closed',
    env: { VERCEL: '1' },
    expectedExit: 1,
    expectedOutput: 'Production observability is broken',
  },
  {
    name: 'GitHub CI warns without production environment variables',
    env: { CI: 'true' },
    expectedExit: 0,
    expectedOutput: '--warn-only: exiting 0',
  },
];

let failures = 0;
for (const scenario of scenarios) {
  const result = spawnSync(process.execPath, [checker], {
    encoding: 'utf8',
    env: { ...baseEnv, ...scenario.env },
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const passed =
    !result.error &&
    result.status === scenario.expectedExit &&
    output.includes(scenario.expectedOutput);

  if (passed) {
    console.log(`✓ ${scenario.name}`);
  } else {
    failures += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(`  expected exit: ${scenario.expectedExit}; actual: ${result.status}`);
    console.error(`  expected output marker: ${scenario.expectedOutput}`);
    if (result.error) { console.error(`  process error: ${result.error.message}`); }
    console.error(output.slice(-2500));
  }
}

if (failures > 0) {
  console.error(`\n${failures} observability environment test(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll observability environment tests passed.');
}
