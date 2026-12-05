import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WaselButton, WaselInput } from '../components/ui/WaselComponents';
import { SlideUpView, FadeInView, StaggeredItem } from '../animations';
import { colors, radii, spacing, typography } from '../theme';
import { WaselLogo } from '../components/neon/WaselLogo';
import { useAuth } from '../providers/AuthProvider';
import { useLanguage } from '../contexts/LanguageContext';

interface PhoneAuthScreenProps {
  navigation: any;
}

const PhoneAuthScreen = ({ navigation }: PhoneAuthScreenProps) => {
  const { signInWithPhone, verifyPhoneCode, loading, error: authError } = useAuth();
  const { t, isRTL } = useLanguage();

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [errors, setErrors] = useState<{ phone?: string; code?: string }>({});
  const [resendTimer, setResendTimer] = useState(0);
  const [codeSent, setCodeSent] = useState(false);

  const codeRefs = useRef<(any)[]>([]);
  const styles = useMemo(() => makeStyles(isRTL), [isRTL]);

  // Handle resend timer
  useEffect(() => {
    if (resendTimer > 0) {
      const timer = setTimeout(() => setResendTimer(t => t - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendTimer]);

  const validatePhone = useCallback(() => {
    const cleaned = phone.replace(/\s/g, '');
    if (!cleaned) {
      setErrors({ phone: t('auth.phoneRequired') });
      return false;
    }
    if (!/^\+?[1-9]\d{1,14}$/.test(cleaned)) {
      setErrors({ phone: t('auth.phoneInvalid') });
      return false;
    }
    setErrors({});
    return true;
  }, [phone, t]);

  const validateCode = useCallback(() => {
    const fullCode = code.join('');
    if (fullCode.length !== 6) {
      setErrors({ code: t('auth.codeIncomplete') });
      return false;
    }
    if (!/^\d{6}$/.test(fullCode)) {
      setErrors({ code: t('auth.codeInvalid') });
      return false;
    }
    setErrors({});
    return true;
  }, [code, t]);

  const handleSendCode = useCallback(async () => {
    if (!validatePhone()) return;

    try {
      await signInWithPhone(phone);
      setCodeSent(true);
      setResendTimer(60);
      setStep('code');
      // Focus first code input
      setTimeout(() => codeRefs.current[0]?.focus(), 100);
    } catch (err: any) {
      setErrors({ phone: err.message || t('auth.codeSendFailed') });
    }
  }, [phone, signInWithPhone, t, validatePhone]);

  const handleVerifyCode = useCallback(async () => {
    if (!validateCode()) return;

    const fullCode = code.join('');
    try {
      await verifyPhoneCode(fullCode);
    } catch (err: any) {
      setErrors({ code: err.message || t('auth.codeInvalid') });
      // Clear code on error
      setCode(['', '', '', '', '', '']);
      codeRefs.current[0]?.focus();
    }
  }, [code, verifyPhoneCode, t, validateCode]);

  const handleResendCode = useCallback(async () => {
    if (resendTimer > 0) return;

    try {
      await signInWithPhone(phone);
      setResendTimer(60);
      setCode(['', '', '', '', '', '']);
      codeRefs.current[0]?.focus();
    } catch (err: any) {
      Alert.alert(t('common.error'), err.message || t('auth.codeSendFailed'));
    }
  }, [phone, signInWithPhone, resendTimer, t]);

  const handleBack = useCallback(() => {
    if (step === 'code') {
      setStep('phone');
      setCodeSent(false);
      setResendTimer(0);
    } else {
      navigation.goBack();
    }
  }, [step, navigation]);

  const handleCodeChange = useCallback((index: number, value: string) => {
    if (!/^\d*$/.test(value) || value.length > 1) return;

    const newCode = [...code];
    newCode[index] = value;
    setCode(newCode);

    // Auto-focus next input
    if (value && index < 5) {
      codeRefs.current[index + 1]?.focus();
    } else if (!value && index > 0) {
      codeRefs.current[index - 1]?.focus();
    }

    // Auto-submit when complete
    if (newCode.every(c => c !== '')) {
      setTimeout(() => handleVerifyCode(), 100);
    }

    if (errors.code) setErrors({ code: '' });
  }, [code, errors.code, handleVerifyCode]);

  const handlePaste = useCallback((pastedText: string) => {
    const digits = pastedText.replace(/\D/g, '').slice(0, 6);
    if (digits.length === 6) {
      const newCode = digits.split('');
      setCode(newCode);
      codeRefs.current.forEach((ref, i) => ref?.setNativeProps?.({ text: newCode[i] }));
      setTimeout(() => handleVerifyCode(), 100);
    }
  }, [handleVerifyCode]);

  if (step === 'phone') {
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
                <WaselLogo testID="phoneauth-logo" />
              </View>
            </FadeInView>

            <StaggeredItem index={0} baseDelay={100}>
              <View style={styles.titleGroup}>
                <Text style={styles.title}>{t('auth.verifyPhone')}</Text>
                <Text style={styles.subtitle}>{t('auth.verifyPhoneSubtitle')}</Text>
              </View>
            </StaggeredItem>

            <StaggeredItem index={1} baseDelay={200}>
              <View style={styles.form}>
                <WaselInput
                  label={t('auth.phone')}
                  placeholder={t('auth.phonePlaceholder')}
                  value={phone}
                  onChangeText={setPhone}
                  error={errors.phone}
                  keyboardType="phone-pad"
                  autoCompleteType="tel"
                  testID="phoneauth-phone"
                  onSubmitEditing={handleSendCode}
                />

                <WaselButton
                  variant="primary"
                  fullWidth
                  loading={loading}
                  onPress={handleSendCode}
                  testID="phoneauth-send"
                  style={styles.submitButton}
                >
                  {t('auth.sendCode')}
                </WaselButton>
              </View>
            </StaggeredItem>

            <StaggeredItem index={2} baseDelay={300}>
              <View style={styles.signInPrompt}>
                <Text style={styles.signInPromptText}>{t('auth.backToSignIn')}</Text>
                <Pressable onPress={() => navigation.goBack()} testID="phoneauth-back">
                  <Text style={styles.signInLink}>{t('auth.signIn')}</Text>
                </Pressable>
              </View>
            </StaggeredItem>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // Code verification step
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
          <Pressable
            onPress={handleBack}
            hitSlop={touch.hitSlop}
            style={styles.backButton}
            testID="phoneauth-back-btn"
            accessibilityLabel={t('common.back')}
          >
            <Text style={styles.backIcon}>←</Text>
          </Pressable>

          <FadeInView delay={0}>
            <View style={styles.header}>
              <WaselLogo testID="phoneauth-logo" />
            </View>
          </FadeInView>

          <StaggeredItem index={0} baseDelay={100}>
            <View style={styles.titleGroup}>
              <Text style={styles.title}>{t('auth.enterCode')}</Text>
              <Text style={styles.subtitle}>
                {t('auth.codeSentTo', { phone })}
              </Text>
            </View>
          </StaggeredItem>

          <StaggeredItem index={1} baseDelay={200}>
            <View style={styles.codeInputs}>
              {code.map((digit, index) => (
                <TextInput
                  key={index}
                  ref={ref => { codeRefs.current[index] = ref; }}
                  style={[
                    styles.codeInput,
                    digit ? styles.codeInputFilled : {},
                    errors.code && styles.codeInputError,
                  ]}
                  value={digit}
                  onChangeText={v => handleCodeChange(index, v)}
                  onFocus={() => setErrors({ code: '' })}
                  maxLength={1}
                  keyboardType="number-pad"
                  textAlign="center"
                  autoCompleteType="one-time-code"
                  editable={true}
                  testID={`phoneauth-code-${index}`}
                  accessibilityLabel={`${t('auth.digit')} ${index + 1}`}
                />
              ))}
            </View>

            {errors.code && (
              <Text style={styles.codeError}>{errors.code}</Text>
            )}
          </StaggeredItem>

          <StaggeredItem index={2} baseDelay={300}>
            <View style={styles.resendArea}>
              {resendTimer > 0 ? (
                <Text style={styles.resendTimer}>
                  {t('auth.resendIn', { seconds: resendTimer })}
                </Text>
              ) : (
                <Pressable onPress={handleResendCode} testID="phoneauth-resend">
                  <Text style={styles.resendLink}>{t('auth.resendCode')}</Text>
                </Pressable>
              )}
            </View>
          </StaggeredItem>

          <StaggeredItem index={3} baseDelay={400}>
            <View style={styles.helpArea}>
              <Pressable onPress={() => Alert.alert(t('auth.helpTitle'), t('auth.helpContent'))} testID="phoneauth-help">
                <Text style={styles.helpLink}>{t('auth.didNotReceive')}</Text>
              </Pressable>
            </View>
          </StaggeredItem>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

import { touch } from '../../packages/shared/src/design-tokens';
import { TextInput } from 'react-native';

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
    backButton: {
      alignSelf: isRTL ? 'flex-end' : 'flex-start',
      marginBottom: spacing.md,
    },
    backIcon: {
      color: colors.textSecondary,
      fontSize: 28,
      fontWeight: '300',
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
    form: {
      gap: spacing.md,
      width: '100%',
    },
    submitButton: {
      marginTop: spacing.md,
    },
    codeInputs: {
      flexDirection: 'row',
      gap: spacing.sm,
      justifyContent: 'center',
      marginVertical: spacing.lg,
    },
    codeInput: {
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderRadius: radii.md,
      borderWidth: 2,
      color: colors.textPrimary,
      fontSize: 28,
      fontWeight: '700',
      height: 56,
      textAlign: 'center',
      width: 48,
    },
    codeInputFilled: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    codeInputError: {
      borderColor: colors.error,
    },
    codeError: {
      color: colors.error,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
      marginTop: spacing.xs,
      textAlign: 'center',
    },
    resendArea: {
      alignItems: 'center',
      marginTop: spacing.lg,
    },
    resendTimer: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    resendLink: {
      color: colors.primary,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    helpArea: {
      alignItems: 'center',
      marginTop: spacing.md,
    },
    helpLink: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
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

export default PhoneAuthScreen;