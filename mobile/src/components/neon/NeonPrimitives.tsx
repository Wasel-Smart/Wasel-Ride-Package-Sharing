import React, { useMemo } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { neon, segmentStyle, seriesToPoints, useRefScale, type Point } from '../../styles/neon';

/**
 * Glassmorphism panel: translucent navy fill, a 1.5dp tinted border and a soft
 * coloured glow. Built from plain views (no blur/gradient native modules).
 *
 * It deliberately does not set `overflow: 'hidden'` (iOS would clip the glow);
 * children that must be clipped to the rounded corners wrap themselves.
 */
export const GlassCard = React.memo(function GlassCard({
  children,
  accent = neon.borderBlue,
  glow,
  fill = neon.panel,
  radius,
  style,
  testID,
}: {
  children?: React.ReactNode;
  /** Border colour. */
  accent?: string;
  /** Glow colour; defaults to the border colour. */
  glow?: string;
  fill?: string;
  /** Corner radius in dp. Defaults to the reference 36px radius. */
  radius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const px = useRefScale();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: fill,
          borderColor: accent,
          borderRadius: radius ?? px(36),
          shadowColor: glow ?? accent,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
});

/** Small solid dot with a coloured glow (status LEDs, legend markers). */
export const GlowDot = React.memo(function GlowDot({ color, size }: { color: string; size: number }) {
  return (
    <View
      style={[
        styles.dot,
        { backgroundColor: color, borderRadius: size / 2, height: size, shadowColor: color, width: size },
      ]}
    />
  );
});

/**
 * Line chart with a faint area fill, drawn from rotated views.
 * `values` are plotted left→right, larger = higher.
 */
export const Sparkline = React.memo(function Sparkline({
  values,
  color,
  width,
  height,
}: {
  values: readonly number[];
  color: string;
  width: number;
  height: number;
}) {
  const points = useMemo(() => seriesToPoints(values, width, height), [values, width, height]);
  if (points.length < 2) return <View style={{ height, width }} />;

  const thickness = Math.max(1.5, height * 0.045);
  const columnWidth = width / (points.length - 1);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ height, overflow: 'hidden', width }}
    >
      {points.map((p: Point, i: number) => (
        <View
          key={`area-${i}`}
          style={{
            backgroundColor: color,
            height: Math.max(0, height - p.y),
            left: p.x - columnWidth / 2,
            opacity: 0.1,
            position: 'absolute',
            top: p.y,
            width: columnWidth,
          }}
        />
      ))}
      {points.slice(1).map((p: Point, i: number) => (
        <View
          key={`line-${i}`}
          style={[
            segmentStyle(points[i] as Point, p, thickness),
            styles.line,
            { backgroundColor: color, shadowColor: color },
          ]}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    elevation: 6,
    shadowOffset: { height: 0, width: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
  },
  dot: {
    elevation: 3,
    shadowOffset: { height: 0, width: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  line: {
    shadowOffset: { height: 0, width: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 4,
  },
});
