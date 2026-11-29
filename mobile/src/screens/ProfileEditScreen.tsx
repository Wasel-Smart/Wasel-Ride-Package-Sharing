import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput } from 'react-native';

import { FormField } from '../components/FormField';
import {
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
} from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import { colors, spacing } from '../theme';
import { validateEmail, validatePhone } from '../utils/security';

export default function ProfileEditScreen() {
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.user_metadata?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const emailRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);

  const handleSave = useCallback(async () => {
    setError(null);
    if (!name.trim()) { setError('الاسم مطلوب.'); return; }
    if (!email.trim()) { setError('البريد الإلكتروني مطلوب.'); return; }
    if (!validateEmail(email)) { setError('بريد إلكتروني غير صحيح.'); return; }
    if (phone.trim() && !validatePhone(phone)) { setError('رقم الهاتف غير صحيح.'); return; }
    setLoading(true);
    try {
      await updateUser({ name, email, phone: phone.trim() || undefined });
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحديث الملف الشخصي.');
    } finally {
      setLoading(false);
    }
  }, [name, email, phone, updateUser]);

  return (
    <ScreenShell
      footer={
        <PrimaryButton
          label="حفظ التغييرات"
          icon="checkmark"
          loading={loading}
          disabled={success}
          onPress={handleSave}
          testID="save-profile-button"
        />
      }
      testID="profile-edit-screen"
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <SectionHeader
          eyebrow="الملف الشخصي"
          title="تعديل البيانات"
          body="حدّث اسمك وبريدك ورقم هاتفك."
        />

        {error ? (
          <StateNotice icon="warning" title="خطأ" body={error} tone={colors.red} testID="edit-error" />
        ) : null}
        {success ? (
          <StateNotice
            icon="checkmark-circle"
            title="تم التحديث"
            body="تم تحديث الملف الشخصي بنجاح."
            tone={colors.green}
          />
        ) : null}

        <FormField
          label="الاسم الكامل"
          icon="person-outline"
          autoCapitalize="words"
          autoComplete="name"
          returnKeyType="next"
          onChangeText={setName}
          onSubmitEditing={() => emailRef.current?.focus()}
          placeholder="اسمك الكامل"
          value={name}
          testID="edit-name"
        />

        <FormField
          ref={emailRef}
          label="البريد الإلكتروني"
          icon="mail-outline"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          onChangeText={setEmail}
          onSubmitEditing={() => phoneRef.current?.focus()}
          placeholder="name@example.com"
          value={email}
          testID="edit-email"
        />

        <FormField
          ref={phoneRef}
          label="رقم الهاتف"
          icon="call-outline"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          returnKeyType="done"
          onChangeText={setPhone}
          onSubmitEditing={handleSave}
          placeholder="+962 79 123 4567"
          hint="اختياري — +962XXXXXXXXX"
          value={phone}
          testID="edit-phone"
        />
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xl },
});
