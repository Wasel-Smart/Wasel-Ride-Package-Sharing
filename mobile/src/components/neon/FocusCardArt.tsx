import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useRefScale, type Px } from '../../styles/neon';

/**
 * Dusk road + car illustration for the "Focus corridor" card.
 *
 * Code-drawn stand-in for the photograph in the comp. Coordinates are
 * reference pixels inside a 460 x 292 box pinned to the card's right edge.
 * Replace the whole component with one <Image> once the final photo is added
 * to `mobile/assets`.
 */
export const FOCUS_ART_WIDTH = 460;
export const FOCUS_ART_HEIGHT = 292;

interface Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  radius?: number;
  opacity?: number;
}

const SKY: Shape[] = [
  { x: 0, y: 0, w: 460, h: 112, color: '#16275C' },
  { x: 0, y: 112, w: 460, h: 62, color: '#4A3A86' },
  { x: 0, y: 174, w: 460, h: 40, color: '#D9732F', opacity: 0.85 },
];

const SKYLINE: Shape[] = [
  { x: 40, y: 150, w: 36, h: 64, color: '#0B1A3C' },
  { x: 82, y: 132, w: 30, h: 82, color: '#0D2048' },
  { x: 150, y: 120, w: 40, h: 94, color: '#0B1A3C' },
  { x: 196, y: 146, w: 28, h: 68, color: '#0D2048' },
  { x: 372, y: 96, w: 34, h: 118, color: '#0B1A3C' },
  { x: 410, y: 118, w: 40, h: 96, color: '#0D2048' },
];

const ROAD: Shape[] = [
  { x: 0, y: 208, w: 460, h: 84, color: '#0F1424' },
  { x: 0, y: 208, w: 460, h: 3, color: '#2A3350' },
  { x: 24, y: 262, w: 56, h: 5, color: '#D5DDF0', opacity: 0.7, radius: 3 },
  { x: 130, y: 262, w: 56, h: 5, color: '#D5DDF0', opacity: 0.7, radius: 3 },
];

const CAR: Shape[] = [
  { x: 250, y: 158, w: 190, h: 58, color: '#2B3345', radius: 24 },
  { x: 292, y: 126, w: 112, h: 46, color: '#1E2536', radius: 20 },
  { x: 300, y: 134, w: 44, h: 30, color: '#5E7FA8', radius: 8 },
  { x: 350, y: 134, w: 44, h: 30, color: '#5E7FA8', radius: 8 },
  { x: 250, y: 180, w: 10, h: 10, color: '#FF3B3B', radius: 3 },
  { x: 426, y: 178, w: 18, h: 10, color: '#FFF4C2', radius: 4 },
];

const WHEELS: ReadonlyArray<readonly [number, number]> = [
  [268, 196],
  [386, 196],
];

/** Card-fill strips that fade the art into the left half of the card. */
const FADE_STEPS = 7;

function Block({ px, shape }: { px: Px; shape: Shape }) {
  return (
    <View
      style={{
        backgroundColor: shape.color,
        borderRadius: px(shape.radius ?? 0),
        height: px(shape.h),
        left: px(shape.x),
        opacity: shape.opacity ?? 1,
        position: 'absolute',
        top: px(shape.y),
        width: px(shape.w),
      }}
    />
  );
}

export const FocusCardArt = React.memo(function FocusCardArt({ fill = '#0A2252' }: { fill?: string }) {
  const px = useRefScale();
  const styles = useMemo(() => makeStyles(px), [px]);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.box}
    >
      {SKY.map((s, i) => (
        <Block key={`sky-${i}`} px={px} shape={s} />
      ))}
      {SKYLINE.map((s, i) => (
        <Block key={`city-${i}`} px={px} shape={s} />
      ))}
      {ROAD.map((s, i) => (
        <Block key={`road-${i}`} px={px} shape={s} />
      ))}
      <View style={styles.headlightGlow} />
      {CAR.map((s, i) => (
        <Block key={`car-${i}`} px={px} shape={s} />
      ))}
      {WHEELS.map(([x, y], i) => (
        <View key={`wheel-${i}`} style={[styles.wheel, { left: px(x), top: px(y) }]}>
          <View style={styles.rim} />
        </View>
      ))}
      {Array.from({ length: FADE_STEPS }, (_, i) => (
        <View
          key={`fade-${i}`}
          style={{
            backgroundColor: fill,
            height: '100%',
            left: px(i * 36),
            opacity: Math.max(0, 1 - i / FADE_STEPS),
            position: 'absolute',
            top: 0,
            width: px(36),
          }}
        />
      ))}
    </View>
  );
});

function makeStyles(px: Px) {
  const wheel = px(44);
  const rim = px(20);
  return StyleSheet.create({
    box: {
      bottom: 0,
      height: px(FOCUS_ART_HEIGHT),
      overflow: 'hidden',
      position: 'absolute',
      right: 0,
      top: 0,
      width: px(FOCUS_ART_WIDTH),
    },
    headlightGlow: {
      backgroundColor: '#FFE9A6',
      borderRadius: px(60),
      height: px(90),
      left: px(380),
      opacity: 0.22,
      position: 'absolute',
      top: px(142),
      width: px(120),
    },
    wheel: {
      alignItems: 'center',
      backgroundColor: '#05070D',
      borderRadius: wheel / 2,
      height: wheel,
      justifyContent: 'center',
      position: 'absolute',
      width: wheel,
    },
    rim: {
      backgroundColor: '#8EA0B8',
      borderRadius: rim / 2,
      height: rim,
      width: rim,
    },
  });
}

export default FocusCardArt;
