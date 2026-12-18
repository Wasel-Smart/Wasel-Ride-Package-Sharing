import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowLeft,
  BadgeCheck,
  Clock,
  CircleDollarSign,
  Route,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import type { User } from '@supabase/auth-js';
import { WaselLogo } from '../../../components/wasel-ui';
import { WaselButton } from '../../../components/wasel-ui/WaselButton';
import { ThemeToggle } from '../../../components/wasel-ui/ThemeToggle';
import { useLanguage } from '../../../contexts/LanguageContext';
import { tx } from '../../../locales/tx';
import { API_URL } from '../../../services/core';
import { buildLivePreview, STATIC_PREVIEW, type LivePreviewData, type PublicSnapshot } from './livePreview';

import { C, InlineCurrencySwitcher } from '../HomePageShared';

const MobilityOSLandingMap = lazy( () =>
  import( '../MobilityOSLandingMap' ).then( m => ( { default: m.MobilityOSLandingMap } ) ),
);

/**
 * Mounts children only once the wrapper is near the viewport. The hero map pulls
 * in Leaflet and cost ~400 ms of main-thread scripting on mobile, where the map
 * is stacked below the fold. The wrapper reserves the same height as the map so
 * deferring it cannot cause layout shift. Falls back to immediate render when
 * IntersectionObserver is unavailable (old browsers, jsdom).
 */
function DeferUntilVisible ( { minHeight, children }: { minHeight: number; children: ReactNode } ) {
  const ref = useRef<HTMLDivElement | null>( null );
  const [ visible, setVisible ] = useState( () => typeof IntersectionObserver === 'undefined' );

  useEffect( () => {
    if ( visible ) { return; }
    const node = ref.current;
    if ( !node ) { return; }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) {
        setVisible( true );
        observer.disconnect();
      }
    }, { rootMargin: '300px 0px' } );
    observer.observe( node );
    return () => observer.disconnect();
  }, [ visible ] );

  return <div ref={ ref } style={ { minHeight } }>{ visible ? children : null }</div>;
}
/**
 * The hero map is decorative, so a failed chunk or a draw error must never leave a
 * broken-looking blank card. Falls back to the same calm skeleton used while loading.
 */
class MapBoundary extends Component<{ minHeight: number; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError () {
    return { failed: true };
  }

  componentDidCatch ( error: unknown ) {
    if ( import.meta.env.DEV ) {
      console.warn( '[Wasel] Hero map failed to load:', error );
    }
  }

  render () {
    if ( this.state.failed ) {
      return <div className="wasel-home-map-skeleton" style={ { minHeight: this.props.minHeight } } aria-hidden="true" />;
    }
    return this.props.children;
  }
}

interface HomeHeroSectionProps {
  ar: boolean;
  user: User | null;
  firstName: string;
  onNavigate: ( path: string, source?: string ) => void;
  primaryTripPath: string;
}

const heroProof = [
  {
    icon: BadgeCheck,
    labelKey: 'homeContent.proof_verified_label',
    detailKey: 'homeContent.proof_verified_detail',
    accent: C.green,
  },
  {
    icon: CircleDollarSign,
    labelKey: 'homeContent.proof_price_label',
    detailKey: 'homeContent.proof_price_detail',
    accent: C.gold,
  },
  {
    icon: Clock,
    labelKey: 'homeContent.proof_coordination_label',
    detailKey: 'homeContent.proof_coordination_detail',
    accent: 'var(--primary)',
  },
] as const;

