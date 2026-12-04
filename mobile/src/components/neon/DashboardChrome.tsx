import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { fs, mixColors, neon, useRefScale, type Px } from '../../styles/neon';
import { DashboardHeroArt } from './DashboardHeroArt';
import { GlassCard, GlowDot } from './NeonPrimitives';
import { WaselLogo } from './WaselLogo';

/** Horizontal page margin from the comp (28px of 852). */
export const PAGE_MARGIN = 28;

// ── Header ───────────────────────────────────────────────────────────────────

export const DashboardHeader = React.memo(function DashboardHeader({
  avatarUrl,
  initials,
  notificationsLabel,
  onNotifications,
  onProfile,
  profileLabel,
  unread,
}: {
  avatarUrl?: string | null;
  initials: string;
  notificationsLabel: string;
  onNotifications: () => void;
  onProfile: () => void;
  profileLabel: string;
  unread: number;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeHeaderStyles(px), [px]);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  return (
    <View style={styles.row}>
      <WaselLogo testID="dashboard-logo" />
      <View style={styles.actions}>
        <Pressable
          accessibilityLabel={notificationsLabel}
          accessibilityRole="button"
          hitSlop={px(14)}
          onPress={onNotifications}
          style={styles.bell}
          testID="dashboard-bell"
        >
          <Ionicons color={neon.cyanSoft} name="notifications-outline" size={px(46)} />
          {unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? '9+' : String(unread)}</Text>
            </View>
          ) : null}
        </Pressable>
        <View style={styles.divider} />
        <Pressable
          accessibilityLabel={profileLabel}
          accessibilityRole="button"
          hitSlop={px(14)}
          onPress={onProfile}
          style={styles.profile}
          testID="dashboard-profile"
        >
          {avatarUrl && !avatarFailed ? (
            <Image onError={() => setAvatarFailed(true)} source={{ uri: avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={styles.avatar}>
              <Text style={styles.initials}>{initials}</Text>
            </View>
          )}
          <Ionicons color={neon.white} name="chevron-down" size={px(30)} />
        </Pressable>
      </View>
    </View>
  );
});

function makeHeaderStyles(px: Px) {
  const avatar = px(58);
  const badge = px(28);
  return StyleSheet.create({
    row: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: px(36),
    },
    actions: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(18),
    },
    bell: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    badge: {
      alignItems: 'center',
      backgroundColor: neon.red,
      borderRadius: badge / 2,
      height: badge,
      justifyContent: 'center',
      minWidth: badge,
      paddingHorizontal: px(5),
      position: 'absolute',
      right: px(-12),
      top: px(-14),
    },
    badgeText: {
      color: neon.white,
      fontSize: fs(px, 16, 10),
      fontWeight: '700',
      lineHeight: fs(px, 20, 12),
    },
    divider: {
      backgroundColor: neon.divider,
      height: px(50),
      width: 1,
    },
    profile: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(14),
    },
    avatar: {
      alignItems: 'center',
      backgroundColor: neon.cyan,
      borderRadius: avatar / 2,
      height: avatar,
      justifyContent: 'center',
      overflow: 'hidden',
      shadowColor: neon.cyan,
      shadowOffset: { height: 0, width: 0 },
      shadowOpacity: 0.7,
      shadowRadius: 8,
      width: avatar,
    },
    initials: {
      color: neon.white,
      fontSize: fs(px, 26, 12),
      fontWeight: '700',
    },
  });
}

// ── Hero ─────────────────────────────────────────────────────────────────────

/**
 * Cyan → green gradient word. Latin text is coloured per letter; Arabic is
 * never split (per-letter Text nodes would break its joining forms), so it
 * gets the mid-point colour instead.
 */
const GradientWord = React.memo(function GradientWord({
  splitLetters,
  style,
  text,
}: {
  splitLetters: boolean;
  style: StyleProp<TextStyle>;
  text: string;
}) {
  if (!splitLetters) {
    return <Text style={[style, { color: mixColors(neon.cyan, neon.green, 0.5) }]}>{text}</Text>;
  }
  const letters = Array.from(text);
  const last = Math.max(1, letters.length - 1);
  return (
    <Text style={style}>
      {letters.map((ch, i) => (
        <Text key={`${ch}-${i}`} style={{ color: mixColors(neon.cyan, neon.green, i / last) }}>
          {ch}
        </Text>
      ))}
    </Text>
  );
});

