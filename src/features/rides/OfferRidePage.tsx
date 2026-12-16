/**
 * OfferRidePage — pure render shell.
 *
 * All state, effects, and business logic live in useOfferRideController.
 * This file is intentionally thin: it only maps controller output to JSX.
 */

import { CheckCircle2, Network } from 'lucide-react';
import { PageShell, Protected, r, SectionHead } from '../../pages/waselServiceShared';
import { C,  } from '../../utils/wasel-ds';
import { OfferRideFormPanel } from './components/OfferRideFormPanel';
import { OfferRideIncomingRequests } from './components/OfferRideIncomingRequests';
import { useOfferRideController } from './hooks/useOfferRideController';

export function OfferRidePage() {
  const {
    nav,
    ar,
    form,
    step,
    busyState,
    formError,
    draftMessage,
    submitted,
    updateForm,
    moveToStep,
    resetForm,
    setDraftMessage,
    offerGate,
    packageGate,
    driverReadiness,
    readinessHeadline,
    readinessDetail,
    driverPlan,
    selectedSignal,
    corridorCount,
    recentPostedRides,
    incomingRequests,
    city,
    capacity,
    handlePostRide,
    tx,
    GENDER_META,
    DS,
  } = useOfferRideController();

  return (
    <Protected>
      <PageShell>
        <SectionHead
          emoji={<Network size={24} />}
          title={tx('dashboard.offerRide')}
          titleAr="اعرض مشوار"
          sub={ar ? 'انشر مسارًا وسعرًا وسعة وخيار الطرود.' : 'Publish a corridor, fare, capacity, and package option.'}
          color={DS.blue}
        />

        {/* ── Readiness / package gate banner ── */}
        {(!offerGate.allowed || (form.acceptsPackages && !packageGate.allowed)) && (
          <div
            style={{
              marginBottom: 18,
              background: C.goldDim,
              border: `1px solid ${DS.gold}35`,
              borderRadius: r(18),
              padding: '16px 18px',
              color: 'var(--foreground)',
            }}
          >
            <div style={{ fontWeight: 800, marginBottom: 6 }}>
              {!offerGate.allowed
                ? readinessHeadline
                : ar ? 'إكمال متطلبات الطرود' : 'Finish package requirements'}
            </div>
            <div style={{ color: DS.sub, fontSize: '0.82rem', lineHeight: 1.55 }}>
              {!offerGate.allowed
                ? readinessDetail
                : packageGate.reason ?? 'Finish the package checks before carrying packages.'}
            </div>
            {!offerGate.allowed && (
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 6, fontSize: '0.75rem', color: DS.sub }}>
                  <span>{ar ? 'تقدم تفعيل السائق' : 'Driver activation progress'}</span>
                  <strong style={{ color: 'var(--foreground)', fontVariantNumeric: 'tabular-nums' }}>{driverReadiness.progressPercent}%</strong>
                </div>
                <div
                  role="progressbar"
                  aria-label={ar ? 'تقدم تفعيل السائق' : 'Driver activation progress'}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={driverReadiness.progressPercent}
                  aria-valuetext={`${driverReadiness.completedSteps} of ${driverReadiness.totalSteps} checks completed`}
                  style={{ height: 8, borderRadius: 99, overflow: 'hidden', background: 'var(--secondary)' }}
                >
                  <div style={{ width: `${driverReadiness.progressPercent}%`, height: '100%', borderRadius: 99, background: `linear-gradient(90deg, ${DS.green}, ${DS.cyan})`, transition: 'width 220ms ease' }} />
                </div>
                <div style={{ color: DS.muted, fontSize: '0.68rem', marginTop: 5 }}>
                  {ar
                    ? 'هذه نسبة إكمال متطلبات تفعيل السائق، وليست درجة الثقة أو موافقة نهائية.'
                    : 'This is completion of driver activation checks, not your trust score or final approval.'}
                </div>
              </div>
            )}
            {!offerGate.allowed && (
              <div style={{ color: DS.sub, fontSize: '0.78rem', lineHeight: 1.5, marginTop: 8 }}>
                {ar
                  ? 'يتم حفظ تفاصيل المسار تلقائيًا على هذا الجهاز. يمكنك نشره فور اعتماد مستندات السائق.'
                  : 'Your route details save automatically on this device. You can publish as soon as your driver documents are approved.'}
              </div>
            )}
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              <button
                aria-label={driverReadiness.status === 'pending_review'
                  ? (ar ? 'متابعة حالة المراجعة' : 'Check approval status')
                  : tx('offerRidePage.finish_checks')}
                onClick={() => { void nav('/app/trust'); }}
                style={{
                  height: 40,
                  padding: '0 16px',
                  borderRadius: '99px',
                  border: 'none',
                  background: DS.gradG,
                  color: 'var(--foreground)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {driverReadiness.status === 'pending_review'
                  ? ar ? 'متابعة حالة المراجعة' : 'Check approval status'
                  : tx('offerRidePage.finish_checks')}
              </button>
              </div>              </button>
            </div>
          </div>
        )}

        {/* ── Step progress bar ── */}
        {!submitted && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 18 }} role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-label={ar ? `الخطوة ${step} من 3` : `Step ${step} of 3`}>
            {[1, 2, 3].map(s => (
              <div
                key={s}
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 999,
                  background: s <= step ? DS.cyan : 'var(--secondary)',
                  border: `1px solid ${s <= step ? DS.cyan : DS.border}`,
                  transition: 'background 0.25s',
                }}
                title={`Step ${s} of 3`}
              />
            ))}
          </div>
        )}

        {/* Incoming requests shown BEFORE the form */}
        {incomingRequests.length > 0 && (
          <OfferRideIncomingRequests
            incomingRequests={incomingRequests}
            onStatusMessage={setDraftMessage}
          />
        )}

        <div
          className="sp-2col"
          style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18, alignItems: 'start', maxWidth: 820, margin: '0 auto' }}
        >
          {/* ── Main column: form or success state ── */}
          <div>
            {submitted ? (
              <div
                style={{
                  background: DS.card,
                  borderRadius: r(16),
                  padding: '44px 26px',
                  textAlign: 'center',
                  border: `1px solid ${DS.border}`,
                }}
              >
                <div
                  style={{
                    width: 64, height: 64, borderRadius: r(16), margin: '0 auto 18px',
                    display: 'grid', placeItems: 'center',
                    background: C.greenDim, border: `1px solid ${DS.green}35`, color: DS.green,
                  }}
                >
                  <CheckCircle2 size={30} />
                </div>
                <h2 style={{ color: DS.green, fontWeight: 800, fontSize: '1.6rem', margin: '0 0 12px' }}>
                  {tx('offerRidePage.ride_offer_is_live')}
                </h2>
                <p style={{ color: DS.sub, margin: 0 }}>
                  <strong style={{ color: 'var(--foreground)' }}>{city(form.from)}</strong>{' '}
                  {tx('offerRidePage.to')}{' '}
                  <strong style={{ color: 'var(--foreground)' }}>{city(form.to)}</strong>{' '}
                  {tx('offerRidePage.is_now_open_across_the_movement_network')}
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginTop: 22 }}>
                  {[
                    { label: ar ? 'المسارات المباشرة' : 'Live routes', value: corridorCount > 0 ? `${corridorCount + 1}` : '1' },
                    { label: ar ? 'الرحلة الكاملة' : 'Full trip', value: driverPlan ? `${driverPlan.grossWhenFullJod} ${ar ? 'دينار' : 'JOD'}` : '--' },
                    { label: ar ? 'الوضع' : 'Mode', value: form.acceptsPackages ? (ar ? `طرود ${capacity(form.packageCapacity)}` : `Packages ${form.packageCapacity}`) : (ar ? 'ركاب' : 'Passengers') },
                  ].map(item => (
                    <div key={item.label} style={{ background: DS.card2, borderRadius: r(16), padding: '14px 15px', border: `1px solid ${DS.border}` }}>
                      <div style={{ color: DS.muted, fontSize: '0.68rem', textTransform: 'uppercase' }}>{item.label}</div>
                      <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.86rem', marginTop: 6 }}>{item.value}</div>
                    </div>
                  ))}
                </div>
                <button
                  aria-label={tx('offerRidePage.post_another_route')}
                  onClick={resetForm}
                  style={{ height: 46, marginTop: 24, padding: '0 20px', borderRadius: '999px', border: 'none', background: DS.gradC, color: 'var(--foreground)', fontWeight: 800, cursor: 'pointer' }}
                >
                  {tx('offerRidePage.post_another_route')}
                </button>
              </div>
            ) : (
              <OfferRideFormPanel
                form={form}
                step={step}
                corridorCount={corridorCount}
                recentPostedRides={recentPostedRides}
                draftMessage={draftMessage}
                formError={formError}
                busyState={busyState}
                genderMeta={GENDER_META}
                driverPlan={driverPlan}
                liveSignal={selectedSignal}
                onUpdate={updateForm}
                onStepChange={moveToStep}
                onSubmit={() => { void handlePostRide(); }}
              />
            )}
          </div>

        </div>

        {incomingRequests.length === 0        </div>

        {incomingRequests.length === 0 && (
          <OfferRideIncomingRequests
            incomingRequests={incomingRequests}
            onStatusMessage={setDraftMessage}
          />
        )}
      </PageShell>
    </Protected>
  );
}

export default OfferRidePage;

