import { useEffect, useMemo, useState } from 'react';
import { BadgeDollarSign, Brain, Route, Sparkles, CheckCircle, Loader2 } from 'lucide-react';
import { useLocalAuth } from '../../contexts/LocalAuth';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { DS, PageShell, Protected, r, SectionHead } from '../../pages/waselServiceShared';
import {
  getMovementMembershipSnapshot,
  getMembershipCorridor,
  type MovementMembershipSnapshot,
} from '../../services/movementMembership';
import { movementMembershipAPI } from '../../services/movementMembershipAPI';
import { getWalletCapabilities, walletApi } from '../../services/wallet/walletApi';
import {
  areRouteRemindersEqual,
  createReminderFromSuggestion,
  formatRouteReminderSchedule,
  getRecurringRouteSuggestions,
  getRouteReminderForCorridor,
  getRouteReminders,
  syncRouteReminders,
} from '../../services/movementRetention';
import { useLiveRouteIntelligence } from '../../services/routeDemandIntelligence';
import { getFeaturedCorridors, getHabitLoopPrograms } from '../../config/wasel-movement-network';
import { tx } from '../../locales/tx';

function tierLabel(tier: MovementMembershipSnapshot['loyaltyTier']) {
  if (tier === 'infrastructure') {return 'Infrastructure';}
  if (tier === 'network') {return 'Network';}
  if (tier === 'dense') {return 'Dense';}
  return 'Starter';
}

