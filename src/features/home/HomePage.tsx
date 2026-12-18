import { useEffect, useMemo, useRef, useState } from 'react';
import { Package, Bus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useIframeSafeNavigate } from '../../hooks/useIframeSafeNavigate';
import { WaselButton } from '../../components/wasel-ui/WaselButton';
import { CurrencyService } from '../../utils/currency';
import { trackUserAction } from '../../utils/monitoring';
import { API_URL } from '../../services/core';
import { WaselErrorBoundary } from '../../components/ErrorBoundary';
import { readCookieDecision, saveCookieDecision } from '../../utils/analyticsConsent';
import { ActiveTripsBanner } from '../../components/TripProgressCard';
import { C, F, POPULAR_ROUTES } from './HomePageShared';
import cookieBannerStyles from './sections/CookieBanner.module.css';
import {
  CorridorsSection,
  CorridorBetaFocusSection,
  CoverageSection,
  FinalCtaBanner,
  HomeHeroSection,
  HomePageStyles,
  LandingLegalFooter,
  LandingSections,
  OnboardingDemoSection,
  ProofSection,
  QuickActionsSection,
  SignedInUtilitySection,
  StructuredData,
  TrustPagesSection,
  type CorridorCard,
  type QuickAction,
} from './HomePageSections';

interface LiveCorridor {
  id: string;
  from: string;
  to: string;
  priceJod: number;
  demand: number;
  seatsTotal: number;
  seatsBooked: number;
  updatedAt: string;
}

interface CookieBannerProps {
  bannerRef: React.RefObject<HTMLDivElement | null>;
  onAccept: () => void;
  onDecline: () => void;
  t: ( key: string ) => string;
}

function CookieBanner ( { bannerRef, onAccept, onDecline, t }: CookieBannerProps ) {
  return (
    <div
      ref={ bannerRef }
      className={ cookieBannerStyles.cookieBanner }
      role="dialog"
      aria-label={ t( 'cookieConsentBanner.cookie_consent' ) }
      aria-modal="true"
    >
      <span className={ cookieBannerStyles.cookieBannerContent }>
        { t( 'cookieConsentBanner.description' ) }{ ' ' }
        <a
          href="/app/privacy"
          className={ cookieBannerStyles.cookieBannerLink }
        >
          { t( 'cookieConsentBanner.privacy_policy' ) }
        </a>
      </span>
      <div className={ cookieBannerStyles.cookieBannerActions }>
        <WaselButton
          variant="ghost"
          size="sm"
          onClick={ onDecline }
        >
          { t( 'cookieConsentBanner.reject_all' ) }
        </WaselButton>
        <WaselButton
          variant="primary"
          size="sm"
          onClick={ onAccept }
        >
          { t( 'cookieConsentBanner.accept_all' ) }
        </WaselButton>
      </div>
    </div>
  );
}