export const DashboardHero = React.memo(function DashboardHero({
  accent,
  eyebrow,
  isRTL,
  lead,
  subtitle,
}: {
  accent: string;
  eyebrow: string;
  isRTL: boolean;
  lead: string;
  subtitle: string;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeHeroStyles(px), [px]);

  return (
    <View style={styles.hero}>
      <DashboardHeroArt align={isRTL ? 'left' : 'right'} />
      <View style={styles.copy}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text accessibilityRole="header" style={styles.lead}>
          {lead}
        </Text>
        <GradientWord splitLetters={!isRTL} style={styles.accent} text={accent} />
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
    </View>
  );
});

function makeHeroStyles(px: Px) {
  return StyleSheet.create({
    hero: {
      height: px(272),
      marginTop: px(14),
      width: '100%',
    },
    copy: {
      paddingStart: px(47),
      paddingTop: px(23),
      width: px(452),
    },
    eyebrow: {
      color: neon.cyan,
      fontSize: fs(px, 22, 11),
      fontWeight: '700',
      letterSpacing: 0.4,
      lineHeight: px(30),
      textTransform: 'uppercase',
    },
    lead: {
      color: neon.white,
      fontSize: fs(px, 46, 20),
      fontWeight: '700',
      letterSpacing: -0.5,
      lineHeight: fs(px, 47, 21),
      marginTop: px(4),
    },
    accent: {
      fontSize: fs(px, 60, 26),
      fontWeight: '800',
      letterSpacing: -0.5,
      lineHeight: fs(px, 60, 28),
    },
    subtitle: {
      color: neon.white,
      fontSize: fs(px, 24, 12),
      lineHeight: px(32),
      marginTop: px(8),
    },
  });
}

// ── Status strip ─────────────────────────────────────────────────────────────

