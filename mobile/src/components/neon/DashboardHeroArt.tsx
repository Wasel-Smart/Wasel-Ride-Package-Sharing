import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { neon, quadraticPoints, segmentStyle, useRefScale, type Point, type Px } from '../../styles/neon';

/**
 * Hero illustration (skyline, Petra facade, flag, glowing route arc).
 *
 * This is a code-drawn stand-in for the photographic hero in the comp, kept in
 * one component so it can be replaced by a single `<Image>` once the final art
 * asset is added to `mobile/assets`. Coordinates are reference pixels relative
 * to the art box (422 x 280), scaled by `px()`.
 */
export const HERO_ART_WIDTH = 422;
export const HERO_ART_HEIGHT = 280;

interface RectSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  radius?: number;
  opacity?: number;
}

// Back skyline (navy towers) — right side and a few behind the facade.
const TOWERS: RectSpec[] = [
  { x: 292, y: 96, w: 34, h: 120, color: '#102B5E' },
  { x: 328, y: 70, w: 30, h: 146, color: '#0D2552' },
  { x: 360, y: 112, w: 26, h: 104, color: '#13326C' },
  { x: 388, y: 84, w: 34, h: 132, color: '#0E2858' },
  { x: 8, y: 120, w: 24, h: 96, color: '#0E2858' },
  { x: 34, y: 98, w: 20, h: 118, color: '#102B5E' },
  { x: 56, y: 132, w: 26, h: 84, color: '#0D2552' },
];

// Petra facade: cliff flanks, main block, upper tier, columns, doorway.
const FACADE: RectSpec[] = [
  { x: 92, y: 60, w: 52, h: 170, color: '#6B3A1A', radius: 10 },
  { x: 282, y: 70, w: 50, h: 160, color: '#6B3A1A', radius: 10 },
  { x: 132, y: 78, w: 160, h: 152, color: '#B8671F', radius: 6 },
  { x: 160, y: 34, w: 104, h: 60, color: '#CC7E33', radius: 10 },
  { x: 188, y: 14, w: 48, h: 30, color: '#D98E43', radius: 24 },
  { x: 146, y: 98, w: 12, h: 112, color: '#E39A4C' },
  { x: 178, y: 98, w: 12, h: 112, color: '#E39A4C' },
  { x: 234, y: 98, w: 12, h: 112, color: '#E39A4C' },
  { x: 266, y: 98, w: 12, h: 112, color: '#E39A4C' },
  { x: 198, y: 140, w: 28, h: 90, color: '#3A1B0A', radius: 14 },
  { x: 132, y: 208, w: 160, h: 22, color: '#8F4C17' },
];

// Foreground greenery.
const GREENERY: RectSpec[] = [
  { x: -20, y: 222, w: 300, h: 70, color: '#176B35', radius: 60 },
  { x: 170, y: 232, w: 270, h: 60, color: '#1E8A3A', radius: 60 },
];

const WINDOW_COLUMNS: ReadonlyArray<readonly [number, number]> = [
  [300, 112],
  [312, 124],
  [336, 96],
  [346, 120],
  [366, 132],
  [396, 104],
  [408, 130],
  [14, 140],
  [40, 120],
  [62, 150],
];

const ARC_START: Point = { x: 65, y: 17 };
const ARC: Point[] = quadraticPoints(ARC_START, { x: 330, y: 8 }, { x: 424, y: 236 }, 22);

function Rect({ px, spec, extra }: { px: Px; spec: RectSpec; extra?: ViewStyle }) {
  return (
    <View
      style={[
        {
          backgroundColor: spec.color,
          borderRadius: px(spec.radius ?? 0),
          height: px(spec.h),
          left: px(spec.x),
          opacity: spec.opacity ?? 1,
          position: 'absolute',
          top: px(spec.y),
          width: px(spec.w),
        },
        extra,
      ]}
    />
  );
}

