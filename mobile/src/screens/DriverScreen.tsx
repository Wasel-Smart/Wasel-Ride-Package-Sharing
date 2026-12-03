import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  InfoCard,
  MetricTile,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import { apiClient } from '../lib/api';
import { supabase } from '../lib/config';
import { getUserIdentity } from '../services/identity';
import { colors, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

type TrustStep = { state: 'not_started' | 'in_progress' | 'completed' | 'failed'; detail: string };
interface TrustStatus {
  steps: {
    email: TrustStep;
    phone: TrustStep;
    driverDocuments: TrustStep;
    walletStanding: TrustStep;
  };
}

interface DriverStep {
  id: 'email' | 'phone' | 'driver_documents' | 'vehicle';
  label: string;
  description: string;
  complete: boolean;
}

const DriverScreen = React.memo(function DriverScreen() {
  const { user, loading: authLoading } = useAuth();
  const navigation = useNavigation<NavProp>();
  const [trustStatus, setTrustStatus] = useState<TrustStatus | null>(null);
  const [vehicleApproved, setVehicleApproved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadReadiness = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      setTrustStatus(null);
      setVehicleApproved(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const [trustResponse, identity] = await Promise.all([
        apiClient.request<TrustStatus>('/trust/status'),
        getUserIdentity(),
      ]);

      if (trustResponse.error || !trustResponse.data?.steps) {
        throw new Error(trustResponse.error || 'تعذر تحميل حالة التحقق.');
      }
      setTrustStatus(trustResponse.data);

      const { data: driver, error: driverError } = await supabase
        .from('drivers')
        .select('driver_id')
        .eq('user_id', identity.publicId)
        .maybeSingle();
      if (driverError) throw driverError;

      if (!driver?.driver_id) {
        setVehicleApproved(false);
      } else {
        const { data: vehicles, error: vehicleError } = await supabase
          .from('vehicles')
          .select('registration_status')
          .eq('driver_id', driver.driver_id);
        if (vehicleError) throw vehicleError;
        setVehicleApproved(Boolean(vehicles?.some(vehicle => vehicle.registration_status === 'active')));
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'تعذر تحميل حالة السائق.');
      setTrustStatus(null);
      setVehicleApproved(false);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const steps: DriverStep[] = [
    {
      id: 'email',
      label: 'تأكيد البريد الإلكتروني',
      description: trustStatus?.steps.email.detail ?? 'راجع حالة تأكيد البريد الإلكتروني في مركز الثقة.',
      complete: trustStatus?.steps.email.state === 'completed',
    },
    {
      id: 'phone',
      label: 'تأكيد رقم الهاتف',
      description: trustStatus?.steps.phone.detail ?? 'أكد رقم هاتفك من مركز الثقة.',
      complete: trustStatus?.steps.phone.state === 'completed',
    },
    {
      id: 'driver_documents',
      label: 'مستندات السائق',
      description: trustStatus?.steps.driverDocuments.detail ?? 'أرسل رخصة القيادة والمستندات المطلوبة للمراجعة.',
      complete: trustStatus?.steps.driverDocuments.state === 'completed',
    },
    {
      id: 'vehicle',
      label: 'اعتماد المركبة',
      description: vehicleApproved ? 'تم اعتماد تسجيل المركبة.' : 'أضف بيانات المركبة وانتظر اعتماد التسجيل.',
      complete: vehicleApproved,
    },
  ];

  const completedCount = steps.filter(step => step.complete).length;
  const readinessPercent = Math.round((completedCount / steps.length) * 100);
  const canOfferRide = steps.every(step => step.complete);
  const statusColor = canOfferRide ? colors.green : readinessPercent >= 50 ? colors.amber : colors.red;

  const openStep = useCallback((id: DriverStep['id']) => {
    if (id === 'vehicle') {
      navigation.navigate('VehicleForm');
      return;
    }
    navigation.navigate('TrustCenter');
  }, [navigation]);

  const offerRide = useCallback(() => {
    if (!canOfferRide) {
      const nextStep = steps.find(step => !step.complete);
      if (nextStep) {
        Alert.alert('متطلبات غير مكتملة', 'أكمل خطوات التحقق واعتماد المركبة قبل نشر مشوار.');
        openStep(nextStep.id);
      }
      return;
    }
    navigation.navigate('AdvancedSearch');
  }, [canOfferRide, navigation, steps, openStep]);

  return (
    <ScreenShell testID="driver-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.statusRow}>
          <StatusPill label={loading ? 'جاري التحقق' : `${readinessPercent}% جاهز`} tone={statusColor} icon="shield-checkmark" />
          <StatusPill label={`${completedCount}/${steps.length} خطوات`} tone={statusColor} icon="checkmark-circle" />
        </View>

        <SectionHeader
          eyebrow="تجهيز السائق"
          title="صير سائق مع واصل"
          body="تعتمد الجاهزية على حالة التحقق الفعلية واعتماد المركبة، وليس على تحديد الخطوات يدوياً."
        />

        <View style={styles.metrics}>
          <MetricTile label="الجاهزية" value={`${readinessPercent}%`} tone={statusColor} />
          <MetricTile label="عرض مشوار" value={canOfferRide ? 'جاهز' : 'موقوف'} tone={canOfferRide ? colors.green : colors.amber} />
          <MetricTile label="المركبة" value={vehicleApproved ? 'معتمدة' : 'قيد الإجراء'} tone={vehicleApproved ? colors.green : colors.amber} />
        </View>

        {loadError ? (
          <StateNotice icon="warning" title="تعذر تحميل حالة التحقق" body={loadError} tone={colors.red} />
        ) : null}

        {steps.map(step => (
          <StateNotice
            key={step.id}
            icon={step.complete ? 'checkmark-circle' : 'ellipse-outline'}
            title={step.label}
            body={step.description}
            tone={step.complete ? colors.green : colors.amber}
            testID={`driver-step-${step.id}`}
          />
        ))}

        <SectionHeader
          eyebrow="إجراءات التجهيز"
          title="أكمل المتطلبات من مصادرها الرسمية"
          body="لن يتم اعتبار أي مستند أو تحقق مكتملاً بمجرد الضغط على زر."
        />

        {steps.filter(step => !step.complete).map(step => (
          <PrimaryButton
            key={`complete-${step.id}`}
            label={step.id === 'vehicle' ? 'إضافة بيانات المركبة' : `فتح مركز الثقة: ${step.label}`}
            icon="arrow-forward"
            tone={colors.blue}
            onPress={() => openStep(step.id)}
            testID={`complete-step-${step.id}`}
          />
        ))}

        <PrimaryButton
          label={canOfferRide ? 'اعرض مشوار' : 'أكمل التحقق قبل عرض المشاوير'}
          icon="car"
          tone={canOfferRide ? colors.teal : colors.muted}
          disabled={loading || authLoading || Boolean(loadError)}
          onPress={offerRide}
          testID="offer-ride-driver-button"
        />

        <PrimaryButton
          label="تحديث حالة التحقق"
          icon="refresh"
          variant="outline"
          tone={colors.cyan}
          loading={loading}
          onPress={() => void loadReadiness()}
          testID="refresh-driver-readiness"
        />

        <InfoCard
          icon="cube"
          title="ميزة حمل الطرود"
          body="لا يتم تفعيل حمل الطرود إلا بعد اعتماد السائق والمركبة واستيفاء متطلبات الخدمة."
          tone={colors.blue}
        />
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  metrics: { flexDirection: 'row', gap: spacing.sm },
});

export default DriverScreen;
