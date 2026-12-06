import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useLanguage } from '../../contexts/LanguageContext';
import { neon, quadraticPoints, segmentStyle, useRefScale, type Point, type Px } from '../../styles/neon';
import { GlassCard, GlowDot } from './NeonPrimitives';

/**
 * "Jordan Network" card. All coordinates below are in reference pixels, local
 * to the card (796 x 363 in the 852px-wide comp), and are scaled with `px()`.
 *
 * The network is drawn from rotated views so no SVG/map native module is
 * needed. Zoom controls scale the network layer around Amman; the locate
 * button resets the view.
 */
export const MAP_CARD_WIDTH = 796;
export const MAP_CARD_HEIGHT = 363;

const AMMAN: Point = { x: 385, y: 207 };
const AQABA: Point = { x: 231, y: 325 };
const IRBID: Point = { x: 371, y: 81 };
const JERASH_NODE: Point = { x: 406, y: 138 };
const WEST_NODE: Point = { x: 290, y: 125 };
const MAFRAQ_NODE: Point = { x: 558, y: 129 };
const ZARQA: Point = { x: 527, y: 198 };

interface Route {
  id: string;
  color: string;
  thickness: number;
  points: Point[];
}

const ROUTES: Route[] = [
  { id: 'west-irbid', color: neon.blue, thickness: 3, points: quadraticPoints(WEST_NODE, { x: 335, y: 88 }, IRBID, 10) },
  { id: 'west-aqaba', color: neon.cyanSoft, thickness: 3, points: quadraticPoints(WEST_NODE, { x: 262, y: 232 }, AQABA, 14) },
  { id: 'irbid-jerash', color: neon.green, thickness: 3, points: quadraticPoints(IRBID, { x: 372, y: 118 }, JERASH_NODE, 8) },
  { id: 'jerash-amman', color: neon.green, thickness: 3, points: quadraticPoints(JERASH_NODE, { x: 436, y: 175 }, AMMAN, 8) },
  { id: 'jerash-mafraq', color: neon.blue, thickness: 3, points: quadraticPoints(JERASH_NODE, { x: 490, y: 150 }, MAFRAQ_NODE, 10) },
  { id: 'amman-zarqa', color: neon.green, thickness: 3, points: quadraticPoints(AMMAN, { x: 455, y: 228 }, ZARQA, 10) },
  { id: 'zarqa-mafraq', color: neon.green, thickness: 3, points: quadraticPoints(ZARQA, { x: 572, y: 168 }, MAFRAQ_NODE, 8) },
  { id: 'amman-aqaba', color: neon.orange, thickness: 5, points: quadraticPoints(AMMAN, { x: 292, y: 204 }, AQABA, 18) },
];

/** Faint road grid behind the network: [x1, y1, x2, y2]. */
const ROADS: ReadonlyArray<readonly [number, number, number, number]> = [
  [40, 120, 330, 70],
  [40, 200, 300, 150],
  [90, 300, 250, 190],
  [150, 340, 330, 250],
  [330, 40, 400, 330],
  [450, 30, 470, 340],
  [560, 40, 600, 340],
  [660, 70, 520, 330],
  [250, 60, 700, 120],
  [200, 170, 740, 230],
  [180, 260, 700, 300],
  [120, 90, 160, 330],
  [700, 110, 740, 320],
  [330, 340, 740, 270],
];

const LABELS = {
  irbid: { at: { x: 418, y: 70 }, key: 'dashboard.cityIrbid' },
  jerash: { at: { x: 461, y: 115 }, key: 'dashboard.cityJerash' },
  mafraq: { at: { x: 638, y: 112 }, key: 'dashboard.cityMafraq' },
  zarqa: { at: { x: 574, y: 204 }, key: 'dashboard.cityZarqa' },
  aqaba: { at: { x: 305, y: 327 }, key: 'dashboard.cityAqaba' },
} as const;

const MIN_ZOOM = 1;
const MAX_ZOOM = 2.2;
const ZOOM_STEP = 0.4;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

