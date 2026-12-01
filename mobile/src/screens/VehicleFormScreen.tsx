import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { supabase } from '../lib/config';
import { getUserIdentity } from '../services/identity';
import { colors, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'VehicleForm'>;
type RouteProps = NativeStackScreenProps<RootStackParamList, 'VehicleForm'>['route'];

interface VehicleRecord {
  vehicle_type: string;
  plate_number: string;
  capacity: number;
  registration_status: 'pending' | 'active' | 'expired' | 'rejected' | 'suspended';
}

export default function VehicleFormScreen() {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<RouteProps>();
  const { vehicleId } = route.params || {};
  const isEdit = Boolean(vehicleId);

  const [vehicleType, setVehicleType] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadVehicle() {
      if (!vehicleId) return;
      setLoading(true);
      const { data, error } = await supabase
        .from('vehicles')
        .select('vehicle_type, plate_number, capacity, registration_status')
        .eq('vehicle_id', vehicleId)
        .maybeSingle();
      if (!active) return;
      setLoading(false);
      if (error || !data) {
        Alert.alert('خطأ', 'تعذر تحميل معلومات المركبة.');
        return;
      }
      setVehicleType(data.vehicle_type);
      setPlateNumber(data.plate_number);
      setCapacity(String(data.capacity));
    }
    void loadVehicle();
    return () => { active = false; };
  }, [vehicleId]);

  const submit = async () => {
    const normalizedType = vehicleType.trim();
    const normalizedPlate = plateNumber.trim().toUpperCase();
    const parsedCapacity = Number(capacity);

    if (!normalizedType || normalizedType.length > 40) {
      Alert.alert('بيانات غير مكتملة', 'أدخل نوع المركبة بشكل صحيح.');
      return;
    }
    if (!normalizedPlate || normalizedPlate.length > 24) {
      Alert.alert('بيانات غير مكتملة', 'أدخل رقم اللوحة بشكل صحيح.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 50) {
      Alert.alert('بيانات غير صحيحة', 'عدد المقاعد يجب أن يكون بين 1 و50.');
      return;
    }

    setSaving(true);
    try {
      const identity = await getUserIdentity();
      const { data: driver, error: driverError } = await supabase
        .from('drivers')
        .select('driver_id')
        .eq('user_id', identity.publicId)
        .maybeSingle();

      if (driverError) throw driverError;
      if (!driver?.driver_id) {
        throw new Error('أكمل تقديم رخصة القيادة في مركز الثقة قبل إضافة المركبة.');
      }

      const payload = {
        driver_id: driver.driver_id,
        vehicle_type: normalizedType,
        plate_number: normalizedPlate,
        capacity: parsedCapacity,
        // A driver may submit a vehicle, but cannot self-approve its registration.
        registration_status: 'pending' as const,
      };

      if (vehicleId) {
        const { error } = await supabase
          .from('vehicles')
          .update({
            vehicle_type: payload.vehicle_type,
            plate_number: payload.plate_number,
            capacity: payload.capacity,
            registration_status: 'pending',
          })
          .eq('vehicle_id', vehicleId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('vehicles').insert(payload);
        if (error) throw error;
      }

      Alert.alert('تم الحفظ', 'تم إرسال بيانات المركبة للمراجعة. لا يمكن استخدامها قبل اعتمادها.');
      navigation.navigate('Driver');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'تعذر حفظ بيانات المركبة.';
      Alert.alert('تعذر الحفظ', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>{isEdit ? 'تعديل المركبة' : 'إضافة مركبة'}</Text>
      <Text style={styles.description}>
        أدخل نوع المركبة ورقم اللوحة وعدد المقاعد. ستبقى حالة التسجيل قيد المراجعة إلى أن يعتمدها فريق واصل.
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>نوع المركبة</Text>
        <TextInput
          style={styles.input}
          value={vehicleType}
          onChangeText={setVehicleType}
          placeholder="مثال: Sedan أو SUV"
          maxLength={40}
          editable={!loading && !saving}
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>رقم اللوحة</Text>
        <TextInput
          style={styles.input}
          value={plateNumber}
          onChangeText={setPlateNumber}
          placeholder="رقم لوحة المركبة"
          autoCapitalize="characters"
          maxLength={24}
          editable={!loading && !saving}
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>عدد المقاعد</Text>
        <TextInput
          style={styles.input}
          value={capacity}
          onChangeText={setCapacity}
          keyboardType="number-pad"
          maxLength={2}
          editable={!loading && !saving}
        />
      </View>

      <Text style={styles.status}>حالة التسجيل: قيد المراجعة</Text>
      <Text
        accessibilityRole="button"
        accessibilityState={{ disabled: loading || saving }}
        onPress={loading || saving ? undefined : submit}
        style={[styles.saveButton, (loading || saving) && styles.disabledButton]}
      >
        {loading ? 'جاري التحميل...' : saving ? 'جاري الحفظ...' : 'حفظ وإرسال للمراجعة'}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg },
  title: { fontSize: 22, fontWeight: '900', marginBottom: spacing.md, color: colors.ink },
  description: { color: colors.muted, lineHeight: 22, marginBottom: spacing.lg },
  field: { marginBottom: spacing.md },
  label: { fontSize: 15, color: colors.muted, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 6, padding: spacing.sm, fontSize: 15, color: colors.text },
  status: { color: colors.amber, marginTop: spacing.sm, fontWeight: '700' },
  saveButton: { backgroundColor: colors.teal, color: '#FFFFFF', textAlign: 'center', padding: spacing.md, borderRadius: 6, marginTop: spacing.lg, overflow: 'hidden' },
  disabledButton: { opacity: 0.55 },
});
