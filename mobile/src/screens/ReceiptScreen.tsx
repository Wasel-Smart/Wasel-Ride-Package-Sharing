import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StatusPill,
} from '../components/MobilePrimitives';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, spacing, typography } from '../theme';

interface ReceiptData {
  rideId?: string;
  date?: string;
  origin?: string;
  destination?: string;
  baseFare?: string | number;
  distanceFare?: string | number;
  timeFare?: string | number;
  total?: string | number;
  paymentMethod?: string;
}

interface ReceiptScreenProps {
  route: { params: Partial<RootStackParamList[keyof RootStackParamList]> };
  navigation?: { goBack: () => void };
}

function formatAmount(value: string | number | undefined): string {
  if (value === undefined || value === '') return '0.000';
  const n = typeof value === 'string' ? parseFloat(value) : value;
  return isNaN(n) ? '0.000' : n.toFixed(3);
}

const ReceiptRow = React.memo(function ReceiptRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <View style={styles.row}>
      <Text style={strong ? styles.rowLabelStrong : styles.rowLabel}>{label}</Text>
      <Text style={strong ? styles.rowValueStrong : styles.rowValue}>{value}</Text>
    </View>
  );
});

export default function ReceiptScreen({ route, navigation }: ReceiptScreenProps) {
  const receiptData = (route.params as { receiptData?: ReceiptData } | undefined)
    ?.receiptData;

  const rideId = receiptData?.rideId;
  const date = receiptData?.date
    ? new Date(receiptData.date).toLocaleDateString('ar-JO', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('ar-JO', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });

  return (
    <ScreenShell
      footer={
        navigation ? (
          <PrimaryButton
            label="تم"
            icon="checkmark-circle"
            tone={colors.teal}
            onPress={navigation.goBack}
            testID="receipt-done-button"
          />
        ) : undefined
      }
      testID="receipt-screen"
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <SectionHeader eyebrow="إيصال المشوار" title="تفاصيل الدفع" />
          <StatusPill label="مكتمل" tone={colors.green} icon="checkmark-circle" />
        </View>

        {/* Trip info */}
        <PremiumPanel testID="receipt-trip-panel">
          <View style={styles.sectionLabel}>
            <Ionicons name="car" size={16} color={colors.teal} />
            <Text style={styles.sectionLabelText}>معلومات المشوار</Text>
          </View>
          {rideId ? (
            <ReceiptRow label="رقم المشوار" value={`#${rideId}`} />
          ) : null}
          <ReceiptRow label="التاريخ" value={date} />
          {receiptData?.origin ? (
            <ReceiptRow label="نقطة الانطلاق" value={receiptData.origin} />
          ) : null}
          {receiptData?.destination ? (
            <ReceiptRow label="نقطة الوصول" value={receiptData.destination} />
          ) : null}
        </PremiumPanel>

        {/* Fare breakdown */}
        <PremiumPanel testID="receipt-fare-panel">
          <View style={styles.sectionLabel}>
            <Ionicons name="receipt" size={16} color={colors.gold} />
            <Text style={styles.sectionLabelText}>تفصيل الأجرة</Text>
          </View>
          <ReceiptRow
            label="الأجرة الأساسية"
            value={`${formatAmount(receiptData?.baseFare)} JOD`}
          />
          <ReceiptRow
            label="رسوم المسافة"
            value={`${formatAmount(receiptData?.distanceFare)} JOD`}
          />
          <ReceiptRow
            label="رسوم الوقت"
            value={`${formatAmount(receiptData?.timeFare)} JOD`}
          />
          <View style={styles.divider} />
          <ReceiptRow
            label="المجموع"
            value={`${formatAmount(receiptData?.total)} JOD`}
            strong
          />
        </PremiumPanel>

        {/* Payment method */}
        <PremiumPanel testID="receipt-payment-panel">
          <View style={styles.sectionLabel}>
            <Ionicons name="wallet" size={16} color={colors.cyan} />
            <Text style={styles.sectionLabelText}>وسيلة الدفع</Text>
          </View>
          <ReceiptRow
            label="طريقة الدفع"
            value={receiptData?.paymentMethod ?? 'المحفظة'}
          />
        </PremiumPanel>
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  scroll: {
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  sectionLabelText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowLabel: {
    ...typography.body,
    color: colors.muted,
    fontWeight: '700',
  },
  rowValue: {
    ...typography.body,
    color: colors.ink,
    fontWeight: '800',
  },
  rowLabelStrong: {
    ...typography.body,
    color: colors.ink,
    fontWeight: '900',
    fontSize: 16,
  },
  rowValueStrong: {
    ...typography.body,
    color: colors.teal,
    fontWeight: '900',
    fontSize: 18,
  },
  divider: {
    height: 1,
    backgroundColor: colors.lineStrong,
    marginVertical: spacing.sm,
  },
});