export const DashboardHeroArt = React.memo(function DashboardHeroArt({ align = 'right' }: { align?: 'left' | 'right' }) {
  const px = useRefScale();
  const styles = React.useMemo(() => makeStyles(px, align), [px, align]);
  const arc = React.useMemo(() => ARC.map(p => ({ x: px(p.x), y: px(p.y) })), [px]);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.box}
    >
      {TOWERS.map((spec, i) => (
        <Rect key={`tower-${i}`} px={px} spec={spec} />
      ))}
      {WINDOW_COLUMNS.map(([x, y], i) => (
        <View key={`win-${i}`} style={[styles.window, { left: px(x), top: px(y) }]} />
      ))}

      <View style={styles.facadeGlow} />
      {FACADE.map((spec, i) => (
        <Rect key={`facade-${i}`} px={px} spec={spec} />
      ))}

      {GREENERY.map((spec, i) => (
        <Rect key={`green-${i}`} px={px} spec={spec} />
      ))}

      {/* Flag pole + Jordanian flag */}
      <View style={styles.pole} />
      <View style={styles.flag}>
        <View style={[styles.stripe, { backgroundColor: '#111111' }]} />
        <View style={[styles.stripe, { backgroundColor: '#F4F4F4' }]} />
        <View style={[styles.stripe, { backgroundColor: '#0B8A3E' }]} />
        <View style={styles.flagTriangle} />
        <Text style={styles.flagStar}>★</Text>
      </View>

      {/* Glowing route arc + origin node */}
      {arc.slice(1).map((p, i) => (
        <View
          key={`arc-glow-${i}`}
          style={[segmentStyle(arc[i] as Point, p, px(14)), { backgroundColor: neon.green, opacity: 0.18 }]}
        />
      ))}
      {arc.slice(1).map((p, i) => (
        <View
          key={`arc-${i}`}
          style={[
            segmentStyle(arc[i] as Point, p, Math.max(1.5, px(4))),
            { backgroundColor: i < 8 ? neon.cyanSoft : neon.green },
          ]}
        />
      ))}
      <View style={styles.arcNode} />
    </View>
  );
});

function makeStyles(px: Px, align: 'left' | 'right') {
  const node = px(26);
  return StyleSheet.create({
    box: {
      height: px(HERO_ART_HEIGHT),
      position: 'absolute',
      top: px(-8),
      width: px(HERO_ART_WIDTH),
      ...(align === 'left' ? { left: 0 } : { right: 0 }),
    },
    window: {
      backgroundColor: '#FFD98A',
      borderRadius: px(1),
      height: px(6),
      opacity: 0.85,
      position: 'absolute',
      width: px(6),
    },
    facadeGlow: {
      backgroundColor: neon.orange,
      borderRadius: px(110),
      height: px(220),
      left: px(80),
      opacity: 0.16,
      position: 'absolute',
      top: px(40),
      width: px(260),
    },
    pole: {
      backgroundColor: '#D9E2EE',
      height: px(190),
      left: px(318),
      position: 'absolute',
      top: px(36),
      width: px(4),
    },
    flag: {
      height: px(64),
      left: px(322),
      overflow: 'hidden',
      position: 'absolute',
      top: px(42),
      width: px(78),
    },
    stripe: {
      flex: 1,
    },
    flagTriangle: {
      borderBottomColor: 'transparent',
      borderBottomWidth: px(32),
      borderLeftColor: '#C8102E',
      borderLeftWidth: px(38),
      borderTopColor: 'transparent',
      borderTopWidth: px(32),
      left: 0,
      position: 'absolute',
      top: 0,
    },
    flagStar: {
      color: neon.white,
      fontSize: px(14),
      left: px(7),
      lineHeight: px(18),
      position: 'absolute',
      top: px(23),
    },
    arcNode: {
      backgroundColor: neon.cyanSoft,
      borderColor: neon.white,
      borderRadius: node / 2,
      borderWidth: 2,
      height: node,
      left: px(ARC_START.x) - node / 2,
      position: 'absolute',
      shadowColor: neon.cyan,
      shadowOffset: { height: 0, width: 0 },
      shadowOpacity: 1,
      shadowRadius: 10,
      top: px(ARC_START.y) - node / 2,
      width: node,
    },
  });
}

export default DashboardHeroArt;