const LiveVehicleDot = React.memo(function LiveVehicleDot({
  points,
  color,
  duration,
  delay,
  px,
}: {
  points: Point[];
  color: string;
  duration: number;
  delay: number;
  px: Px;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(progress, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [delay, duration, progress]);

  const inputRange = useMemo(
    () => points.map((_, idx) => idx / Math.max(1, points.length - 1)),
    [points],
  );
  const translateX = useMemo(
    () =>
      progress.interpolate({
        inputRange,
        outputRange: points.map(p => px(p.x)),
      }),
    [inputRange, points, progress, px],
  );
  const translateY = useMemo(
    () =>
      progress.interpolate({
        inputRange,
        outputRange: points.map(p => px(p.y)),
      }),
    [inputRange, points, progress, px],
  );

  const haloSize = px(18);
  const coreSize = px(7);

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: -haloSize / 2,
        top: -haloSize / 2,
        width: haloSize,
        height: haloSize,
        borderRadius: haloSize / 2,
        backgroundColor: color,
        opacity: 0.35,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateX }, { translateY }],
      }}
    >
      <View
        style={{
          width: coreSize,
          height: coreSize,
          borderRadius: coreSize / 2,
          backgroundColor: '#F8FBFF',
        }}
      />
    </Animated.View>
  );
});

const GlowNode = React.memo(function GlowNode({
  at,
  color,
  core,
  size,
  px,
}: {
  at: Point;
  color: string;
  core: string;
  size: number;
  px: Px;
}) {
  const halo = px(size * 2.8);
  const ring = px(size * 1.7);
  const dot = px(size);
  const x = px(at.x);
  const y = px(at.y);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={{
          backgroundColor: color,
          borderRadius: halo / 2,
          height: halo,
          left: x - halo / 2,
          opacity: 0.22,
          position: 'absolute',
          top: y - halo / 2,
          width: halo,
        }}
      />
      <View
        style={{
          borderColor: color,
          borderRadius: ring / 2,
          borderWidth: 2,
          height: ring,
          left: x - ring / 2,
          position: 'absolute',
          top: y - ring / 2,
          width: ring,
        }}
      />
      <View
        style={{
          backgroundColor: core,
          borderRadius: dot / 2,
          height: dot,
          left: x - dot / 2,
          position: 'absolute',
          top: y - dot / 2,
          width: dot,
        }}
      />
    </View>
  );
});

const CityPill = React.memo(function CityPill({
  at,
  label,
  px,
  styles,
  onPress,
}: {
  at: Point;
  label: string;
  px: Px;
  styles: ReturnType<typeof makeStyles>;
  onPress?: () => void;
}) {
  const wrapperWidth = px(240);
  const wrapperHeight = px(44);
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.pillWrap,
        {
          height: wrapperHeight,
          left: px(at.x) - wrapperWidth / 2,
          top: px(at.y) - wrapperHeight / 2,
          width: wrapperWidth,
        },
      ]}
    >
      <View style={styles.pill}>
        <Text style={styles.pillText}>{label}</Text>
      </View>
    </Pressable>
  );
});

