import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import {
  ActionRow,
  InfoCard,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
} from '../components/MobilePrimitives';
import { FormField as InputFormField } from '../components/FormField';
import { useAuth } from '../providers/AuthProvider';
import { biometricAuth } from '../services/biometricAuth';
import { colors, spacing } from '../theme';
import { validateEmail, validatePhone } from '../utils/security';

type EditMode = 'password' | 'email' | 'phone' | null;

export default function SecuritySettingsScreen() {
  const { signOut, signOutAllDevices, changePassword, updateEmail, updatePhone } = useAuth();
  const [biometricEnabled, setBiometricEnabled] = useState(biometricAuth.isEnabled());
  const [biometricSupported] = useState(biometricAuth.isSupported());
  const [loading, setLoading] = useState(false);
  const [editMode, setEditMode] = useState<EditMode>(null);
  const [fieldValue, setFieldValue] = useState('');
  const [confirmValue, setConfirmValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const closeEdit = useCallback(() => {
    setEditMode(null);
    setFieldValue('');
    setConfirmValue('');
    setError(null);
    setSuccess(null);
  }, []);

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

  const handleSavePassword = useCallback(async () => {
    setError(null);
    if (!fieldValue.trim()) {
      setError('أدخل كلمة المرور الجديدة.');
      return;
    }
    if (fieldValue.length < 8) {
      setError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
      return;
    }
    if (fieldValue !== confirmValue) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      await changePassword(fieldValue);
      setSuccess('تم تغيير كلمة المرور بنجاح.');
      setFieldValue('');
      setConfirmValue('');
    } catch {
      setError('تعذّر تغيير كلمة المرور. حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }, [changePassword, confirmValue, fieldValue]);

  const handleSaveEmail = useCallback(async () => {
    setError(null);
    if (!fieldValue.trim()) {
      setError('أدخل البريد الإلكتروني الجديد.');
      return;
    }
    if (!validateEmail(fieldValue)) {
      setError('بريد إلكتروني غير صحيح.');
      return;
    }
    setLoading(true);
    try {
      await updateEmail(fieldValue.trim());
      setSuccess('تم تحديث البريد الإلكتروني. تحقق من بريدك الجديد لتأكيده.');
      setFieldValue('');
    } catch {
      setError('تعذّر تحديث البريد الإلكتروني.');
    } finally {
      setLoading(false);
    }
  }, [fieldValue, updateEmail]);

  const handleSavePhone = useCallback(async () => {
    setError(null);
    if (!fieldValue.trim()) {
      setError('أدخل رقم الهاتف الجديد.');
      return;
    }
    if (!validatePhone(fieldValue)) {
      setError('يجب أن يكون الرقم بصيغة +962XXXXXXXXX.');
      return;
    }
    setLoading(true);
    try {
      await updatePhone(fieldValue.trim());
      setSuccess('تم تحديث رقم الهاتف.');
      setFieldValue('');
    } catch {
      setError('تعذّر تحديث رقم الهاتف.');
    } finally {
      setLoading(false);
    }
  }, [fieldValue, updatePhone]);

  const handleDeleteAccount = useCallback(() => {
    Alert.alert(
      'حذف الحساب',
      'هل أنت متأكد من حذف حسابك؟ هذا الإجراء لا يمكن التراجع عنه.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await signOut();
            } finally {
              setLoading(false);
            }
          },
        },
      ],
    );
  }, [signOut]);

  const handleSignOutAll = useCallback(() => {
    Alert.alert(
      'تسجيل الخروج من جميع الأجهزة',
      'هل تريد تسجيل الخروج من جميع الأجهزة الأخرى؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'تسجيل الخروج',
          style: 'destructive',
          onPress: () => void signOutAllDevices(),
        },
      ],
    );
  }, [signOutAllDevices]);

  return (
    <ScreenShell testID="security-settings-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader
          eyebrow="الأمان"
          title="إعدادات الأمان"
          body="تحكم في جلساتك والتحقق البيومتري وحماية حسابك."
        />

        {/* Biometric */}
        <PremiumPanel>
          {biometricSupported ? (
            <View style={styles.row}>
              <Text style={styles.rowText}>التحقق البيومتري</Text>
              <Switch
                accessibilityLabel="التحقق البيومتري"
                accessibilityRole="switch"
                accessibilityState={{ checked: biometricEnabled }}
                onValueChange={handleToggleBiometric}
                testID="biometric-toggle"
                value={biometricEnabled}
                trackColor={{ true: colors.teal, false: colors.line }}
                thumbColor="#FFFFFF"
              />
            </View>
          ) : (
            <InfoCard
              icon="finger-print"
              title="التحقق البيومتري غير متاح"
              body="جهازك لا يدعم التحقق البيومتري."
              tone={colors.muted}
            />
          )}
        </PremiumPanel>

        {/* Credential changes */}
        <PremiumPanel>
          <ActionRow
            icon="lock-closed"
            label="تغيير كلمة المرور"
            onPress={() => { closeEdit(); setEditMode('password'); }}
          />
          <ActionRow
            icon="mail"
            label="تغيير البريد الإلكتروني"
            onPress={() => { closeEdit(); setEditMode('email'); }}
          />
          <ActionRow
            icon="call"
            label="تغيير رقم الهاتف"
            onPress={() => { closeEdit(); setEditMode('phone'); }}
          />
        </PremiumPanel>

        {/* Inline edit form */}
        {editMode !== null ? (
          <PremiumPanel testID="security-edit-panel">
            {error ? (
              <StateNotice icon="warning" title="خطأ" body={error} tone={colors.red} />
            ) : null}
            {success ? (
              <StateNotice icon="checkmark-circle" title="تم بنجاح" body={success} tone={colors.green} />
            ) : null}

            {editMode === 'password' && !success ? (
              <>
                <InputFormField
                  label="كلمة المرور الجديدة"
                  icon="lock-closed-outline"
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  textContentType="newPassword"
                  value={fieldValue}
                  onChangeText={setFieldValue}
                  placeholder="8 أحرف على الأقل"
                  testID="new-password-input"
                />
                <InputFormField
                  label="تأكيد كلمة المرور"
                  icon="lock-closed-outline"
                  secureTextEntry
                  autoCapitalize="none"
                  value={confirmValue}
                  onChangeText={setConfirmValue}
                  placeholder="أعد إدخال كلمة المرور"
                  testID="confirm-password-input"
                />
              </>
            ) : null}

            {editMode === 'email' && !success ? (
              <InputFormField
                label="البريد الإلكتروني الجديد"
                icon="mail-outline"
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                value={fieldValue}
                onChangeText={setFieldValue}
                placeholder="name@example.com"
                testID="new-email-input"
              />
            ) : null}

            {editMode === 'phone' && !success ? (
              <InputFormField
                label="رقم الهاتف الجديد"
                icon="call-outline"
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                value={fieldValue}
                onChangeText={setFieldValue}
                placeholder="+962 79 123 4567"
                hint="+962XXXXXXXXX"
                testID="new-phone-input"
              />
            ) : null}

            <View style={styles.editActions}>
              {!success ? (
                <PrimaryButton
                  label={
                    editMode === 'password'
                      ? 'حفظ كلمة المرور'
                      : editMode === 'email'
                        ? 'حفظ البريد الإلكتروني'
                        : 'حفظ رقم الهاتف'
                  }
                  icon="checkmark"
                  loading={loading}
                  onPress={
                    editMode === 'password'
                      ? handleSavePassword
                      : editMode === 'email'
                        ? handleSaveEmail
                        : handleSavePhone
                  }
                  testID="security-save-button"
                />
              ) : null}
              <PrimaryButton
                label="إلغاء"
                variant="outline"
                tone={colors.muted}
                onPress={closeEdit}
                testID="security-cancel-button"
              />
            </View>
          </PremiumPanel>
        ) : null}

        {/* Session management */}
        <PremiumPanel>
          <ActionRow
            icon="phone-portrait"
            label="تسجيل الخروج من جميع الأجهزة"
            onPress={handleSignOutAll}
          />
        </PremiumPanel>

        {/* Danger zone */}
        <PremiumPanel>
          <ActionRow
            destructive
            icon="trash"
            label="حذف الحساب"
            onPress={handleDeleteAccount}
          />
        </PremiumPanel>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  rowText: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  editActions: { gap: spacing.sm, marginTop: spacing.sm },
});
