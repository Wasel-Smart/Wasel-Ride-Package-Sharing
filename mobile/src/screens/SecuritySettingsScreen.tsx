import React, { useCallback, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ActionRow,
  InfoCard,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
} from '../components/MobilePrimitives';
import { apiClient } from '../lib/api';
import { useAuth } from '../providers/AuthProvider';
import { biometricAuth } from '../services/biometricAuth';
import { startPhoneVerification } from '../services/phoneVerification';
import type { RootStackParamList } from '../navigation/types';
import { useLanguage } from '../contexts/LanguageContext';
import { colors, radii, spacing } from '../theme';

type ActiveModal = null | 'password' | 'email' | 'phone' | 'delete';

export default function SecuritySettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, signOut, signOutAllDevices, changePassword, updateEmail } = useAuth();
  const { t } = useLanguage();
  const [biometricEnabled, setBiometricEnabled] = useState(biometricAuth.isEnabled());
  const [biometricSupported] = useState(biometricAuth.isSupported());
  const [loading, setLoading] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [deleteReason, setDeleteReason] = useState('');

  const handleToggleBiometric = useCallback(async () => {
    if (biometricEnabled) {
      await biometricAuth.disable();
      setBiometricEnabled(false);
    } else {
      if (!biometricSupported) {
        Alert.alert('غير مدعوم', 'التحقق البيومتري غير مدعوم على هذا الجهاز.');
        return;
      }
      await biometricAuth.enable();
      if (biometricAuth.isEnabled()) {
        setBiometricEnabled(true);
      } else {
        Alert.alert('فشل', 'لم يتم تفعيل التحقق البيومتري.');
      }
    }
  }, [biometricEnabled, biometricSupported]);

  const handleChangePassword = useCallback(() => {
    setNewPassword('');
    setConfirmPassword('');
    setActiveModal('password');
  }, []);

  const submitPasswordChange = useCallback(async () => {
    if (newPassword.length < 8) {
      Alert.alert('كلمة مرور قصيرة', 'يجب أن تكون كلمة المرور 8 أحرف على الأقل.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('غير متطابقة', 'كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      await changePassword(newPassword);
      setActiveModal(null);
      Alert.alert('تم بنجاح', 'تم تغيير كلمة المرور بنجاح.');
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'فشل تغيير كلمة المرور.');
    } finally {
      setLoading(false);
    }
  }, [changePassword, confirmPassword, newPassword]);

  const handleChangeEmail = useCallback(() => {
    setNewEmail(user?.email ?? '');
    setActiveModal('email');
  }, [user?.email]);

  const submitEmailChange = useCallback(async () => {
    const trimmed = newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      Alert.alert('بريد غير صالح', 'أدخل بريداً إلكترونياً صحيحاً.');
      return;
    }
    setLoading(true);
    try {
      await updateEmail(trimmed);
      setActiveModal(null);
      Alert.alert('تم بنجاح', 'تم إرسال رسالة تأكيد لبريدك الجديد.');
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'فشل تحديث البريد الإلكتروني.');
    } finally {
      setLoading(false);
    }
  }, [newEmail, updateEmail]);

  const handleChangePhone = useCallback(() => {
    setNewPhone('');
    setActiveModal('phone');
  }, []);

  const submitPhoneChange = useCallback(async () => {
    const cleaned = newPhone.replace(/[^\d+]/g, '');
    if (!/^\+?\d{8,15}$/.test(cleaned)) {
      Alert.alert('رقم غير صالح', 'أدخل رقم هاتف صحيح مثل +962791234567.');
      return;
    }
    setLoading(true);
    try {
      await startPhoneVerification(cleaned);
      setActiveModal(null);
      Alert.alert(
        'تم إرسال رمز التحقق',
        'أكمل التحقق من مركز الثقة قبل استخدام رقم الهاتف الجديد.',
        [{ text: 'متابعة', onPress: () => navigation.navigate('TrustCenter') }],
      );
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'فشل تحديث رقم الهاتف.');
    } finally {
      setLoading(false);
    }
  }, [newPhone, navigation]);

  const handleExportData = useCallback(async () => {
    setLoading(true);
    try {
      await apiClient.post('gdpr/exports', {});
      Alert.alert('تم إرسال الطلب', 'تم تسجيل طلب تصدير بياناتك الشخصية وفق GDPR.');
    } catch (err) {
      Alert.alert('تعذر التصدير', err instanceof Error ? err.message : 'تعذر طلب تصدير البيانات.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleDeleteAccount = useCallback(() => {
    setDeleteReason('');
    setActiveModal('delete');
  }, []);

  const confirmDeleteAccount = useCallback(async () => {
    setLoading(true);
    try {
      await apiClient.post('gdpr/deletions', {
        reason: deleteReason.trim() || 'User requested account deletion from mobile app',
      });
      setActiveModal(null);
      await signOut();
      Alert.alert('تمت جدولة الحذف', 'تم تسجيل طلب حذف الحساب وتأمين جلساتك.');
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'فشل إرسال طلب حذف الحساب.');
    } finally {
      setLoading(false);
    }
  }, [deleteReason, signOut]);

  const handleSignOutAll = useCallback(() => {
    Alert.alert(
      'تسجيل الخروج من جميع الأجهزة',
      'هل تريد تسجيل الخروج من جميع الأجهزة الأخرى؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'تسجيل الخروج', style: 'destructive', onPress: () => void signOutAllDevices() },
      ],
    );
  }, [signOutAllDevices]);

  return (
    <ScreenShell testID="security-settings-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader eyebrow="الأمان" title="إعدادات الأمان" body="تحكم في جلساتك والتحقق البيومتري وحماية حسابك." />
        <PremiumPanel>
          {biometricSupported ? (
            <View style={styles.row}>
              <Text style={styles.rowText}>التحقق البيومتري</Text>
              <Switch accessibilityLabel="التحقق البيومتري" accessibilityRole="switch" accessibilityState={{ checked: biometricEnabled }} onValueChange={handleToggleBiometric} testID="biometric-toggle" value={biometricEnabled} />
            </View>
          ) : (
            <InfoCard icon="finger-print" title="التحقق البيومتري غير متاح" body="جهازك لا يدعم التحقق البيومتري." tone={colors.muted} />
          )}
          <ActionRow icon="lock-closed" label="تغيير كلمة المرور" onPress={handleChangePassword} />
          <ActionRow icon="mail" label="تغيير البريد الإلكتروني" onPress={handleChangeEmail} />
          <ActionRow icon="call" label="تغيير رقم الهاتف" onPress={handleChangePhone} />
        </PremiumPanel>
        <PremiumPanel>
          <ActionRow icon="download" label="تصدير بياناتي (GDPR)" onPress={() => void handleExportData()} />
          <ActionRow icon="phone-portrait" label="تسجيل الخروج من جميع الأجهزة" onPress={handleSignOutAll} />
        </PremiumPanel>
        <PremiumPanel>
          <ActionRow destructive icon="trash" label="حذف الحساب" onPress={handleDeleteAccount} />
        </PremiumPanel>
      </ScrollView>

      <Modal visible={activeModal !== null} transparent animationType="fade" onRequestClose={() => setActiveModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {activeModal === 'password' && (
              <>
                <Text style={styles.modalTitle}>تغيير كلمة المرور</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="كلمة المرور الجديدة (8 أحرف فأكثر)"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  value={newPassword}
                  onChangeText={setNewPassword}
                  testID="security-new-password"
                />
                <TextInput
                  style={styles.modalInput}
                  placeholder="تأكيد كلمة المرور الجديدة"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  testID="security-confirm-password"
                />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="تحديث" tone={colors.teal} loading={loading} onPress={() => void submitPasswordChange()} />
                </View>
              </>
            )}

            {activeModal === 'email' && (
              <>
                <Text style={styles.modalTitle}>تغيير البريد الإلكتروني</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={t('common.emailPlaceholder')}
                  placeholderTextColor={colors.muted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={newEmail}
                  onChangeText={setNewEmail}
                />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="تحديث" tone={colors.teal} loading={loading} onPress={() => void submitEmailChange()} />
                </View>
              </>
            )}

            {activeModal === 'phone' && (
              <>
                <Text style={styles.modalTitle}>تغيير رقم الهاتف</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="+962791234567"
                  placeholderTextColor={colors.muted}
                  keyboardType="phone-pad"
                  value={newPhone}
                  onChangeText={setNewPhone}
                />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="تحديث" tone={colors.teal} loading={loading} onPress={() => void submitPhoneChange()} />
                </View>
              </>
            )}

            {activeModal === 'delete' && (
              <>
                <Text style={styles.modalTitle}>تأكيد حذف الحساب</Text>
                <Text style={styles.modalHint}>
                  سيتم جدولة حذف حسابك وفق سياسة الخصوصية وتسجيل الخروج من كل الجلسات.
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="السبب (اختياري)"
                  placeholderTextColor={colors.muted}
                  value={deleteReason}
                  onChangeText={setDeleteReason}
                />
                <View style={styles.modalActions}>
                  <PrimaryButton label="إلغاء" variant="outline" onPress={() => setActiveModal(null)} />
                  <PrimaryButton label="حذف نهائي" tone={colors.red} loading={loading} onPress={() => void confirmDeleteAccount()} />
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  row: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', minHeight: 52 },
  rowText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  modalHint: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});
