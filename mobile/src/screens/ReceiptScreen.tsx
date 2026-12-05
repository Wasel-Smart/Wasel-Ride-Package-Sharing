import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../providers/AuthProvider';
import { paymentService } from '../services/payments';
import { colors } from '../theme';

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
  route: { params?: Partial<RootStackParamList['Receipt']> & { receiptData?: ReceiptData } };
}

export default function ReceiptScreen({ route }: ReceiptScreenProps) {
  const { user } = useAuth();
  const params = route.params ?? {};
  const [receiptData, setReceiptData] = useState<ReceiptData | undefined>(params.receiptData);
  const [loading, setLoading] = useState(Boolean(!params.receiptData && params.paymentId));

  useEffect(() => {
    if (receiptData || !params.paymentId || !user?.id) {
      setLoading(false);
      return;
    }
    let mounted = true;
    paymentService
      .getTransactions(user.id, 1, 50)
      .then(list => {
        if (!mounted) return;
        const match = list.find(tx => tx.id === params.paymentId);
        if (match) {
          setReceiptData({
            rideId: match.id,
            date: new Date(match.createdAt).toLocaleDateString(),
            origin: match.description,
            destination: match.status,
            baseFare: match.amount.toFixed(2),
            distanceFare: '0.00',
            timeFare: '0.00',
            total: match.amount.toFixed(2),
            paymentMethod: match.type,
          });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [params.paymentId, receiptData, user?.id]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.teal} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>الإيصال</Text>

        <View style={styles.section}>
          <Text style={styles.label}>رقم العملية / المشوار</Text>
          <Text style={styles.value}>{receiptData?.rideId || params.paymentId || 'غير متوفر'}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>التاريخ</Text>
          <Text style={styles.value}>{receiptData?.date || new Date().toLocaleDateString()}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>الوصف / الانطلاق</Text>
          <Text style={styles.value}>{receiptData?.origin || 'عملية محفظة'}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>الحالة / الوجهة</Text>
          <Text style={styles.value}>{receiptData?.destination || 'مكتمل'}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.section}>
          <Text style={styles.label}>الأجرة الأساسية</Text>
          <Text style={styles.value}>JOD {receiptData?.baseFare ?? receiptData?.total ?? '0.00'}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>المسافة</Text>
          <Text style={styles.value}>JOD {receiptData?.distanceFare || '0.00'}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>الوقت</Text>
          <Text style={styles.value}>JOD {receiptData?.timeFare || '0.00'}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.section}>
          <Text style={styles.totalLabel}>المجموع</Text>
          <Text style={styles.totalValue}>JOD {receiptData?.total || '0.00'}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>وسيلة الدفع</Text>
          <Text style={styles.value}>{receiptData?.paymentMethod || 'المحفظة'}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  card: { backgroundColor: '#fff', margin: 16, padding: 20, borderRadius: 12 },
  title: { fontSize: 24, fontWeight: 'bold', marginBottom: 20, textAlign: 'center' },
  section: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  label: { fontSize: 14, color: '#666' },
  value: { fontSize: 14, color: '#333', fontWeight: '500' },
  divider: { height: 1, backgroundColor: '#e0e0e0', marginVertical: 12 },
  totalLabel: { fontSize: 18, fontWeight: 'bold', color: '#333' },
  totalValue: { fontSize: 18, fontWeight: 'bold', color: '#2ecc71' },
});
