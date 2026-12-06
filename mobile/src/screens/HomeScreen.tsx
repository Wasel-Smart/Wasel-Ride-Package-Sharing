import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardHeader, DashboardHero, PAGE_MARGIN, StatusStrip, SystemStatusBar } from '../components/neon/DashboardChrome';
import { FocusCorridorCard, MetricCard } from '../components/neon/DashboardCards';
import JordanNetworkMap from '../components/neon/JordanNetworkMap';
import { useLanguage } from '../contexts/LanguageContext';
import { useDashboardData } from '../features/dashboard/useDashboardData';
import { useOffline } from '../hooks/useOffline';
import { useAuth } from '../providers/AuthProvider';
import { formatClock, neon, useRefScale, type Px } from '../styles/neon';
import type { RootStackParamList } from '../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

/** Widest column the dashboard lays out in; matches `MAX_LAYOUT_WIDTH` in neon.ts. */
const MAX_COLUMN_WIDTH = 520;
const EMPTY = '\u2014';

/** "Layla Nasser" → "LN"; falls back to "W" so the avatar is never blank. */
export function getInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('');
  return letters ? letters.toUpperCase() : 'W';
}

function useClock(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const HomeScreen = React.memo(function HomeScreen() {
  const { user, loading } = useAuth();
  const { isOnline } = useOffline();
  const navigation = useNavigation<NavProp>();
  const { isRTL, language, setLanguage, t } = useLanguage();
  const { metrics, corridor } = useDashboardData(isOnline);
  const insets = useSafeAreaInsets();
  const px = useRefScale();
  const styles = useMemo(() => makeStyles(px), [px]);
  const now = useClock();
  const clock = formatClock(now);

  const displayName = useMemo(
    () => user?.user_metadata?.name || user?.email?.split('@')[0] || 'Wasel',
    [user?.email, user?.user_metadata?.name],
  );
  const initials = useMemo(() => getInitials(String(displayName)), [displayName]);

  const openNotifications = useCallback(() => navigation.navigate('Notifications'), [navigation]);
  const openProfile = useCallback(() => navigation.navigate('Profile'), [navigation]);
  const openCorridor = useCallback(() => navigation.navigate('AdvancedSearch'), [navigation]);
  const toggleLanguage = useCallback(
    () => setLanguage(language === 'en' ? 'ar' : 'en'),
    [language, setLanguage],
  );

  const shimmer = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    if (!loading) return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, { toValue: 0.85, duration: 750, useNativeDriver: true }),
        Animated.timing(shimmer, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [loading, shimmer]);

  if (loading) {
    return (
      <Animated.View
        accessible
        accessibilityLabel={t('common.loading')}
        style={[styles.loadingSkeleton, { paddingTop: insets.top + 16, opacity: shimmer }]}
        testID="home-loading"
      >
        <View style={styles.skeletonHeader} />
        <View style={styles.skeletonHero} />
        <View style={styles.skeletonRow}>
          <View style={styles.skeletonMetric} />
          <View style={styles.skeletonMetric} />
        </View>
        <View style={styles.skeletonCorridor} />
      </Animated.View>
    );
  }

  const jod = t('dashboard.jod');
  const lane = metrics.pressureLane;
  const seats = typeof corridor.seatsAvailable === 'number' ? `${corridor.seatsAvailable}/${corridor.seatsTotal}` : EMPTY;
  const cargo = typeof corridor.cargoKg === 'number' ? `${corridor.cargoKg} ${t('dashboard.kg')}` : EMPTY;
  const price = typeof corridor.pricePerSeatJod === 'number' ? `${corridor.pricePerSeatJod} ${jod}` : EMPTY;

  return (
    <View style={styles.root} testID="home-screen">
      <View pointerEvents="none" style={styles.glowTop} />
      <View pointerEvents="none" style={styles.glowBottom} />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: Math.max(insets.top, px(24)) + px(8) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.column}>
          <DashboardHeader
            avatarUrl={user?.user_metadata?.avatar_url}
            initials={initials}
            notificationsLabel={
              metrics.unreadNotifications > 0
                ? t('dashboard.unreadNotifications', { count: metrics.unreadNotifications })
                : t('dashboard.notifications')
            }
            onNotifications={openNotifications}
            onProfile={openProfile}
            profileLabel={t('dashboard.account')}
            unread={metrics.unreadNotifications}
          />

          <DashboardHero
            accent={t('dashboard.heroAccent')}
            eyebrow={t('dashboard.eyebrow')}
            isRTL={isRTL}
            lead={t('dashboard.heroLead')}
            subtitle={t('dashboard.heroSubtitle')}
          />

          <StatusStrip
            clock={clock}
            detail={t(isOnline ? 'dashboard.systemOnlineDetail' : 'dashboard.systemOfflineDetail')}
            languageCode={language.toUpperCase()}
            languageLabel={t('dashboard.language')}
            onToggleLanguage={toggleLanguage}
            online={isOnline}
            title={t(isOnline ? 'dashboard.systemOnline' : 'dashboard.systemOffline')}
            updatedLabel={t('dashboard.updated')}
          />

          <View style={styles.metrics}>
            <MetricCard
              deltaPct={metrics.yieldDeltaPct}
              deltaSuffix={t('dashboard.vsLastWeek')}
              icon="car-sport"
              label={t('dashboard.networkYield')}
              series={metrics.yieldSeries}
              testID="dashboard-metric-yield"
              tone="blue"
              value={typeof metrics.yieldJod === 'number' ? `${metrics.yieldJod.toFixed(2)} ${jod}` : EMPTY}
              valueColor={neon.yellow}
            />
            <MetricCard
              detail={lane ? t('dashboard.corridorsCount', { count: lane.corridors }) : null}
              icon="cube"
              label={t('dashboard.pressureLane')}
              series={metrics.pressureSeries}
              testID="dashboard-metric-pressure"
              tone="orange"
              value={lane ? `${lane.from} \u2192 ${lane.to}` : EMPTY}
            />
            <MetricCard
              deltaPct={metrics.co2DeltaPct}
              deltaSuffix={t('dashboard.thisMonth')}
              icon="leaf"
              label={t('dashboard.co2Savings')}
              series={metrics.co2Series}
              testID="dashboard-metric-co2"
              tone="green"
              value={typeof metrics.co2Tons === 'number' ? `${metrics.co2Tons} ${t('dashboard.tons')}` : EMPTY}
              valueColor={neon.green}
            />
          </View>

          <FocusCorridorCard
            cargoLabel={t('dashboard.cargoAvailable')}
            cargoValue={cargo}
            ctaLabel={t('dashboard.viewCorridor')}
            fromCity={t('dashboard.cityAmman')}
            highDemand={corridor.highDemand}
            highDemandLabel={t('dashboard.highDemand')}
            onPressCorridor={openCorridor}
            priceLabel={t('dashboard.perSeat')}
            priceValue={price}
            seatsLabel={t('dashboard.seatsAvailable')}
            seatsValue={seats}
            tag={t('dashboard.focus')}
            toCity={t('dashboard.cityAqaba')}
          />

          <View style={styles.map}>
            <JordanNetworkMap testID="dashboard-map" />
          </View>

          <SystemStatusBar
            clock={clock}
            co2Label={t('dashboard.co2Saved')}
            co2Value={typeof metrics.co2Tons === 'number' ? `${metrics.co2Tons} ${t('dashboard.tons')}` : EMPTY}
            liveLabel={t('dashboard.live')}
            online={isOnline}
            statusDetail={t(isOnline ? 'dashboard.allOperational' : 'dashboard.systemOfflineDetail')}
            statusTitle={t('dashboard.systemStatus')}
          />
        </View>
      </ScrollView>
    </View>
  );
});

