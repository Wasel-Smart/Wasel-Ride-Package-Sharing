import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  MetricTile,
  PremiumPanel,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { useOffline } from '../hooks/useOffline';
import { apiClient } from '../lib/api';
import { useLanguage } from '../contexts/LanguageContext';
import { colors, radii, shadows, spacing, typography } from '../theme';

interface NetworkCorridor {
  id: string;
  from: string;
  to: string;
  fromAr?: string;
  toAr?: string;
  activeRides: number;
  activePackages: number;
  avgPriceJod: number;
  demandScore: number; // 0-100
  operatorCount: number;
}

function DemandBar({ score }: { score: number }) {
  const color =
    score >= 70 ? colors.green : score >= 40 ? colors.amber : colors.muted;
  return (
    <View style={styles.demandBarTrack}>
      <View style={[styles.demandBarFill, { width: `${score}%` as never, backgroundColor: color }]} />
    </View>
  );
}

function CorridorCard({ corridor }: { corridor: NetworkCorridor }) {
  const demandColor =
    corridor.demandScore >= 70
      ? colors.green
      : corridor.demandScore >= 40
      ? colors.amber
      : colors.muted;

  return (
    <View style={styles.corridorCard}>
      <View style={styles.corridorHeader}>
        <Text style={styles.corridorRoute}>
          {corridor.fromAr ?? corridor.from} ← → {corridor.toAr ?? corridor.to}
        </Text>
        <View style={[styles.demandPill, { backgroundColor: demandColor + '18', borderColor: demandColor + '44' }]}>
          <Text style={[styles.demandPillText, { color: demandColor }]}>
            {corridor.demandScore}/100
          </Text>
        </View>
      </View>
      <DemandBar score={corridor.demandScore} />
      <View style={styles.corridorMetrics}>
        <View style={styles.metric}>
          <Ionicons name="car-outline" size={13} color={colors.teal} />
          <Text style={styles.metricValue}>{corridor.activeRides}</Text>
          <Text style={styles.metricLabel}>مشاوير</Text>
        </View>
        <View style={styles.metric}>
          <Ionicons name="cube-outline" size={13} color={colors.blue} />
          <Text style={styles.metricValue}>{corridor.activePackages}</Text>
          <Text style={styles.metricLabel}>طرود</Text>
        </View>
        <View style={styles.metric}>
          <Ionicons name="people-outline" size={13} color={colors.green} />
          <Text style={styles.metricValue}>{corridor.operatorCount}</Text>
          <Text style={styles.metricLabel}>مشغّلين</Text>
        </View>
        <View style={styles.metric}>
          <Ionicons name="cash-outline" size={13} color={colors.gold} />
          <Text style={styles.metricValue}>{corridor.avgPriceJod.toFixed(1)} JOD</Text>
          <Text style={styles.metricLabel}>متوسط</Text>
        </View>
      </View>
    </View>
  );
}

