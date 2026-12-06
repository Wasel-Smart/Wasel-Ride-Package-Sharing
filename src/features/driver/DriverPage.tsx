import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '../../utils/supabase/client';
import { AlertTriangle, ArrowRight, Brain, Clock, Network, ShieldCheck, Truck, Wifi, WifiOff } from 'lucide-react';
import { ProtectedPagePreview } from '../../components/system/ProtectedPagePreview';
import { useLocalAuth } from '../../contexts/LocalAuth';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { useLanguage } from '../../contexts/LanguageContext';
import { DS, PageShell, Protected, r, SectionHead } from '../../pages/waselServiceShared';
import { createDomainEvent, domainEventBus } from '../../platform/event-bus';
import { C,  R, SH  } from '../../utils/wasel-ds'
import { GRAD_HERO } from '../../utils/wasel-ds';;
import { getDriverReadinessSummary } from '../../services/driverOnboarding';
import { getMovementMembershipSnapshot } from '../../services/movementMembership';
import { DriverLiveShare } from './DriverLiveShare';
import { buildDriverRoutePlan, getMarketplaceNodes } from '../../config/wasel-movement-network';
import { type DriverAvailabilityState, canTransitionDriverAvailability } from '../../domain/drivers/availability';

export default function DriverPage() {
  const { user } = useLocalAuth();
  const navigate = useIframeSafeNavigate();
  const { t } = useLanguage();

  const [offlineMode, setOfflineMode] = useState(false);
  const [savingAvailability, setSavingAvailability] = useState(false);

  // The generated Database types predate app_set_driver_availability / driver_availability.
  const db = supabase as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
    from: (table: string) => {
      select: (cols: string) => {
        maybeSingle: () => Promise<{ data: { is_online?: boolean } | null; error: unknown }>;
      };
    };
  } | null;

  // Restore the saved availability so a refresh never shows a stale "online" state.
  useEffect(() => {
    if (!db || !user) {return;}
    let active = true;
    void db
      .from('driver_availability')
      .select('is_online')
      .maybeSingle()
      .then(({ data }) => {
        if (active && data && typeof data.is_online === 'boolean') {
          setOfflineMode(!data.is_online);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const persistAvailability = async () => {
    if (savingAvailability) {return;}
    const next = !offlineMode;
    const currentState: DriverAvailabilityState = offlineMode ? 'offline' : 'available';
    const nextState: DriverAvailabilityState = next ? 'offline' : 'available';
    if (!canTransitionDriverAvailability(currentState, nextState)) {return;}
    setOfflineMode(next);
    setSavingAvailability(true);
    try {
      if (db) {
        const { error } = await db.rpc('app_set_driver_availability', { p_online: !next });
        if (error) {throw new Error(error.message);}
      }
    } catch (err) {
      setOfflineMode(!next); // roll back: the server did not accept the change
      toast.error('Could not update your availability', {
        description: err instanceof Error ? err.message : 'Please try again.',
      });
      setSavingAvailability(false);
      return;
    }
    setSavingAvailability(false);
    if (user) {
      domainEventBus.publish(
        createDomainEvent('DriverAvailabilityChanged', {
          driverId: user.id,
          previousStatus: offlineMode ? 'offline' : 'online',
          nextStatus: next ? 'offline' : 'online',
        }, 'driver-page'),
      );
    }
  };

  const handleOfflineToggle = () => {
    void persistAvailability();
  };

  const membership = useMemo(() => getMovementMembershipSnapshot(), []);
  const marketplaceNodes = useMemo(() => getMarketplaceNodes().slice(1, 4), []);

  if (!user) {return <ProtectedPagePreview pathname="/app/driver" />;}

  const readiness = getDriverReadinessSummary(user);
  const completedSteps = readiness.steps.filter(step => step.complete).length;
  const pendingSteps = readiness.steps.filter(step => !step.complete).slice(0, 4);
  const readinessPercent = Math.round((completedSteps / Math.max(1, readiness.steps.length)) * 100);
  const primaryCorridor = membership.dailyRoute;
  const driverPlan = primaryCorridor
    ? buildDriverRoutePlan(
        primaryCorridor.from,
        primaryCorridor.to,
        primaryCorridor.fillTargetSeats,
      )
    : null;

  const pluralSteps = pendingSteps.length === 1 ? '' : 's';

  const capabilityCards = [
    {
      label: t('driverPageExpanded.readiness'),
      value: `${readinessPercent}%`,
      detail: `${completedSteps}/${readiness.steps.length} ${t('driverPageExpanded.readiness').toLowerCase()}`,
      color: DS.green,
    },
    {
      label: t('driverPageExpanded.fullTrip'),
      value: driverPlan ? `${driverPlan.grossWhenFullJod} JOD` : '--',
      detail: t('driverPageExpanded.seatsFilled'),
      color: DS.gold,
    },
    {
      label: t('driverPageExpanded.packageAddon'),
      value: driverPlan ? `${driverPlan.packageBonusJod} JOD` : '--',
      detail: t('driverPageExpanded.extraLane'),
      color: DS.cyan,
    },
  ];

  const capabilityMatrix = [
    { label: t('driver.trip.status'), ready: readiness.canOfferRide },
    { label: t('driverPageExpanded.packageAddon'), ready: readiness.canCarryPackages },
    {
      label: t('driverPageExpanded.earnings'),
      ready: user.emailVerified && user.phoneVerified,
    },
  ];

  return (
    <Protected>
      <PageShell>
        <SectionHead
          emoji={<Truck size={24} />}
          title={t('driverPageExpanded.driverConsole')}
          titleAr={t('driverPageExpanded.driverConsole')}
          sub="Own a corridor with earnings, readiness, and route proof in one view."
          subAr={t('driverPageExpanded.corridorOverview')}
          color={DS.blue}
          action={{
            label: 'Offer a ride',
            labelAr: t('driverPageExpanded.offerRide'),
            onClick: () => navigate('/app/offer-ride'),
          }}
        />

        <DriverLiveShare disabled={offlineMode} />

        {/* ── Pending review banner ── */}
        {readiness.status === 'pending_review' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 14,
              background: `${DS.gold}14`,
              border: `1px solid ${DS.gold}44`,
              borderRadius: r(16),
              padding: '16px 20px',
              marginBottom: 18,
            }}
          >
            <Clock size={20} color={DS.gold} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.9rem' }}>
                Documents received — waiting for Wasel approval
              </div>
              <div style={{ color: DS.sub, fontSize: '0.8rem', lineHeight: 1.6, marginTop: 4 }}>
                Your driver documents are under review. The Wasel team approves accounts manually, usually within 24 hours. You will get a notification the moment you are cleared for live rides. No action needed right now.
              </div>
            </div>
          </div>
        )}

        <div
          className="sp-2col"
          style={{
            display: 'grid',
            gridTemplateColumns: '1.18fr 0.82fr',
            gap: 18,
            marginBottom: 18,
          }}
        >
          <div
            style={{
              background: GRAD_HERO,
              borderRadius: R.xxl,
              padding: '24px',
              border: `1px solid ${DS.border}`,
              boxShadow: SH.lg,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 14,
              }}
            >
              <div>
                <div
                  style={{
                    color: DS.cyan,
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    letterSpacing: 0,
                    textTransform: 'uppercase',
                  }}
                >
                  {t('driverPageExpanded.bestLiveLane')}
                </div>
                <h2
                  style={{
                    color: 'var(--foreground)',
                    fontWeight: 800,
                    fontSize: '2rem',
                    lineHeight: 1.05,
                    margin: '8px 0 6px',
                  }}
                >
                  {primaryCorridor?.label ?? t('driverPageExpanded.chooseFirstCorridor')}
                </h2>
                <div style={{ color: DS.sub, fontSize: '0.88rem', lineHeight: 1.55 }}>
                  {driverPlan?.waselBrainNote ?? readiness.detail}
                </div>
              </div>
              <span
                style={{
                  background: `${DS.green}16`,
                  border: `1px solid ${DS.green}2f`,
                  borderRadius: '999px',
                  color: DS.green,
                  fontWeight: 800,
                  padding: '8px 12px',
                  fontSize: '0.76rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {membership.loyaltyTier} | {membership.movementCredits} {t('driverPage.credits')}
              </span>
            </div>

            <div
              className="sp-3col"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 12,
                marginBottom: 16,
              }}
            >
              {capabilityCards.map(item => (
                <div
                  key={item.label}
                  style={{
                    background: 'var(--secondary)',
                    borderRadius: R.xl,
                    border: `1px solid ${DS.border}`,
                    padding: '16px 16px 14px',
                  }}
                >
                  <div style={{ color: item.color, fontWeight: 800, fontSize: '1.22rem' }}>
                    {item.value}
                  </div>
                  <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.8rem', marginTop: 4 }}>
                    {item.label}
                  </div>
                  <div style={{ color: DS.muted, fontSize: '0.72rem', marginTop: 4 }}>
                    {item.detail}
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'grid',
                gap: 10,
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              }}
            >
              <button
                onClick={() => { navigate('/app/offer-ride'); }}
                style={{
                  height: 46,
                  borderRadius: '999px',
                  border: 'none',
                  background: DS.gradC,
                  color: 'var(--background)',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {t('driverPageExpanded.openRoute')}
              </button>
              <button
                onClick={() => { navigate('/app/trust'); }}
                style={{
                  height: 46,
                  borderRadius: '999px',
                  border: `1px solid ${DS.border}`,
                  background: 'var(--secondary)',
                  color: 'var(--foreground)',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {t('driverPageExpanded.trust')}
              </button>
              <button
                onClick={() => { navigate('/app/settings'); }}
                style={{
                  height: 46,
                  borderRadius: '999px',
                  border: `1px solid ${DS.border}`,
                  background: 'var(--secondary)',
                  color: 'var(--foreground)',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {t('driverPageExpanded.settings')}
              </button>
            </div>
          </div>

          <div
            style={{
              background: DS.card,
              borderRadius: r(24),
              padding: '22px',
              border: `1px solid ${DS.border}`,
              display: 'grid',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <ShieldCheck size={18} color={DS.green} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
                {t('driverPageExpanded.readyState')}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '1.1rem' }}>
                {readiness.headline}
              </div>
              <div style={{ color: DS.sub, fontSize: '0.8rem', lineHeight: 1.55, marginTop: 6 }}>
                {pendingSteps.length > 0
                  ? t('driverPageExpanded.stepsToUnlock')
                      .replace('{count}', String(pendingSteps.length))
                      .replace('{plural}', pluralSteps)
                  : t('driverPageExpanded.allChecksComplete')}
              </div>
            </div>
            <div
              style={{
                height: 10,
                background: 'var(--secondary)',
                borderRadius: R.full,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${readinessPercent}%`,
                  height: '100%',
                  background: `linear-gradient(90deg, ${DS.green}, ${DS.cyan})`,
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16 }}>
              <button
                onClick={handleOfflineToggle}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: `1px solid ${DS.border}`,
                  background: offlineMode ? `${DS.gold}16` : 'var(--secondary)',
                  color: offlineMode ? DS.gold : 'var(--foreground)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {offlineMode ? <WifiOff size={14} /> : <Wifi size={14} />}
                {offlineMode
                  ? t('driverPageExpanded.offlineMode')
                  : t('driverPageExpanded.onlineMode')}
              </button>
              <span style={{ color: DS.muted, fontSize: '0.72rem' }}>
                {offlineMode
                  ? t('driverPageExpanded.localSyncOnly')
                  : t('driverPageExpanded.liveUpdatesActive')}
              </span>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              {(pendingSteps.length > 0 ? pendingSteps : readiness.steps.slice(0, 3)).map(step => (
                <div
                  key={step.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    background: DS.card2,
                    borderRadius: r(14),
                    padding: '12px 14px',
                    border: `1px solid ${step.complete ? `${DS.green}33` : DS.border}`,
                  }}
                >
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: R.md,
                      background: step.complete ? C.greenDim : 'var(--secondary)',
                      border: `1px solid ${step.complete ? `${DS.green}2f` : DS.border}`,
                      color: step.complete ? DS.green : DS.gold,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {step.complete ? <ShieldCheck size={15} /> : <AlertTriangle size={15} />}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.8rem' }}>
                      {step.label}
                    </div>
                    <div
                      style={{
                        color: DS.muted,
                        fontSize: '0.74rem',
                        lineHeight: 1.5,
                        marginTop: 4,
                      }}
                    >
                      {step.description}
                    </div>
                    {!step.complete && step.actionLink && (
                      <button
                        onClick={() => { navigate(step.actionLink!); }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          marginTop: 8,
                          padding: '5px 12px',
                          borderRadius: '999px',
                          border: `1px solid ${DS.gold}55`,
                          background: `${DS.gold}12`,
                          color: DS.gold,
                          fontWeight: 800,
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                        }}
                      >
                        {step.actionLabel ?? 'Fix now'}
                        <ArrowRight size={12} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          className="sp-2col"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 18,
          }}
        >
          <div
            style={{
              background: DS.card,
              borderRadius: r(22),
              padding: '22px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <Brain size={18} color={DS.cyan} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
                {t('driverPageExpanded.routePulse')}
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {[
                primaryCorridor?.label ?? t('driverPageExpanded.noRouteSelected'),
                driverPlan
                  ? `Pickup ${driverPlan.corridor.pickupPoints[0] ?? 'Trusted point'} | ${driverPlan.corridor.autoGroupWindow}`
                  : t('driverPageExpanded.chooseCorridorTiming'),
                driverPlan
                  ? `${driverPlan.emptySeatCostJod} JOD lost per empty seat | ${driverPlan.recommendedSeatPriceJod} JOD target`
                  : t('driverPageExpanded.priceAndFillTargets'),
              ].map(line => (
                <div
                  key={line}
                  style={{
                    background: DS.card2,
                    borderRadius: r(14),
                    border: `1px solid ${DS.border}`,
                    padding: '12px 14px',
                    color: 'var(--foreground)',
                    fontSize: '0.8rem',
                    lineHeight: 1.55,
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
              {capabilityMatrix.map(item => (
                <div
                  key={item.label}
                  style={{
                    borderRadius: r(14),
                    padding: '12px 14px',
                    border: `1px solid ${DS.border}`,
                    background: 'var(--secondary)',
                  }}
                >
                  <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.76rem' }}>
                    {item.label}
                  </div>
                  <div
                    style={{
                      color: item.ready ? DS.green : DS.gold,
                      fontWeight: 800,
                      fontSize: '0.74rem',
                      marginTop: 6,
                    }}
                  >
                    {item.ready
                      ? t('driver.dashboard.activeTrip')
                      : t('driverPageExpanded.readyState')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            style={{
              background: DS.card,
              borderRadius: r(22),
              padding: '22px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <Network size={18} color={DS.green} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
                {t('driverPageExpanded.demandAddons')}
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {marketplaceNodes.map(node => (
                <div
                  key={node.id}
                  style={{
                    background: DS.card2,
                    borderRadius: r(14),
                    padding: '12px 14px',
                    border: `1px solid ${DS.border}`,
                  }}
                >
                  <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.82rem' }}>
                    {node.title}
                  </div>
                  <div
                    style={{
                      color: DS.muted,
                      fontSize: '0.74rem',
                      lineHeight: 1.55,
                      marginTop: 4,
                    }}
                  >
                    {node.summary}
                  </div>
                </div>
              ))}
            </div>
            <div
              style={{
                marginTop: 14,
                borderRadius: r(16),
                border: `1px solid ${DS.border}`,
                background: `linear-gradient(135deg, ${C.goldDim}, ${'var(--secondary)'})`,
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              <Truck size={18} color={DS.gold} />
              <div>
                <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.8rem' }}>
                  {t('driverPageExpanded.laneExpansion')}
                </div>
                <div style={{ color: DS.sub, fontSize: '0.76rem', lineHeight: 1.55, marginTop: 4 }}>
                  {driverPlan
                    ? `${t('driverPageExpanded.packageBonus')
                        .replace('{bonus}', String(driverPlan.packageBonusJod))
                        .replace(
                          '{route}',
                          primaryCorridor?.label ?? t('driverPageExpanded.corridor'),
                        )}.`
                    : t('driverPageExpanded.packageReadyCorridors')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </PageShell>
    </Protected>
  );
}



