import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { PrimaryButton, ScreenShell, StatusBadge } from '../components/MobilePrimitives';
import { apiClient } from '../lib/api';
import type { RootStackParamList } from '../navigation/types';
import { useAuth } from '../providers/AuthProvider';
import { colors, radii, spacing } from '../theme';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'VehicleForm'>;
type RouteProps = RouteProp<RootStackParamList, 'VehicleForm'>;

const VEHICLE_TYPES = ['Sedan', 'SUV', 'Van', 'Hatchback'] as const;

export default function VehicleFormScreen() {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<RouteProps>();
  const { user } = useAuth();
  const vehicleId = (route.params as { vehicleId?: string } | undefined)?.vehicleId;
  const isEdit = Boolean(vehicleId);

  const [vehicleType, setVehicleType] = useState<string>('Sedan');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [registrationStatus, setRegistrationStatus] = useState('pending');
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEdit || !vehicleId) return;
    setLoading(true);
    apiClient
      .get<Record<string, unknown>>(`vehicles/${encodeURIComponent(vehicleId)}`)
      .then(res => {
        const v = res.data ?? {};
        if (typeof v.vehicle_type === 'string' && v.vehicle_type) setVehicleType(v.vehicle_type);
        setMake(typeof v.make === 'string' ? v.make : '');
        setModel(typeof v.model === 'string' ? v.model : '');
        setYear(v.year !== null && v.year !== undefined ? String(v.year) : String(new Date().getFullYear()));
        setColor(typeof v.color === 'string' ? v.color : '');
        setPlate(typeof v.plate_number === 'string' ? v.plate_number : typeof v.plate === 'string' ? v.plate : '');
        setCapacity(v.capacity !== null && v.capacity !== undefined ? String(v.capacity) : '4');
        setRegistrationStatus(typeof v.registration_status === 'string' ? v.registration_status : 'pending');
      })
      .catch(() => {
        Alert.alert('خطأ', 'تعذر جلب معلومات المركبة');
      })
      .finally(() => setLoading(false));
  }, [isEdit, vehicleId]);

  const submit = async () => {
    if (!user?.id) {
      Alert.alert('خطأ', 'المستخدم غير مسجّل');
      return;
    }

    const trimmedPlate = plate.trim().toUpperCase();
    const trimmedMake = make.trim();
    const trimmedModel = model.trim();
    const parsedYear = Number(year);
    const parsedCapacity = Number(capacity);
    const maxYear = new Date().getFullYear() + 1;

    if (trimmedPlate.length < 2) {
      Alert.alert('بيانات ناقصة', 'أدخل رقم لوحة صحيح.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 50) {
      Alert.alert('بيانات غير صالحة', 'السعة يجب أن تكون رقماً صحيحاً بين 1 و 50.');
      return;
    }
    if (year.trim() && (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > maxYear)) {
      Alert.alert('سنة الصنع غير صالحة', `أدخل سنة بين 1990 و ${maxYear}.`);
      return;
    }

    const resolvedType = [trimmedMake, trimmedModel].filter(Boolean).join(' ').trim() || vehicleType;
    const payload = {
      vehicle_type: resolvedType,
      plate_number: trimmedPlate,
      capacity: parsedCapacity,
      make: trimmedMake || undefined,
      model: trimmedModel || undefined,
      year: year.trim() ? parsedYear : undefined,
      color: color.trim() || undefined,
    };

    setSaving(true);
    try {
      if (isEdit && vehicleId) {
        await apiClient.patch(`vehicles/${encodeURIComponent(vehicleId)}`, payload);
      } else {
        await apiClient.post('vehicles', payload);
      }
      Alert.alert('تم الحفظ', 'تم حفظ بيانات المركبة وإرسالها للمراجعة.');
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('Driver');
      }
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'فشل حفظ بيانات المركبة');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <ScreenShell>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.teal} />
        </View>
      </ScreenShell>
    );
  }

  return (
    <ScreenShell>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{isEdit ? 'تعديل المركبة' : 'إضافة مركبة'}</Text>
          <StatusBadge
            label={registrationStatus.toUpperCase()}
            tone={registrationStatus === 'approved' ? colors.green : registrationStatus === 'rejected' ? colors.red : colors.amber}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>نوع المركبة</Text>
          <View style={styles.chips}>
            {VEHICLE_TYPES.map(typeOption => {
              const active = vehicleType === typeOption;
              return (
                <Pressable
                  key={typeOption}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setVehicleType(typeOption)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{typeOption}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>الشركة المصنّعة</Text>
          <TextInput style={styles.input} value={make} onChangeText={setMake} placeholder="مثال: Toyota" placeholderTextColor={colors.muted} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>الموديل</Text>
          <TextInput style={styles.input} value={model} onChangeText={setModel} placeholder="مثال: Corolla" placeholderTextColor={colors.muted} />
        </View>
        <View style={styles.rowFields}>
          <View style={[styles.field, styles.half]}>
            <Text style={styles.label}>السنة</Text>
            <TextInput style={styles.input} value={year} onChangeText={setYear} keyboardType="numeric" placeholder="2022" placeholderTextColor={colors.muted} />
          </View>
          <View style={[styles.field, styles.half]}>
            <Text style={styles.label}>عدد المقاعد</Text>
            <TextInput style={styles.input} value={capacity} onChangeText={setCapacity} keyboardType="numeric" placeholder="4" placeholderTextColor={colors.muted} />
          </View>
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>اللون</Text>
          <TextInput style={styles.input} value={color} onChangeText={setColor} placeholder="أبيض" placeholderTextColor={colors.muted} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>رقم اللوحة *</Text>
          <TextInput
            style={styles.input}
            value={plate}
            onChangeText={setPlate}
            placeholder="50-12345"
            autoCapitalize="characters"
            placeholderTextColor={colors.muted}
          />
        </View>
        <Text style={styles.statusHint}>
          حالة التسجيل تُحدَّث تلقائياً بعد مراجعة الإدارة ولا يمكن تعديلها يدوياً.
        </Text>

        <PrimaryButton
          label={saving ? 'جاري الحفظ...' : 'حفظ بيانات المركبة'}
          tone={colors.teal}
          loading={saving}
          disabled={saving}
          onPress={() => void submit()}
          testID="vehicle-save-button"
        />
      </ScrollView>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xxl },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '900', color: colors.ink },
  field: { gap: 6 },
  rowFields: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
  label: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.teal, backgroundColor: `${colors.teal}22` },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  chipTextActive: { color: colors.teal },
  statusHint: { fontSize: 12, color: colors.muted, lineHeight: 18 },
});
