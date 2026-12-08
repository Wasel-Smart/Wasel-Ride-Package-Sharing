import type { Dispatch, SetStateAction } from 'react';
import { CheckCircle2, Shield } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { CITIES } from '../../../pages/waselCoreRideData';
import { DS, pill, r } from '../../../pages/waselServiceShared';
import { C,  SH  } from '../../../utils/wasel-ds';
import type { PackageRequest } from '../../../services/journeyLogistics';
import { calculatePackageQuote } from '../../../shared/pricing/priceCalculator';
import {
  PACKAGE_EXCELLENCE_POINTS_AR,
  PACKAGE_EXCELLENCE_POINTS,
  PACKAGE_SEND_STEPS_AR,
  PACKAGE_SEND_STEPS,
  PACKAGE_WEIGHT_OPTIONS,
} from '../packagesContent';
import { tx } from '../../../locales/tx';

type ComposerState = {
  from: string;
  to: string;
  weight: string;
  size?: 'small' | 'medium' | 'large' | 'xlarge';
  fragile?: boolean;
  declaredValue?: number;
  note: string;
  sent: boolean;
  trackingId: string;
  recipientName: string;
  recipientPhone: string;
};

type PackageSendPanelProps = {
  pkg: ComposerState;
  setPkg: Dispatch<SetStateAction<ComposerState>>;
  trackedPackage: PackageRequest | null;
  createError: string | null;
  busyState: 'idle' | 'creating' | 'tracking';
  matchingRideCount: number;
  recentPackages: PackageRequest[];
  onCreate: () => void;
  onReset: () => void;
  onOpenTracking: () => void;
  onOpenRecent: (item: PackageRequest) => void;
};

const CITY_LABELS_AR: Record<string, string> = {
  Amman: 'عمّان',
  Aqaba: 'العقبة',
  Irbid: 'إربد',
  Zarqa: 'الزرقاء',
  'Dead Sea': 'البحر الميت',
  Karak: 'الكرك',
  Madaba: 'مادبا',
  Petra: 'البتراء',
  Jerash: 'جرش',
  Mafraq: 'المفرق',
  Salt: import.meta.env.VITE_PACKAGE_SEND_SALT_LABEL || 'السلط',
};

function cityLabel(city: string, ar: boolean): string {
  return ar ? (CITY_LABELS_AR[city] ?? city) : city;
}

function weightLabel(weight: string, ar: boolean): string {
  return ar ? weight.replace('<1 kg', 'أقل من ١ كغ').replace(/kg/g, 'كغ') : weight;
}