function useCookieConsent () {
  const [ decision, setDecision ] = useState( readCookieDecision );
  const cookieBannerRef = useRef<HTMLDivElement | null>( null );

  // Language is intentionally NOT auto-detected here. /initial-locale.js and
  // LanguageProvider already apply one rule before first paint (Arabic default,
  // only a saved "en" selects English). Flipping language after mount repainted
  // the whole hero RTL -> LTR and was the largest source of layout shift.

  const acceptCookies = () => {
    saveCookieDecision( 'accepted' );
    setDecision( 'accepted' );
  };

  const declineCookies = () => {
    saveCookieDecision( 'declined' );
    setDecision( 'declined' );
  };

  useEffect( () => {
    if ( decision !== null ) { return; }

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    cookieBannerRef.current
      ?.querySelector<HTMLElement>( 'button:not([disabled]), a[href]' )
      ?.focus();

    return () => previousFocus?.focus();
  }, [ decision ] );

  useEffect( () => {
    if ( decision !== null ) { return; }

    const handleKeyDown = ( e: KeyboardEvent ) => {
      if ( e.key === 'Escape' ) {
        declineCookies();
        return;
      }
      if ( e.key !== 'Tab' ) { return; }
      const banner = cookieBannerRef.current;
      if ( !banner ) { return; }
      const focusable = Array.from(
        banner.querySelectorAll<HTMLElement>( 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])' )
      );
      if ( focusable.length === 0 ) { return; }
      const first = focusable.at( 0 );
      const last = focusable.at( -1 );
      if ( !first || !last ) { return; }
      if ( e.shiftKey ) {
        if ( document.activeElement === first ) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if ( document.activeElement === last ) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener( 'keydown', handleKeyDown );
    return () => document.removeEventListener( 'keydown', handleKeyDown );
  }, [ decision ] );

  return {
    cookieConsented: decision !== null,
    cookieDeclined: decision === 'declined',
    cookieBannerRef,
    acceptCookies,
    declineCookies,
  };
}

function useHomeQuickActions ( t: ( key: string ) => string ) {
  return useMemo<QuickAction[]>( () => [
    {
      icon: Package,
      title: t( 'homeSections.sendPackageTitle' ),
      desc: t( 'homeSections.sendPackageDesc' ),
      color: C.orange,
      dim: C.orangeDim,
      border: C.orangeDim,
      path: '/packages',
    },
    {
      icon: Bus,
      title: t( 'homeSections.busFallbackTitle' ),
      desc: t( 'homeSections.busFallbackDesc' ),
      color: C.green,
      dim: C.greenDim,
      border: C.greenDim,
      path: '/bus',
    },
  ], [ t ] );
}

function useCorridorCards ( ar: boolean, svc: CurrencyService, t: ( key: string ) => string ) {
  const [ liveCorridors, setLiveCorridors ] = useState<LiveCorridor[]>( [] );
  const [ corridorsLoading, setCorridorsLoading ] = useState( Boolean( API_URL ) );

  useEffect( () => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadCorridors () {
      try {
        const res = await fetch( `${ API_URL }/mobility-os/public-snapshot`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        } );
        if ( !res.ok ) { throw new Error( `snapshot_${ res.status }` ); }
        const data = ( await res.json() ) as { corridors?: LiveCorridor[] };
        if ( !cancelled && Array.isArray( data.corridors ) ) {
          setLiveCorridors( data.corridors );
        }
      } catch {
        if ( !cancelled ) { setLiveCorridors( [] ); }
      } finally {
        if ( !cancelled ) { setCorridorsLoading( false ); }
      }
    }

    if ( API_URL ) {
      void loadCorridors();
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [] );

  const cards = useMemo<CorridorCard[]>( () => {
    if ( !corridorsLoading && liveCorridors.length > 0 ) {
      return liveCorridors.map( ( item, index ) => {
        const from = item.from || '';
        const to = item.to || '';
        const occupancy = item.seatsTotal > 0 ? Math.round( ( item.seatsBooked / item.seatsTotal ) * 100 ) : 0;
        return {
          key: item.id,
          title: ar ? `${ item.from } ← ${ item.to }` : `${ item.from } → ${ item.to }`,
          detail: `${ svc.formatFromJOD( item.priceJod ) } ${ ar ? 'لكرسي' : 'per seat' } · ${ occupancy }% ${ ar ? 'محجوز' : 'booked' }`,
          meta: `${ ar ? 'الضغط' : 'Pressure' } ${ item.demand.toFixed( 2 ) }x`,
          priceLabel: svc.formatFromJOD( item.priceJod ),
          statLabel: `${ occupancy }% ${ ar ? 'محجوز' : 'booked' }`,
          insight: index === 0
            ? ( ar ? 'أفضل توازن بين العرض والطلب اليوم' : 'Best balance of supply and demand today' )
            : ( ar ? 'حركة واضحة على هذا المسار الآن' : 'Visible live movement on this corridor' ),
          featured: index === 0,
          path: `/find-ride?from=${ encodeURIComponent( from ) }&to=${ encodeURIComponent( to ) }&search=1`,
          accent: 'var(--primary)',
        };
      } );
    }

    // Fallback is the static popular-routes list. Per-device growth events are
    // not shown here: they are the visitor's own activity, not platform-wide
    // "active now" counts.
    return POPULAR_ROUTES.slice( 0, 3 ).map( ( route, index ) => ( {
      key: `${ route.from }-${ route.to }`,
      title: ar ? `${ route.fromAr } ← ${ route.toAr }` : `${ route.from } → ${ route.to }`,
      detail: `${ route.dist } ${ ar ? 'كم' : 'km' } - ${ svc.formatFromJOD( route.priceJod ) }`,
      meta: t( 'homeSections.popularCorridor' ),
      priceLabel: svc.formatFromJOD( route.priceJod ),
      statLabel: `${ route.dist } ${ ar ? 'كم' : 'km' }`,
      insight: index === 0 ? t( 'homeSections.balancedPick' ) : t( 'homeSections.readyForComparison' ),
      featured: index === 0,
      path: `/find-ride?from=${ encodeURIComponent( route.from ) }&to=${ encodeURIComponent( route.to ) }`,
      accent: route.color,
    } ) );
  }, [ ar, svc, t, liveCorridors, corridorsLoading ] );

  return { cards };
}

export function HomePage () {
  const { language, dir, t } = useLanguage();
  const { user } = useAuth();
  const navigate = useIframeSafeNavigate();

  const ar = language === 'ar';
  const svc = CurrencyService.getInstance();
  const firstName = user?.user_metadata?.name?.split( ' ' )[ 0 ] || user?.email?.split( '@' )[ 0 ] || '';
  const primaryTripPath = '/find-ride';

  const { cookieConsented, cookieDeclined, cookieBannerRef, acceptCookies, declineCookies } =
    useCookieConsent();
  const { cards: corridorCards } = useCorridorCards( ar, svc, t );
  const quickActions = useHomeQuickActions( t );

  useEffect( () => {
    if ( typeof window !== 'undefined' && 'performance' in window ) {
      window.performance.mark( 'wasel_home_visible' );
    }
    trackUserAction( 'homepage.view', {
      signedIn: Boolean( user?.id ),
      language,
    } );
  }, [ language, user?.id ] );

  const handleNavigate = ( path: string, source = 'homepage' ) => {
    trackUserAction( 'homepage.cta_click', {
      source,
      path,
      signedIn: Boolean( user?.id ),
    } );
    navigate( path );
  };

  return (
    <WaselErrorBoundary>
      <div className="wasel-home-shell" dir={ dir } style={ { color: 'var(--foreground)', fontFamily: F } }>
        <HomePageStyles />
        <StructuredData ar={ ar } />

        { !cookieConsented && !cookieDeclined && (
          <CookieBanner
            bannerRef={ cookieBannerRef }
            onAccept={ acceptCookies }
            onDecline={ declineCookies }
            t={ t }
          />
        ) }

        <div className="wasel-home-container relative z-10">
          <HomeHeroSection
            ar={ ar }
            firstName={ firstName }
            onNavigate={ handleNavigate }
            primaryTripPath={ primaryTripPath }
          />

          { user && <ActiveTripsBanner onNavigate={ handleNavigate } /> }

          <QuickActionsSection quickActions={ quickActions } onNavigate={ handleNavigate } />

          <CorridorsSection corridorCards={ corridorCards } onNavigate={ handleNavigate } />

          <LandingLegalFooter ar={ ar } onNavigate={ handleNavigate } />
        </div>
      </div>
    </WaselErrorBoundary>
  );
}

export default HomePage;
