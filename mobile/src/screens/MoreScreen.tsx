import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { ActionRow, ScreenShell, SectionHeader } from '../components/MobilePrimitives';
import { GlassCard } from '../components/neon/NeonPrimitives';
import { useLanguage } from '../contexts/LanguageContext';
import { useOffline } from '../hooks/useOffline';
import { apiClient } from '../lib/api';
import { useAuth } from '../providers/AuthProvider';
import { neon } from '../styles/neon';
import { spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type IconName = keyof typeof Ionicons.glyphMap;

interface MoreRow {
  screen: keyof RootStackParamList;
  icon: IconName;
  labelKey: string;
}

/**
 * Everything that used to live in the Wallet / Profile tabs (and the Home
 * quick links) is reachable from here, so no feature lost its entry point when
 * the tab bar became Dashboard / Find Ride / Offer Ride / Packages / More.
 */
const ROWS: MoreRow[] = [
  { screen: 'Wallet', icon: 'wallet-outline', labelKey: 'nav.wallet' },
  { screen: 'Profile', icon: 'person-outline', labelKey: 'nav.profile' },
  { screen: 'Trips', icon: 'time-outline', labelKey: 'nav.trips' },
  { screen: 'Map', icon: 'map-outline', labelKey: 'nav.map' },
  { screen: 'Networks', icon: 'git-network-outline', labelKey: 'nav.networks' },
  { screen: 'Bus', icon: 'bus-outline', labelKey: 'nav.bus' },
  { screen: 'Notifications', icon: 'notifications-outline', labelKey: 'nav.notifications' },
  { screen: 'Safety', icon: 'shield-checkmark-outline', labelKey: 'nav.safety' },
  { screen: 'TrustCenter', icon: 'ribbon-outline', labelKey: 'nav.trustCenter' },
  { screen: 'Settings', icon: 'settings-outline', labelKey: 'nav.settings' },
];

const MoreScreen = React.memo(function MoreScreen() {
  const navigation = useNavigation<NavProp>();
  const { t } = useLanguage();
  const { user } = useAuth();
  const { isOnline } = useOffline();
  /** null = loading, undefined = unavailable */
  const [trustScore, setTrustScore] = useState<number | null | undefined>(null);

  // Trust score used to be a pill on the old Home header; it now lives on the
  // Trust Center row. Same endpoint and calculation as before.
  useEffect(() => {
    if (!user?.id || !isOnline) {
      setTrustScore(undefined);
      return undefined;
    }
    let cancelled = false;
    apiClient
      .get<{ completedSteps: number; totalSteps: number }>('trust/status')
      .then(res => {
        if (cancelled) return;
        if (res.data && res.data.totalSteps > 0) {
          setTrustScore(Math.round((res.data.completedSteps / res.data.totalSteps) * 100));
        } else {
          setTrustScore(undefined);
        }
      })
      .catch(() => {
        if (!cancelled) setTrustScore(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, isOnline]);

  const open = useCallback(
    (screen: keyof RootStackParamList) => {
      // Stack routes with required params are never listed in ROWS.
      navigation.navigate(screen as never);
    },
    [navigation],
  );

  return (
    <ScreenShell testID="more-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader eyebrow={t('nav.more')} title={t('dashboard.moreTitle')} body={t('dashboard.moreSubtitle')} />
        <GlassCard accent={neon.borderBlue} radius={24}>
          <View style={styles.clip}>
            {ROWS.map(row => (
              <View key={row.screen} testID={`more-row-${row.screen.toLowerCase()}`}>
                <ActionRow
                  icon={row.icon}
                  label={t(row.labelKey)}
                  onPress={() => open(row.screen)}
                  value={row.screen === 'TrustCenter' && trustScore !== null && trustScore !== undefined ? `${trustScore}%` : undefined}
                />
              </View>
            ))}
          </View>
        </GlassCard>
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  clip: { borderRadius: 22, overflow: 'hidden' },
});

export default MoreScreen;
