import React from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  InfoCard,
  MetricTile,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { apiClient } from '../lib/api';
import { useAuth } from '../providers/AuthProvider';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, shadows, spacing, typography } from '../theme';

interface Driver {
  id: string;
  name: string;
  photo: string | null;
  rating: number;
  totalTrips: number;
  yearsActive: number;
  vehicle: {
    make: string;
    model: string;
    year: number;
    color: string;
    plate: string;
  };
  bio: string;
  languages: string[];
}

type NavProp = NativeStackNavigationProp<RootStackParamList>;

/** Animated placeholder shown while data loads. */
function DriverProfileSkeleton() {
  return (
    <ScreenShell testID="driver-profile-skeleton">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.heroSkeleton}>
          <View style={styles.avatarSkeleton} />
          <View style={[styles.skeletonLine, { width: '50%' }]} />
          <View style={[styles.skeletonLine, { width: '30%', height: 12 }]} />
        </View>
        <PremiumPanel>
          <View style={[styles.skeletonLine, { width: '70%' }]} />
          <View style={[styles.skeletonLine, { width: '90%' }]} />
          <View style={[styles.skeletonLine, { width: '60%' }]} />
        </PremiumPanel>
        <PremiumPanel>
          <View style={[styles.skeletonLine, { width: '40%' }]} />
          <View style={[styles.skeletonLine, { width: '80%' }]} />
        </PremiumPanel>
      </ScrollView>
    </ScreenShell>
  );
}