export function PackageSendPanel({
  pkg,
  setPkg,
  trackedPackage,
  createError,
  busyState,
  matchingRideCount,
  recentPackages,
  onCreate,
  onReset,
  onOpenTracking,
  onOpenRecent,
}: PackageSendPanelProps) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const sendSteps = ar ? PACKAGE_SEND_STEPS_AR : PACKAGE_SEND_STEPS;
  const excellencePoints = ar ? PACKAGE_EXCELLENCE_POINTS_AR : PACKAGE_EXCELLENCE_POINTS;
  const weightKg = parseFloat(pkg.weight.match(/\d+(?:\.\d+)?/)?.[0] || '0.5');
  const estimatedQuote = calculatePackageQuote({
    originName: pkg.from,
    destinationName: pkg.to,
    weightKg,
    size: pkg.size ?? 'medium',
    fragile: Boolean(pkg.fragile),
    declaredValue: pkg.declaredValue ?? 0,
  });

  const errorDisplay = createError ? (
    <div
      style={{
        gridColumn: '1/-1',
        display: 'flex',
        gap: 10,
        alignItems: 'center',
        background: `${DS.gold}12`,
        border: `1px solid ${DS.gold}30`,
        borderRadius: r(14),
        padding: '12px 14px',
        color: 'var(--foreground)',
        fontSize: '0.84rem',
        marginBottom: 16,
      }}
    >
      <Shield size={16} color={DS.gold} />
      <span>{createError}</span>
    </div>
  ) : null;

  if (pkg.sent) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 0' }}>
        <div
          style={{
            width: 60,
            height: 60,
            borderRadius: r(16),
            margin: '0 auto 16px',
            display: 'grid',
            placeItems: 'center',
            background: C.greenDim,
            border: `1px solid ${DS.green}35`,
            color: DS.green,
          }}
        >
          <CheckCircle2 size={28} />
        </div>
        <h3 style={{ color: DS.green, fontWeight: 800, margin: '0 0 8px' }}>
          {tx('packageSendPanel.package_request_created')}
        </h3>
        <p style={{ color: DS.sub }}>
          {trackedPackage?.matchedRideId
            ? ar
              ? `تمت المطابقة مع مشوار متصل من ${cityLabel(pkg.from, ar)} إلى ${cityLabel(pkg.to, ar)}.`
              : `Matched to a connected ride from ${pkg.from} to ${pkg.to}.`
            : ar
              ? `نبحث عن أفضل مشوار متصل من ${cityLabel(pkg.from, ar)} إلى ${cityLabel(pkg.to, ar)}.`
              : `Searching for the best connected ride from ${pkg.from} to ${pkg.to}.`}
        </p>
        <div
          style={{
            margin: '20px auto',
            maxWidth: 360,
            background: 'var(--secondary)',
            borderRadius: r(16),
            padding: '16px 20px',
            border: `1px solid ${DS.border}`,
            boxShadow: SH.card,
          }}
        >
          <p style={{ color: DS.muted, fontSize: '0.75rem', marginBottom: 4 }}>
            {tx('packageSendPanel.tracking_id')}
          </p>
          <p style={{ color: DS.cyan, fontWeight: 800, fontSize: '1.2rem', letterSpacing: 0 }}>
            {pkg.trackingId}
          </p>
          <p style={{ color: DS.muted, fontSize: '0.75rem', margin: '14px 0 4px' }}>
            {ar ? 'رمز الاستلام (أعطه للسائق)' : 'Pickup code (give to driver)'}
          </p>
          <p
            style={{
              color: DS.gold,
              fontWeight: 800,
              fontSize: '1.4rem',
              letterSpacing: '0.18em',
            }}
          >
            {trackedPackage?.pickupCode || (ar ? 'بانتظار الإنشاء' : 'Pending creation')}
          </p>
          <p style={{ color: DS.muted, fontSize: '0.75rem', margin: '14px 0 4px' }}>
            {ar ? 'رمز التسليم (أعطه للمستلم)' : 'Delivery code (give to receiver)'}
          </p>
          <p
            style={{
              color: DS.cyan,
              fontWeight: 800,
              fontSize: '1.4rem',
              letterSpacing: '0.18em',
            }}
          >
            {trackedPackage?.deliveryCode || (ar ? 'بانتظار الإنشاء' : 'Pending creation')}
          </p>
          <p style={{ color: DS.sub, fontSize: '0.8rem', marginTop: 8 }}>
            {trackedPackage?.matchedDriver
              ? ar
                ? `تم التعيين إلى ${trackedPackage.matchedDriver}`
                : `Assigned to ${trackedPackage.matchedDriver}`
              : ar
                ? 'بانتظار تعيين المسار'
                : 'Waiting for route assignment'}
          </p>
          <p style={{ color: DS.muted, fontSize: '0.76rem', marginTop: 10 }}>
            {ar
              ? 'أعط رمز الاستلام للسائق عند الاستلام. أعط رمز التسليم للمستلم ليقدمه للسائق عند التسليم. الرموز تُعرض مرة واحدة فقط.'
              : 'Give the pickup code to the driver at collection. Give the delivery code to the receiver to present at handoff. Each code is shown only once.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={() => { void onOpenTracking(); }}
            style={{
              padding: '10px 24px',
              borderRadius: '99px',
              border: 'none',
              background: DS.gradC,
              color: 'var(--foreground)',
              cursor: 'pointer',
              fontFamily: DS.F,
              fontWeight: 700,
            }}
          >
            {tx('packageSendPanel.open_tracking')}
          </button>
          <button
            onClick={() => { void onReset(); }}
            style={{
              padding: '10px 24px',
              borderRadius: '99px',
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: DS.gold,
              cursor: 'pointer',
              fontFamily: DS.F,
              fontWeight: 700,
            }}
          >
            {tx('packageSendPanel.create_another')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pkg-send-layout"
      style={{
        display: 'grid',
        gap: 16,
        gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
      }}
    >
      <div className="pkg-form-grid" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <h3 style={{ color: 'var(--foreground)', fontWeight: 800, gridColumn: '1/-1', margin: '0 0 4px' }}>
          {tx('packageSendPanel.send_through_the_shared_network')}
        </h3>
        {[
          { l: ar ? 'من' : 'From', k: 'from' as const },
          { l: ar ? 'إلى' : 'To', k: 'to' as const },
        ].map(field => (
          <div key={field.l}>
            <label
              htmlFor={`package-${field.k}`}
              style={{
                display: 'block',
                color: DS.muted,
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: 0,
                textTransform: 'uppercase',
                marginBottom: 6,
              }}
            >
              {field.l}
            </label>
            <select
              id={`package-${field.k}`}
              value={pkg[field.k]}
              onChange={event =>
                setPkg(previous => ({ ...previous, [field.k]: event.target.value }))
              }
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: r(10),
                border: `1px solid ${DS.border}`,
                background: DS.card2,
                color: 'var(--foreground)',
                fontFamily: DS.F,
                fontSize: '0.9rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {CITIES.map(city => (
                <option key={city} value={city} style={{ background: DS.card }}>
                  {cityLabel(city, ar)}
                </option>
              ))}
            </select>
          </div>
        ))}
        <div>
          <label
            htmlFor="package-weight"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {tx('packageSendPanel.weight')}
          </label>
          <select
            id="package-weight"
            value={pkg.weight}
            onChange={event => setPkg(previous => ({ ...previous, weight: event.target.value }))}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            {PACKAGE_WEIGHT_OPTIONS.map(weight => (
              <option key={weight} value={weight} style={{ background: DS.card }}>
                {weightLabel(weight, ar)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="package-recipient-name"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {tx('packageSendPanel.recipient')}
          </label>
          <input
            id="package-recipient-name"
            data-testid="package-recipient-name"
            placeholder={tx('packageSendPanel.full_recipient_name')}
            value={pkg.recipientName}
            onChange={event =>
              setPkg(previous => ({ ...previous, recipientName: event.target.value }))
            }
            onFocus={event => { event.currentTarget.style.border = `1px solid var(--primary)`; event.currentTarget.style.outline = `2px solid rgba(0,229,255,0.3)`; }}
            onBlur={event => { event.currentTarget.style.border = `1px solid ${!pkg.recipientName.trim() ? C.error : DS.border}`; event.currentTarget.style.outline = 'none'; }}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
        <div>
          <label
            htmlFor="package-recipient-phone"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {tx('profile.phone')}
          </label>
          <input
            id="package-recipient-phone"
            data-testid="package-recipient-phone"
            placeholder={tx('packageSendPanel.recipient_phone')}
            value={pkg.recipientPhone}
            onChange={event =>
              setPkg(previous => ({ ...previous, recipientPhone: event.target.value }))
            }
            onFocus={event => { event.currentTarget.style.border = `1px solid var(--primary)`; event.currentTarget.style.outline = `2px solid rgba(0,229,255,0.3)`; }}
            onBlur={event => { event.currentTarget.style.border = `1px solid ${DS.border}`; event.currentTarget.style.outline = 'none'; }}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
        <div>
          <label
            htmlFor="package-note"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {tx('packageSendPanel.note')}
          </label>
          <input
            id="package-note"
            placeholder={tx('packageSendPanel.fragile_or_handling_notes')}
            value={pkg.note}
            onChange={event => setPkg(previous => ({ ...previous, note: event.target.value }))}
            onFocus={event => { event.currentTarget.style.border = `1px solid var(--primary)`; event.currentTarget.style.outline = `2px solid rgba(0,229,255,0.3)`; }}
            onBlur={event => { event.currentTarget.style.border = `1px solid ${DS.border}`; event.currentTarget.style.outline = 'none'; }}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
        <div>
          <label
            htmlFor="package-size"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {ar ? 'حجم الطرد' : 'Parcel size'}
          </label>
          <select
            id="package-size"
            value={pkg.size ?? 'medium'}
            onChange={event =>
              setPkg(previous => ({
                ...previous,
                size: event.target.value as 'small' | 'medium' | 'large' | 'xlarge',
              }))
            }
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="small">{ar ? 'صغير' : 'Small'}</option>
            <option value="medium">{ar ? 'متوسط' : 'Medium'}</option>
            <option value="large">{ar ? 'كبير' : 'Large'}</option>
            <option value="xlarge">{ar ? 'كبير جداً' : 'Extra large'}</option>
          </select>
        </div>
        <div>
          <label
            htmlFor="package-declared-value"
            style={{
              display: 'block',
              color: DS.muted,
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: 0,
              textTransform: 'uppercase',
              marginBottom: 6,
            }}
          >
            {ar ? 'القيمة المصرح بها (د.أ)' : 'Declared value (JOD)'}
          </label>
          <input
            id="package-declared-value"
            type="number"
            min={0}
            max={10000}
            value={pkg.declaredValue ?? 0}
            onChange={event =>
              setPkg(previous => ({ ...previous, declaredValue: Math.max(0, Number(event.target.value) || 0) }))
            }
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: r(10),
              border: `1px solid ${DS.border}`,
              background: DS.card2,
              color: 'var(--foreground)',
              fontFamily: DS.F,
              fontSize: '0.9rem',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
        <div style={{ gridColumn: '1/-1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--foreground)', fontSize: '0.84rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(pkg.fragile)}
              onChange={event => setPkg(previous => ({ ...previous, fragile: event.target.checked }))}
            />
            {ar ? 'طرد قابل للكسر (+1.00 د.أ)' : 'Fragile handling (+1.00 JOD)'}
          </label>
          <span style={{ color: DS.cyan, fontWeight: 800, fontSize: '0.88rem' }}>
            {ar ? `التكلفة التقديرية: ${estimatedQuote.price.toFixed(2)} د.أ` : `Estimated fee: ${estimatedQuote.price.toFixed(2)} JOD`}
          </span>
        </div>
        <div
          style={{
            gridColumn: '1/-1',
            background: 'var(--secondary)',
            borderRadius: r(14),
            padding: '16px 18px',
            border: `1px solid ${DS.border}`,
          }}
        >
          <div style={{ color: 'var(--foreground)', fontWeight: 800, marginBottom: 6 }}>
            {tx('packageSendPanel.connected_flow')}
          </div>
          <div style={{ color: DS.sub, fontSize: '0.82rem', lineHeight: 1.6 }}>
            {tx(
              'packageSendPanel.every_package_request_checks_live_posted_rides_first_if_a_matching_ride_accepts_parcels_the_request_attaches_to_that_route_and_tracking_starts_from_the_same_network',
            )}
          </div>
        </div>
        <div
          style={{
            gridColumn: '1/-1',
            display: 'grid',
            gap: 10,
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          }}
          className="pkg-steps-grid"
        >
          {sendSteps.map(item => (
            <div
              key={item.title}
              style={{
                borderRadius: r(12),
                border: `1px solid ${DS.border}`,
                padding: '12px 13px',
                background: 'var(--secondary)',
              }}
            >
              <div style={{ color: 'var(--foreground)', fontSize: '0.82rem', fontWeight: 700 }}>
                {item.title}
              </div>
              <div style={{ color: DS.muted, fontSize: '0.74rem', marginTop: 4, lineHeight: 1.5 }}>
                {item.desc}
              </div>
            </div>
          ))}
        </div>
        {errorDisplay}
        <button
          data-testid="package-create-request"
          disabled={busyState === 'creating'}
          onClick={() => { void onCreate(); }}
          style={{
            gridColumn: '1/-1',
            height: 52,
            borderRadius: r(14),
            border: 'none',
            background: DS.gradG,
            color: 'var(--foreground)',
            fontWeight: 800,
            fontFamily: DS.F,
            fontSize: '0.95rem',
            cursor: busyState === 'creating' ? 'wait' : 'pointer',
            opacity: busyState === 'creating' ? 0.75 : 1,
            boxShadow: `0 4px 20px ${DS.gold}30`,
          }}
        >
          {busyState === 'creating'
            ? ar
              ? 'جاري إنشاء طلب الطرد...'
              : 'Creating package request...'
            : ar
              ? 'أنشئ طلب طرد متصل'
              : 'Create connected package request'}
        </button>
      </div>

      <div style={{ display: 'grid', gap: 14 }}>
        <div
          style={{
            background: 'var(--secondary)',
            borderRadius: r(16),
            padding: '18px 18px 16px',
            border: `1px solid ${DS.border}`,
            boxShadow: SH.card,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 12,
            }}
          >
            <div>
              <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.95rem' }}>
                {tx('packageSendPanel.route_readiness')}
              </div>
              <div style={{ color: DS.muted, fontSize: '0.76rem', marginTop: 4 }}>
                {tx('packageSendPanel.live_visibility_for')}
                {cityLabel(pkg.from, ar)} {tx('packageSendPanel.to')}
                {cityLabel(pkg.to, ar)}
              </div>
            </div>
            <span style={{ ...pill(matchingRideCount > 0 ? DS.green : DS.gold) }}>
              {matchingRideCount > 0
                ? ar
                  ? `${matchingRideCount} رحلات مباشرة`
                  : `${matchingRideCount} rides live`
                : ar
                  ? 'وضع الانتظار'
                  : 'Standby mode'}
            </span>
          </div>
          <div style={{ color: DS.sub, fontSize: '0.82rem', lineHeight: 1.6 }}>
            {matchingRideCount > 0
              ? ar
                ? 'هذا الممر فيه رحلات جاهزة للطرود، لذلك المطابقة غالباً فورية أو قريبة من الفورية.'
                : 'This corridor already has package-ready rides, so matching should be immediate or near-immediate.'
              : ar
                ? 'لا توجد رحلة جاهزة للطرود على هذا المسار حالياً. سننشئ الطلب ونبقيه بالطابور لأقرب كابتن مطابق.'
                : 'No package-ready ride is live for this route yet. We will still create the request and keep it queued for the next matching captain.'}
          </div>
        </div>
        <div
          style={{
            background: 'var(--secondary)',
            borderRadius: r(16),
            padding: '18px 18px 16px',
            border: `1px solid ${DS.border}`,
            boxShadow: SH.card,
          }}
        >
          <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.95rem', marginBottom: 12 }}>
            {tx('packageSendPanel.what_great_looks_like')}
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {excellencePoints.map(item => (
              <div
                key={item.title}
                style={{
                  borderRadius: r(12),
                  border: `1px solid ${DS.border}`,
                  padding: '12px 13px',
                  background: 'var(--secondary)',
                }}
              >
                <div style={{ color: 'var(--foreground)', fontSize: '0.84rem', fontWeight: 700 }}>
                  {item.title}
                </div>
                <div style={{ color: DS.muted, fontSize: '0.75rem', marginTop: 4 }}>
                  {item.desc}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div
          style={{
            background: 'var(--secondary)',
            borderRadius: r(16),
            padding: '18px 18px 16px',
            border: `1px solid ${DS.border}`,
            boxShadow: SH.card,
          }}
        >
          <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.95rem', marginBottom: 10 }}>
            {tx('packageSendPanel.recent_requests')}
          </div>
          {recentPackages.length > 0 ? (
            <div style={{ display: 'grid', gap: 10 }}>
              {recentPackages.map(item => (
                <button
                  key={item.trackingId}
                  onClick={() => { void onOpenRecent(item); }}
                  style={{
                    textAlign: 'left',
                    borderRadius: r(12),
                    border: `1px solid ${DS.border}`,
                    padding: '12px 13px',
                    background: 'var(--secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ color: 'var(--foreground)', fontWeight: 700, fontSize: '0.82rem' }}>
                      {cityLabel(item.from, ar)} {tx('packageSendPanel.to_2')}
                      {cityLabel(item.to, ar)}
                    </span>
                    <span style={{ ...pill(item.matchedRideId ? DS.green : DS.gold) }}>
                      {item.trackingId}
                    </span>
                  </div>
                  <div style={{ color: DS.muted, fontSize: '0.74rem', marginTop: 6 }}>
                    {item.matchedRideId
                      ? ar
                        ? `تم التعيين إلى ${item.matchedDriver || 'كابتن متصل'}`
                        : `Assigned to ${item.matchedDriver || 'connected captain'}`
                      : ar
                        ? 'بانتظار تعيين المسار'
                        : 'Waiting for route assignment'}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div style={{ color: DS.muted, fontSize: '0.8rem' }}>
              {tx(
                'packageSendPanel.your_recent_package_requests_appear_here_for_one_click_tracking',
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

