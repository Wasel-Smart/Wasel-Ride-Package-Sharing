#!/usr/bin/env node
/**
 * Wasel Brand Validation Script
 *
 * Validates that all brand assets, tokens, and components comply with
 * the brand guidelines defined in BRAND_BOOK.md and brand-manifest.json.
 *
 * Usage: node scripts/brand-validate.js
 * CI: npm run brand:check
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BRAND_MANIFEST = path.resolve(__dirname, '../brand/brand-manifest.json');
const DESIGN_TOKENS = path.resolve(__dirname, '../packages/shared/src/design-tokens.ts');
const BRAND_BOOK = path.resolve(__dirname, '../brand/BRAND_BOOK.md');

const ERRORS = [];
const WARNINGS = [];

function logError(msg) {
  ERRORS.push(msg);
  console.error(`❌ ERROR: ${msg}`);
}

function logWarning(msg) {
  WARNINGS.push(msg);
  console.warn(`⚠️  WARNING: ${msg}`);
}

function logSuccess(msg) {
  console.log(`✅ ${msg}`);
}

// ════════════════════════════════════════════════════════════════════════════════
// VALIDATION: Brand Manifest Exists & Valid JSON
// ════════════════════════════════════════════════════════════════════════════════

function validateManifest() {
  if (!fs.existsSync(BRAND_MANIFEST)) {
    logError(`Brand manifest not found at ${BRAND_MANIFEST}`);
    return;
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(BRAND_MANIFEST, 'utf-8'));
  } catch (e) {
    logError(`Brand manifest is invalid JSON: ${e.message}`);
    return;
  }

  // Required top-level keys
  const requiredKeys = [
    'version', 'colors', 'gradients', 'logos', 'fonts',
    'spacing', 'radii', 'typography', 'motion', 'shadows',
    'touch', 'zIndex', 'iconSizes', 'breakpoints'
  ];

  for (const key of requiredKeys) {
    if (!manifest[key]) {
      logError(`Brand manifest missing required key: ${key}`);
    }
  }

  // Validate core brand colors
  const requiredColors = ['cyan', 'ink', 'green', 'orange'];
  for (const color of requiredColors) {
    if (!manifest.colors[color]) {
      logError(`Missing core brand color: ${color}`);
    }
  }

  // Validate cyan is exactly #00E5FF
  if (manifest.colors.cyan !== '#00E5FF') {
    logError(`Cyan color mismatch: expected #00E5FF, got ${manifest.colors.cyan}`);
  }

  // Validate ink is exactly #081D39
  if (manifest.colors.ink !== '#081D39') {
    logError(`Ink color mismatch: expected #081D39, got ${manifest.colors.ink}`);
  }

  logSuccess('Brand manifest structure valid');
}

// ════════════════════════════════════════════════════════════════════════════════
// VALIDATION: Design Tokens Match Manifest
// ═══════════════════════════════════════════════════════════════════════════════

function validateDesignTokens() {
  if (!fs.existsSync(DESIGN_TOKENS)) {
    logError(`Design tokens not found at ${DESIGN_TOKENS}`);
    return;
  }

  const tokensContent = fs.readFileSync(DESIGN_TOKENS, 'utf-8');
  const manifest = JSON.parse(fs.readFileSync(BRAND_MANIFEST, 'utf-8'));

  // Check brand primitives match
  const brandMatches = [
    { token: 'cyan', expected: manifest.colors.cyan },
    { token: 'ink', expected: manifest.colors.ink },
    { token: 'green', expected: manifest.colors.green },
    { token: 'orange', expected: manifest.colors.orange },
  ];

  for (const { token, expected } of brandMatches) {
    const regex = new RegExp(`${token}:\\s*['"]([^'"]+)['"]`);
    const match = tokensContent.match(regex);
    if (!match) {
      logError(`Design tokens missing brand.${token}`);
    } else if (match[1] !== expected) {
      logError(`Design tokens brand.${token} mismatch: expected ${expected}, got ${match[1]}`);
    }
  }

  // Check motion durations match brand guidelines (150, 200, 280ms)
  const durationMatches = [
    { token: 'fast', expected: 150 },
    { token: 'standard', expected: 200 },
    { token: 'slow', expected: 280 },
  ];

  for (const { token, expected } of durationMatches) {
    const regex = new RegExp(`${token}:\\s*(\\d+)`);
    const match = tokensContent.match(regex);
    if (match && parseInt(match[1], 10) !== expected) {
      logError(`Motion duration ${token} mismatch: expected ${expected}ms, got ${match[1]}ms`);
    }
  }

  logSuccess('Design tokens match brand manifest');
}

// ═══════════════════════════════════════════════════════════════════════════════
// VALIDATION: Logo Assets Exist
// ══════════════════════════════════════════════════════════════════════════════

function validateLogoAssets() {
  const manifest = JSON.parse(fs.readFileSync(BRAND_MANIFEST, 'utf-8'));

  function checkAsset(assetPath, context) {
    const fullPath = path.resolve(__dirname, '..', assetPath);
    if (!fs.existsSync(fullPath)) {
      logError(`Missing logo asset: ${assetPath} (${context})`);
    }
  }

  // Check primary logos
  const variants = ['default', 'dark', 'light', 'white'];
  const sizes = [64, 96, 160, 280, 512];
  const formats = ['png', 'webp', 'avif'];

  for (const variant of variants) {
    const variantData = manifest.logos.primary[variant];
    if (!variantData) continue;

    for (const format of formats) {
      const formatData = variantData[format];
      if (!formatData) continue;

      for (const size of sizes) {
        const assetPath = formatData[size.toString()];
        if (assetPath) {
          checkAsset(assetPath, `primary/${variant}/${format}/${size}`);
        }
      }
    }

    // Check SVG for non-white variants
    if (variant !== 'white' && variantData.svg) {
      checkAsset(variantData.svg, `primary/${variant}/svg`);
    }
  }

  // Check symbol logos
  for (const variant of ['default', 'white']) {
    const variantData = manifest.logos.symbols[variant];
    if (!variantData) continue;

    if (variantData.svg) {
      checkAsset(variantData.svg, `symbols/${variant}/svg`);
    }

    for (const format of formats) {
      const formatData = variantData[format];
      if (!formatData) continue;

      for (const size of [64, 96, 160]) {
        const assetPath = formatData[size.toString()];
        if (assetPath) {
          checkAsset(assetPath, `symbols/${variant}/${format}/${size}`);
        }
      }
    }
  }

  logSuccess('Logo assets validated');
}

// ═══════════════════════════════════════════════════════════════════════════════
// VALIDATION: No Hardcoded Brand Colors in Source
// ══════════════════════════════════════════════════════════════════════════════

function validateNoHardcodedColors() {
  const sourceDirs = [
    path.resolve(__dirname, '../src'),
    path.resolve(__dirname, '../mobile/src'),
    path.resolve(__dirname, '../packages'),
  ];

  // Brand colors that should never be hardcoded
  const forbiddenPatterns = [
    { pattern: /#00E5FF/g, name: 'cyan' },
    { pattern: /#081D39/g, name: 'ink' },
    { pattern: /#72C70D/g, name: 'green' },
    { pattern: /#FF8A0B/g, name: 'orange' },
    { pattern: /#8FA6FF/g, name: 'purple' },
    { pattern: /#FFBE5C/g, name: 'gold' },
    { pattern: /#FF7C8B/g, name: 'rose' },
    { pattern: /#95B2C9/g, name: 'slate' },
  ];

  let totalViolations = 0;
  const tokenSourceFiles = new Set([
    path.resolve(__dirname, '../packages/shared/src/tokens.ts'),
    path.resolve(__dirname, '../packages/shared/src/design-tokens.ts'),
    path.resolve(__dirname, '../src/tokens/wasel-tokens.ts'),
    path.resolve(__dirname, '../src/utils/wasel-ds.ts'),
    path.resolve(__dirname, '../src/utils/wasel-email-templates.ts'),
  ]);

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;

    const files = fs.readdirSync(dir, { withFileTypes: true });
    for (const file of files) {
      const fullPath = path.join(dir, file.name);
      if (file.isDirectory()) {
        if (!file.name.startsWith('.') && file.name !== 'node_modules' && file.name !== 'dist') {
          scanDir(fullPath);
        }
      } else if (file.name.match(/\.(ts|tsx|js|jsx|css|scss)$/)) {
        const content = fs.readFileSync(fullPath, 'utf-8');
        if (tokenSourceFiles.has(fullPath)) continue;
        for (const [lineIndex, sourceLine] of content.split(/\r?\n/).entries()) {
          const line = sourceLine.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').trim();
          if (!line || /^\*|^\//.test(line) || /^--wasel-brand-(?:ink|cyan|lime|green|ember|orange|blue):/.test(line)) {
            continue;
          }
          for (const { pattern, name } of forbiddenPatterns) {
            const matches = line.match(pattern);
            if (matches) {
              logError(`Hardcoded ${name} color (${matches[0]}) found in ${path.relative(process.cwd(), fullPath)}:${lineIndex + 1}`);
              totalViolations++;
            }
          }
        }
      }
    }
  }

  for (const dir of sourceDirs) {
    scanDir(dir);
  }

  if (totalViolations === 0) {
    logSuccess('No hardcoded brand colors in source files');
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// VALIDATION: Typography Scale
// ═════════════════════════════════════════════════════════════════════════════

function validateTypography() {
  const manifest = JSON.parse(fs.readFileSync(BRAND_MANIFEST, 'utf-8'));
  const typography = manifest.typography;

  // Check modular scale ratio (1.25)
  const sizes = [
    typography.display.size,
    typography.h1.size,
    typography.h2.size,
    typography.h3.size,
    typography.h4.size,
    typography.title.size,
    typography.body.size,
    typography.caption.size,
    typography.overline.size,
  ];

  for (let i = 1; i < sizes.length; i++) {
    const ratio = sizes[i - 1] / sizes[i];
    if (ratio < 1.15 || ratio > 1.35) {
      logWarning(`Typography scale ratio ${ratio.toFixed(2)} between ${sizes[i-1]} and ${sizes[i]} deviates from 1.25`);
    }
  }

  // Check font weights
  if (typography.display.weight > 800) {
    logError(`Display weight ${typography.display.weight} exceeds maximum 800`);
  }

  logSuccess('Typography scale validated');
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN
// ═════════════════════════════════════════════════════════════════════════════

console.log('🔍 Wasel Brand Validation\n');

validateManifest();
validateDesignTokens();
validateLogoAssets();
validateNoHardcodedColors();
validateTypography();

console.log('\n' + '='.repeat(60));
if (ERRORS.length > 0) {
  console.log(`\n❌ Validation FAILED with ${ERRORS.length} error(s)`);
  process.exit(1);
} else if (WARNINGS.length > 0) {
  console.log(`\n✅ Validation PASSED with ${WARNINGS.length} warning(s)`);
  process.exit(0);
} else {
  console.log('\n✅ All brand validations PASSED');
  process.exit(0);
}
