import { useCallback, useEffect, useState } from 'react';
import { PackageCheck, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { useLocalAuth } from '../../../contexts/LocalAuth';
import { DS, pill, r } from '../../../pages/waselServiceShared';
import { SH } from '../../../utils/wasel-ds';
import { supabase } from '../../../utils/supabase/client';
import {
  carrierRowToLocalRequest,
  getCarrierPackages,
  verifyPackageDeliveryCode,
  verifyPackagePickupCode,
  type CarrierPackage,
} from '../../../services/journeyLogistics';

type HandoffMessage = { tone: 'ok' | 'err'; text: string } | null;

type PackageDeliverPanelProps = {
  /** Package the carrier selected from their list, bridged to a local
   *  PackageRequest so the shared verify functions accept it. */
  onVerified?: () => void;
};

function statusLabelAr(status: string): string {
  const labels: Record<string, string> = {
    searching: 'قيد البحث',
    matched: 'مطابق',
    in_transit: 'بالطريق',
    delivered: 'تم التسليم',
    cancelled: 'ملغي',
  };
  return labels[status] ?? status;
}

export function PackageDeliverPanel({ onVerified }: PackageDeliverPanelProps) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const { user } = useLocalAuth();
  const [rows, setRows] = useState<CarrierPackage[]>([]);
  const [loading, setLoading] = useState(false);
  const [codeByPackage, setCodeByPackage] = useState<Record<string, string>>({});
  const [photoByPackage, setPhotoByPackage] = useState<Record<string, string>>({});
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [message, setMessage] = useState<HandoffMessage>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handlePhotoUpload = async (packageId: string, file: File | null) => {
    if (!file) { return; }
    setUploadingId(packageId);
    try {
      if (supabase) {
        const safeName = `${packageId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await supabase.storage.from('package-proofs').upload(safeName, file, { upsert: true });
        if (!error) {
          const { data } = supabase.storage.from('package-proofs').getPublicUrl(safeName);
          if (data?.publicUrl) {
            setPhotoByPackage(previous => ({ ...previous, [packageId]: data.publicUrl }));
            return;
          }
        }
      }
      setPhotoByPackage(previous => ({ ...previous, [packageId]: `uploaded:${file.name}` }));
    } finally {
      setUploadingId(null);
    }
  };

  const load = useCallback(async () => {
    if (!user?.id) { return; }
    setLoading(true);
    try {
      setRows(await getCarrierPackages());
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { void load(); }, [load]);

  const activeRows = rows.filter(row => !row.deliveryVerified);

  const handleVerify = async (
    row: CarrierPackage,
    phase: 'pickup' | 'delivery',
  ) => {
    const code = (codeByPackage[row.backendPackageId] ?? '').replace(/\D/g, '');
    if (code.length !== 6) {
      setMessage({
        tone: 'err',
        text: ar ? 'الرمز مكوّن من 6 أرقام.' : 'The code is 6 digits.',
      });
      return;
    }
    setBusyId(row.backendPackageId);
    setMessage(null);
    try {
      const localRequest = carrierRowToLocalRequest(row);
      const photo = photoByPackage[row.backendPackageId]?.trim() || undefined;
      if (phase === 'pickup') {
        await verifyPackagePickupCode(localRequest, code, photo);
        setMessage({
          tone: 'ok',
          text: ar
            ? 'تم تأكيد الاستلام. الطرد الآن بالطريق.'
            : 'Pickup verified. The parcel is now in transit.',
        });
      } else {
        await verifyPackageDeliveryCode(localRequest, code, photo);
        setMessage({
          tone: 'ok',
          text: ar
            ? 'تم التسليم. أُضيفت أرباحك إلى المحفظة.'
            : 'Delivered. Your earnings were credited to the wallet.',
        });
      }
      setCodeByPackage(previous => ({ ...previous, [row.backendPackageId]: '' }));
      setPhotoByPackage(previous => ({ ...previous, [row.backendPackageId]: '' }));
      await load();
      onVerified?.();
    } catch (error) {
      const text = error instanceof Error ? error.message : '';
      setMessage({
        tone: 'err',
        text: text || (ar ? 'تعذّر التحقق من الرمز.' : 'The code could not be verified.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: 620, margin: '0 auto', padding: '20px 0', textAlign: 'left' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: DS.muted, letterSpacing: 1 }}>
            {ar ? 'مرحلة التسليم' : 'Carrier handoff'}
          </div>
          <h3 style={{ color: 'var(--foreground)', fontWeight: 800, margin: '4px 0 0' }}>
            {ar ? 'أطردة مُسندة إليك' : 'Parcels assigned to you'}
          </h3>
        </div>
        <button
          type="button"
          aria-label={ar ? 'تحديث القائمة' : 'Refresh list'}
          disabled={loading}
          onClick={() => { void load(); }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: r(10),
            border: `1px solid ${DS.border}`,
            background: 'var(--secondary)',
            color: 'var(--foreground)',
            cursor: loading ? 'wait' : 'pointer',
            fontFamily: DS.F,
            fontWeight: 700,
            fontSize: '0.78rem',
          }}
        >
          <RefreshCw size={14} />
          {ar ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      {!user?.id && (
        <div style={{ color: DS.sub, fontSize: '0.84rem' }}>
          {ar ? 'سجّل الدخول لرؤية أطردتك.' : 'Sign in to see your parcels.'}
        </div>
      )}

      {user?.id && activeRows.length === 0 && !loading && (
        <div
          style={{
            borderRadius: r(14),
            border: `1px solid ${DS.border}`,
            background: 'var(--secondary)',
            padding: '22px 18px',
            textAlign: 'center',
            color: DS.sub,
            fontSize: '0.84rem',
          }}
        >
          <PackageCheck size={26} style={{ marginBottom: 8 }} />
          <div>
            {ar
              ? 'لا توجد أطردة بانتظار التسليم حالياً.'
              : 'No parcels waiting for handoff right now.'}
          </div>
        </div>
      )}

      {activeRows.map(row => {
        const needsPickup = !row.pickupVerified;
        return (
          <div
            key={row.backendPackageId}
            style={{
              borderRadius: r(16),
              border: `1px solid ${needsPickup ? `${DS.gold}44` : `${DS.cyan}44`}`,
              background: 'var(--secondary)',
              padding: '16px 18px',
              marginBottom: 14,
              boxShadow: SH.sm,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <span style={{ color: 'var(--foreground)', fontWeight: 700, fontSize: '0.9rem' }}>
                {row.trackingId}
              </span>
              <span style={{ ...pill(needsPickup ? DS.gold : DS.cyan) }}>
                {ar ? statusLabelAr(row.status) : row.status.replace('_', ' ')}
              </span>
            </div>
            <div style={{ color: DS.sub, fontSize: '0.78rem', marginBottom: 6 }}>
              {row.from} → {row.to}
              {' · '}
              {ar ? 'المستلم' : 'Receiver'}: {row.receiverName || '—'}
            </div>
            <div style={{ color: DS.sub, fontSize: '0.78rem', marginBottom: 12 }}>
              {ar ? 'أجرة التوصيل' : 'Delivery fee'}: {row.feeJod.toFixed(2)} JOD
            </div>

            <label
              style={{
                display: 'block',
                color: DS.muted,
                fontSize: '0.7rem',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}
            >
              {needsPickup
                ? ar ? 'رمز الاستلام من المرسل' : 'Pickup code (from sender)'
                : ar ? 'رمز التسليم من المستلم' : 'Delivery code (from receiver)'}
            </label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                aria-label={needsPickup
                  ? ar ? 'رمز الاستلام' : 'Pickup code'
                  : ar ? 'رمز التسليم' : 'Delivery code'}
                placeholder="••••••"
                value={codeByPackage[row.backendPackageId] ?? ''}
                onChange={event => {
                  const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
                  setCodeByPackage(previous => ({
                    ...previous,
                    [row.backendPackageId]: digits,
                  }));
                }}
                style={{
                  width: 140,
                  padding: '12px 16px',
                  borderRadius: r(10),
                  border: `1px solid ${DS.border}`,
                  background: DS.card2,
                  color: 'var(--foreground)',
                  fontFamily: DS.F,
                  fontSize: '1.05rem',
                  letterSpacing: '0.3em',
                  textAlign: 'center',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                disabled={busyId === row.backendPackageId}
                onClick={() => {
                  void handleVerify(row, needsPickup ? 'pickup' : 'delivery');
                }}
                style={{
                  padding: '0 20px',
                  borderRadius: r(10),
                  border: 'none',
                  background: needsPickup ? DS.gradC : DS.gradG,
                  color: 'var(--foreground)',
                  fontWeight: 800,
                  fontFamily: DS.F,
                  fontSize: '0.82rem',
                  cursor: busyId === row.backendPackageId ? 'wait' : 'pointer',
                  opacity: busyId === row.backendPackageId ? 0.7 : 1,
                }}
              >
                {busyId === row.backendPackageId
                  ? ar ? 'جارٍ التحقق...' : 'Verifying...'
                  : needsPickup
                    ? ar ? 'تأكيد الاستلام' : 'Verify pickup'
                    : ar ? 'تأكيد التسليم' : 'Verify delivery'}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="url"
                aria-label={ar ? 'رابط صورة الإثبات (اختياري)' : 'Proof photo URL (optional)'}
                placeholder={ar ? 'رابط صورة الإثبات (اختياري)' : 'Proof photo URL (optional)'}
                value={photoByPackage[row.backendPackageId] ?? ''}
                onChange={event => {
                  const value = event.target.value;
                  setPhotoByPackage(previous => ({
                    ...previous,
                    [row.backendPackageId]: value,
                  }));
                }}
                style={{
                  flex: 1,
                  minWidth: 180,
                  boxSizing: 'border-box',
                  padding: '9px 12px',
                  borderRadius: r(10),
                  border: `1px solid ${DS.border}`,
                  background: DS.card2,
                  color: 'var(--foreground)',
                  fontFamily: DS.F,
                  fontSize: '0.8rem',
                  outline: 'none',
                }}
              />
              <label
                style={{
                  padding: '9px 12px',
                  borderRadius: r(10),
                  border: `1px solid ${DS.border}`,
                  background: 'var(--card)',
                  color: 'var(--foreground)',
                  fontFamily: DS.F,
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: uploadingId === row.backendPackageId ? 'wait' : 'pointer',
                }}
              >
                {uploadingId === row.backendPackageId
                  ? ar ? 'جارٍ الرفع...' : 'Uploading...'
                  : ar ? 'رفع صورة' : 'Upload photo'}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={event => {
                    const file = event.target.files?.[0] ?? null;
                    void handlePhotoUpload(row.backendPackageId, file);
                  }}
                />
              </label>
            </div>
          </div>
        );
      })}

      {message && (
        <div
          role="status"
          style={{
            marginTop: 12,
            padding: '12px 16px',
            borderRadius: r(12),
            border: `1px solid ${message.tone === 'ok' ? `${DS.green}55` : `${DS.red ?? '#ef4444'}55`}`,
            background: 'var(--card)',
            color: message.tone === 'ok' ? DS.green : 'var(--foreground)',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {message.text}
        </div>
      )}
    </div>
  );
}