function useLiveRoutePreview(): { data: LivePreviewData; isLive: boolean } {
  const [data, setData] = useState<LivePreviewData>(STATIC_PREVIEW);
  // Stays false until the public snapshot actually answers with a real
  // Amman -> Aqaba price, so the hero never claims "LIVE" over sample numbers.
  const [isLive, setIsLive] = useState(false);

  useEffect(() => {
    if (!API_URL) {return;}
    const controller = new AbortController();
    fetch(`${API_URL}/mobility-os/public-snapshot`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(r => (r.ok ? r.json() : null))
      .then((json: PublicSnapshot | null) => {
        const live = buildLivePreview(json);
        if (!live) {return;}
        setData(live);
        setIsLive(true);
      })
      .catch(() => { /* keep the labelled sample */ });
    return () => controller.abort();
  }, []);

  return { data, isLive };
}

function ProductCommandPreview ( { ar }: { ar: boolean } ) {
  const { t } = useLanguage();
  const { data: live, isLive } = useLiveRoutePreview();

  return (
    <div
      className="wasel-home-preview-panel"
      aria-label={ t( 'homeHeroSection.wasel_product_preview' ) }
    >
      <div className="wasel-home-preview-top">
        <div>
          <div className="wasel-home-kicker">{ tx( 'homeHeroSection.route_preview_kicker' ) }</div>
          <div className="wasel-home-preview-title">
            { tx( 'homeHeroSection.route_preview_title' ) }
          </div>
        </div>
        <div
          className={ isLive ? 'wasel-home-live-chip' : 'wasel-home-live-chip wasel-home-live-chip--sample' }
          title={ isLive
            ? undefined
            : ( ar ? 'أرقام توضيحية لحين تحميل البيانات المباشرة' : 'Illustrative figures until live data loads' ) }
        >
          <span />
          { isLive
            ? tx( 'homeHeroSection.live_chip_label' )
            : ( ar ? 'عيّنة' : 'Sample' ) }
        </div>
      </div>

      <div className="wasel-home-map-frame">
        <DeferUntilVisible minHeight={ 330 }>
          <MapBoundary minHeight={ 330 }>
          { /* Skeleton, not a second .wasel-home-map-frame: that nested a bordered frame inside the frame. */ }
          <Suspense fallback={ <div className="wasel-home-map-skeleton" style={ { minHeight: 330 } } aria-hidden="true" /> }>
            <MobilityOSLandingMap
              focusRouteId="amman-aqaba"
              focusLabel={ ar ? 'عمان إلى العقبة' : 'Amman to Aqaba' }
              demandPressure={ live.demandPressure }
              utilization={ live.utilization }
              preferredHeight={ 330 }
              minimalText
              showOverlay={ false }
            />
          </Suspense>
          </MapBoundary>
        </DeferUntilVisible>
      </div>

    </div>
  );
}

function LangToggle () {
  const { language, setLanguage } = useLanguage();
  const ar = language === 'ar';
  return (
    <button
      type="button"
      onClick={ () => setLanguage( ar ? 'en' : 'ar' ) }
      title={ tx( 'homeHeroSection.lang_toggle_title' ) }
      className="wasel-home-section-action"
      style={ { height: 34, padding: '0 12px', fontSize: '0.8125rem' } }
    >
      { ar ? 'EN' : 'AR' }
    </button>
  );
}

export function HomeHeroSection ( {
  ar,
  user,
  firstName,
  onNavigate,
  primaryTripPath,
}: HomeHeroSectionProps ) {
  const proofItems = heroProof;

  return (
    <motion.section className="wasel-home-hero" initial={ false }>
      <span className="wasel-home-aurora wasel-home-aurora-cyan" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-green" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-orange" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-gold" aria-hidden="true" />

      <div className="wasel-home-hero-copy">
        <div className="wasel-home-nav">
          <div className="wasel-home-nav-left">
            <div className="wasel-home-brand-stack">
              <div className="wasel-home-eyebrow">
                <Shield size={ 13 } color={ 'var(--primary)' } />
                { tx( 'homeHeroSection.eyebrow_network' ) }
              </div>
              { /* No explicit theme: the wordmark asset must follow the page theme. A hardcoded
                   "light" asset is the white wordmark, which vanishes on the light-mode hero. */ }
              <WaselLogo size={ 44 } variant="full" />
            </div>
          </div>
          <div className="wasel-home-nav-actions">
            <LangToggle />
            <ThemeToggle ar={ ar } />
            { user ? <InlineCurrencySwitcher ar={ ar } /> : null }
          </div>
        </div>

        <div style={ { marginTop: 26 } }>
          <span className="wasel-first-only-badge">
            <span className="wasel-first-only-badge-dot" aria-hidden="true" />
            <span className="wasel-first-only-badge-label">
              <ShieldCheck size={ 14 } color={ 'var(--primary)' } aria-hidden="true" />
              <strong>{ tx( 'homeHeroSection.first_only_badge' ) }</strong>
            </span>
          </span>
        </div>

        <h1 className="wasel-home-title wasel-home-hero-title">
          { tx( 'homeHeroSection.hero_title' ) }
        </h1>

        <p className="wasel-home-lead">
          { firstName
            ? tx( 'homeHeroSection.hero_lead_user' ).replace( '{name}', firstName )
            : tx( 'homeHeroSection.hero_lead_guest' ) }
        </p>

        <div className="wasel-home-proof-row">
          { proofItems.map( item => {
            const Icon = item.icon;
            return (
              <div key={ item.labelKey } className="wasel-home-proof-pill">
                <span className="wasel-home-proof-pill-icon" style={ { color: item.accent, background: `${ item.accent }14` } }>
                  <Icon size={ 16 } />
                </span>
                <div>
                  <strong style={ { color: 'var(--foreground)' } }>{ tx( item.labelKey ) }</strong>
                  <small style={ { color: 'var(--muted-foreground)' } }>{ tx( item.detailKey ) }</small>
                </div>
              </div>
            );
          } ) }
        </div>

        <div className="wasel-home-hero-actions">
          <WaselButton
            type="button"
            onClick={ () => onNavigate( primaryTripPath, 'hero_primary_route' ) }
            variant="primary"
            size="lg"
            icon={ <Route size={ 17 } /> }
            iconEnd={ ar ? <ArrowLeft size={ 16 } /> : <ArrowRight size={ 16 } /> }
          >
            { tx( 'homeHeroSection.cta_find_route' ) }
          </WaselButton>
elButton>
        </div>

      </div>

      <div className="wasel-home-hero-aside">
        <ProductCommandPreview ar={ ar } />
      </div>
    </motion.section>
  );
}

function LangToggle () {
  const { language, setLanguage } = useLanguage();
  const ar = language === 'ar';
  return (
    <button
      type="button"
      onClick={ () => setLanguage( ar ? 'en' : 'ar' ) }
      title={ tx( 'homeHeroSection.lang_toggle_title' ) }
      className="wasel-home-section-action"
      style={ { height: 34, padding: '0 12px', fontSize: '0.8125rem' } }
    >
      { ar ? 'EN' : 'AR' }
    </button>
  );
}

export function HomeHeroSection ( {
  ar,
  user,
  firstName,
  onNavigate,
  primaryTripPath,
  tickerItems = [],
}: HomeHeroSectionProps ) {
  const proofItems = heroProof;

  return (
    <motion.section className="wasel-home-hero" initial={ false }>
      <span className="wasel-home-aurora wasel-home-aurora-cyan" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-green" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-orange" aria-hidden="true" />
      <span className="wasel-home-aurora wasel-home-aurora-gold" aria-hidden="true" />

      <div className="wasel-home-hero-copy">
        <div className="wasel-home-nav">
          <div className="wasel-home-nav-left">
            <div className="wasel-home-brand-stack">
              <div className="wasel-home-eyebrow">
                <Shield size={ 13 } color={ 'var(--primary)' } />
                { tx( 'homeHeroSection.eyebrow_network' ) }
              </div>
              { /* No explicit theme: the wordmark asset must follow the page theme. A hardcoded
                   "light" asset is the white wordmark, which vanishes on the light-mode hero. */ }
              <WaselLogo size={ 44 } variant="full" />
            </div>
          </div>
          <div className="wasel-home-nav-actions">
            <LangToggle />
            <ThemeToggle ar={ ar } />
            { user ? <InlineCurrencySwitcher ar={ ar } /> : null }
          </div>
        </div>

        <div style={ { marginTop: 26 } }>
          <span className="wasel-first-only-badge">
            <span className="wasel-first-only-badge-dot" aria-hidden="true" />
            <span className="wasel-first-only-badge-label">
              <ShieldCheck size={ 14 } color={ 'var(--primary)' } aria-hidden="true" />
              <strong>{ tx( 'homeHeroSection.first_only_badge' ) }</strong>
            </span>
          </span>
        </div>

        <h1 className="wasel-home-title wasel-home-hero-title">
          { tx( 'homeHeroSection.hero_title' ) }
        </h1>

        <p className="wasel-home-lead">
          { firstName
            ? tx( 'homeHeroSection.hero_lead_user' ).replace( '{name}', firstName )
            : tx( 'homeHeroSection.hero_lead_guest' ) }
        </p>

        <div className="wasel-home-proof-row">
          { proofItems.map( item => {
            const Icon = item.icon;
            return (
              <div key={ item.labelKey } className="wasel-home-proof-pill">
                <span className="wasel-home-proof-pill-icon" style={ { color: item.accent, background: `${ item.accent }14` } }>
                  <Icon size={ 16 } />
                </span>
                <div>
                  <strong style={ { color: 'var(--foreground)' } }>{ tx( item.labelKey ) }</strong>
                  <small style={ { color: 'var(--muted-foreground)' } }>{ tx( item.detailKey ) }</small>
                </div>
              </div>
            );
          } ) }
        </div>

        <div className="wasel-home-hero-actions">
          <WaselButton
            type="button"
            onClick={ () => onNavigate( primaryTripPath, 'hero_primary_route' ) }
            variant="primary"
            size="lg"
            icon={ <Route size={ 17 } /> }
            iconEnd={ ar ? <ArrowLeft size={ 16 } /> : <ArrowRight size={ 16 } /> }
          >
            { tx( 'homeHeroSection.cta_find_route' ) }
          </WaselButton>
elButton>
        </div>

        <CorridorTicker items={ tickerItems } ar={ ar } />
      </div>

      <div className="wasel-home-hero-aside">
        <ProductCommandPreview ar={ ar } />
      </div>
    </motion.section>
  );
}