export default function WaselPlusPage() {
  const nav = useIframeSafeNavigate();
  const { user } = useLocalAuth();
  const habitPrograms = useMemo(() => getHabitLoopPrograms(), []);
  const featuredCorridors = useMemo(() => getFeaturedCorridors(4), []);
  const [membership, setMembership] = useState<MovementMembershipSnapshot | null>(null);
  const [savedReminders, setSavedReminders] = useState(() => getRouteReminders());
  const [retentionMessage, setRetentionMessage] = useState<string | null>(null);
  const [membershipMessage, setMembershipMessage] = useState<string | null>(null);
  const [membershipApiError, setMembershipApiError] = useState(false);
  const [loading, setLoading] = useState(true);
  const canStartCheckout = getWalletCapabilities().subscription;

  // Compute corridor objects from IDs (API returns IDs, not full objects)
  const dailyRoute = useMemo(
    () => membership?.dailyRouteId ? getMembershipCorridor(membership.dailyRouteId) : null,
    [membership?.dailyRouteId],
  );
  const commuterPassRoute = useMemo(
    () => membership?.commuterPassRouteId ? getMembershipCorridor(membership.commuterPassRouteId) : null,
    [membership?.commuterPassRouteId],
  );

  const routeIntelligence = useLiveRouteIntelligence({
    from: dailyRoute?.from,
    to: dailyRoute?.to,
    userId: user?.id,
  });

  const recurringSuggestions = useMemo(
    () => getRecurringRouteSuggestions(4, user?.id),
    [routeIntelligence.updatedAt, user?.id],
  );

  const dailySignal = routeIntelligence.selectedSignal;

  // Load membership from API on mount
  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const { membership: apiMembership } = await movementMembershipAPI.getMembership();
        const subscription = user?.id
          ? (await walletApi.getSubscription(user.id)).subscription
          : null;
        const subscriptionActive = Boolean(
          subscription && ['active', 'trialing'].includes(subscription.status),
        );
        if (mounted) {
          setMembership({ ...apiMembership, plusActive: subscriptionActive });
        }
      } catch (error) {
        console.warn('[WaselPlusPage] Failed to load membership from API, using localStorage fallback:', error);
        if (mounted) {
          const cached = getMovementMembershipSnapshot();
          setMembership({
            plusActive: cached.plusActive,
            commuterPassRouteId: cached.commuterPassRouteId,
            movementCredits: cached.movementCredits,
            streakDays: cached.streakDays,
            dailyRouteId: cached.dailyRouteId,
            loyaltyTier: cached.loyaltyTier,
            lastActivityDate: cached.lastActivityDate,
          });
          setMembershipApiError(true);
        }
      } finally {
        if (mounted) {setLoading(false);}
      }
    }
    load();
    return () => { mounted = false; };
  }, []);

  // Merged into one effect to prevent double-sync on updatedAt change
  useEffect(() => {
    const refresh = () => {
      const next = getRouteReminders();
      setSavedReminders(prev => (areRouteRemindersEqual(prev, next) ? prev : next));
    };
    refresh();
    void syncRouteReminders(user ?? undefined).then(delivered => {
      if (delivered.length > 0) {refresh();}
    });
  }, [routeIntelligence.updatedAt, user?.email, user?.phone]);

  // Personalized savings headline
  const monthlySavingsJOD = useMemo(() => {
    if (!dailySignal?.priceQuote.discountJod) {return null;}
    return (dailySignal.priceQuote.discountJod * 22).toFixed(0);
  }, [dailySignal]);

  const [plusPending, setPlusPending] = useState(false);

  const handleActivatePlus = async () => {
    if (!user?.id || !canStartCheckout) {
      setMembershipMessage(tx('waselPlusPage.checkout_unavailable'));
      return;
    }

    setPlusPending(true);
    try {
      const result = await walletApi.subscribe(user.id, 'Wasel Plus') as {
        subscription?: { checkoutUrl?: string | null; status?: string };
      };
      const checkoutUrl = result.subscription?.checkoutUrl;
      if (checkoutUrl) {
        const destination = new URL(checkoutUrl);
        if (destination.protocol !== 'https:' || destination.hostname !== 'checkout.stripe.com') {
          throw new Error('The secure payment destination is not valid.');
        }
        window.location.assign(destination.href);
        return;
      }

      if (result.subscription && ['active', 'trialing'].includes(result.subscription.status ?? '')) {
        setMembership(previous => previous ? { ...previous, plusActive: true } : previous);
                setMembershipMessage(tx('waselPlusPage.manage_subscription_support'));
        return;
      }

      throw new Error(tx('waselPlusPage.subscription_checkout_failed'));
    } catch (error) {
      setMembershipMessage(error instanceof Error ? error.message : tx('waselPlusPage.subscription_checkout_failed'));
      console.error('[WaselPlusPage] Secure subscription checkout failed:', error);
    } finally {
      setPlusPending(false);
    }
  };

  const handleCancelPass = async () => {
    setPlusPending(true);
    try {
      const { membership: updated } = await movementMembershipAPI.cancelPass();
      setMembership(updated);
      setMembershipMessage(tx('waselPlusPage.pass_cancelled'));
    } catch (error) {
      setMembershipMessage(tx('waselPlusPage.pass_cancel_failed'));
      console.error('[WaselPlusPage] Cancel pass failed:', error);
    } finally {
      setPlusPending(false);
    }
  };

  const handleSaveReminder = (corridorId: string) => {
    const suggestion = recurringSuggestions.find(item => item.corridorId === corridorId);
    if (!suggestion) {return;}
    const reminder = createReminderFromSuggestion(suggestion);
    setSavedReminders(getRouteReminders());
    setRetentionMessage(`Reminder saved. ${formatRouteReminderSchedule(reminder)}.`);
  };

  if (loading) {
    return (
      <Protected>
        <PageShell>
          <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
            <Loader2 size={32} className="animate-spin" style={{ color: DS.gold }} />
          </div>
        </PageShell>
      </Protected>
    );
  }

  return (
    <Protected>
      <PageShell>
        <SectionHead
          emoji={<Sparkles size={24} />}
          title={tx('waselPlusPage.wasel_plus')}
          titleAr="واصل بلس"
          sub={
            monthlySavingsJOD && dailyRoute
              ? `Est. ~${monthlySavingsJOD} JOD/month on ${dailyRoute.label} (based on 22 trips)`
              : 'Credits, passes, and reminders for repeat commuters.'
          }
          color={DS.gold}
          action={{ label: 'Find a route', onClick: () => nav('/app/find-ride') }}
        />

        {/* API fallback warning */}
        {membershipApiError && (
          <div style={{
            margin: '0 0 12px',
            padding: '10px 16px',
            borderRadius: 8,
            background: 'color-mix(in srgb, var(--ds-warning, #f59e0b) 12%, transparent)',
            border: '1px solid color-mix(in srgb, var(--ds-warning, #f59e0b) 30%, transparent)',
            color: 'var(--ds-warning-fg, #92400e)',
            fontSize: 13,
          }}>
            ⚠️ تعذّر تحديث حالة اشتراكك — المعروض قد لا يكون محدثاً. يُرجى إعادة المحاولة لاحقاً.
          </div>
        )}

        {/* ── Membership stats ── */}
        <div
          className="sp-4col"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 14,
            marginBottom: 18,
          }}
        >
          {[
            {
              label: 'Membership',
              value: membership?.plusActive ? 'Active' : 'Not subscribed',
              detail: membership?.plusActive ? 'Benefits are on' : tx('waselPlusPage.checkout_coming_soon'),
              color: DS.gold,
            },
            {
              label: 'Credits',
              value: String(membership?.movementCredits ?? 0),
              detail: tx('waselPlusPage.activity_credits_preview'),
              color: DS.green,
            },
            {
              label: 'Streak',
              value: `${membership?.streakDays ?? 0}d`,
              detail: 'Daily activity',
              color: DS.cyan,
            },
            {
              label: 'Tier',
              value: tierLabel(membership?.loyaltyTier ?? 'starter'),
              detail: dailySignal
                ? `${dailySignal.priceQuote.finalPriceJod} JOD daily route`
                : (commuterPassRoute?.label ?? 'No pass selected'),
              color: DS.blue,
            },
          ].map(item => (
            <div
              key={item.label}
              style={{
                background: 'var(--card)',
                borderRadius: r(18),
                padding: '18px 18px 16px',
                border: `1px solid ${DS.border}`,
                boxShadow: "0 12px 28px var(--overlay, rgba(0,0,0,0.6))",
              }}
            >
              <div
                style={{ color: item.color, fontWeight: 800, fontSize: '1.18rem', marginBottom: 4 }}
              >
                {item.value}
              </div>
              <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.84rem' }}>
                {item.label}
              </div>
              <div style={{ color: DS.muted, fontSize: '0.74rem', lineHeight: 1.45, marginTop: 4 }}>
                {item.detail}
              </div>
            </div>
          ))}
        </div>

        {/* ── Plan + Benefits ── */}
        <div
          className="sp-2col"
          style={{
            display: 'grid',
            gridTemplateColumns: '0.95fr 1.05fr',
            gap: 18,
            marginBottom: 18,
          }}
        >
          <div
            style={{
              background: DS.card,
              borderRadius: r(20),
              padding: '24px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <BadgeDollarSign size={18} color={DS.gold} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>{tx('waselPlusPage.your_plan')}</div>
            </div>
            <div style={{ color: DS.sub, fontSize: '0.84rem', lineHeight: 1.65, marginBottom: 18 }}>
              {tx('waselPlusPage.built_for_cheaper_repeat_travel')}
            </div>
            {!membership?.plusActive && (
              <div
                role="note"
                style={{
                  marginBottom: 16,
                  borderRadius: r(12),
                  border: `1px solid ${DS.gold}35`,
                  background: `${DS.gold}12`,
                  padding: '11px 12px',
                  color: 'var(--foreground)',
                  fontSize: '0.78rem',
                  lineHeight: 1.55,
                }}
              >
                {canStartCheckout
                  ? tx('waselPlusPage.checkout_price_notice')
                  : tx('waselPlusPage.checkout_unavailable')}
              </div>
            )}
            {membershipMessage && (
              <div
                role="status"
                style={{
                  marginBottom: 16,
                  borderRadius: r(12),
                  border: `1px solid ${DS.gold}35`,
                  background: `${DS.gold}12`,
                  padding: '11px 12px',
                  color: 'var(--foreground)',
                  fontSize: '0.78rem',
                }}
              >
                {membershipMessage}
              </div>
            )}
            <div style={{ display: 'grid', gap: 10 }}>
              {[
                membership?.plusActive
                  ? 'Wasel Plus is active.'
                  : tx('waselPlusPage.checkout_price_notice'),
                commuterPassRoute
                  ? `Pass: ${commuterPassRoute.label}`
                  : 'Choose a commuter route below.',
                dailyRoute
                  ? `Daily route: ${dailyRoute.label} at ${dailySignal?.priceQuote.finalPriceJod ?? dailyRoute.sharedPriceJod} JOD`
                  : 'Your daily route will appear here.',
              ].map(line => (
                <div
                  key={line}
                  style={{
                    background: DS.card2,
                    borderRadius: r(12),
                    padding: '12px 14px',
                    border: `1px solid ${DS.border}`,
                    color: 'var(--foreground)',
                    fontSize: '0.8rem',
                    lineHeight: 1.55,
                  }}
                >
                  {line}
                </div>
              ))}
            </div>
            <button
              onClick={() => {
                if (membership?.plusActive) {
                  nav('/app/support');
                  setMembershipMessage(tx('waselPlusPage.manage_subscription_support'));
                } else {
                  void handleActivatePlus();
                }
              }}
              disabled={plusPending || (!membership?.plusActive && !canStartCheckout)}
              style={{
                width: '100%',
                height: 50,
                marginTop: 16,
                borderRadius: '999px',
                border: 'none',
                background: DS.gradGold,
                color: 'var(--foreground)',
                fontWeight: 800,
                fontFamily: DS.F,
                cursor: plusPending || (!membership?.plusActive && !canStartCheckout) ? 'not-allowed' : 'pointer',
                opacity: plusPending || (!membership?.plusActive && !canStartCheckout) ? 0.7 : 1,
                boxShadow: `0 8px 24px ${DS.gold}35`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              {plusPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : membership?.plusActive ? (
                <CheckCircle size={16} />
              ) : null}
              {membership?.plusActive
                ? tx('waselPlusPage.manage_subscription')
                : canStartCheckout
                  ? tx('waselPlusPage.continue_secure_checkout')
                  : tx('waselPlusPage.checkout_coming_soon')}
            </button>
          </div>

          <div
            style={{
              background: DS.card,
              borderRadius: r(20),
              padding: '24px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Brain size={18} color={DS.cyan} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>{tx('waselPlusPage.benefits')}</div>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {habitPrograms.map(program => (
                <div
                  key={program.id}
                  style={{
                    background: DS.card2,
                    borderRadius: r(12),
                    padding: '12px 14px',
                    border: `1px solid ${DS.border}`,
                  }}
                >
                  <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.82rem' }}>
                    {program.title}
                  </div>
                  <div
                    style={{ color: DS.sub, fontSize: '0.75rem', lineHeight: 1.55, marginTop: 4 }}
                  >
                    {program.summary}
                  </div>
                  <div
                    style={{ color: DS.gold, fontSize: '0.72rem', fontWeight: 700, marginTop: 6 }}
                  >
                    {program.outcome}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Commuter passes ── */}
        <div
          style={{
            background: DS.card,
            borderRadius: r(20),
            padding: '24px',
            border: `1px solid ${DS.border}`,
            marginBottom: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <Route size={18} color={DS.green} />
            <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
              {tx('waselPlusPage.commuter_passes_on_strategic_corridors')}
            </div>
          </div>
          <div
            className="sp-2col"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}
          >
            {featuredCorridors.map(corridor => {
              const active = commuterPassRoute?.id === corridor.id;
              const liveSignal =
                routeIntelligence.allSignals.find(s => s.id === corridor.id) ?? null;
              return (
                <div
                  key={corridor.id}
                  style={{
                    background: DS.card2,
                    borderRadius: r(16),
                    padding: '16px 16px 14px',
                    border: `1px solid ${active ? `${DS.gold}35` : DS.border}`,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.84rem' }}>
                      {corridor.label}
                    </div>
                    <span
                      style={{
                        color: active ? DS.gold : DS.cyan,
                        fontSize: '0.72rem',
                        fontWeight: 700,
                      }}
                    >
                      {liveSignal?.forecastDemandScore ?? corridor.predictedDemandScore}/100
                    </span>
                  </div>
                  <div
                    style={{ color: DS.sub, fontSize: '0.75rem', lineHeight: 1.55, marginTop: 8 }}
                  >
                    {liveSignal?.nextWaveWindow ?? corridor.autoGroupWindow}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 8,
                      marginTop: 12,
                    }}
                  >
                    {[
                      {
                        label: 'Shared seat',
                        value: `${liveSignal?.priceQuote.finalPriceJod ?? corridor.sharedPriceJod} JOD`,
                      },
                      { label: 'Monthly pass', value: tx('waselPlusPage.pass_checkout_coming_soon') },
                      {
                        label: 'Savings (est.)',
                        value: liveSignal
                          ? `${liveSignal.priceQuote.discountJod} JOD`
                          : `${corridor.savingsPercent}%`,
                      },
                    ].map(item => (
                      <div
                        key={item.label}
                        style={{
                          borderRadius: r(12),
                          border: `1px solid ${DS.border}`,
                          background: 'var(--secondary)',
                          padding: '10px 10px 9px',
                        }}
                      >
                        <div
                          style={{
                            color: DS.muted,
                            fontSize: '0.66rem',
                            textTransform: 'uppercase',
                          }}
                        >
                          {item.label}
                        </div>
                        <div
                          style={{
                            color: 'var(--foreground)',
                            fontWeight: 800,
                            fontSize: '0.78rem',
                            marginTop: 5,
                          }}
                        >
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      if (active) {
                        handleCancelPass();
                      }
                    }}
                    disabled={!active}
                    style={{
                      width: '100%',
                      height: 42,
                      marginTop: 12,
                      borderRadius: '999px',
                      border: 'none',
                      background: active ? 'var(--secondary)' : DS.gradC,
                      color: 'var(--foreground)',
                      fontWeight: 800,
                      cursor: active ? 'pointer' : 'not-allowed',
                      opacity: active ? 1 : 0.7,
                    }}
                  >
                    {active
                      ? tx('waselPlusPage.cancel_current_pass')
                      : tx('waselPlusPage.pass_checkout_coming_soon')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Recurring suggestions + Saved reminders ── */}
        <div
          className="sp-2col"
          style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 18, marginBottom: 18 }}
        >
          <div
            style={{
              background: DS.card,
              borderRadius: r(20),
              padding: '24px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Route size={18} color={DS.cyan} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
                {tx('waselPlusPage.suggested_recurring_routes')}
              </div>
            </div>
            {retentionMessage && (
              <div
                style={{
                  marginBottom: 12,
                  borderRadius: r(12),
                  border: `1px solid ${DS.cyan}35`,
                  background: `${DS.cyan}12`,
                  padding: '11px 12px',
                  color: 'var(--foreground)',
                  fontSize: '0.78rem',
                }}
              >
                {retentionMessage}
              </div>
            )}
            <div style={{ display: 'grid', gap: 10 }}>
              {recurringSuggestions.map(suggestion => {
                const alreadySaved = Boolean(getRouteReminderForCorridor(suggestion.corridorId));
                return (
                  <div
                    key={suggestion.corridorId}
                    style={{
                      background: DS.card2,
                      borderRadius: r(12),
                      padding: '12px 14px',
                      border: `1px solid ${DS.border}`,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.82rem' }}>
                        {suggestion.label}
                      </div>
                      <span style={{ color: DS.gold, fontSize: '0.72rem', fontWeight: 700 }}>
                        {suggestion.confidenceScore}/100
                      </span>
                    </div>
                    <div
                      style={{ color: DS.sub, fontSize: '0.75rem', lineHeight: 1.55, marginTop: 6 }}
                    >
                      {suggestion.reason}
                    </div>
                    <div
                      style={{
                        color: DS.cyan,
                        fontSize: '0.74rem',
                        lineHeight: 1.55,
                        marginTop: 6,
                      }}
                    >
                      {suggestion.priceQuote.finalPriceJod} JOD · {suggestion.recommendedFrequency}{' '}
                      {tx('waselPlusPage.at')}
                      {suggestion.recommendedTime}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                      <button
                        onClick={() => { void handleSaveReminder(suggestion.corridorId); }}
                        style={{
                          height: 38,
                          padding: '0 14px',
                          borderRadius: '999px',
                          border: 'none',
                          background: alreadySaved ? DS.gradG : DS.gradC,
                          color: 'var(--foreground)',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {alreadySaved ? 'Reminder active ✓' : 'Save reminder'}
                      </button>
                      <button
                        onClick={() =>
                          nav(
                            `/app/find-ride?from=${encodeURIComponent(suggestion.from)}&to=${encodeURIComponent(suggestion.to)}&search=1`,
                          )
                        }
                        style={{
                          height: 38,
                          padding: '0 14px',
                          borderRadius: '999px',
                          border: `1px solid ${DS.border}`,
                          background: DS.card,
                          color: 'var(--foreground)',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {tx('driverPageExpanded.openRoute')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              background: DS.card,
              borderRadius: r(20),
              padding: '24px',
              border: `1px solid ${DS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Sparkles size={18} color={DS.gold} />
              <div style={{ color: 'var(--foreground)', fontWeight: 800 }}>
                {tx('waselPlusPage.saved_reminders')}
                {savedReminders.length > 0 && `(${savedReminders.length})`}
              </div>
            </div>
            {savedReminders.length > 0 ? (
              <div style={{ display: 'grid', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
                {savedReminders.map(reminder => (
                  <div
                    key={reminder.id}
                    style={{
                      background: DS.card2,
                      borderRadius: r(12),
                      padding: '12px 14px',
                      border: `1px solid ${DS.border}`,
                    }}
                  >
                    <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.82rem' }}>
                      {reminder.label}
                    </div>
                    <div style={{ color: DS.sub, fontSize: '0.75rem', marginTop: 4 }}>
                      {formatRouteReminderSchedule(reminder)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: DS.sub, fontSize: '0.8rem', lineHeight: 1.65 }}>
                {tx('waselPlusPage.save_a_route_suggestion_to_see_reminders_here')}
              </div>
            )}
          </div>
        </div>
      </PageShell>
    </Protected>
  );
}

