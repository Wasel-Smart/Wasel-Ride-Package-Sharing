import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenShell } from '../components/MobilePrimitives';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../providers/AuthProvider';
import { colors, spacing, typography } from '../theme';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

const SETTINGS_KEY = 'wasel.mobile.settings.v1';
type Preferences = { notificationsEnabled: boolean; locationSharing: boolean };
const initialPreferences: Preferences = { notificationsEnabled: true, locationSharing: true };

export default function SettingsScreen() {
  const navigation = useNavigation<NavProp>();
  const { signOut } = useAuth();
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SETTINGS_KEY)
      .then(value => {
        if (!active || !value) return;
        const saved = JSON.parse(value) as Partial<Preferences>;
        setPreferences({ ...initialPreferences, ...saved });
      })
      .catch(() => { /* Safe defaults retained on storage failure. */ })
      .finally(() => { if (active) setIsReady(true); });
    return () => { active = false; };
  }, []);

  const updatePreference = (key: keyof Preferences, value: boolean) => {
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    void AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {
      Alert.alert('تعذر حفظ الإعداد', 'تم تطبيق التغيير لهذه الجلسة فقط. حاول مرة أخرى لاحقاً.');
    });
  };

  const handleSignOut = () => {
    Alert.alert('تسجيل الخروج', 'هل أنت متأكد أنك تريد تسجيل الخروج؟', [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'تسجيل الخروج', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  return (
    <ScreenShell testID="settings-screen">
      <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.pageTitle}>الإعدادات</Text>

        <Section title="الحساب">
          <SettingsLink label="تعديل الملف الشخصي"  hint="افتح صفحة تعديل بيانات حسابك"              testID="settings-profile"         onPress={() => navigation.navigate('ProfileEdit')}    />
          <SettingsLink label="وسائل الدفع"           hint="أضف أو أدر بطاقات الدفع المرتبطة بحسابك" testID="settings-payment-methods" onPress={() => navigation.navigate('PaymentMethods')} />
          <SettingsLink label="إعدادات الأمان"        hint="غيّر كلمة المرور وإعدادات البصمة"         testID="settings-security"        onPress={() => navigation.navigate('SecuritySettings')} />
        </Section>

        <Section title="التفضيلات">
          <SettingSwitch
            label="الإشعارات الفورية"
            hint="تفعيل أو تعطيل إشعارات المشاوير والتحديثات"
            value={preferences.notificationsEnabled}
            disabled={!isReady}
            onChange={v => updatePreference('notificationsEnabled', v)}
            testID="settings-notifications"
          />
          <SettingSwitch
            label="مشاركة الموقع أثناء الرحلة"
            hint="السماح بمشاركة موقعك مع السائق أثناء الرحلة"
            value={preferences.locationSharing}
            disabled={!isReady}
            onChange={v => updatePreference('locationSharing', v)}
            testID="settings-location-sharing"
          />
        </Section>

        <Section title="الدعم والسلامة">
          <SettingsLink label="مركز الأمان" hint="افتح مركز الأمان وجهات اتصال الطوارئ" testID="settings-safety" onPress={() => navigation.navigate('Safety')} />
        </Section>

        <TouchableOpacity
          accessibilityLabel="تسجيل الخروج"
          accessibilityRole="button"
          accessibilityHint="اضغط لتسجيل الخروج من حسابك في واصل"
          onPress={handleSignOut}
          style={[styles.row, styles.signOut]}
          testID="settings-sign-out"
        >
          <Text style={styles.signOutText}>تسجيل الخروج</Text>
        </TouchableOpacity>
      </ScrollView>
    </ScreenShell>
  );
}

const Section = React.memo(function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionSurface}>{children}</View>
    </View>
  );
});

const SettingsLink = React.memo(function SettingsLink({
  label, hint, onPress, testID,
}: { label: string; hint: string; onPress: () => void; testID: string }) {
  return (
    <TouchableOpacity
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={onPress}
      style={styles.row}
      testID={testID}
    >
      <Text style={styles.rowText}>{label}</Text>
      {/* Real icon replaces the previous literal "‹" text that broke RTL and screen readers */}
      <Ionicons name="chevron-forward" size={18} color={colors.teal} />
    </TouchableOpacity>
  );
});

const SettingSwitch = React.memo(function SettingSwitch({
  label, hint, value, disabled, onChange, testID,
}: { label: string; hint: string; value: boolean; disabled: boolean; onChange: (v: boolean) => void; testID: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowText}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        accessibilityRole="switch"
        accessibilityHint={hint}
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        onValueChange={onChange}
        testID={testID}
        value={value}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container:      { flex: 1 },
  content:        { gap: spacing.lg, paddingBottom: spacing.xxl },
  pageTitle:      { color: colors.ink, ...typography.title, fontWeight: '900' },
  section:        { gap: spacing.sm },
  sectionTitle:   { color: colors.muted, ...typography.caption, fontWeight: '800', paddingHorizontal: spacing.xs },
  sectionSurface: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  row:            { alignItems: 'center', borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: spacing.md },
  rowText:        { color: colors.ink, ...typography.body, fontWeight: '700', flex: 1 },
  signOut:        { backgroundColor: `${colors.red}10`, borderColor: `${colors.red}40`, borderRadius: 16, borderWidth: 1 },
  signOutText:    { color: colors.red, ...typography.body, fontWeight: '900' },
});