export const StatusStrip = React.memo(function StatusStrip({
  clock,
  detail,
  languageCode,
  languageLabel,
  onToggleLanguage,
  online,
  title,
  updatedLabel,
}: {
  clock: string;
  detail: string;
  languageCode: string;
  languageLabel: string;
  onToggleLanguage: () => void;
  online: boolean;
  title: string;
  updatedLabel: string;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeStripStyles(px), [px]);
  const tone = online ? neon.green : neon.red;

  return (
    <GlassCard
      accent={online ? neon.borderGreen : 'rgba(255, 59, 59, 0.55)'}
      fill="rgba(6, 28, 52, 0.82)"
      radius={px(38)}
      style={styles.card}
      testID="dashboard-status-strip"
    >
      <View accessible accessibilityLabel={`${title}. ${detail}`} style={[styles.cell, styles.cellStatus]}>
        <GlowDot color={tone} size={px(32)} />
        <View style={styles.cellText}>
          <Text numberOfLines={1} style={[styles.strong, { color: tone }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={styles.detail}>
            {detail}
          </Text>
        </View>
      </View>
      <View style={styles.divider} />
      <View accessible accessibilityLabel={`${updatedLabel} ${clock}`} style={[styles.cell, styles.cellClock]}>
        <Ionicons color={neon.cyan} name="time-outline" size={px(44)} />
        <View style={styles.cellText}>
          <Text numberOfLines={1} style={styles.detail}>
            {updatedLabel}
          </Text>
          <Text numberOfLines={1} style={styles.strongWhite}>
            {clock}
          </Text>
        </View>
      </View>
      <View style={styles.divider} />
      <Pressable
        accessibilityLabel={languageLabel}
        accessibilityRole="button"
        hitSlop={px(10)}
        onPress={onToggleLanguage}
        style={[styles.cell, styles.cellLanguage]}
        testID="dashboard-language"
      >
        <Ionicons color={neon.textSecondary} name="globe-outline" size={px(44)} />
        <Text style={styles.language}>{languageCode}</Text>
        <Ionicons color={neon.white} name="chevron-down" size={px(24)} />
      </Pressable>
    </GlassCard>
  );
});

function makeStripStyles(px: Px) {
  return StyleSheet.create({
    card: {
      alignItems: 'center',
      flexDirection: 'row',
      marginHorizontal: px(PAGE_MARGIN),
      marginTop: px(4),
      minHeight: px(83),
    },
    cell: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(14),
      paddingHorizontal: px(18),
    },
    cellStatus: { flex: 1.67, paddingStart: px(32) },
    cellClock: { flex: 1.39 },
    cellLanguage: { flex: 1, justifyContent: 'center' },
    cellText: { flexShrink: 1 },
    divider: {
      alignSelf: 'center',
      backgroundColor: neon.divider,
      height: px(54),
      width: 1,
    },
    strong: {
      fontSize: fs(px, 22, 11),
      fontWeight: '700',
      lineHeight: px(30),
    },
    strongWhite: {
      color: neon.white,
      fontSize: fs(px, 22, 11),
      fontWeight: '700',
      lineHeight: px(30),
    },
    detail: {
      color: neon.textSecondary,
      fontSize: fs(px, 17, 10),
      lineHeight: px(24),
    },
    language: {
      color: neon.white,
      fontSize: fs(px, 24, 12),
      fontWeight: '600',
    },
  });
}

// ── Bottom system status bar ─────────────────────────────────────────────────

const SIGNAL_BARS = [14, 24, 36, 48] as const;

export const SystemStatusBar = React.memo(function SystemStatusBar({
  clock,
  co2Label,
  co2Value,
  liveLabel,
  online,
  statusDetail,
  statusTitle,
}: {
  clock: string;
  co2Label: string;
  co2Value: string;
  liveLabel: string;
  online: boolean;
  statusDetail: string;
  statusTitle: string;
}) {
  const px = useRefScale();
  const styles = useMemo(() => makeStatusBarStyles(px), [px]);
  const tone = online ? neon.green : neon.red;

  return (
    <GlassCard
      accent={online ? neon.borderGreen : 'rgba(255, 59, 59, 0.55)'}
      fill="rgba(6, 28, 52, 0.82)"
      radius={px(40)}
      style={styles.card}
      testID="dashboard-system-status"
    >
      <View accessible accessibilityLabel={`${statusTitle}. ${statusDetail}`} style={[styles.cell, styles.cellStatus]}>
        <Ionicons color={tone} name={online ? 'checkmark-circle' : 'alert-circle'} size={px(58)} />
        <View style={styles.cellText}>
          <Text numberOfLines={1} style={[styles.title, { color: tone }]}>
            {statusTitle}
          </Text>
          <Text numberOfLines={2} style={styles.detail}>
            {statusDetail}
          </Text>
        </View>
      </View>
      <View style={styles.divider} />
      <View accessible accessibilityLabel={`${co2Label} ${co2Value}`} style={[styles.cell, styles.cellCo2]}>
        <Ionicons color={neon.green} name="leaf" size={px(44)} />
        <View style={styles.cellText}>
          <Text numberOfLines={1} style={styles.detail}>
            {co2Label}
          </Text>
          <Text numberOfLines={1} style={styles.value}>
            {co2Value}
          </Text>
        </View>
      </View>
      <View style={styles.divider} />
      <View accessible accessibilityLabel={`${liveLabel} ${clock}`} style={[styles.cell, styles.cellLive]}>
        <View style={styles.bars}>
          {SIGNAL_BARS.map(h => (
            <View key={h} style={[styles.bar, { height: px(h) }]} />
          ))}
        </View>
        <View style={styles.cellText}>
          <View style={styles.liveRow}>
            <Text style={styles.live}>{liveLabel}</Text>
            <GlowDot color={tone} size={px(12)} />
          </View>
          <Text numberOfLines={1} style={styles.value}>
            {clock}
          </Text>
        </View>
      </View>
    </GlassCard>
  );
});

function makeStatusBarStyles(px: Px) {
  return StyleSheet.create({
    card: {
      alignItems: 'center',
      flexDirection: 'row',
      marginHorizontal: px(PAGE_MARGIN),
      marginTop: px(22),
      minHeight: px(92),
    },
    cell: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(12),
      paddingHorizontal: px(16),
    },
    cellStatus: { flex: 1.55, paddingStart: px(26) },
    cellCo2: { flex: 1 },
    cellLive: { flex: 1.05 },
    cellText: { flexShrink: 1 },
    divider: {
      alignSelf: 'center',
      backgroundColor: neon.divider,
      height: px(60),
      width: 1,
    },
    title: {
      fontSize: fs(px, 23, 11),
      fontWeight: '700',
      lineHeight: px(30),
    },
    detail: {
      color: neon.textSecondary,
      fontSize: fs(px, 20, 10),
      lineHeight: px(26),
    },
    value: {
      color: neon.white,
      fontSize: fs(px, 22, 11),
      fontWeight: '700',
      lineHeight: px(30),
    },
    bars: {
      alignItems: 'flex-end',
      flexDirection: 'row',
      gap: px(5),
    },
    bar: {
      backgroundColor: neon.cyan,
      borderRadius: px(2),
      width: px(8),
    },
    liveRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: px(8),
    },
    live: {
      color: neon.green,
      fontSize: fs(px, 22, 11),
      fontWeight: '700',
      lineHeight: px(30),
    },
  });
}