const NetworksScreen = React.memo(function NetworksScreen() {
  const { t } = useLanguage();
  const { isOnline } = useOffline();
  const [corridors, setCorridors] = useState<NetworkCorridor[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadCorridors = React.useCallback(async () => {
    if (!isOnline) return;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await apiClient.get<{
        corridors?: Array<Record<string, unknown>>;
        nodes?: Array<Record<string, unknown>>;
      }>('mobility-os/snapshot');
      const rawList = res.data?.corridors ?? res.data?.nodes;
      if (res.error || !Array.isArray(rawList)) {
        const pubRes = await apiClient.get<{ corridors?: Array<Record<string, unknown>> }>('mobility-os/public-snapshot');
        if (pubRes.error || !Array.isArray(pubRes.data?.corridors)) {
          setFetchError(res.error ?? pubRes.error ?? 'تعذّر تحميل الشبكات');
          return;
        }
        setCorridors(pubRes.data.corridors.map((c, idx) => ({
          id: String(c.id ?? idx),
          name: `${c.from ?? ''} - ${c.to ?? ''}`.trim(),
          from: String(c.from ?? ''),
          to: String(c.to ?? ''),
          activeRides: Math.max(0, Number(c.seatsBooked ?? 0)),
          activePackages: 0,
          avgFareJod: Number(c.priceJod ?? 0),
          avgPriceJod: Number(c.priceJod ?? 0),
          operatorCount: Number(c.operatorCount ?? 0),
          demandScore: Number(c.demand ?? 50),
        })));
        return;
      }
      setCorridors(rawList.map((c, idx) => ({
        id: String(c.id ?? idx),
        name: String(c.name ?? `${c.origin ?? c.from ?? ''} - ${c.destination ?? c.to ?? ''}`).trim(),
        from: String(c.origin ?? c.from ?? ''),
        to: String(c.destination ?? c.to ?? ''),
        activeRides: Number(c.activeRides ?? c.seats_booked ?? c.seatsBooked ?? 0),
        activePackages: Number(c.activePackages ?? 0),
        avgFareJod: Number(c.avgFareJod ?? c.base_price_seat ?? c.priceJod ?? 0),
        avgPriceJod: Number(c.avgPriceJod ?? c.avgFareJod ?? c.base_price_seat ?? c.priceJod ?? 0),
        operatorCount: Number(c.operatorCount ?? c.operators ?? 0),
        demandScore: Number(c.demandScore ?? c.demand_index ?? c.demand ?? 50),
      })));
    } catch {
      setFetchError('خطأ بالشبكة');
    } finally {
      setLoading(false);
    }
  }, [isOnline]);

  useEffect(() => {
    void loadCorridors();
  }, [loadCorridors]);

  const totalRides = corridors.reduce((s, c) => s + c.activeRides, 0);
  const totalPackages = corridors.reduce((s, c) => s + c.activePackages, 0);
  const highDemand = corridors.filter(c => c.demandScore >= 70).length;

  return (
    <ScreenShell testID="networks-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <StatusPill
            label={isOnline ? t('networksScreen.liveLabel') : t('networksScreen.offlineLabel')}
            tone={isOnline ? colors.green : colors.amber}
            icon={isOnline ? 'cloud-done' : 'cloud-offline'}
          />
          <StatusPill label="الشبكات" tone={colors.teal} icon="git-network" />
        </View>

        <PremiumPanel tone="dark" testID="networks-command-center">
          <SectionHeader
            eyebrow={t('networksScreen.eyebrow')}
            title={t('networksScreen.title')}
            body={t('networksScreen.body')}
            tone="dark"
          />
          <View style={styles.summaryMetrics}>
            <MetricTile label={t('networksScreen.activeRides')} value={String(totalRides)} tone={colors.teal} />
            <MetricTile label={t('networksScreen.activePackages')} value={String(totalPackages)} tone={colors.blue} />
            <MetricTile label={t('networksScreen.highDemand')} value={String(highDemand)} tone={colors.green} />
          </View>
        </PremiumPanel>

        {loading && (
          <StateNotice
            icon="cloud-download"
            title={t('networksScreen.loadingTitle')}
            tone={colors.teal}
            testID="networks-loading"
          />
        )}

        {fetchError && !loading && (
          <StateNotice
            icon="warning"
            title={t('networksScreen.errorTitle')}
            body={fetchError}
            tone={colors.amber}
            testID="networks-error"
          />
        )}

        {!loading && !fetchError && corridors.length === 0 && (
          <StateNotice
            icon="git-network"
            title={t('networksScreen.emptyTitle')}
            body={t('networksScreen.emptyBody')}
            tone={colors.muted}
            testID="networks-empty"
          />
        )}

        {corridors.map(c => (
          <CorridorCard key={c.id} corridor={c} />
        ))}

        {!loading && isOnline && (
          <Pressable
            style={styles.refreshBtn}
            onPress={() => void loadCorridors()}
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('networksScreen.refresh')}
          >
            <Ionicons name="refresh" size={16} color={colors.teal} />
            <Text style={styles.refreshText}>{t('networksScreen.refresh')}</Text>
          </Pressable>
        )}
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xl },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  summaryMetrics: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  corridorCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.xs,
    ...shadows.card,
  },
  corridorHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  corridorRoute: { ...typography.subtitle, color: colors.textPrimary, fontWeight: '800', flex: 1 },
  demandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  demandPillText: { fontSize: 11, fontWeight: '800' },
  demandBarTrack: {
    height: 4,
    backgroundColor: colors.line,
    borderRadius: 2,
    overflow: 'hidden',
  },
  demandBarFill: { height: 4, borderRadius: 2 },
  corridorMetrics: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
  metric: { alignItems: 'center', gap: 2 },
  metricValue: { ...typography.caption, fontWeight: '800', color: colors.textPrimary },
  metricLabel: { fontSize: 10, color: colors.muted },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  refreshText: { ...typography.caption, color: colors.teal, fontWeight: '700' },
});

export default NetworksScreen;
