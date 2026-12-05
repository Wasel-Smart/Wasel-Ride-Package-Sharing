import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { fs, neon, useRefScale, type Px } from '../../styles/neon';
import { PAGE_MARGIN } from './DashboardChrome';
import { FocusCardArt } from './FocusCardArt';
import { GlassCard, Sparkline } from './NeonPrimitives';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// ── Metric card (Network Yield / Pressure Lane / CO₂ Savings) ────────────────

export type MetricTone = 'blue' | 'orange' | 'green';

const TONES: Record<
  MetricTone,
  { accent: string; fill: string; iconBg: string; icon: string; line: string }
> = {
  blue: {
    accent: neon.borderBlue,
    fill: 'rgba(12, 48, 112, 0.78)',
    icon: neon.white,
    iconBg: '#1F6FE0',
    line: neon.blue,
  },
  orange: {
    accent: neon.borderOrange,
    fill: 'rgba(62, 36, 10, 0.72)',
    icon: neon.yellow,
    iconBg: '#C77712',
    line: neon.orange,
  },
  green: {
    accent: neon.borderGreen,
    fill: 'rgba(8, 62, 46, 0.74)',
    icon: neon.white,
    iconBg: '#1E9E5A',
    line: neon.green,
  },
};

export const MetricCard = React.memo(function MetricCard({
  deltaPct,
  deltaSuffix,
  detail,
  icon,
  label,
  series,
  testID,
  tone,
  value,
  valueColor = neon.white,
}: {
  /** Signed percentage; renders an arrow + "+12%" line. Omit to hide. */
  deltaPct?: number | null;
  deltaSuffix?: string;
  /** Plain detail line (used instead of a delta, e.g. "2 corridors"). */
  detail?: string | null;
  icon: IconName;
  label: string;
  series: readonly number[] | null;
  testID?: string;
  tone: MetricTone;
  value: string;
  valueColor?: string;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeMetricStyles(px), [px]);
  const palette = TONES[tone];
  const hasDelta = deltaPct !== null && deltaPct !== undefined;
  const up = (deltaPct ?? 0) >= 0;
  const deltaText = hasDelta ? `${up ? '+' : ''}${deltaPct}%${deltaSuffix ? ` ${deltaSuffix}` : ''}` : '';
  const a11y = [label, value, hasDelta ? deltaText : detail].filter(Boolean).join(', ');

  return (
    <GlassCard accent={palette.accent} fill={palette.fill} radius={px(36)} style={styles.card} testID={testID}>
      <View accessible accessibilityLabel={a11y} style={styles.body}>
        <View style={[styles.iconCircle, { backgroundColor: palette.iconBg }]}>
          <Ionicons color={palette.icon} name={icon} size={px(44)} />
        </View>
        <Text numberOfLines={1} style={styles.label}>
          {label}
        </Text>
        <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={[styles.value, { color: valueColor }]}>
          {value}
        </Text>
        <View style={styles.detailRow}>
          {hasDelta ? (
            <>
              <Ionicons color={up ? neon.green : neon.red} name={up ? 'arrow-up' : 'arrow-down'} size={px(22)} />
              <Text numberOfLines={1} style={[styles.detail, { color: up ? neon.green : neon.red }]}>
                {deltaText}
              </Text>
            </>
          ) : detail ? (
            <Text numberOfLines={1} style={[styles.detail, { color: neon.textSecondary }]}>
              {detail}
            </Text>
          ) : null}
        </View>
        <View style={styles.chart}>
          {series ? (
            <Sparkline color={palette.line} height={px(64)} values={series} width={px(200)} />
          ) : (
            <View style={{ height: px(64), width: px(200) }} />
          )}
        </View>
      </View>
    </GlassCard>
  );
});

