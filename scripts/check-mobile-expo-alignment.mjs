#!/usr/bin/env node
/**
 * Mobile dependency alignment gate.
 *
 * Every Expo SDK ships bundledNativeModules.json: the exact version each native
 * module must have for that SDK. `expo install --fix` writes those versions, but
 * nothing stopped package.json from drifting (a dependency bump had left
 * `expo` one SDK ahead of the expo-* packages, and react-native two minors behind).
 *
 * This script compares mobile/package.json with the table that ships INSIDE the
 * installed `expo` package, so it is always right for whichever SDK is installed.
 *
 * Usage:  node scripts/check-mobile-expo-alignment.mjs [--warn-only]
 * Fix:    cd mobile && npx expo install --fix
 *
 * Deliberate exceptions go in mobile/expo-alignment-allowlist.json, each with a
 * written reason.
 */
import fs from 'node:fs';
import path from 'node:path';

const warnOnly = process.argv.includes('--warn-only');
const mobileDir = process.env.MOBILE_DIR
  ? path.resolve(process.env.MOBILE_DIR)
  : path.resolve(import.meta.dirname, '..', 'mobile');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const pkg = readJson(path.join(mobileDir, 'package.json'));
const tablePath = path.join(mobileDir, 'node_modules', 'expo', 'bundledNativeModules.json');
const installedExpoPath = path.join(mobileDir, 'node_modules', 'expo', 'package.json');

if (!fs.existsSync(tablePath) || !fs.existsSync(installedExpoPath)) {
  console.error('[expo-alignment] expo is not installed in mobile/. Run `npm ci` in mobile/ first.');
  process.exit(warnOnly ? 0 : 1);
}

const table = readJson(tablePath);
const installedExpo = readJson(installedExpoPath).version;
const allowlistPath = path.join(mobileDir, 'expo-alignment-allowlist.json');
const allowlist = fs.existsSync(allowlistPath) ? readJson(allowlistPath) : {};

const declared = { ...pkg.dependencies, ...pkg.devDependencies };
const problems = [];

// 1. Declared versions must equal the SDK table.
for (const [name, expected] of Object.entries(table)) {
  if (!(name in declared)) { continue; }
  if (name in allowlist) { continue; }
  if (declared[name] !== expected) {
    problems.push(`${name}: package.json has "${declared[name]}", the installed SDK expects "${expected}"`);
  }
}

// 2. The declared `expo` range must accept the installed SDK.
const major = v => Number(String(v).replace(/^[^\d]*/, '').split('.')[0]);
const minor = v => Number(String(v).replace(/^[^\d]*/, '').split('.')[1] ?? 0);
if (declared.expo && major(declared.expo) !== major(installedExpo)) {
  problems.push(`expo: package.json range "${declared.expo}" is SDK ${major(declared.expo)} but SDK ${major(installedExpo)} (${installedExpo}) is installed. Run npm install in mobile/.`);
}

// 3. The installed react-native must match the SDK's react-native (major.minor).
const rnPath = path.join(mobileDir, 'node_modules', 'react-native', 'package.json');
if (fs.existsSync(rnPath) && table['react-native']) {
  const installedRn = readJson(rnPath).version;
  if (major(installedRn) !== major(table['react-native']) || minor(installedRn) !== minor(table['react-native'])) {
    problems.push(`react-native: ${installedRn} is installed, SDK ${major(installedExpo)} requires ${table['react-native']}`);
  }
}

for (const name of Object.keys(allowlist)) {
  if (!allowlist[name] || String(allowlist[name]).trim().length < 10) {
    problems.push(`allowlist entry "${name}" needs a written reason (at least 10 characters)`);
  }
}

if (problems.length === 0) {
  console.log(`[expo-alignment] OK: mobile/package.json matches Expo SDK ${major(installedExpo)} (${Object.keys(allowlist).length} allowlisted).`);
  process.exit(0);
}

console.error(`[expo-alignment] ${problems.length} problem(s) against Expo SDK ${major(installedExpo)}:`);
for (const problem of problems) { console.error(`  - ${problem}`); }
console.error('\nFix: cd mobile && npx expo install --fix   (then commit package.json and package-lock.json)');
process.exit(warnOnly ? 0 : 1);