export default function DriverProfileScreen({
  route,
}: {
  route: { params: { driverId: string; tripId?: string } };
}) {
  const { driverId, tripId } = route.params ?? {};
  const { loading: authLoading } = useAuth();
  const navigation = useNavigation<NavProp>();

  const { data: driver, isLoading, error } = useQuery({
    queryKey: ['driver', driverId],
    queryFn: async () => {
      if (!driverId) throw new Error('رقم السائق غير موجود');
      const response = await apiClient.get<Driver>(`drivers/${driverId}`);
      if (!response.data || response.error) {
        throw new Error(response.error ?? 'السائق غير موجود');
      }
      return response.data;
    },
    enabled: Boolean(driverId),
    staleTime: 5 * 60 * 1000,
  });

  if (authLoading || isLoading) return <DriverProfileSkeleton />;

  if (error || !driver) {
    return (
      <ScreenShell testID="driver-profile-screen">
        <StateNotice
          icon="person-circle"
          title="السائق غير موجود"
          body="ما قدرنا نحمّل ملف السائق. جرّب مرة ثانية."
          tone={colors.amber}
          testID="driver-profile-error"
        />
      </ScreenShell>
    );
  }

  const photoUri = driver.photo ?? undefined;
  const ratingColor =
    driver.rating >= 4.7 ? colors.green : driver.rating >= 4.0 ? colors.gold : colors.red;

  return (
    <ScreenShell testID="driver-profile-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Hero */}
        <PremiumPanel testID="driver-hero-panel">
          <View style={styles.hero}>
            {photoUri ? (
              <Image
                source={{ uri: photoUri }}
                style={styles.avatar}
                accessibilityLabel={`صورة السائق ${driver.name}`}
              />
            ) : (
              <View style={styles.avatarFallback} accessibilityLabel={`صورة السائق ${driver.name}`}>
                <Text style={styles.avatarInitial}>
                  {driver.name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
            <SectionHeader title={driver.name} />
            <View style={styles.heroMeta}>
              <StatusPill
                label={`${driver.rating.toFixed(1)} ★`}
                tone={ratingColor}
                icon="star"
              />
              <StatusPill
                label={`${driver.totalTrips.toLocaleString('ar-JO')} مشوار`}
                tone={colors.cyan}
                icon="car"
              />
              <StatusPill
                label={`${driver.yearsActive} سنة`}
                tone={colors.muted}
                icon="time"
              />
            </View>
          </View>
        </PremiumPanel>

        {/* Metrics */}
        <View style={styles.metrics}>
          <MetricTile
            label="التقييم"
            value={driver.rating.toFixed(1)}
            tone={ratingColor}
            testID="driver-rating-tile"
          />
          <MetricTile
            label="المشاوير"
            value={driver.totalTrips.toLocaleString('ar-JO')}
            tone={colors.cyan}
            testID="driver-trips-tile"
          />
          <MetricTile
            label="سنوات الخبرة"
            value={String(driver.yearsActive)}
            tone={colors.gold}
            testID="driver-years-tile"
          />
        </View>

        {/* Bio */}
        {driver.bio ? (
          <PremiumPanel testID="driver-bio-panel">
            <View style={styles.sectionLabel}>
              <Ionicons name="person" size={16} color={colors.teal} />
              <Text style={styles.sectionLabelText}>نبذة</Text>
            </View>
            <Text style={styles.bio}>{driver.bio}</Text>
          </PremiumPanel>
        ) : null}

        {/* Vehicle */}
        <PremiumPanel testID="driver-vehicle-panel">
          <View style={styles.sectionLabel}>
            <Ionicons name="car-sport" size={16} color={colors.gold} />
            <Text style={styles.sectionLabelText}>المركبة</Text>
          </View>
          <VehicleRow label="الشركة والموديل" value={`${driver.vehicle.make} ${driver.vehicle.model}`} />
          <VehicleRow label="السنة" value={String(driver.vehicle.year)} />
          <VehicleRow label="اللون" value={driver.vehicle.color} />
          <VehicleRow label="لوحة الترخيص" value={driver.vehicle.plate} />
        </PremiumPanel>

        {/* Languages */}
        {driver.languages.length > 0 ? (
          <PremiumPanel testID="driver-languages-panel">
            <View style={styles.sectionLabel}>
              <Ionicons name="language" size={16} color={colors.cyan} />
              <Text style={styles.sectionLabelText}>اللغات</Text>
            </View>
            <View style={styles.languagePills}>
              {driver.languages.map(lang => (
                <StatusPill key={lang} label={lang} tone={colors.cyan} icon="chatbubble" />
              ))}
            </View>
          </PremiumPanel>
        ) : null}

        {/* Actions */}
        {tripId ? (
          <PremiumPanel testID="driver-actions-panel">
            <PrimaryButton
              label="راسل السائق"
              icon="chatbubble-ellipses"
              tone={colors.teal}
              accessibilityHint="يفتح دردشة المشوار المباشرة"
              onPress={() =>
                navigation.navigate('Chat', {
                  tripId,
                  driverName: driver.name,
                })
              }
              testID="driver-chat-button"
            />
          </PremiumPanel>
        ) : null}

        <InfoCard
          icon="shield-checkmark"
          title="السائقون الموثقون"
          body="يجتاز كل سائق فحص هوية وسجل جنائي وفحص مركبة قبل القبول."
          tone={colors.green}
        />
      </ScrollView>
    </ScreenShell>
  );
}

function VehicleRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.vehicleRow}>
      <Text style={styles.vehicleLabel}>{label}</Text>
      <Text style={styles.vehicleValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  heroMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    marginBottom: spacing.xs,
    ...shadows.card,
  },
  avatarFallback: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
    ...shadows.card,
  },
  avatarInitial: {
    fontSize: 36,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  avatarSkeleton: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.surfaceAlt,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  heroSkeleton: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: radii.xl,
  },
  skeletonLine: {
    height: 14,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 7,
    alignSelf: 'center',
  },
  metrics: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  sectionLabelText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  bio: {
    ...typography.body,
    color: colors.text,
    lineHeight: 22,
  },
  vehicleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  vehicleLabel: {
    ...typography.body,
    color: colors.muted,
    fontWeight: '700',
  },
  vehicleValue: {
    ...typography.body,
    color: colors.ink,
    fontWeight: '800',
  },
  languagePills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