function makeMetricStyles(px: Px) {
  const circle = px(78);
  return StyleSheet.create({
    card: {
      flex: 1,
      minHeight: px(268),
    },
    body: {
      flex: 1,
      overflow: 'hidden',
      paddingBottom: px(16),
      paddingHorizontal: px(24),
      paddingTop: px(14),
    },
    iconCircle: {
      alignItems: 'center',
      borderRadius: circle / 2,
      height: circle,
      justifyContent: 'center',
      width: circle,
    },
    label: {
      color: neon.textSecondary,
      fontSize: fs(px, 24, 11),
      lineHeight: px(32),
      marginTop: px(10),
    },
    value: {
      fontSize: fs(px, 30, 14),
      fontWeight: '800',
      lineHeight: px(40),
    },
    detailRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(4),
      minHeight: px(30),
    },
    detail: {
      flexShrink: 1,
      fontSize: fs(px, 22, 10),
      fontWeight: '500',
      lineHeight: px(30),
    },
    chart: {
      alignItems: 'flex-start',
      marginTop: 'auto',
    },
  });
}

// ── Focus corridor card ──────────────────────────────────────────────────────

export const FocusCorridorCard = React.memo(function FocusCorridorCard({
  cargoLabel,
  cargoValue,
  ctaLabel,
  fromCity,
  highDemand,
  highDemandLabel,
  onPressCorridor,
  priceLabel,
  priceValue,
  seatsLabel,
  seatsValue,
  tag,
  toCity,
}: {
  cargoLabel: string;
  cargoValue: string;
  ctaLabel: string;
  fromCity: string;
  highDemand: boolean;
  highDemandLabel: string;
  onPressCorridor: () => void;
  priceLabel: string;
  priceValue: string;
  seatsLabel: string;
  seatsValue: string;
  tag: string;
  toCity: string;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeFocusStyles(px), [px]);

  return (
    <GlassCard
      accent={neon.borderCyan}
      fill="rgba(8, 36, 84, 0.86)"
      radius={px(40)}
      style={styles.card}
      testID="dashboard-focus-card"
    >
      <View pointerEvents="none" style={styles.clip}>
        <FocusCardArt />
      </View>

      <View style={styles.top}>
        <View style={styles.tag}>
          <Ionicons color={neon.cyan} name="navigate" size={px(22)} />
          <Text style={styles.tagText}>{tag}</Text>
        </View>
        <View accessible accessibilityLabel={`${fromCity} - ${toCity}`} accessibilityRole="header" style={styles.titleRow}>
          <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={styles.title}>
            {fromCity}
          </Text>
          <Ionicons color={neon.cyan} name="swap-horizontal" size={px(46)} />
          <Text adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={styles.title}>
            {toCity}
          </Text>
        </View>
        {highDemand ? (
          <View style={styles.demand}>
            <Ionicons color={neon.green} name="checkmark-circle" size={px(36)} />
            <Text numberOfLines={1} style={styles.demandText}>
              {highDemandLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bottom}>
        <View style={styles.stats}>
          <Stat color={neon.blue} icon="person" label={seatsLabel} px={px} styles={styles} value={seatsValue} />
          <View style={styles.statDivider} />
          <Stat color={neon.orange} icon="cube" label={cargoLabel} px={px} styles={styles} value={cargoValue} />
          <View style={styles.statDivider} />
          <Stat color={neon.blue} icon="pricetag" label={priceLabel} px={px} styles={styles} value={priceValue} />
        </View>
        <Pressable
          accessibilityLabel={ctaLabel}
          accessibilityRole="button"
          hitSlop={{ bottom: 9, left: 6, right: 6, top: 9 }}
          onPress={onPressCorridor}
          style={({ pressed }: { pressed: boolean }) => [styles.cta, pressed ? styles.ctaPressed : null]}
          testID="dashboard-view-corridor"
        >
          <View pointerEvents="none" style={styles.ctaSheen} />
          <Text adjustsFontSizeToFit minimumFontScale={0.75} numberOfLines={1} style={styles.ctaText}>
            {ctaLabel}
          </Text>
          <Ionicons color="#04152B" name="arrow-forward" size={px(26)} />
        </Pressable>
      </View>
    </GlassCard>
  );
});

function Stat({
  color,
  icon,
  label,
  px,
  styles,
  value,
}: {
  color: string;
  icon: IconName;
  label: string;
  px: Px;
  styles: ReturnType<typeof makeFocusStyles>;
  value: string;
}) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.stat}>
      <Ionicons color={color} name={icon} size={px(40)} />
      <View style={styles.statText}>
        <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={styles.statValue}>
          {value}
        </Text>
        <Text numberOfLines={2} style={styles.statLabel}>
          {label}
        </Text>
      </View>
    </View>
  );
}