function makeStyles(px: Px) {
  return StyleSheet.create({
    root: {
      backgroundColor: neon.bg,
      flex: 1,
      overflow: 'hidden',
    },
    loading: {
      alignItems: 'center',
      backgroundColor: neon.bg,
      flex: 1,
      justifyContent: 'center',
    },
    glowTop: {
      backgroundColor: neon.blue,
      borderRadius: px(380),
      height: px(760),
      opacity: 0.1,
      position: 'absolute',
      right: px(-260),
      top: px(-200),
      width: px(760),
    },
    glowBottom: {
      backgroundColor: neon.cyan,
      borderRadius: px(300),
      bottom: px(-220),
      height: px(600),
      left: px(-240),
      opacity: 0.06,
      position: 'absolute',
      width: px(600),
    },
    scroll: {
      alignItems: 'center',
      paddingBottom: px(28),
    },
    column: {
      alignSelf: 'center',
      maxWidth: MAX_COLUMN_WIDTH,
      width: '100%',
    },
    metrics: {
      flexDirection: 'row',
      gap: px(20),
      marginHorizontal: px(PAGE_MARGIN),
      marginTop: px(21),
    },
    map: {
      marginHorizontal: px(PAGE_MARGIN),
      marginTop: px(22),
    },
    loadingSkeleton: {
      backgroundColor: neon.bg,
      flex: 1,
      paddingHorizontal: px(PAGE_MARGIN),
      gap: px(18),
    },
    skeletonHeader: {
      backgroundColor: neon.panelSolid,
      borderColor: 'rgba(45, 156, 255, 0.14)',
      borderRadius: px(16),
      borderWidth: 1,
      height: px(52),
      opacity: 0.72,
    },
    skeletonHero: {
      backgroundColor: neon.panelSolid,
      borderColor: 'rgba(0, 229, 255, 0.16)',
      borderRadius: px(22),
      borderWidth: 1,
      height: px(164),
      opacity: 0.65,
    },
    skeletonRow: {
      flexDirection: 'row',
      gap: px(20),
    },
    skeletonMetric: {
      backgroundColor: neon.panelSolid,
      borderColor: 'rgba(45, 156, 255, 0.14)',
      borderRadius: px(18),
      borderWidth: 1,
      flex: 1,
      height: px(112),
      opacity: 0.68,
    },
    skeletonCorridor: {
      backgroundColor: neon.panelSolid,
      borderColor: 'rgba(45, 156, 255, 0.14)',
      borderRadius: px(20),
      borderWidth: 1,
      height: px(180),
      opacity: 0.6,
    },
  });
}

export default HomeScreen;