function makeStyles(px: Px) {
  return StyleSheet.create({
    root: {
      direction: 'ltr',
      height: px(MAP_CARD_HEIGHT),
      width: '100%',
    },
    clip: {
      ...StyleSheet.absoluteFillObject,
      borderRadius: px(34),
      overflow: 'hidden',
    },
    layer: {
      ...StyleSheet.absoluteFillObject,
    },
    titleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(18),
      left: px(26),
      position: 'absolute',
      top: px(14),
    },
    title: {
      color: neon.white,
      fontSize: px(26),
      fontWeight: '600',
      lineHeight: px(36),
    },
    legend: {
      alignItems: 'center',
      backgroundColor: 'rgba(6, 20, 50, 0.82)',
      borderColor: 'rgba(90, 170, 255, 0.3)',
      borderRadius: px(26),
      borderWidth: 1,
      flexDirection: 'row',
      gap: px(18),
      height: px(44),
      paddingHorizontal: px(18),
      position: 'absolute',
      right: px(14),
      top: px(18),
    },
    legendItem: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(8),
    },
    legendText: {
      color: neon.textSecondary,
      fontSize: px(18),
      fontWeight: '500',
      lineHeight: px(26),
    },
    pillWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      position: 'absolute',
    },
    pill: {
      backgroundColor: 'rgba(8, 26, 62, 0.92)',
      borderColor: 'rgba(90, 170, 255, 0.35)',
      borderRadius: px(24),
      borderWidth: 1,
      paddingHorizontal: px(18),
      paddingVertical: px(5),
    },
    pillText: {
      color: neon.white,
      fontSize: px(21),
      fontWeight: '600',
      lineHeight: px(30),
    },
    ammanLabel: {
      color: neon.white,
      fontSize: px(34),
      fontWeight: '800',
      left: px(AMMAN.x - 100),
      lineHeight: px(46),
      position: 'absolute',
      textAlign: 'center',
      textShadowColor: 'rgba(0, 0, 0, 0.7)',
      textShadowOffset: { height: 1, width: 0 },
      textShadowRadius: 6,
      top: px(AMMAN.y - 62),
      width: px(200),
    },
    controls: {
      position: 'absolute',
      right: px(19),
      top: px(162),
      width: px(60),
    },
    zoomGroup: {
      backgroundColor: 'rgba(6, 20, 50, 0.88)',
      borderColor: 'rgba(130, 180, 255, 0.45)',
      borderRadius: px(18),
      borderWidth: 1,
      overflow: 'hidden',
    },
    controlButton: {
      alignItems: 'center',
      height: px(56),
      justifyContent: 'center',
      width: px(58),
    },
    controlDivider: {
      alignSelf: 'center',
      backgroundColor: 'rgba(130, 180, 255, 0.4)',
      height: 1,
      width: px(26),
    },
    locate: {
      alignItems: 'center',
      backgroundColor: 'rgba(6, 20, 50, 0.88)',
      borderColor: 'rgba(130, 180, 255, 0.45)',
      borderRadius: px(18),
      borderWidth: 1,
      height: px(56),
      justifyContent: 'center',
      marginTop: px(14),
      width: px(60),
    },
  });
}

