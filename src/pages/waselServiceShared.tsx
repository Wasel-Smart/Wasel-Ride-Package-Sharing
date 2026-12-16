import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Shield } from 'lucide-react';
import { useLocalAuth } from '../contexts/LocalAuth';
import { useLanguage } from '../contexts/LanguageContext';
import { useIframeSafeNavigate } from '../hooks/useIframeSafeNavigate';
import { WaselLogo } from '../components/wasel-ui/WaselLogo';
import {
  DS as PAGE_DS,
  midpoint as sharedMidpoint,
  resolveCityCoord as sharedResolveCityCoord,
  r as sharedR,
} from '../features/shared/pageShared';

export const DS = PAGE_DS;
export const r = sharedR;
export const resolveCityCoord = sharedResolveCityCoord;
export const midpoint = sharedMidpoint;

export const pill = (color: string) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '3px 10px',
  borderRadius: '99px',
  background: `${color}15`,
  border: `1px solid ${color}30`,
  fontSize: '0.66rem',
  fontWeight: 700,
  color,
});

export function Protected({ children }: { children: ReactNode }) {
  const { user } = useLocalAuth();
  const { t } = useLanguage();
  const nav = useIframeSafeNavigate();
  const location = useLocation();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!user && mountedRef.current) {
      nav(`/app/auth?returnTo=${encodeURIComponent(location.pathname)}`);
    }
  }, [location.pathname, nav, user]);

  if (!user) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '60vh',
          background: DS.bg,
          padding: '24px 16px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 480,
            padding: '28px 24px',
            borderRadius: r(24),
            background: `linear-gradient(180deg, ${DS.card} 0%, ${DS.bg} 100%)`,
            border: `1px solid ${DS.border}`,
            boxShadow: '0 20px 60px rgba(8,29,57,0.35)',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
            <WaselLogo size={44} theme="light" variant="full" />
          </div>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: r(18),
              margin: '0 auto 14px',
              background: `${DS.cyan}12`,
              border: `1px solid ${DS.cyan}24`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: DS.cyan,
            }}
          >
            <Shield size={24} />
          </div>
          <div style={{ color: 'var(--foreground)', fontSize: '1rem', fontWeight: 800, marginBottom: 8 }}>
            {t('waselServiceShared.sign_in_required')}
          </div>
          <div style={{ color: DS.sub, fontFamily: DS.F, fontSize: '0.85rem', lineHeight: 1.7 }}>
            {t('waselServiceShared.sign_in_to_continue')}
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function PageShell({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const ar = language === 'ar';

  return (
    <div
      style={{
        minHeight: '100vh',
        background: DS.bg,
        fontFamily: DS.F,
        direction: ar ? 'rtl' : 'ltr',
      }}
    >
      <style>{`
        :root { color-scheme: dark; }
        .w-focus:focus-visible{ outline:none; box-shadow:0 0 0 3px rgba(0,200,232,0.28); }
        .w-focus-gold:focus-visible{ outline:none; box-shadow:0 0 0 3px rgba(240,168,48,0.28); }
        @media(max-width:899px){
          .sp-inner{ padding:16px !important; }
          .sp-2col { grid-template-columns:1fr !important; }
          .sp-3col { grid-template-columns:1fr !important; }
          .sp-4col { grid-template-columns:1fr 1fr !important; }
          .sp-brand-row { flex-direction:column !important; align-items:flex-start !important; gap:10px !important; }
          .sp-head  { padding:20px 16px !important; border-radius:16px !important; }
          .sp-search-grid { grid-template-columns:1fr !important; gap:10px !important; }
          .sp-sort-bar { overflow-x:auto !important; -webkit-overflow-scrolling:touch !important; padding-bottom:6px !important; flex-wrap:nowrap !important; scrollbar-width:none !important; }
          .sp-sort-bar::-webkit-scrollbar { display:none; }
          .sp-sort-btn { flex-shrink:0 !important; white-space:nowrap !important; }
          .sp-results-header { flex-direction:column !important; align-items:flex-start !important; gap:12px !important; }
          .sp-book-btn { min-height:44px !important; }
          .sp-ride-card-body { padding:16px !important; }
          .sp-summary-grid { grid-template-columns:1fr !important; }
          .sp-bus-card-grid { grid-template-columns:1fr !important; }
          .sp-modal-metrics { grid-template-columns:1fr !important; }
          .sp-modal-price { flex-direction:column !important; align-items:flex-start !important; }
          .sp-empty-actions { grid-template-columns:1fr !important; }
          .sp-side-column { position:static !important; }
        }
        @media(max-width:480px){
          .sp-4col { grid-template-columns:1fr !important; }
          .sp-head-inner { flex-direction:column !important; gap:12px !important; align-items:flex-start !important; }
          .sp-head-btn { width:100% !important; display:flex !important; justify-content:center !important; }
          .sp-inner { padding:12px !important; }
          .sp-modal-route { flex-direction:column !important; align-items:flex-start !important; }
          .sp-modal-route > div { width:100%; text-align: start !important; }
        }
      `}</style>
      <div className="sp-inner" style={{ maxWidth: 1040, margin: '0 auto', padding: '24px 16px' }}>
        <div
          className="sp-brand-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            marginBottom: 18,
          }}
        >
          <WaselLogo size={44} theme="light" variant="full" />
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              borderRadius: '999px',
              background: 'rgba(0,200,232,0.08)',
              border: '1px solid rgba(0,200,232,0.16)',
              color: 'rgba(239,246,255,0.78)',
              fontSize: '0.72rem',
              fontWeight: 700,
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: DS.green,
                boxShadow: `0 0 10px ${DS.green}`,
              }}
            />
            {ar
              ? 'واصل للحركة اليومية والطرود في الأردن'
              : 'Wasel for daily movement and parcels across Jordan'}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SectionHead({
  emoji,
  title,
  titleAr,
  sub,
  subAr,
  color = DS.cyan,
  action,
}: {
  emoji: React.ReactNode;
  title: string;
  titleAr?: string;
  sub?: string;
  subAr?: string;
  color?: string;
  action?: { label: string; labelAr?: string; onClick: () => void };
}) {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const displayTitle = ar && titleAr ? titleAr : title;
  const displaySub = ar && subAr ? subAr : sub;
  const displayLabel = action && ar && action.labelAr ? action.labelAr : action?.label;

  return (
    <div
      className="sp-head"
      style={{
        background: DS.gradNav,
        borderRadius: r(20),
        padding: '24px 24px',
        marginBottom: 20,
        position: 'relative',
        overflow: 'hidden',
        border: `1px solid ${color}18`,
        boxShadow: '0 8px 32px rgba(8,29,57,0.4)',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(ellipse 55% 80% at 12% 50%,${color}12,transparent)`,
          pointerEvents: 'none',
        }}
      />
      <div
        className="sp-head-inner"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: r(16),
              background: `${color}18`,
              border: `1.5px solid ${color}30`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.9rem',
              flexShrink: 0,
              color,
            }}
          >
            {emoji}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
              <h1 style={{ fontSize: '1.55rem', fontWeight: 800, color: '#F8FBFF', margin: 0 }}>
                {displayTitle}
              </h1>
            </div>
            {displaySub && (
              <p style={{ fontSize: '0.82rem', color: 'rgba(196,220,238,0.88)', margin: 0 }}>
                {displaySub}
              </p>
            )}
          </div>
        </div>
        {action && (
          <button
            onClick={action.onClick}
            className="sp-head-btn"
            style={{
              height: 44,
              padding: '0 22px',
              borderRadius: '99px',
              border: 'none',
              background: DS.gradC,
              color: '#081D39',
              fontWeight: 700,
              fontSize: '0.875rem',
              boxShadow: `0 4px 16px ${DS.cyan}30`,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            {displayLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function CoreExperienceBanner({
  title,
  detail: _detail,
  tone = DS.cyan,
}: {
  title: string;
  detail?: string;
  tone?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        background: `linear-gradient(135deg, ${tone}10, rgba(255,255,255,0.02))`,
        border: `1px solid ${tone}28`,
        borderRadius: r(16),
        padding: '12px 14px',
        marginBottom: 18,
      }}
    >
      <Shield size={16} color={tone} style={{ flexShrink: 0 }} />
      <div style={{ color: 'var(--foreground)', fontWeight: 700, fontSize: '0.9rem' }}>{title}</div>
    </div>
  );
}