function makeFocusStyles(px: Px) {
  return StyleSheet.create({
    card: {
      marginHorizontal: px(PAGE_MARGIN),
      marginTop: px(22),
      minHeight: px(292),
      paddingBottom: px(20),
      paddingHorizontal: px(30),
      paddingTop: px(20),
    },
    clip: {
      ...StyleSheet.absoluteFillObject,
      borderRadius: px(38),
      overflow: 'hidden',
    },
    top: {
      gap: px(10),
    },
    tag: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(25, 216, 245, 0.14)',
      borderColor: neon.borderCyan,
      borderRadius: px(16),
      borderWidth: 1,
      flexDirection: 'row',
      gap: px(6),
      paddingHorizontal: px(12),
      paddingVertical: px(4),
    },
    tagText: {
      color: neon.cyan,
      fontSize: fs(px, 20, 10),
      fontWeight: '700',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
    },
    titleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(14),
      maxWidth: px(520),
    },
    title: {
      color: neon.white,
      flexShrink: 1,
      fontSize: fs(px, 46, 20),
      fontWeight: '700',
      letterSpacing: -0.5,
      lineHeight: px(56),
    },
    demand: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(53, 208, 127, 0.22)',
      borderColor: neon.borderGreen,
      borderRadius: px(26),
      borderWidth: 1,
      flexDirection: 'row',
      gap: px(10),
      minHeight: px(52),
      paddingHorizontal: px(16),
    },
    demandText: {
      color: neon.white,
      fontSize: fs(px, 22, 11),
      fontWeight: '600',
    },
    bottom: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(16),
      marginTop: px(22),
    },
    stats: {
      alignItems: 'center',
      flex: 2.5,
      flexDirection: 'row',
    },
    stat: {
      alignItems: 'center',
      flex: 1,
      flexDirection: 'row',
      gap: px(8),
      paddingEnd: px(8),
    },
    statText: {
      flexShrink: 1,
    },
    statValue: {
      color: neon.white,
      fontSize: fs(px, 28, 13),
      fontWeight: '700',
      lineHeight: px(36),
    },
    statLabel: {
      color: neon.textSecondary,
      fontSize: fs(px, 22, 10),
      lineHeight: px(28),
    },
    statDivider: {
      alignSelf: 'center',
      backgroundColor: neon.divider,
      height: px(62),
      marginEnd: px(8),
      width: 1,
    },
    cta: {
      alignItems: 'center',
      backgroundColor: neon.cyan,
      borderRadius: px(30),
      flex: 1,
      flexDirection: 'row',
      gap: px(8),
      justifyContent: 'center',
      minHeight: px(58),
      overflow: 'hidden',
      paddingHorizontal: px(14),
      shadowColor: neon.cyan,
      shadowOffset: { height: 0, width: 0 },
      shadowOpacity: 0.7,
      shadowRadius: 12,
    },
    ctaPressed: {
      opacity: 0.88,
      transform: [{ scale: 0.98 }],
    },
    ctaSheen: {
      backgroundColor: 'rgba(255, 255, 255, 0.2)',
      height: '50%',
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    ctaText: {
      color: '#04152B',
      flexShrink: 1,
      fontSize: fs(px, 17, 11),
      fontWeight: '700',
    },
  });
}