export const JordanNetworkMap = React.memo(function JordanNetworkMap({ testID }: { testID?: string }) {
  const px = useRefScale();
  const { t } = useLanguage();
  const styles = useMemo(() => makeStyles(px), [px]);
  const [zoom, setZoom] = useState(1);

  const zoomIn = useCallback(() => setZoom(z => clampZoom(z + ZOOM_STEP)), []);
  const zoomOut = useCallback(() => setZoom(z => clampZoom(z - ZOOM_STEP)), []);
  const reset = useCallback(() => setZoom(1), []);

  // Scale the network around Amman, not the card centre.
  const layerTransform = useMemo(() => {
    const centre = { x: MAP_CARD_WIDTH / 2, y: MAP_CARD_HEIGHT / 2 };
    return [
      { translateX: px((1 - zoom) * (AMMAN.x - centre.x)) },
      { translateY: px((1 - zoom) * (AMMAN.y - centre.y)) },
      { scale: zoom },
    ];
  }, [px, zoom]);

  return (
    <GlassCard accent={neon.borderCyan} radius={px(36)} style={styles.root} testID={testID}>
      <View style={styles.clip}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={[styles.layer, { transform: layerTransform }]}
        >
          {ROADS.map(([x1, y1, x2, y2], i) => (
            <View
              key={`road-${i}`}
              style={[
                segmentStyle({ x: px(x1), y: px(y1) }, { x: px(x2), y: px(y2) }, 1),
                { backgroundColor: 'rgba(80, 140, 230, 0.12)' },
              ]}
            />
          ))}

          {ROUTES.map((route, idx) => {
            const scaled = route.points.map(p => ({ x: px(p.x), y: px(p.y) }));
            return (
              <View key={route.id} style={StyleSheet.absoluteFill}>
                {scaled.slice(1).map((p, i) => (
                  <View
                    key={`glow-${i}`}
                    style={[
                      segmentStyle(scaled[i] as Point, p, px(route.thickness * 3.6)),
                      { backgroundColor: route.color, opacity: 0.24 },
                    ]}
                  />
                ))}
                {scaled.slice(1).map((p, i) => (
                  <View
                    key={`core-${i}`}
                    style={[
                      segmentStyle(scaled[i] as Point, p, Math.max(1.5, px(route.thickness))),
                      { backgroundColor: route.color },
                    ]}
                  />
                ))}
                {scaled.slice(1).map((p, i) => (
                  <View
                    key={`filament-${i}`}
                    style={[
                      segmentStyle(scaled[i] as Point, p, Math.max(0.8, px(route.thickness * 0.4))),
                      { backgroundColor: '#F8FBFF', opacity: 0.65 },
                    ]}
                  />
                ))}
                <LiveVehicleDot
                  points={route.points}
                  color={route.color}
                  duration={4200 + idx * 550}
                  delay={idx * 300}
                  px={px}
                />
              </View>
            );
          })}

          <GlowNode at={WEST_NODE} color={neon.blue} core={neon.white} px={px} size={14} />
          <GlowNode at={IRBID} color={neon.blue} core={neon.white} px={px} size={16} />
          <GlowNode at={JERASH_NODE} color={neon.blue} core={neon.white} px={px} size={14} />
          <GlowNode at={MAFRAQ_NODE} color={neon.green} core={neon.white} px={px} size={12} />
          <GlowNode at={ZARQA} color={neon.blue} core={neon.white} px={px} size={14} />
          <GlowNode at={AMMAN} color={neon.orange} core={neon.yellow} px={px} size={22} />
          <GlowNode at={AQABA} color={neon.orange} core={neon.yellow} px={px} size={22} />

          {(Object.keys(LABELS) as Array<keyof typeof LABELS>).map(key => (
            <CityPill key={key} at={LABELS[key].at} label={t(LABELS[key].key)} px={px} styles={styles} />
          ))}
          <Text style={styles.ammanLabel}>{t('dashboard.cityAmman')}</Text>
        </View>
      </View>

      <View style={styles.titleRow}>
        <Ionicons color={neon.cyan} name="map-outline" size={px(44)} />
        <Text accessibilityRole="header" style={styles.title}>
          {t('dashboard.jordanNetwork')}
        </Text>
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <GlowDot color={neon.blue} size={px(18)} />
          <Text style={styles.legendText}>{t('dashboard.legendRides')}</Text>
        </View>
        <View style={styles.legendItem}>
          <GlowDot color={neon.orange} size={px(18)} />
          <Text style={styles.legendText}>{t('dashboard.legendPackages')}</Text>
        </View>
        <View style={styles.legendItem}>
          <GlowDot color={neon.green} size={px(18)} />
          <Text style={styles.legendText}>{t('dashboard.legendBuses')}</Text>
        </View>
      </View>

      <View style={styles.controls}>
        <View style={styles.zoomGroup}>
          <Pressable
            accessibilityLabel={t('dashboard.zoomIn')}
            accessibilityRole="button"
            accessibilityState={{ disabled: zoom >= MAX_ZOOM }}
            disabled={zoom >= MAX_ZOOM}
            onPress={zoomIn}
            style={styles.controlButton}
            testID="map-zoom-in"
          >
            <Ionicons color={neon.white} name="add" size={px(40)} />
          </Pressable>
          <View style={styles.controlDivider} />
          <Pressable
            accessibilityLabel={t('dashboard.zoomOut')}
            accessibilityRole="button"
            accessibilityState={{ disabled: zoom <= MIN_ZOOM }}
            disabled={zoom <= MIN_ZOOM}
            onPress={zoomOut}
            style={styles.controlButton}
            testID="map-zoom-out"
          >
            <Ionicons color={neon.white} name="remove" size={px(40)} />
          </Pressable>
        </View>
        <Pressable
          accessibilityLabel={t('dashboard.recenter')}
          accessibilityRole="button"
          onPress={reset}
          style={styles.locate}
          testID="map-recenter"
        >
          <Ionicons color={neon.white} name="locate-outline" size={px(38)} />
        </Pressable>
      </View>
    </GlassCard>
  );
});

export default JordanNetworkMap;
