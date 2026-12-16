import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
} from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import type { RootStackParamList } from '../navigation/types';
import { startPhoneVerification } from '../services/phoneVerification';
import { colors, radii, spacing } from '../theme';
import { validateEmail, validatePhone } from '../utils/security';

export default function ProfileEditScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.user_metadata?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSave = useCallback(async () => {
    setError(null);
    if (!name.trim()) { setError('الاسم مطلوب.'); return; }
    if (!email.trim()) { setError('البريد الإلكتروني مطلوب.'); return; }
    if (!validateEmail(email)) { setError('بريد إلكتروني غير صحيح.'); return; }
    if (phone.trim() && !validatePhone(phone)) { setError('رقم الهاتف غير صحيح.'); return; }
    setLoading(true);
    try {
      const phoneChanged = phone.trim() !== (user?.phone ?? '').trim();
      if (phoneChanged && !phone.trim()) {
        // User cleared their phone — guide them to Trust Center to set a replacement first.
        Alert.alert(
          'لا يمكن حذف رقم الهاتف هنا',
          'لتغيير رقم هاتفك، أضف رقماً جديداً وتحقق منه في مركز الثقة.',
          [
            { text: 'إلغاء', style: 'cancel' },
            { text: 'مركز الثقة', onPress: () => navigation.navigate('TrustCenter') },
          ],
        );
        setLoading(false);
        return;
      }
      await updateUser({ name, email });
      if (phoneChanged) {
        await startPhoneVerification(phone);
        Alert.alert(
          'Verification code sent',
          'Finish verifying your new phone number in Trust Center.',
          [{ text: 'Continue', onPress: () => navigation.navigate('TrustCenter') }],
        );
      } else {
        Alert.alert('تم الحفظ', 'تم تحديث الملف الشخصي بنجاح.');
      }
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحديث الملف الشخصي.');
    } finally {
      setLoading(false);
    }
  }, [name, email, phone, updateUser, user?.phone, navigation]);

  return (
    <ScreenShell testID="profile-edit-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader eyebrow="الملف الشخصي" title="تعديل البيانات" body="حدّث اسمك وبريدك ورقم هاتفك." />
        <PremiumPanel>
          <View style={styles.form}>
            <TextInput accessibilityLabel="الاسم الكامل" autoCapitalize="words" onChangeText={setName} placeholder="الاسم الكامل" placeholderTextColor={colors.muted} style={styles.input} testID="edit-name" value={name} />
            <TextInput accessibilityLabel="البريد الإلكتروني" autoCapitalize="none" autoComplete="email" keyboardType="email-address" onChangeText={setEmail} placeholder="البريد الإلكتروني" placeholderTextColor={colors.muted} style={styles.input} testID="edit-email" value={email} />
            <TextInput accessibilityLabel="رقم الهاتف" autoCapitalize="none" keyboardType="phone-pad" onChangeText={setPhone} placeholder="+962 79 123 4567" placeholderTextColor={colors.muted} style={styles.input} testID="edit-phone" value={phone} />
          </View>
        </PremiumPanel>
        {error ? <StateNotice icon="warning" title="خطأ" body={error} tone={colors.red} testID="edit-error" /> : null}
        {success ? <StateNotice icon="checkmark-circle" title="تم التحديث" body="تم تحديث الملف الشخصي بنجاح." tone={colors.green} /> : null}
        <PrimaryButton label="حفظ التغييرات" icon="checkmark" loading={loading} disabled={success} onPress={handleSave} testID="save-profile-button" />
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  form: { gap: spacing.sm },
  input: { backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: radii.lg, borderWidth: 1, color: colors.ink, fontSize: 16, fontWeight: '700', minHeight: 54, paddingHorizontal: spacing.md },
});
