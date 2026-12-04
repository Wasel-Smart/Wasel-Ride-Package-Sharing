/**
 * Neon dashboard design tokens + geometry helpers.
 *
 * Every dimension for the dashboard was measured on the 852px-wide reference
 * comp. `useRefScale()` converts those reference pixels into device dp by
 * proportion (screenWidth / 852), so the layout keeps the same proportions on
 * every phone instead of only matching one device.
 *
 * No native dependencies are required: glow, glass and line art are built from
 * plain React Native views so this works in Expo Go, Jest and release builds.
 */
import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

export const REF_WIDTH = 852;

/** Widest layout we scale to; tablets get a centred phone-width column. */
const MAX_LAYOUT_WIDTH = 520;

export const neon = {
  bg: '#04112A',
  bgDeep: '#020A1C',
  panel: 'rgba(9, 30, 68, 0.78)',
  panelSolid: '#0A1E44',
  cyan: '#19D8F5',
  cyanSoft: '#6FE7FF',
  blue: '#2D9CFF',
  blueDeep: '#1E6FD9',
  green: '#35D07F',
  lime: '#7CF04A',
  orange: '#FF9F1A',
  yellow: '#FFD54A',
  red: '#FF3B3B',
  white: '#FFFFFF',
  textSecondary: '#CFE0F5',
  textMuted: 'rgba(207, 224, 245, 0.72)',
  borderBlue: 'rgba(45, 156, 255, 0.55)',
  borderCyan: 'rgba(25, 216, 245, 0.55)',
  borderGreen: 'rgba(53, 208, 127, 0.6)',
  borderOrange: 'rgba(255, 159, 26, 0.45)',
  divider: 'rgba(130, 180, 255, 0.22)',
} as const;

export type Px = (referencePx: number) => number;

export function makePx(windowWidth: number): Px {
  const scale = Math.min(windowWidth, MAX_LAYOUT_WIDTH) / REF_WIDTH;
  return (referencePx: number) => Math.round(referencePx * scale * 100) / 100;
}

export function useRefScale(): Px {
  const { width } = useWindowDimensions();
  return useMemo(() => makePx(width), [width]);
}

/** Reference-scaled font size that never drops below a legible floor (dp). */
export function fs(px: Px, referencePx: number, floor = 11): number {
  return Math.max(px(referencePx), floor);
}

/** Linear mix of two `#RRGGBB` colours; `t` is clamped to 0..1. */
export function mixColors(from: string, to: string, t: number): string {
  const parse = (hex: string): [number, number, number] => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const k = Math.min(1, Math.max(0, t));
  const a = parse(from);
  const b = parse(to);
  const channel = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * k);
  return `#${[channel(0), channel(1), channel(2)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

// ── Geometry ─────────────────────────────────────────────────────────────────

export interface Point {
  x: number;
  y: number;
}

/**
 * Absolute-positioned style that draws a straight line of `thickness` between
 * two points, using a rotated rounded view.
 */
export function segmentStyle(a: Point, b: Point, thickness: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  return {
    position: 'absolute' as const,
    left: cx - length / 2,
    top: cy - thickness / 2,
    width: length,
    height: thickness,
    borderRadius: thickness / 2,
    transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
  };
}

/** Samples a quadratic Bézier curve (start, control, end) into `steps + 1` points. */
export function quadraticPoints(start: Point, control: Point, end: Point, steps = 12): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    });
  }
  return points;
}

/** Maps a numeric series into pixel points inside a `width` x `height` box. */
export function seriesToPoints(values: readonly number[], width: number, height: number): Point[] {
  if (values.length < 2 || width <= 0 || height <= 0) return [];
  let min = values[0] as number;
  let max = values[0] as number;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min || 1;
  const padY = height * 0.08;
  const usable = height - padY * 2;
  return values.map((v, i) => ({
    x: (i / (values.length - 1)) * width,
    y: padY + usable - ((v - min) / span) * usable,
  }));
}

// ── Formatting ───────────────────────────────────────────────────────────────

export function formatClock(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
