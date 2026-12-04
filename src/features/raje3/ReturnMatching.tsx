/**
 * Wasel Raje3 Returns
 * Connected to the shared ride/package network.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, CheckCircle2, QrCode, RefreshCw, Search, Star } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { C,  F, FM, R, SH  } from '../../utils/wasel-ds'
import { GRAD_HERO } from '../../utils/wasel-ds';;
import {
  createConnectedPackage,
  getConnectedRides,
  type PackageRequest,
} from '../../services/journeyLogistics';

const D = {
  bg: 'var(--background)',
  card: 'var(--card)',
  card2: 'var(--muted)',
  border: 'var(--border)',
  gold: C.gold,
  cyan: 'var(--primary)',
  green: C.green,
  text: 'var(--foreground)',
  sub: 'var(--foreground)',
  muted: 'var(--muted-foreground)',
  F,
  MONO: FM,
} as const;

const RETAILERS = [
  { id: 'noon',     name: 'Noon',       nameAr: 'نون',       logo: 'N', color: '#FFEE00' },
  { id: 'amazon',   name: 'Amazon.jo',  nameAr: 'أمازون',    logo: 'A', color: '#FF9900' },
  { id: 'namshi',   name: 'Namshi',     nameAr: 'نمشي',      logo: 'N', color: '#E91E8C' },
  { id: 'markavip', name: 'MarkaVIP',   nameAr: 'ماركة VIP', logo: 'M', color: '#8B5CF6' },
  { id: 'other',    name: 'Other',      nameAr: 'أخرى',      logo: '+', color: D.gold },
];

const RETURN_REASONS = [
  { id: 'wrong_size',    label: 'Wrong size',      labelAr: 'مقاس خاطئ' },
  { id: 'damaged',       label: 'Item damaged',    labelAr: 'المنتج تالف' },
  { id: 'not_match',     label: 'Not as shown',    labelAr: 'لا يطابق الصورة' },
  { id: 'changed_mind',  label: 'Changed mind',    labelAr: 'بدّلت رأيي' },
  { id: 'late_delivery', label: 'Late delivery',   labelAr: 'التوصيل تأخر' },
];

function inferWeight(size: 'small' | 'medium' | 'large') {
  if (size === 'large') {return '7 kg';}
  if (size === 'medium') {return '3 kg';}
  return '<1 kg';
}

export function ReturnMatching() {
  const { language, t } = useLanguage();
  const isRTL = language === 'ar';
  const nav = useIframeSafeNavigate();

  const [step, setStep] = useState(0);
  const [retailer, setRetailer] = useState('');
  const [orderId, setOrderId] = useState('');
  const [item, setItem] = useState('');
  const [size, setSize] = useState<'small' | 'medium' | 'large'>('small');
  const [reason, setReason] = useState('');
  const [searching, setSearching] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdReturn, setCreatedReturn] = useState<PackageRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped whenever the connected-ride list is (re)read, so the match count and
  // the match list recompute instead of staying frozen at first mount.
  const [ridesVersion, setRidesVersion] = useState(0);

  const matches = useMemo(
    () =>
      getConnectedRides()
        .filter(ride => ride.acceptsPackages && ride.to === 'Amman')
        .map(ride => ({
          id: ride.id,
          driverName: ride.carModel ? `${ride.carModel.split(' ')[0]} Captain` : 'Wasel Captain',
          rating: 4.8,
          trips: 12,
          departureTime: `${ride.date} · ${ride.time || 'Flexible'}`,
          fromCity: ride.from,
          toCity: ride.to,
          priceJOD: ride.price,
        })),
    [ridesVersion],
  );

  const refreshRides = useCallback(() => {
    setRidesVersion(version => version + 1);
  }, []);

  useEffect(() => {
    // Re-read the live ride list when the tab regains focus so the "rides
    // available right now" count reflects rides posted after mount.
    const onFocus = () => refreshRides();
    window.addEventListener('focus', onFocus);
    refreshRides();
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshRides]);

  const selectedTrip = matches.find(match => match.id === selectedMatch) ?? null;
  const selectedRetailer = RETAILERS.find(item => item.id === retailer) ?? null;
  const selectedReason = RETURN_REASONS.find(item => item.id === reason) ?? null;

  const searchMatches = async () => {
    setSearching(true);
    setError(null);
    try {
      // Yield a frame so the "Finding rides…" state actually paints, then read
      // the live ride list so the count and match list are current.
      await new Promise<void>(resolve => {
        window.setTimeout(resolve, 350);
      });
      refreshRides();
      setStep(2);
    } catch {
      setError('Ride search failed. Please try again.');
    } finally {
      setSearching(false);
    }
  };

  const confirmReturn = async () => {
    setCreating(true);
    setError(null);
    try {
      const created = await createConnectedPackage({
        from: selectedTrip?.fromCity ?? 'Aqaba',
        to: 'Amman',
        weight: inferWeight(size),
        note: [orderId && `Order ${orderId}`, item, reason].filter(Boolean).join(' · '),
        packageType: 'return',
        // Honour the ride the user actually picked. createConnectedPackage
        // attaches this exact ride when it is live and package-ready on the
        // corridor; when the service cannot honour it the returned record
        // reflects what really happened and we surface that below.
        rideId: selectedTrip?.id,
      });
      setCreatedReturn(created);
      refreshRides();
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create return request.');
    } finally {
      setCreating(false);
    }
  };

  // The service attaches the requested ride when it can. If it could not and
  // the parcel landed on a different ride (or stayed queued), say so instead
  // of implying the user's selection was honoured.
  const attachedToRequestedRide =
    !selectedTrip ||
    createdReturn?.matchedRideId === undefined ||
    createdReturn.matchedRideId === selectedTrip.id;
  const requestedRideNotHonoured = !attachedToRequestedRide;;

  const stageLabels = ['Retailer', 'Details', 'Match', 'Track'];
  const liveLane = selectedTrip
    ? `${selectedTrip.fromCity} → ${selectedTrip.toCity}`
    : 'Aqaba → Amman';
  const railLines = [
    selectedRetailer
      ? `${selectedRetailer.name} • ${orderId || 'Order ID pending'}`
      : 'Retailer not selected',
    item ? `${item} • ${inferWeight(size)}` : `Package size ${size}`,
    selectedReason?.label ?? 'Return reason pending',
  ];

  return (
    <div
      style={{
        minHeight: 'var(--app-min-height)',
        background: D.bg,
        fontFamily: D.F,
        color: D.text,
        padding: '28px 16px 80px',
      }}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <div
          style={{
            background: GRAD_HERO,
            borderRadius: R.xxl,
            padding: '26px 28px',
            marginBottom: 18,
            border: `1px solid ${'var(--border)'}`,
            boxShadow: SH.lg,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div
                style={{
                  color: D.cyan,
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                }}
              >
                {t('returnMatching.round_trip_return_lane')}
              </div>
              <h1
                style={{
                  fontSize: '2rem',
                  fontWeight: 800,
                  letterSpacing: '-0.03em',
                  margin: '8px 0 6px',
                }}
              >
                {t('returnMatching.raje3_round_trip')}
              </h1>
              <p style={{ fontSize: '0.82rem', color: D.sub, margin: 0, lineHeight: 1.55 }}>
                {t(
                  'returnMatching.build_the_return_match_it_to_a_live_ride_into_amman_and_keep_one_tracking_id',
                )}
              </p>
            </div>
            <div
              style={{
                background: 'var(--secondary)',
                border: `1px solid ${D.border}`,
                borderRadius: R.xl,
                padding: '14px 16px',
                minWidth: 220,
              }}
            >
              <div style={{ color: D.gold, fontSize: '0.72rem', fontWeight: 800 }}>
                {t('returnMatching.live_lane')}
              </div>
              <div style={{ color: D.text, fontSize: '1rem', fontWeight: 800, marginTop: 6 }}>
                {liveLane}
              </div>
              <div style={{ color: D.muted, fontSize: '0.74rem', marginTop: 6 }}>
                {matches.length} {t('returnMatching.package_ready_rides_available_right_now')}
              </div>
            </div>
          </div>
        </div>

        <div
          className="sp-2col"
          style={{
            display: 'grid',
            gridTemplateColumns: '1.08fr 0.92fr',
            gap: 18,
            alignItems: 'start',
          }}
        >
          <div
            style={{
              background: D.card,
              border: `1px solid ${D.border}`,
              borderRadius: 22,
              padding: '22px',
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 10,
                marginBottom: 20,
              }}
            >
              {stageLabels.map((label, index) => {
                const active = step === index;
                const complete = step > index || (index === 3 && createdReturn);
                return (
                  <div
                    key={label}
                    style={{
                      borderRadius: 14,
                      padding: '12px 12px 10px',
                      border: `1px solid ${active ? `${D.gold}55` : D.border}`,
                      background: active ? `${D.gold}10` : D.card2,
                    }}
                  >
                    <div
                      style={{
                        color: complete ? D.green : active ? D.gold : D.muted,
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {complete ? 'Live' : `Step ${index + 1}`}
                    </div>
                    <div
                      style={{ color: D.text, fontSize: '0.8rem', fontWeight: 800, marginTop: 6 }}
                    >
                      {label}
                    </div>
                  </div>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              {step === 0 && (
                <motion.div
                  key="s0"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <h2 style={{ fontSize: '1.12rem', fontWeight: 800, margin: '0 0 18px' }}>
                    {t('returnMatching.select_retailer')}
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))',
                      gap: 10,
                      marginBottom: 18,
                    }}
                  >
                    {RETAILERS.map(retailerItem => (
                      <motion.button
                        key={retailerItem.id}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => { void setRetailer(retailerItem.id); }}
                        style={{
                          background:
                            retailer === retailerItem.id ? `${retailerItem.color}12` : D.card2,
                          border: `1px solid ${retailer === retailerItem.id ? `${retailerItem.color}55` : D.border}`,
                          borderRadius: R.lg,
                          padding: '16px 14px',
                          cursor: 'pointer',
                          color: D.text,
                          textAlign: 'left',
                        }}
                      >
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 12,
                            background: 'var(--secondary)',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            marginBottom: 10,
                          }}
                        >
                          {retailerItem.logo}
                        </div>
                        <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                          {isRTL ? (retailerItem.nameAr ?? retailerItem.name) : retailerItem.name}
                        </div>
                      </motion.button>
                    ))}
                  </div>
                  <div style={{ marginBottom: 18 }}>
                    <label
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        color: D.sub,
                        display: 'block',
                        marginBottom: 8,
                      }}
                    >
                      {t('returnMatching.order_id')}
                    </label>
                    <input
                      value={orderId}
                      onChange={event => setOrderId(event.target.value)}
                      placeholder={t('returnMatching.noon_2026_xxxxxx')}
                      style={{
                        width: '100%',
                        background: D.card2,
                        border: `1px solid ${D.border}`,
                        borderRadius: 12,
                        color: D.text,
                        fontSize: '0.9rem',
                        fontFamily: D.F,
                        padding: '12px 14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                  <button
                    onClick={() => retailer && setStep(1)}
                    disabled={!retailer}
                    style={{
                      width: '100%',
                      height: 50,
                      borderRadius: 14,
                      border: 'none',
                      background: retailer
                        ? `linear-gradient(135deg,${D.gold},${C.orange})`
                        : 'var(--secondary)',
                      color: retailer ? 'var(--background)' : D.muted,
                      fontWeight: 800,
                      fontSize: '0.92rem',
                      fontFamily: D.F,
                      cursor: retailer ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {t('returnMatching.continue_to_return_details')}
                  </button>
                </motion.div>
              )}

              {step === 1 && (
                <motion.div
                  key="s1"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <h2 style={{ fontSize: '1.12rem', fontWeight: 800, margin: '0 0 18px' }}>
                    {t('returnMatching.return_details')}
                  </h2>
                  <div style={{ display: 'grid', gap: 14, marginBottom: 20 }}>
                    <div>
                      <label
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          color: D.sub,
                          display: 'block',
                          marginBottom: 8,
                        }}
                      >
                        {t('returnMatching.item_description')}
                      </label>
                      <input
                        value={item}
                        onChange={event => setItem(event.target.value)}
                        placeholder={t('returnMatching.white_sneakers_size_42')}
                        style={{
                          width: '100%',
                          background: D.card2,
                          border: `1px solid ${D.border}`,
                          borderRadius: 12,
                          color: D.text,
                          fontSize: '0.9rem',
                          fontFamily: D.F,
                          padding: '12px 14px',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          color: D.sub,
                          display: 'block',
                          marginBottom: 8,
                        }}
                      >
                        {t('returnMatching.package_size')}
                      </label>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                          gap: 8,
                        }}
                      >
                        {(['small', 'medium', 'large'] as const).map(option => (
                          <button
                            key={option}
                            onClick={() => { void setSize(option); }}
                            style={{
                              height: 42,
                              borderRadius: 12,
                              border: `1px solid ${size === option ? `${D.gold}55` : D.border}`,
                              background: size === option ? `${D.gold}12` : D.card2,
                              color: size === option ? D.gold : D.sub,
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          color: D.sub,
                          display: 'block',
                          marginBottom: 8,
                        }}
                      >
                        {t('returnMatching.return_reason')}
                      </label>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {RETURN_REASONS.map(reasonItem => (
                          <button
                            key={reasonItem.id}
                            onClick={() => { void setReason(reasonItem.id); }}
                            style={{
                              padding: '12px 14px',
                              borderRadius: 12,
                              border: `1px solid ${reason === reasonItem.id ? `${D.gold}55` : D.border}`,
                              background: reason === reasonItem.id ? `${D.gold}12` : D.card2,
                              color: reason === reasonItem.id ? D.gold : D.sub,
                              fontWeight: 800,
                              cursor: 'pointer',
                              textAlign: 'left',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                            }}
                          >
                            {reason === reasonItem.id ? (
                              <Check size={15} />
                            ) : (
                              <div style={{ width: 15 }} />
                            )}
                            {isRTL ? (reasonItem.labelAr ?? reasonItem.label) : reasonItem.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 8 }}>
                    <button
                      onClick={() => { void setStep(0); }}
                      style={{
                        height: 48,
                        borderRadius: 12,
                        border: `1px solid ${D.border}`,
                        background: 'transparent',
                        color: D.sub,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t('common.back')}
                    </button>
                    <button
                      onClick={() => {
                        if (item && reason) {void searchMatches();}
                      }}
                      disabled={!item || !reason || searching}
                      style={{
                        height: 48,
                        borderRadius: R.md,
                        border: 'none',
                        background:
                          item && reason
                            ? `linear-gradient(135deg,${D.gold},${C.orange})`
                            : 'var(--secondary)',
                        color: item && reason ? 'var(--background)' : D.muted,
                        fontWeight: 800,
                        cursor: item && reason ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                      }}
                    >
                      {searching ? (
                        <>
                          <RefreshCw size={15} style={{ animation: 'spin 1s linear infinite' }} />
                          {t('returnMatching.finding_rides')}
                        </>
                      ) : (
                        <>
                          <Search size={15} />
                          {t('returnMatching.find_matching_rides')}
                        </>
                      )}
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="s2"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <h2 style={{ fontSize: '1.12rem', fontWeight: 800, margin: '0 0 8px' }}>
                    {t('returnMatching.match_a_return_ride')}
                  </h2>
                  <p style={{ fontSize: '0.78rem', color: D.muted, margin: '0 0 18px' }}>
                    {matches.length > 0
                      ? `${matches.length} package-ready rides are open into Amman right now.`
                      : 'No live ride is open right now. You can still create the return and keep it searching.'}
                  </p>

                  {matches.length > 0 ? (
                    <div style={{ display: 'grid', gap: 10, marginBottom: 18 }}>
                      {matches.map(match => (
                        <button
                          key={match.id}
                          onClick={() => { void setSelectedMatch(match.id); }}
                          style={{
                            background: selectedMatch === match.id ? `${D.gold}10` : D.card2,
                            border: `1px solid ${selectedMatch === match.id ? `${D.gold}55` : D.border}`,
                            borderRadius: 16,
                            padding: '16px 18px',
                            cursor: 'pointer',
                            textAlign: 'left',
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
                            <div>
                              <div style={{ fontSize: '0.9rem', fontWeight: 800, color: D.text }}>
                                {match.driverName}
                              </div>
                              <div
                                style={{
                                  display: 'flex',
                                  gap: 8,
                                  alignItems: 'center',
                                  marginTop: 6,
                                  color: D.sub,
                                  fontSize: '0.74rem',
                                }}
                              >
                                <Star size={11} color={D.gold} fill={D.gold} />
                                <span>{match.rating}</span>
                                <span>
                                  · {match.trips} {t('returnMatching.trips')}
                                </span>
                              </div>
                              <div style={{ color: D.muted, fontSize: '0.74rem', marginTop: 8 }}>
                                {match.fromCity} → {match.toCity} · {match.departureTime}
                              </div>
                            </div>
                            <div style={{ color: D.gold, fontFamily: D.MONO, fontWeight: 800 }}>
                              JOD {match.priceJOD.toFixed(1)}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        gap: 10,
                        alignItems: 'center',
                        background: `${D.gold}12`,
                        border: `1px solid ${D.gold}30`,
                        borderRadius: 14,
                        padding: '12px 14px',
                        marginBottom: 18,
                        color: D.text,
                        fontSize: '0.82rem',
                      }}
                    >
                      <AlertCircle size={16} color={D.gold} />
                      <span>
                        {t(
                          'returnMatching.the_return_will_stay_in_searching_mode_until_a_matching_ride_appears',
                        )}
                      </span>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 8 }}>
                    <button
                      onClick={() => { void setStep(1); }}
                      style={{
                        height: 48,
                        borderRadius: 12,
                        border: `1px solid ${D.border}`,
                        background: 'transparent',
                        color: D.sub,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t('common.back')}
                    </button>
                    <button
                      onClick={() => void confirmReturn()}
                      disabled={creating || (matches.length > 0 && !selectedMatch)}
                      style={{
                        height: 48,
                        borderRadius: R.md,
                        border: 'none',
                        background:
                          !creating && (matches.length === 0 || selectedMatch)
                            ? `linear-gradient(135deg,${D.gold},${C.orange})`
                            : 'var(--secondary)',
                        color:
                          !creating && (matches.length === 0 || selectedMatch) ? 'var(--background)' : D.muted,
                        fontWeight: 800,
                        cursor:
                          !creating && (matches.length === 0 || selectedMatch)
                            ? 'pointer'
                            : 'not-allowed',
                      }}
                    >
                      {creating ? 'Creating return' : 'Create return'}
                    </button>
                  </div>
                  {error ? (
                    <div style={{ marginTop: 14, color: 'var(--destructive)', fontSize: '0.8rem' }}>{error}</div>
                  ) : null}
                </motion.div>
              )}

              {step === 3 && createdReturn && (
                <motion.div
                  key="done"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                >
                  <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
                    <div
                      style={{
                        width: 72,
                        height: 72,
                        borderRadius: '50%',
                        background: C.greenDim,
                        border: `2px solid ${D.green}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 16px',
                      }}
                    >
                      <CheckCircle2 size={34} color={D.green} />
                    </div>
                    <h2 style={{ fontSize: '1.36rem', fontWeight: 800, color: D.green, margin: 0 }}>
                      {t('returnMatching.return_is_live')}
                    </h2>
                    <p
                      style={{
                        fontSize: '0.8rem',
                        color: D.muted,
                        margin: '10px 0 22px',
                        lineHeight: 1.65,
                      }}
                    >
                      {createdReturn.matchedRideId
                        ? requestedRideNotHonoured
                          ? isRTL
                            ? `تم ربط الطلب برحلة أخرى (${createdReturn.matchedDriver ?? 'كابتن متصل'}) لأن الرحلة المختارة لم تعد متاحة.`
                            : `The service attached this return to a different live ride (${createdReturn.matchedDriver ?? 'a connected captain'}) because the ride you selected was no longer available.`
                          : `Matched to ${createdReturn.matchedDriver ?? 'a Wasel captain'} on the ride you selected.`
                        : isRTL
                          ? 'أُنشئ الطلب في وضع البحث. سيبقى ظاهراً حتى تلتقطه رحلة مباشرة.'
                          : 'Created in searching mode. It will stay visible until a live route picks it up.'}
                    </p>
                    <div
                      style={{
                        background: D.card2,
                        border: `1px solid ${D.gold}30`,
                        borderRadius: 18,
                        padding: '22px',
                        marginBottom: 18,
                        display: 'inline-block',
                      }}
                    >
                      <div
                        style={{
                          width: 116,
                          height: 116,
                          background: `linear-gradient(135deg,${C.goldDim},${C.cyanDim})`,
                          border: `2px solid ${D.gold}40`,
                          borderRadius: R.lg,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          margin: '0 auto 10px',
                        }}
                      >
                        <QrCode size={54} color={D.gold} />
                      </div>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          fontFamily: D.MONO,
                          color: D.gold,
                          letterSpacing: '0.12em',
                        }}
                      >
                        {createdReturn.trackingId}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <button
                        onClick={() => {
                          setStep(0);
                          setRetailer('');
                          setOrderId('');
                          setItem('');
                          setSize('small');
                          setReason('');
                          setSelectedMatch('');
                          setCreatedReturn(null);
                        }}
                        style={{
                          height: 44,
                          borderRadius: R.md,
                          border: `1px solid ${D.border}`,
                          background: D.card2,
                          color: D.sub,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {t('returnMatching.new_return')}
                      </button>
                      <button
                        onClick={() => { nav('/app/packages'); }}
                        style={{
                          height: 44,
                          borderRadius: 12,
                          border: 'none',
                          background: `linear-gradient(135deg,${D.gold},${C.orange})`,
                          color: 'var(--background)',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {t('returnMatching.open_tracking')}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div style={{ display: 'grid', gap: 16 }}>
            <div
              style={{
                background: `linear-gradient(135deg, ${C.goldDim}, ${'var(--card)'} 68%, ${C.cyanDim})`,
                borderRadius: R.xxl,
                padding: '20px',
                border: `1px solid ${D.border}`,
              }}
            >
              <div
                style={{
                  color: D.gold,
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                }}
              >
                {t('returnMatching.return_state')}
              </div>
              <h2
                style={{ color: D.text, fontSize: '1.4rem', fontWeight: 800, margin: '8px 0 10px' }}
              >
                {createdReturn ? 'Tracking live' : step >= 2 ? 'Matching now' : 'Building return'}
              </h2>
              <div style={{ display: 'grid', gap: 10 }}>
                {railLines.map(line => (
                  <div
                    key={line}
                    style={{
                      background: 'var(--secondary)',
                      borderRadius: R.lg,
                      border: `1px solid ${D.border}`,
                      padding: '12px 14px',
                      color: D.text,
                      fontSize: '0.8rem',
                      lineHeight: 1.5,
                    }}
                  >
                    {line}
                  </div>
                ))}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 10,
                  marginTop: 14,
                }}
              >
                {[
                  { label: 'Size', value: size },
                  { label: 'Lane', value: liveLane.replace(' → ', '-') },
                  {
                    label: 'Mode',
                    value: selectedTrip ? 'Matched' : step >= 2 ? 'Searching' : 'Draft',
                  },
                ].map(item => (
                  <div
                    key={item.label}
                    style={{
                      background: 'var(--secondary)',
                      borderRadius: R.lg,
                      border: `1px solid ${D.border}`,
                      padding: '12px 12px 10px',
                    }}
                  >
                    <div
                      style={{
                        color: D.muted,
                        fontSize: '0.66rem',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                      }}
                    >
                      {item.label}
                    </div>
                    <div
                      style={{ color: D.text, fontSize: '0.78rem', fontWeight: 800, marginTop: 6 }}
                    >
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                background: D.card,
                border: `1px solid ${D.border}`,
                borderRadius: R.xl,
                padding: '18px',
              }}
            >
              <div style={{ color: D.text, fontWeight: 800, marginBottom: 12 }}>
                {t('returnMatching.network_pulse')}
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {[
                  `${matches.length} rides can absorb package returns into Amman.`,
                  selectedTrip
                    ? `${selectedTrip.driverName} leaves ${selectedTrip.departureTime}.`
                    : 'Select a ride to lock pricing and timing.',
                  createdReturn?.matchedRideId
                    ? `Tracking ID ${createdReturn.trackingId} is already active.`
                    : 'One ID will follow the full return flow.',
                ].map(line => (
                  <div
                    key={line}
                    style={{
                      background: D.card2,
                      borderRadius: R.lg,
                      border: `1px solid ${D.border}`,
                      padding: '12px 14px',
                      color: D.text,
                      fontSize: '0.78rem',
                      lineHeight: 1.55,
                    }}
                  >
                    {line}
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                background: D.card,
                border: `1px solid ${D.border}`,
                borderRadius: R.xl,
                padding: '18px',
              }}
            >
              <div style={{ color: D.text, fontWeight: 800, marginBottom: 12 }}>
                {t('returnMatching.actions')}
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                <button
                  onClick={() => { nav('/app/packages'); }}
                  style={{
                    height: 42,
                    borderRadius: R.md,
                    border: 'none',
                    background: `linear-gradient(135deg,${D.gold},${C.orange})`,
                    color: 'var(--background)',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {t('returnMatching.open_package_tracking')}
                </button>
                <button
                  onClick={() => { nav('/app/find-ride'); }}
                  style={{
                    height: 42,
                    borderRadius: R.md,
                    border: `1px solid ${D.border}`,
                    background: D.card2,
                    color: D.text,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {t('returnMatching.open_ride_network')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export default ReturnMatching;



