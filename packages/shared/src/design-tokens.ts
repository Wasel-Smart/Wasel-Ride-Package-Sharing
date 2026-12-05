/**
 * Wasel Unified Design Tokens — Single Source of Truth
 *
 * This file is the canonical token definition for the entire Wasel ecosystem.
 * Web (src/utils/wasel-ds.ts), Mobile (mobile/src/theme.ts), and Brand (brand/)
 * all derive from this file. Changes here propagate everywhere.
 *
 * Brand palette per BRAND_BOOK.md / BRAND_GUIDELINES.md:
 *   Ink    #081D39  |  Cyan   #00E5FF  |  Green  #72C70D  |  Orange #FF8A0B
 *   Purple #8FA6FF  |  Gold   #FFBE5C  |  Rose   #FF7C8B  |  Slate  #95B2C9
 */

// ═══════════════════════════════════════════════════════════════════════════════
// BRAND PRIMITIVES — Never use raw hex values in components; use these tokens
// ═══════════════════════════════════════════════════════════════════════════════

export const brand = {
  // Core movement trinity
  cyan: '#00E5FF',      // W-CYAN / Orbit Cyan — Primary actions, focus, navigation
  ink: '#081D39',       // W-INK / Deep Ink — Backgrounds, primary text, structure
  green: '#72C70D',     // W-LIME / Motion Lime — Success, confirmation, eco
  orange: '#FF8A0B',    // W-EMBER / Journey Ember — CTAs, warnings, energy

  // Extended palette
  purple: '#8FA6FF',    // W-PURPLE — AI features, smart suggestions
  gold: '#FFBE5C',      // W-GOLD — Premium, Wasel Plus, rewards
  rose: '#FF7C8B',      // W-ROSE — Errors, cancellations, alerts
  slate: '#95B2C9',     // W-SLATE — Muted text, disabled states

  // Gradient stops (for programmatic gradient generation)
  gradient: {
    primary: ['#00E5FF', '#38BEFF', '#32D8A6'] as const,
    orbit: ['#00E5FF', '#38BEFF', '#32D8A6'] as const,
    ember: ['#FF8A0B', '#FFB35C', '#FF936A'] as const,
    lime: ['#72C70D', '#34D8A7', '#209B7D'] as const,
    ink: ['#081D39', '#0a1f3a', '#132b4d'] as const,
    aurora: ['rgba(0,229,255,0.18)', 'rgba(114,199,13,0.08)', 'transparent'] as const,
    signal: ['#F8FBFF', '#8DEBFF', '#47D69E'] as const,
  },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// SEMANTIC COLOR TOKENS — Use these in components (not brand primitives directly)
// ═══════════════════════════════════════════════════════════════════════════════

export const darkColors = {
  // Backgrounds
  bg: brand.ink,
  bgAlt: '#0a1f3a',
  bgDeep: '#061220',

  // Surfaces
  surface: '#0e2240',
  surfaceElevated: '#132b4d',
  surfaceAlt: '#132b4d',
  surfaceMuted: '#0e2240',
  panelSolid: '#0e2240',
  panelGlass: 'rgba(14, 34, 64, 0.78)',

  // Primary actions
  primary: brand.cyan,
  primarySoft: 'rgba(0, 229, 255, 0.12)',
  primaryMuted: 'rgba(0, 229, 255, 0.06)',

  // Secondary actions
  secondary: brand.green,
  secondarySoft: 'rgba(114, 199, 13, 0.12)',

  // Text
  onPrimary: '#04152B',           // Text on cyan (ink)
  textPrimary: '#F8FBFF',         // Primary text on dark
  textSecondary: 'rgba(248,251,255,0.86)',
  textMuted: 'rgba(196,220,238,0.68)',
  textDim: 'rgba(149,178,201,0.76)',

  // Borders / lines
  line: 'rgba(0,229,255,0.16)',
  lineStrong: 'rgba(0,229,255,0.28)',
  lineInput: 'rgba(0,229,255,0.5)',
  divider: 'rgba(0,229,255,0.16)',

  // Border colors by semantic meaning
  borderCyan: 'rgba(0,229,255,0.2)',
  borderGreen: 'rgba(114,199,13,0.2)',
  borderOrange: 'rgba(255,138,11,0.2)',
  borderRed: 'rgba(255,124,139,0.2)',

  // Semantic states
  success: brand.green,
  warning: brand.orange,
  error: brand.rose,
  info: brand.cyan,

  // Component-specific
  cyan: brand.cyan,
  cyanSoft: '#66E0FF',
  teal: '#66E0FF',
  green: brand.green,
  gold: brand.gold,
  amber: brand.orange,
  orange: brand.orange,
  blue: brand.cyan,
  lilac: brand.purple,
  rose: brand.rose,
  red: brand.rose,
  navy: brand.ink,
  charcoal: '#E2E8F0',
  overlay: 'rgba(4,10,18,0.8)',

  // Text on colored backgrounds
  onCyan: brand.ink,
  onGreen: brand.ink,
  onOrange: brand.ink,
  onRose: brand.ink,
  onGold: brand.ink,
} as const;

export const lightColors = {
  // Backgrounds
  bg: '#f5fbff',
  bgAlt: '#eaf7ff',
  bgDeep: '#ffffff',

  // Surfaces
  surface: '#ffffff',
  surfaceElevated: '#eef8ff',
  surfaceAlt: '#eaf7ff',
  surfaceMuted: '#ffffff',
  panelSolid: '#ffffff',
  panelGlass: 'rgba(255,255,255,0.8)',

  // Primary actions — WCAG compliant deep cyan for light mode
  primary: '#0369a1',
  primarySoft: 'rgba(3, 105, 161, 0.12)',
  primaryMuted: 'rgba(3, 105, 161, 0.06)',

  // Secondary actions
  secondary: '#3f6e06',
  secondarySoft: 'rgba(63, 110, 6, 0.12)',

  // Text
  onPrimary: '#ffffff',
  textPrimary: '#081523',
  textSecondary: '#35556d',
  textMuted: '#5d7d96',
  textDim: '#8fa3b5',

  // Borders / lines
  line: 'rgba(8,29,57,0.14)',
  lineStrong: 'rgba(8,29,57,0.22)',
  lineInput: 'rgba(8,29,57,0.35)',
  divider: 'rgba(8,29,57,0.14)',

  borderCyan: 'rgba(3,105,161,0.2)',
  borderGreen: 'rgba(63,110,6,0.2)',
  borderOrange: 'rgba(162,77,0,0.2)',
  borderRed: 'rgba(180,20,44,0.2)',

  // Semantic states
  success: '#3f6e06',
  warning: '#a24d00',
  error: '#b4142c',
  info: '#035a8a',

  cyan: '#035a8a',
  cyanSoft: '#2dd4ff',
  teal: '#035a8a',
  green: '#3f6e06',
  gold: '#a24d00',
  amber: '#a24d00',
  orange: '#a24d00',
  blue: '#0369a1',
  lilac: '#4a3fa5',
  rose: '#b4142c',
  red: '#b4142c',
  navy: '#f5fbff',
  charcoal: '#1e293b',
  overlay: 'rgba(6,15,30,0.45)',

  onCyan: '#ffffff',
  onGreen: '#ffffff',
  onOrange: brand.ink,
  onRose: '#ffffff',
  onGold: brand.ink,
} as const;

export type WaselColors = typeof darkColors;

// ═══════════════════════════════════════════════════════════════════════════════
// SPACING — 8pt grid system (values in dp/px)
// ═══════════════════════════════════════════════════════════════════════════════

export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  // Semantic aliases
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// RADII
// ═══════════════════════════════════════════════════════════════════════════════

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 36,
  pill: 9999,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// TYPOGRAPHY — Modular scale (1.25 ratio), bilingual-ready
// ═══════════════════════════════════════════════════════════════════════════════

export const typography = {
  // Font families
  fonts: {
    latin: 'PlusJakartaSans',
    arabic: 'Cairo',
    mono: 'JetBrainsMono',
  },

  // Type scale
  display: { fontSize: 48, fontWeight: '800' as const, lineHeight: 50, letterSpacing: -1.5 },
  h1: { fontSize: 36, fontWeight: '700' as const, lineHeight: 44, letterSpacing: -0.5 },
  h2: { fontSize: 30, fontWeight: '700' as const, lineHeight: 38, letterSpacing: -0.5 },
  h3: { fontSize: 24, fontWeight: '600' as const, lineHeight: 32, letterSpacing: -0.25 },
  h4: { fontSize: 20, fontWeight: '600' as const, lineHeight: 28, letterSpacing: -0.25 },
  title: { fontSize: 18, fontWeight: '600' as const, lineHeight: 26 },
  body: { fontSize: 16, fontWeight: '400' as const, lineHeight: 24 },
  caption: { fontSize: 14, fontWeight: '500' as const, lineHeight: 20 },
  overline: { fontSize: 12, fontWeight: '600' as const, lineHeight: 16, letterSpacing: 0.6 },
  button: { fontSize: 16, fontWeight: '700' as const, lineHeight: 24, letterSpacing: 0.3 },
  label: { fontSize: 13, fontWeight: '700' as const, lineHeight: 18 },

  // Weight scale
  weights: {
    ultra: '880',
    black: '800',
    bold: '700',
    semibold: '600',
    medium: '500',
    regular: '400',
  },

  // Letter spacing
  letterSpacing: {
    tighter: '-0.04em',
    tight: '-0.02em',
    normal: '0',
    wide: '0.03em',
    wider: '0.06em',
  },

  // Arabic line height multiplier
  arabicLineHeight: 1.95 / 1.6,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// MOTION — BRAND_GUIDELINES.md: 150 / 200 / 280 ms only
// ═══════════════════════════════════════════════════════════════════════════════

export const motion = {
  durations: {
    instant: 80,
    fast: 150,
    normal: 200,
    slow: 280,
    slower: 500,
  },

  easing: {
    default: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
    spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    inOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
    decel: 'cubic-bezier(0, 0, 0.2, 1)',
  },

  // Named animations for reuse
  animations: {
    slideUp: { translateY: [-20, 0] },
    slideDown: { translateY: [20, 0] },
    fadeIn: { opacity: [0, 1] },
    scaleIn: { scale: [0.95, 1] },
    pulseGlow: { boxShadow: ['0 0 0 rgba(0,229,255,0)', '0 0 20px rgba(0,229,255,0.4)'] },
    shimmer: { backgroundPosition: ['-200% 0', '200% 0'] },
    orbitSpin: { rotate: ['0deg', '360deg'] },
    float: { translateY: [0, -10, 0] },
  },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// SHADOWS / ELEVATION
// ═══════════════════════════════════════════════════════════════════════════════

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
  glow: {
    cyan: { shadowColor: brand.cyan, shadowOpacity: 0.4, shadowRadius: 20 },
    green: { shadowColor: brand.green, shadowOpacity: 0.4, shadowRadius: 20 },
    orange: { shadowColor: brand.orange, shadowOpacity: 0.4, shadowRadius: 20 },
  },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// TOUCH & ACCESSIBILITY
// ═══════════════════════════════════════════════════════════════════════════════

export const touch = {
  minTarget: 48,
  hitSlop: { top: 10, right: 10, bottom: 10, left: 10 },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// Z-INDEX SCALE
// ═══════════════════════════════════════════════════════════════════════════════

export const zIndex = {
  base: 0,
  dropdown: 100,
  sticky: 200,
  modal: 300,
  popover: 400,
  tooltip: 500,
  toast: 600,
  loading: 700,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// BREAKPOINTS (for responsive web)
// ═══════════════════════════════════════════════════════════════════════════════

export const breakpoints = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  xxl: 1536,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// ICON SIZES
// ═══════════════════════════════════════════════════════════════════════════════

export const iconSizes = {
  xs: 16,
  sm: 20,
  md: 24,
  lg: 32,
  xl: 48,
  xxl: 64,
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORT ALL AS NAMESPACE FOR CONVENIENCE
// ═══════════════════════════════════════════════════════════════════════════════

export const tokens = {
  brand,
  colors: { dark: darkColors, light: lightColors },
  spacing,
  radii,
  typography,
  motion,
  shadows,
  touch,
  zIndex,
  breakpoints,
  iconSizes,
} as const;

export default tokens;