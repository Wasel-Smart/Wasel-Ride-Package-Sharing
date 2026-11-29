import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { FormField } from '../components/FormField';
import {
  InfoCard,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { apiClient } from '../lib/api';
import { useAuth } from '../providers/AuthProvider';
import { colors, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type RouteProps = RouteProp<RootStackParamList, 'VehicleForm'>;

type FieldErrors = Partial<Record<'make' | 'model' | 'year' | 'color' | 'plate', string>>;

function validateVehicle(
  make: string,
  model: string,
  year: string,
  plate: string,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!make.trim()) errors.make = 'اسم الشركة مطلوب.';
  if (!model.trim()) errors.model = 'الموديل مطلوب.';
  const y = Number(year);
  if (!year.trim() || !Number.isInteger(y) || y < 1990 || y > new Date().getFullYear() + 1) {
    errors.year = 'أدخل سنة صحيحة (1990 – الآن).';
  }
  if (!plate.trim()) errors.plate = 'رقم اللوحة مطلوب.';
  else if (!/^[A-Za-z\u0600-\u06FF0-9 /-]{2,12}$/.test(plate.trim())) {
    errors.plate = 'رقم اللوحة يجب أن يكون بين حرفين و١٢ حرفاً.';
  }
  return errors;
}

const VehicleFormScreen = React.memo(function VehicleFormScreen() {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<RouteProps>();
  const { user } = useAuth();
  const { vehicleId } = route.params ?? {};
  const isEdit = Boolean(vehicleId);

  const modelRef = useRef<TextInput>(null);
  const yearRef = useRef<TextInput>(null);
  const colorRef = useRef<TextInput>(null);
  const plateRef = useRef<TextInput>(null);

  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [color, setColor] = useState('');
  const [plate, setPlate] = useState('');

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Load existing vehicle when editing
  useEffect(() => {
    if (!isEdit || !vehicleId) return;
    let alive = true;
    setLoading(true);
    apiClient
      .get(`vehicles/${vehicleId}`)
      .then(res => {
        if (!alive) return;
        const v = res.data as {
          make?: unknown; model?: unknown; year?: unknown;
          color?: unknown; plate?: unknown;
        };
        setMake(typeof v.make === 'string' ? v.make : '');
        setModel(typeof v.model === 'string' ? v.model : '');
        setYear(v.year != null ? String(v.year) : '');
        setColor(typeof v.color === 'string' ? v.color : '');
        setPlate(typeof v.plate === 'string' ? v.plate : '');
      })
      .catch(() => {
        if (alive) Alert.alert('خطأ', 'تعذّر جلب معلومات المركبة.');
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [isEdit, vehicleId]);

  const handleSave = useCallback(async () => {
    if (!user?.id) {
      Alert.alert('خطأ', 'يجب تسجيل الدخول أولاً.');
      return;
    }
    const errors = validateVehicle(make, model, year, plate);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      const payload = {
        make: make.trim(),
        model: model.trim(),
        year: Number(year),
        color: color.trim(),
        plate: plate.trim().toUpperCase(),
      };
      if (isEdit) {
        await apiClient.patch(`vehicles/${vehicleId}`, payload);
      } else {
        await apiClient.post('vehicles', { driver_id: user.id, ...payload });
      }
      setSaved(true);
      // Go back to the DriverScreen after a short moment so the user sees the success notice.
      setTimeout(() => navigation.goBack(), 1200);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'فشل حفظ بيانات المركبة. حاول مرة أخرى.';
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  }, [user, make, model, year, color, plate, isEdit, vehicleId, navigation]);

  const hasErrors = Object.keys(fieldErrors).length > 0;
  const canSave = make.trim() && model.trim() && year.trim() && plate.trim() && !saving;

  return (
    <ScreenShell
      footer={
        <PrimaryButton
          label={isEdit ? 'حفظ التعديلات' : 'إضافة المركبة'}
          icon={isEdit ? 'save' : 'car'}
          tone={colors.teal}
          loading={saving}
          disabled={!canSave}
          onPress={handleSave}
          testID="vehicle-form-save"
        />
      }
      testID="vehicle-form-screen"
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.statusRow}>
          <StatusPill
            label={isEdit ? 'تعديل مركبة' : 'مركبة جديدة'}
            tone={isEdit ? colors.amber : colors.teal}
            icon={isEdit ? 'create' : 'add-circle'}
          />
          {saved && (
            <StatusPill label="تم الحفظ" tone={colors.green} icon="checkmark-circle" />
          )}
        </View>

        <SectionHeader
          eyebrow="تفاصيل المركبة"
          title={isEdit ? 'تعديل بيانات المركبة' : 'أضف مركبتك'}
          body="كمّل بيانات المركبة بشكل صحيح لتفعيل عرض المشاوير."
        />

        {loading ? (
          <StateNotice
            icon="car"
            title="جاري تحميل بيانات المركبة..."
            tone={colors.blue}
            loading
            testID="vehicle-form-loading"
          />
        ) : (
          <View style={styles.form}>
            <FormField
              label="الشركة المصنّعة"
              icon="business-outline"
              placeholder="مثال: Toyota"
              autoCapitalize="words"
              returnKeyType="next"
              value={make}
              onChangeText={setMake}
              error={fieldErrors.make}
              onSubmitEditing={() => modelRef.current?.focus()}
              blurOnSubmit={false}
              testID="vehicle-make-input"
            />
            <FormField
              ref={modelRef}
              label="الموديل"
              icon="car-outline"
              placeholder="مثال: Corolla"
              autoCapitalize="words"
              returnKeyType="next"
              value={model}
              onChangeText={setModel}
              error={fieldErrors.model}
              onSubmitEditing={() => yearRef.current?.focus()}
              blurOnSubmit={false}
              testID="vehicle-model-input"
            />
            <FormField
              ref={yearRef}
              label="سنة الصنع"
              icon="calendar-outline"
              placeholder="2022"
              keyboardType="number-pad"
              returnKeyType="next"
              value={year}
              onChangeText={setYear}
              error={fieldErrors.year}
              onSubmitEditing={() => colorRef.current?.focus()}
              blurOnSubmit={false}
              testID="vehicle-year-input"
            />
            <FormField
              ref={colorRef}
              label="اللون"
              icon="color-palette-outline"
              placeholder="أبيض"
              autoCapitalize="words"
              returnKeyType="next"
              value={color}
              onChangeText={setColor}
              error={fieldErrors.color}
              onSubmitEditing={() => plateRef.current?.focus()}
              blurOnSubmit={false}
              testID="vehicle-color-input"
            />
            <FormField
              ref={plateRef}
              label="رقم اللوحة"
              icon="id-card-outline"
              placeholder="AB-1234"
              autoCapitalize="characters"
              returnKeyType="done"
              value={plate}
              onChangeText={setPlate}
              error={fieldErrors.plate}
              onSubmitEditing={handleSave}
              testID="vehicle-plate-input"
            />
          </View>
        )}

        {hasErrors && (
          <StateNotice
            icon="warning"
            title="راجع البيانات"
            body="بعض الحقول تحتاج تصحيح قبل الحفظ."
            tone={colors.amber}
            testID="vehicle-form-errors"
          />
        )}

        {saveError ? (
          <StateNotice
            icon="close-circle"
            title="فشل الحفظ"
            body={saveError}
            tone={colors.error}
            testID="vehicle-form-save-error"
          />
        ) : null}

        {saved ? (
          <StateNotice
            icon="checkmark-circle"
            title="تم الحفظ بنجاح"
            body="بيانات المركبة محفوظة. سيتم العودة لشاشة السائق."
            tone={colors.green}
            testID="vehicle-form-saved"
          />
        ) : null}

        <InfoCard
          icon="shield-checkmark"
          title="مركبات موثّقة فقط"
          body="واصل يراجع تفاصيل المركبة قبل تفعيل عرض المشاوير. تأكد من صحة رقم اللوحة والسنة."
          tone={colors.blue}
        />
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  form: { gap: spacing.md },
});

export default VehicleFormScreen;
