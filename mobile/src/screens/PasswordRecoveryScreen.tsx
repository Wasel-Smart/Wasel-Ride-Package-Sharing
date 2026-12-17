import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FormField } from '../components/FormField';
import { PrimaryButton, ScreenShell, SectionHeader, StateNotice } from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import { colors, spacing } from '../theme';

export default function PasswordRecoveryScreen() {
  const { changePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = useCallback(async () => {
    setError(null);
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\\d/.test(password)) {
      setError('Use at least 8 characters, including uppercase, lowercase, and a number.');
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const result = await changePassword(password);
      if (result.error) {
        setError(result.error.message || 'Could not update your password.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update your password.');
    } finally {
      setLoading(false);
    }
  }, [changePassword, confirmation, password]);

  return (
    <ScreenShell
      footer={
        <PrimaryButton
          label="Save new password"
          icon="lock-closed"
          loading={loading}
          disabled={!password || !confirmation}
          onPress={handleSave}
          testID="recovery-save-password"
        />
      }
      testID="password-recovery-screen"
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SectionHeader
          title="Set a new password"
          body="Choose a strong password for your Wasel account."
        />
        {error ? (
          <StateNotice
            icon="warning"
            title="Password not updated"
            body={error}
            tone={colors.error}
            testID="recovery-error"
          />
        ) : null}
        <View style={styles.form}>
          <FormField
            label="New password"
            icon="lock-closed-outline"
            placeholder="Enter a new password"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            revealable
            textContentType="newPassword"
            onChangeText={setPassword}
            value={password}
            testID="recovery-password"
          />
          <FormField
            label="Confirm new password"
            icon="lock-closed-outline"
            placeholder="Re-enter your new password"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            revealable
            textContentType="newPassword"
            onChangeText={setConfirmation}
            value={confirmation}
            testID="recovery-confirm-password"
          />
        </View>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xl },
  form: { gap: spacing.md },
});
