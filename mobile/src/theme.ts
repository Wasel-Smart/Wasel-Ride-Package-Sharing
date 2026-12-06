/**
 * Wasel Mobile Theme
 *
 * Derives from unified design tokens (packages/shared/src/design-tokens.ts)
 * so web, mobile, and brand stay in sync.
 *
 * Brand rule: ONE hero color (cyan) for actions + ONE support color (green)
 * for success/route/"go" meaning. Every other hue is semantic only.
 */

import {
  brand,
  darkColors,
  lightColors,
  spacing,
  radii,
  typography as sharedTypography,
  motion,
  touch,
} from '../../packages/shared/src/design-tokens';
import { neon } from './styles/neon';

// Re-export unified tokens so existing imports from '../theme' keep working.
export const typography = {
  ...sharedTypography,
  heading: sharedTypography.h2,
  lead: sharedTypography.body,
  subtitle: sharedTypography.h3,
  micro: sharedTypography.caption,
};

export { brand, darkColors, lightColors, darkColors as DARK_COLORS, lightColors as LIGHT_COLORS, spacing, radii, motion, touch };
export type WaselColors = typeof darkColors;

// Default export shape (dark mode) — preserved for all existing call sites
// that do `import { colors, spacing, ... } from '../theme'`.
//
// Mobile-only override: the shared dark tokens are layered with the neon
// dashboard palette so every screen (not just the dashboard) uses the same
// navy / cyan / green surfaces. The shared token file is intentionally left
// untouched so the web app keeps its own values.
export type ColorTokens = { -readonly [K in keyof WaselColors]: string } & {
  muted: string;
  ink: string;
  card: string;
  text: string;
};

export const colors: ColorTokens = {
  ...darkColors,
  bg: neon.bg,
  bgAlt: neon.bgDeep,
  surface: neon.panelSolid,
  surfaceElevated: '#0E2956',
  surfaceAlt: '#0E2956',
  surfaceMuted: neon.panelSolid,
  primary: neon.cyan,
  secondary: neon.green,
  textSecondary: neon.textSecondary,
  textMuted: neon.textMuted,
  muted: neon.textMuted,
  ink: darkColors.textPrimary,
  text: darkColors.textPrimary,
  card: neon.panelSolid,
  line: 'rgba(45, 156, 255, 0.28)',
  lineStrong: 'rgba(45, 156, 255, 0.5)',
  lineInput: neon.borderCyan,
  success: neon.green,
  warning: neon.orange,
  info: neon.cyan,
  cyan: neon.cyan,
  teal: neon.cyanSoft,
  green: neon.green,
  orange: neon.orange,
  amber: neon.orange,
  blue: neon.blue,
  navy: neon.panelSolid,
};

// ── Mobile-only shadows ───────────────────────────────────────────────────────
// Brand rule: soft navy shadows, never heavy black.

export const shadows = {
  card: {
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 3,
  },
  lift: {
    shadowColor: brand.ink,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
    elevation: 6,
  },
} as const;

// ── Touch & accessibility constants ──────────────────────────────────────────

export const hitSlop = touch.hitSlop;

/** Minimum comfortable touch target (WCAG 2.5.5 / Material 48dp). */
export const MIN_TOUCH = touch.minTarget;

// ── Contrast utility ──────────────────────────────────────────────────────────

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * Returns the more legible of dark ink / white for text drawn on `background`.
 * Only understands 6-digit hex; anything else falls back to onPrimary (safe
 * choice for translucent brand fills).
 */
export function readableTextOn(background: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(background);
  if (!match) return darkColors.onPrimary;
  const n = parseInt(match[1] as string, 16);
  const luminance =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255);
  const contrastWithInk = (luminance + 0.05) / (0.0074 + 0.05);
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  return contrastWithInk >= contrastWithWhite ? darkColors.onPrimary : '#FFFFFF';
}
