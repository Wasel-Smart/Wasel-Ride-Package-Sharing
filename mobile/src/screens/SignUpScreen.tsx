import React, { useCallback, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WaselButton, WaselInput, WaselChip } from '../components/ui/WaselComponents';
import { SlideUpView, FadeInView, StaggeredItem } from '../animations';
import { colors, radii, spacing, typography } from '../theme';
import { WaselLogo } from '../components/neon/WaselLogo';
import { useAuth } from '../providers/AuthProvider';
import { useLanguage } from '../contexts/LanguageContext';

interface SignUpScreenProps {
  navigation: any;
}

const SignUpScreen = ({ navigation }: SignUpScreenProps) => {
  const { signUp, loading } = useAuth();
  const authError: string | null = null;
  const { t, isRTL } = useLanguage();

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    userType: 'passenger' as 'passenger' | 'driver',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const styles = useMemo(() => makeStyles(isRTL), [isRTL]);

  const updateField = useCallback((field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  }, [errors]);

  const validateForm = useCallback(() => {
    const newErrors: Record<string, string> = {};

    if (!formData.firstName.trim()) {
      newErrors.firstName = t('auth.firstNameRequired');
    }
    if (!formData.lastName.trim()) {
      newErrors.lastName = t('auth.lastNameRequired');
    }
    if (!formData.email.trim()) {
      newErrors.email = t('auth.emailRequired');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = t('auth.emailInvalid');
    }
    if (formData.phone.trim() && !/^\+?[1-9]\d{1,14}$/.test(formData.phone.replace(/\s/g, ''))) {
      newErrors.phone = t('auth.phoneInvalid');
    }
    if (!formData.password) {
      newErrors.password = t('auth.passwordRequired');
    } else if (formData.password.length < 8) {
      newErrors.password = t('auth.passwordTooShort');
    } else if (!/[A-Z]/.test(formData.password)) {
      newErrors.password = t('auth.passwordUppercase');
    } else if (!/[a-z]/.test(formData.password)) {
      newErrors.password = t('auth.passwordLowercase');
    } else if (!/\d/.test(formData.password)) {
      newErrors.password = t('auth.passwordNumber');
    }
    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = t('auth.passwordsMismatch');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [formData, t]);

  const handleSignUp = useCallback(async () => {
    if (!validateForm()) return;

    try {
      const result = await signUp(
        formData.email,
        formData.password,
        `${formData.firstName} ${formData.lastName}`,
        formData.phone.trim() || undefined,
      );
      if (result.requiresEmailConfirmation) {
        Alert.alert(
          'Confirm your email',
          `We sent a confirmation link to ${formData.email}. Open the link to activate your account, then sign in.\n\nأرسلنا رابط تأكيد إلى بريدك الإلكتروني. افتح الرابط لتفعيل حسابك ثم سجّل الدخول.`,
        );
      }
    } catch (err: any) {
      if (err.message?.includes('User already registered')) {
        setErrors({ email: t('auth.emailExists') });
      } else if (err.message?.includes('Phone number already registered')) {
        setErrors({ phone: t('auth.phoneExists') });
      } else {
        Alert.alert(t('common.error'), err.message || t('auth.signUpFailed'));
      }
    }
  }, [formData, signUp, t, validateForm]);

  const handleSignIn = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <FadeInView delay={0}>
            <View style={styles.header}>
              <WaselLogo testID="signup-logo" />
            </View>
          </FadeInView>

          <StaggeredItem index={0} baseDelay={100}>
            <View style={styles.titleGroup}>
              <Text style={styles.title}>{t('auth.signUp')}</Text>
              <Text style={styles.subtitle}>{t('auth.signUpSubtitle')}</Text>
            </View>
          </StaggeredItem>

          <StaggeredItem index={1} baseDelay={200}>
            <View style={styles.userTypeSelector}>
              <Text style={styles.sectionLabel}>{t('auth.userType')}</Text>
              <View style={styles.chipGroup}>
                <WaselChip
                  label={t('auth.passenger')}
                  selected={formData.userType === 'passenger'}
                  variant="primary"
                  onPress={() => updateField('userType', 'passenger')}
                  testID="signup-passenger"
                />
                <WaselChip
                  label={t('auth.driver')}
                  selected={formData.userType === 'driver'}
                  variant="primary"
                  onPress={() => updateField('userType', 'driver')}
                  testID="signup-driver"
                />
              </View>
            </View>
          </StaggeredItem>

          <StaggeredItem index={2} baseDelay={300}>
            <View style={styles.form}>
              <View style={styles.nameRow}>
                <WaselInput
                  label={t('auth.firstName')}
                  placeholder={t('auth.firstNamePlaceholder')}
                  value={formData.firstName}
                  onChangeText={v => updateField('firstName', v)}
                  error={errors.firstName}
                  autoCapitalize="words"
                  autoCompleteType="given-name"
                  testID="signup-firstName"
                />
                <WaselInput
                  label={t('auth.lastName')}
                  placeholder={t('auth.lastNamePlaceholder')}
                  value={formData.lastName}
                  onChangeText={v => updateField('lastName', v)}
                  error={errors.lastName}
                  autoCapitalize="words"
                  autoCompleteType="family-name"
                  testID="signup-lastName"
                />
              </View>

              <WaselInput
                label={t('auth.email')}
                placeholder={t('auth.emailPlaceholder')}
                value={formData.email}
                onChangeText={v => updateField('email', v)}
                error={errors.email}
                keyboardType="email-address"
                autoCompleteType="email"
                autoCapitalize="none"
                testID="signup-email"
              />

              <WaselInput
                label={t('auth.phone')}
                placeholder={t('auth.phonePlaceholder')}
                value={formData.phone}
                onChangeText={v => updateField('phone', v)}
                error={errors.phone}
                keyboardType="phone-pad"
                autoCompleteType="tel"
                testID="signup-phone"
              />

              <WaselInput
                label={t('auth.password')}
                placeholder={t('auth.passwordPlaceholder')}
                value={formData.password}
                onChangeText={v => updateField('password', v)}
                error={errors.password}
                secureTextEntry={!showPassword}
                autoCompleteType="new-password"
                testID="signup-password"
                rightIcon={
                  <Pressable
                    onPress={() => setShowPassword(!showPassword)}
                    hitSlop={touch.hitSlop}
                    testID="signup-toggle-password"
                  >
                    <Text style={styles.inputIcon}>{showPassword ? '👁️' : '🙈'}</Text>
                  </Pressable>
                }
              />

              <WaselInput
                label={t('auth.confirmPassword')}
                placeholder={t('auth.confirmPasswordPlaceholder')}
                value={formData.confirmPassword}
                onChangeText={v => updateField('confirmPassword', v)}
                error={errors.confirmPassword}
                secureTextEntry={!showConfirmPassword}
                autoCompleteType="new-password"
                testID="signup-confirmPassword"
                rightIcon={
                  <Pressable
                    onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                    hitSlop={touch.hitSlop}
                    testID="signup-toggle-confirm"
                  >
                    <Text style={styles.inputIcon}>{showConfirmPassword ? '👁️' : '🙈'}</Text>
                  </Pressable>
                }
              />

              {authError && (
                <View style={styles.authError}>
                  <Text style={styles.authErrorText}>{authError}</Text>
                </View>
              )}

              <WaselButton
                variant="primary"
                fullWidth
                loading={loading}
                onPress={handleSignUp}
                testID="signup-submit"
                style={styles.submitButton}
              >
                {t('auth.signUp')}
              </WaselButton>
            </View>
          </StaggeredItem>

          <StaggeredItem index={3} baseDelay={400}>
            <View style={styles.terms}>
              <Text style={styles.termsText}>
                {t('auth.termsPrefix')}
                <Pressable onPress={() => Alert.alert(t('auth.termsTitle'), t('auth.termsContent'))}>
                  <Text style={styles.termsLink}>{t('auth.termsOfService')}</Text>
                </Pressable>
                {' '}{t('auth.termsAnd')}{' '}
                <Pressable onPress={() => Alert.alert(t('auth.privacyTitle'), t('auth.privacyContent'))}>
                  <Text style={styles.termsLink}>{t('auth.privacyPolicy')}</Text>
                </Pressable>
                {t('auth.termsSuffix')}
              </Text>
            </View>
          </StaggeredItem>

          <StaggeredItem index={4} baseDelay={500}>
            <View style={styles.signInPrompt}>
              <Text style={styles.signInPromptText}>{t('auth.hasAccount')}</Text>
              <Pressable onPress={handleSignIn} testID="signup-signin">
                <Text style={styles.signInLink}>{t('auth.signIn')}</Text>
              </Pressable>
            </View>
          </StaggeredItem>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

import { touch } from '@wasel/shared/design-tokens';

function makeStyles(isRTL: boolean) {
  return StyleSheet.create({
    container: {
      backgroundColor: colors.bg,
      flex: 1,
    },
    keyboardView: { flex: 1 },
    scrollContent: {
      flexGrow: 1,
      paddingBottom: spacing.xxl,
      paddingHorizontal: 28,
      paddingTop: spacing.xl,
    },
    header: {
      alignItems: 'center',
      marginBottom: spacing.xl,
      marginTop: spacing.lg,
    },
    titleGroup: {
      alignItems: 'center',
      marginBottom: spacing.xl,
    },
    title: {
      color: colors.textPrimary,
      fontSize: typography.h1.fontSize,
      fontWeight: typography.h1.fontWeight,
      letterSpacing: typography.h1.letterSpacing,
      lineHeight: typography.h1.lineHeight,
      marginBottom: spacing.xs,
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.body.fontWeight,
      lineHeight: typography.body.lineHeight,
      textAlign: 'center',
    },
    userTypeSelector: {
      marginBottom: spacing.lg,
      width: '100%',
    },
    sectionLabel: {
      color: colors.textSecondary,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
      marginBottom: spacing.sm,
    },
    chipGroup: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    form: {
      gap: spacing.md,
      width: '100%',
    },
    nameRow: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    inputIcon: {
      fontSize: 22,
      marginRight: spacing.sm,
    },
    authError: {
      backgroundColor: colors.error + '15',
      borderColor: colors.error,
      borderRadius: radii.md,
      borderWidth: 1,
      padding: spacing.md,
    },
    authErrorText: {
      color: colors.error,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
      textAlign: 'center',
    },
    submitButton: {
      marginTop: spacing.md,
    },
    terms: {
      marginTop: spacing.lg,
    },
    termsText: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
      lineHeight: typography.caption.lineHeight * 1.5,
      textAlign: 'center',
    },
    termsLink: {
      color: colors.primary,
      fontWeight: '600',
    },
    signInPrompt: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      marginTop: spacing.lg,
    },
    signInPromptText: {
      color: colors.textSecondary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.body.fontWeight,
    },
    signInLink: {
      color: colors.primary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.button.fontWeight,
    },
  });
}

export default SignUpScreen;
