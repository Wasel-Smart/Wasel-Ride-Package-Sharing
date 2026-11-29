import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { FormField } from '../components/FormField';
import {
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
} from '../components/MobilePrimitives';
import type { RootStackParamList } from '../navigation/types';
import { offlineService } from '../services/offline';
import { mobileAuth } from '../services/auth';
import { colors, hitSlop, radii, spacing, typography } from '../theme';
import { isValidApiUrl } from '../utils/sanitize';

type NavProp = NativeStackNavigationProp<RootStackParamList>;
interface ReportIssueProps {
  route: { params?: Partial<RootStackParamList['ReportIssue']> };
  navigation: NavProp;
}

const ISSUES = [
  'تأخر السائق',
  'تم احتساب أجرة غير صحيحة',
  'تصرف السائق لم يكن مهنياً',
  'حالة المركبة سيئة',
  'ملاحظة أمان',
  'أخرى',
];

const DESCRIPTION_MAX = 500;

export default function ReportIssueScreen({ route, navigation }: ReportIssueProps) {
  const { rideId } = (route.params as { rideId?: string }) ?? {};
  const [selectedIssue, setSelectedIssue] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [description, setDescription] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!selectedIssue) {
      Alert.alert('اختر المشكلة', 'يرجى اختيار نوع المشكلة قبل الإرسال.');
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    const payload = { bookingId: rideId, issueType: selectedIssue, description: description.trim() };
    try {
      if (!offlineService.isDeviceOnline()) {
        await offlineService.queueOfflineAction({ type: 'ISSUE_REPORT', payload });
      } else {
        const baseUrl = process.env.EXPO_PUBLIC_API_URL;
        if (!baseUrl) throw new Error('خدمة الإبلاغ غير مهيأة حالياً.');
        const fetchUrl = `${baseUrl.replace(/\/$/, '')}/reports`;
        if (!isValidApiUrl(fetchUrl)) throw new Error('Invalid or unauthorized API URL');
        const token = mobileAuth.getAccessToken?.() ?? undefined;
        const response = await fetch(fetchUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload),
        });
        if (!response.ok) throw new Error('تعذر إرسال البلاغ. حاول مرة أخرى.');
      }
      Alert.alert('تم إرسال البلاغ', 'شكراً لملاحظتك. سيُراجع فريق الدعم البلاغ قريباً.', [
        { text: 'حسناً', onPress: () => navigation.goBack() },
      ]);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'حاول مرة أخرى عند عودة الاتصال.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScreenShell
      footer={
        <PrimaryButton
          label="إرسال البلاغ"
          icon="paper-plane"
          loading={isSubmitting}
          disabled={!selectedIssue}
          onPress={() => void handleSubmit()}
          accessibilityHint="يرسل البلاغ لفريق الدعم"
          testID="submit-issue-button"
        />
      }
      testID="report-issue-screen"
    >
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader
          eyebrow="البلاغات"
          title="بلّغ عن مشكلة"
          body="ساعدنا على تحسين تجربتك وسلامة كل رحلة."
        />

        {submitError ? (
          <StateNotice icon="warning" title="تعذر الإرسال" body={submitError} tone={colors.red} />
        ) : null}

        {rideId ? (
          <View style={styles.rideInfo}>
            <Text style={styles.rideLabel}>رقم المشوار</Text>
            <Text style={styles.rideValue}>{rideId}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>ما الذي حدث؟</Text>
        {ISSUES.map((issue, index) => {
          const selected = selectedIssue === issue;
          return (
            <Pressable
              accessibilityLabel={issue}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              hitSlop={hitSlop}
              key={issue}
              onPress={() => setSelectedIssue(issue)}
              style={({ pressed }) => [
                styles.issueItem,
                selected && styles.issueItemSelected,
                pressed && styles.issueItemPressed,
              ]}
              testID={`issue-${index}`}
            >
              <Ionicons
                name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                size={24}
                color={selected ? colors.green : colors.muted}
              />
              <Text style={[styles.issueText, selected && styles.issueTextSelected]}>
                {issue}
              </Text>
            </Pressable>
          );
        })}

        <FormField
          label="تفاصيل إضافية (اختياري)"
          icon="chatbubble-outline"
          multiline
          numberOfLines={6}
          onChangeText={setDescription}
          maxLength={DESCRIPTION_MAX}
          placeholder="اكتب تفاصيل تساعد فريق الدعم على المتابعة..."
          textAlignVertical="top"
          hint={`${description.length} / ${DESCRIPTION_MAX}`}
          value={description}
          testID="issue-description-input"
          style={styles.textArea}
        />
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: {
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  rideInfo: {
    alignItems: 'center',
    backgroundColor: `${colors.teal}12`,
    borderColor: `${colors.teal}35`,
    borderRadius: radii.lg,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  rideLabel: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  rideValue: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  sectionTitle: {
    color: colors.ink,
    ...typography.body,
    fontWeight: '900',
  },
  issueItem: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: radii.lg,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 56,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  issueItemSelected: {
    backgroundColor: `${colors.green}10`,
    borderColor: colors.green,
  },
  issueItemPressed: {
    opacity: 0.75,
  },
  issueText: {
    color: colors.ink,
    flex: 1,
    ...typography.body,
    fontWeight: '700',
  },
  issueTextSelected: { color: colors.green },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
});
