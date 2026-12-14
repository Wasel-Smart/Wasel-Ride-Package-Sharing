#!/usr/bin/env node

import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const translationsEntry = resolve(projectRoot, 'src/locales/translations.ts');
const outputDirectory = resolve(projectRoot, 'src/locales/languages');

const build = buildSync({
  entryPoints: [translationsEntry],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
});
const bundledTranslations = build.outputFiles[0]?.text;

if (!bundledTranslations) {
  throw new Error('Unable to build locale assets from src/locales/translations.ts');
}

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'wasel-locale-assets-'));

try {
  const temporaryModule = join(temporaryDirectory, 'translations.cjs');
  writeFileSync(temporaryModule, bundledTranslations, 'utf8');

  const translations = require(temporaryModule).translations;
  if (!translations || typeof translations !== 'object') {
    throw new Error('The translation module does not export a translations object');
  }

  mkdirSync(outputDirectory, { recursive: true });

  for (const language of ['ar', 'en']) {
    const values = translations[language];
    if (!values || typeof values !== 'object') {
      throw new Error(`The translation module has no "${language}" translations`);
    }

    const outputPath = join(outputDirectory, `${language}.json`);
    const generated = `${JSON.stringify(values, null, 2)}\n`;
    try {
      if (readFileSync(outputPath, 'utf8') === generated) continue;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code !== 'ENOENT') throw error;
    }

    // Replace locale files atomically. Directly truncating a OneDrive-synced
    // file can fail during a sync or leave a partial JSON file for type-checks.
    const temporaryPath = join(outputDirectory, `.${language}.${process.pid}.tmp`);
    try {
      writeFileSync(temporaryPath, generated, 'utf8');
      renameSync(temporaryPath, outputPath);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
  }
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
