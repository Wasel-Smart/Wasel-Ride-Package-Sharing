import React, { useCallback, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WaselButton, WaselInput } from '../components/ui/WaselComponents';
import { SlideUpView, FadeInView, StaggeredItem } from '../animations';
import { colors, radii, spacing, typography } from '../theme';
import { WaselLogo } from '../components/neon/WaselLogo';
import { useAuth } from '../providers/AuthProvider';
import { useLanguage } from '../contexts/LanguageContext';

interface SignInScreenProps {
  navigation: any;
}

const SignInScreen = ({ navigation }: SignInScreenProps) => {
  const { signIn, loading } = useAuth();
  const authError: string | null = null;
  const { t, isRTL } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  const styles = useMemo(() => makeStyles(isRTL), [isRTL]);

  const validateForm = useCallback(() => {
    const newErrors: { email?: string; password?: string } = {};
    if (!email.trim()) {
      newErrors.email = t('auth.emailRequired');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      newErrors.email = t('auth.emailInvalid');
    }
    if (!password) {
      newErrors.password = t('auth.passwordRequired');
    } else if (password.length < 8) {
      newErrors.password = t('auth.passwordTooShort');
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [email, password, t]);

  const handleSignIn = useCallback(async () => {
    if (!validateForm()) return;

    try {
      await signIn(email, password);
    } catch (err: any) {
      if (err.message?.includes('Invalid login credentials')) {
        setErrors({ password: t('auth.invalidCredentials') });
      } else {
        Alert.alert(t('common.error'), err.message || t('auth.signInFailed'));
      }
    }
  }, [email, password, signIn, t, validateForm]);

  const handleForgotPassword = useCallback(() => {
    navigation.navigate('ForgotPassword');
  }, [navigation]);

  const handleSignUp = useCallback(() => {
    navigation.navigate('SignUp');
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
              <WaselLogo testID="signin-logo" />
            </View>
          </FadeInView>

          <StaggeredItem index={0} baseDelay={100}>
            <View style={styles.titleGroup}>
              <Text style={styles.title}>{t('auth.signIn')}</Text>
              <Text style={styles.subtitle}>{t('auth.signInSubtitle')}</Text>
            </View>
          </StaggeredItem>

          <StaggeredItem index={1} baseDelay={200}>
            <View style={styles.form}>
              <WaselInput
                label={t('auth.email')}
                placeholder={t('auth.emailPlaceholder')}
                value={email}
                onChangeText={setEmail}
                error={errors.email}
                keyboardType="email-address"
                autoCompleteType="email"
                autoCapitalize="none"
                testID="signin-email"
                leftIcon={
                  <Text style={styles.inputIcon}>📧</Text>
                }
              />

              <WaselInput
                label={t('auth.password')}
                placeholder={t('auth.passwordPlaceholder')}
                value={password}
                onChangeText={setPassword}
                error={errors.password}
                secureTextEntry={!showPassword}
                autoCompleteType="password"
                testID="signin-password"
                leftIcon={
                  <Text style={styles.inputIcon}>🔒</Text>
                }
                rightIcon={
                  <Pressable
                    onPress={() => setShowPassword(!showPassword)}
                    hitSlop={touch.hitSlop}
                    testID="signin-toggle-password"
                  >
                    <Text style={styles.inputIcon}>
                      {showPassword ? '👁️' : '🙈'}
                    </Text>
                  </Pressable>
                }
              />

              {authError && (
                <View style={styles.authError}>
                  <Text style={styles.authErrorText}>{authError}</Text>
                </View>
              )}

              <View style={styles.forgotPassword}>
                <Pressable onPress={handleForgotPassword} testID="signin-forgot">
                  <Text style={styles.forgotPasswordText}>{t('auth.forgotPassword')}</Text>
                </Pressable>
              </View>

              <WaselButton
                variant="primary"
                fullWidth
                loading={loading}
                onPress={handleSignIn}
                testID="signin-submit"
                style={styles.submitButton}
              >
                {t('auth.signIn')}
              </WaselButton>
            </View>
          </StaggeredItem>

          <StaggeredItem index={2} baseDelay={300}>
            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>{t('auth.or')}</Text>
              <View style={styles.dividerLine} />
            </View>
          </StaggeredItem>

          <StaggeredItem index={3} baseDelay={400}>
            <WaselButton
              variant="ghost"
              fullWidth
              onPress={() => navigation.navigate('PhoneAuth')}
              testID="signin-phone"
              style={styles.phoneButton}
            >
              <Text style={styles.phoneIcon}>📱</Text>
              {t('auth.signInWithPhone')}
            </WaselButton>
          </StaggeredItem>

          <StaggeredItem index={4} baseDelay={500}>
            <View style={styles.signUpPrompt}>
              <Text style={styles.signUpPromptText}>{t('auth.noAccount')}</Text>
              <Pressable onPress={handleSignUp} testID="signin-signup">
                <Text style={styles.signUpLink}>{t('auth.signUp')}</Text>
              </Pressable>
            </View>
          </StaggeredItem>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

import { touch } from '../../../packages/shared/src/design-tokens';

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
    form: {
      gap: spacing.md,
      width: '100%',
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
    forgotPassword: {
      alignItems: isRTL ? 'flex-start' : 'flex-end',
      marginTop: spacing.xs,
    },
    forgotPasswordText: {
      color: colors.primary,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    submitButton: {
      marginTop: spacing.md,
    },
    divider: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.md,
      marginVertical: spacing.lg,
    },
    dividerLine: {
      backgroundColor: colors.line,
      flex: 1,
      height: 1,
    },
    dividerText: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    phoneButton: { marginTop: spacing.sm },
    phoneIcon: { marginRight: spacing.sm },
    signUpPrompt: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      marginTop: spacing.lg,
    },
    signUpPromptText: {
      color: colors.textSecondary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.body.fontWeight,
    },
    signUpLink: {
      color: colors.primary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.button.fontWeight,
    },
  });
}

export default SignInScreen;