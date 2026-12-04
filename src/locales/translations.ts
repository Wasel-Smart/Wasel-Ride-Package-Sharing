import { common } from './chunks/common';
import { auth } from './chunks/auth';
import { landing } from './chunks/landing';
import { dashboard } from './chunks/dashboard';
import { header } from './chunks/header';
import { sidebar } from './chunks/sidebar';
import { services } from './chunks/services';
import { trips } from './chunks/trips';
import { messages } from './chunks/messages';
import { notifications } from './chunks/notifications';
import { payments } from './chunks/payments';
import { settings } from './chunks/settings';
import { profile } from './chunks/profile';
import { verification } from './chunks/verification';
import { admin } from './chunks/admin';
import { legal } from './chunks/legal';
import { support } from './chunks/support';
import { errors } from './chunks/errors';
import { success } from './chunks/success';
import { onboarding } from './chunks/onboarding';
import { cliq } from './chunks/cliq';
import { iraq } from './chunks/iraq';
import { system } from './chunks/system';
import { driverPageExpanded } from './chunks/driverPageExpanded';
import { profileExpanded } from './chunks/profileExpanded';
import { settingsExpanded } from './chunks/settingsExpanded';
import { homeSections } from './chunks/homeSections';
import { offerRide } from './chunks/offerRide';
import { activity } from './chunks/activity';
import { trustCenterExpanded } from './chunks/trustCenterExpanded';
import { scheduleExpanded } from './chunks/scheduleExpanded';
import { safetyExpanded } from './chunks/safetyExpanded';
import { app } from './chunks/app';
import { errorBoundary } from './chunks/errorBoundary';
import { accountDeletionDialog } from './chunks/accountDeletionDialog';
import { cookieConsentBanner } from './chunks/cookieConsentBanner';
import { imageWithFallback } from './chunks/imageWithFallback';
import { liveTripTracking } from './chunks/liveTripTracking';
import { mapWrapper } from './chunks/mapWrapper';
import { pWAInstallPrompt } from './chunks/pWAInstallPrompt';
import { popularRoutes } from './chunks/popularRoutes';
import { rateDriverModal } from './chunks/rateDriverModal';
import { appErrorBoundary } from './chunks/appErrorBoundary';
import { sessionTimeoutWarning } from './chunks/sessionTimeoutWarning';
import { tripChat } from './chunks/tripChat';
import { tripProgressCard } from './chunks/tripProgressCard';
import { oAuthStatus } from './chunks/oAuthStatus';
import { waselMap } from './chunks/waselMap';
import { adminDashboardPage } from './chunks/adminDashboardPage';
import { adminUsersPage } from './chunks/adminUsersPage';
import { adminDisputesPage } from './chunks/adminDisputesPage';
import { busPage } from './chunks/busPage';
import { driverPage } from './chunks/driverPage';
import { mobilityOSLandingMap } from './chunks/mobilityOSLandingMap';
import { homeContent } from './chunks/homeContent';
import { conversionSections } from './chunks/conversionSections';
import { homeHeroSection } from './chunks/homeHeroSection';
import { privacyPolicy } from './chunks/privacyPolicy';
import { securityPage } from './chunks/securityPage';
import { termsOfService } from './chunks/termsOfService';
import { corridorCard } from './chunks/corridorCard';
import { mobilityOSCore } from './chunks/mobilityOSCore';
import { mobilityOSPage } from './chunks/mobilityOSPage';
import { observabilityDashboard } from './chunks/observabilityDashboard';
import { operationsOverviewPage } from './chunks/operationsOverviewPage';
import { packageReturnsPanel } from './chunks/packageReturnsPanel';
import { packageSendPanel } from './chunks/packageSendPanel';
import { packageTrackPanel } from './chunks/packageTrackPanel';
import { packagesPage } from './chunks/packagesPage';
import { waselPlusPage } from './chunks/waselPlusPage';
import { settingsPage } from './chunks/settingsPage';
import { privacySettings } from './chunks/privacySettings';
import { returnMatching } from './chunks/returnMatching';
import { findRideCard } from './chunks/findRideCard';
import { findRideTripDetailModal } from './chunks/findRideTripDetailModal';
import { offerRideFormPanel } from './chunks/offerRideFormPanel';
import { offerRideIncomingRequests } from './chunks/offerRideIncomingRequests';
import { findRidePage } from './chunks/findRidePage';
import { offerRidePage } from './chunks/offerRidePage';
import { pageShared } from './chunks/pageShared';
import { serviceFlowPlaybook } from './chunks/serviceFlowPlaybook';
import { supportPage } from './chunks/supportPage';
import { myTripsPage } from './chunks/myTripsPage';
import { insightsTab } from './chunks/insightsTab';
import { overviewTab } from './chunks/overviewTab';
import { walletActionModals } from './chunks/walletActionModals';
import { walletShared } from './chunks/walletShared';
import { configErrorPage } from './chunks/configErrorPage';
import { pageUtils } from './chunks/pageUtils';
import { waselAuth } from './chunks/waselAuth';
import { waselAuthCallback } from './chunks/waselAuthCallback';
import { waselServiceShared } from './chunks/waselServiceShared';
import { worldClassAuthPage } from './chunks/worldClassAuthPage';
import { liveGeoTracking } from './chunks/liveGeoTracking';
import { protectedOutlet } from './chunks/protectedOutlet';
import { routeFallback } from './chunks/routeFallback';
import { corridorBetaFocusSection } from './chunks/corridorBetaFocusSection';
import { NAMESPACE_KEY } from './namespaceKey';

export type Language = 'en' | 'ar';

export type TranslationNode = string | { [key: string]: TranslationNode };

interface ChunkPair {
  readonly en: { readonly [key: string]: TranslationNode };
  readonly ar: { readonly [key: string]: TranslationNode };
}

/**
 * Every locale chunk, keyed by the namespace call sites use (`tx('<chunk>.<key>')`).
 *
 * ORDER MATTERS: chunks are merged into the legacy flat table in this order, exactly as the
 * previous hand-written spread did, so the flat table (and every call site that still relies
 * on it, e.g. namespaces that are not chunk names) resolves to the same values as before.
 */
const CHUNKS: Readonly<Record<string, ChunkPair>> = {
  common,
  auth,
  landing,
  dashboard,
  header,
  sidebar,
  services,
  trips,
  messages,
  notifications,
  payments,
  settings,
  profile,
  verification,
  admin,
  legal,
  support,
  errors,
  success,
  onboarding,
  cliq,
  iraq,
  system,
  driverPageExpanded,
  profileExpanded,
  settingsExpanded,
  homeSections,
  offerRide,
  activity,
  trustCenterExpanded,
  scheduleExpanded,
  safetyExpanded,
  app,
  errorBoundary,
  accountDeletionDialog,
  cookieConsentBanner,
  imageWithFallback,
  liveTripTracking,
  mapWrapper,
  pWAInstallPrompt,
  popularRoutes,
  rateDriverModal,
  appErrorBoundary,
  sessionTimeoutWarning,
  tripChat,
  tripProgressCard,
  oAuthStatus,
  waselMap,
  adminDashboardPage,
  adminUsersPage,
  adminDisputesPage,
  busPage,
  driverPage,
  mobilityOSLandingMap,
  homeContent,
  conversionSections,
  homeHeroSection,
  privacyPolicy,
  securityPage,
  termsOfService,
  corridorCard,
  mobilityOSCore,
  mobilityOSPage,
  observabilityDashboard,
  operationsOverviewPage,
  packageReturnsPanel,
  packageSendPanel,
  packageTrackPanel,
  packagesPage,
  waselPlusPage,
  settingsPage,
  privacySettings,
  returnMatching,
  findRideCard,
  findRideTripDetailModal,
  offerRideFormPanel,
  offerRideIncomingRequests,
  findRidePage,
  offerRidePage,
  pageShared,
  serviceFlowPlaybook,
  supportPage,
  myTripsPage,
  insightsTab,
  overviewTab,
  walletActionModals,
  walletShared,
  configErrorPage,
  pageUtils,
  waselAuth,
  waselAuthCallback,
  waselServiceShared,
  worldClassAuthPage,
  liveGeoTracking,
  protectedOutlet,
  routeFallback,
  corridorBetaFocusSection,
};

function sameNode(a: TranslationNode | undefined, b: TranslationNode | undefined): boolean {
  if (a === b) {return true;}
  if (a === undefined || b === undefined) {return false;}
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Builds the two language tables.
 *
 * 1. The legacy FLAT table: every chunk spread into one object (last chunk wins on a clash).
 * 2. A namespaced overlay under NAMESPACE_KEY holding ONLY the chunk-scoped values that the
 *    flat table lost to a later chunk. Keeping just the shadowed entries means the generated
 *    JSON stays small, while `tx('chunk.key')` can always recover the chunk's own text.
 *
 * A key is overlaid for BOTH languages when it is shadowed in either, and only when the
 * chunk defines it in both, so en and ar always expose the same key set (the translation
 * drift check flattens both tables and compares their keys).
 */
function buildTables(): Record<Language, TranslationNode> {
  const flatEn: Record<string, TranslationNode> = {};
  const flatAr: Record<string, TranslationNode> = {};
  for (const chunk of Object.values(CHUNKS)) {
    Object.assign(flatEn, chunk.en);
    Object.assign(flatAr, chunk.ar);
  }

  const overlayEn: Record<string, Record<string, TranslationNode>> = {};
  const overlayAr: Record<string, Record<string, TranslationNode>> = {};
  for (const [chunkName, chunk] of Object.entries(CHUNKS)) {
    for (const key of Object.keys(chunk.en)) {
      const enValue = chunk.en[key];
      const arValue = chunk.ar[key];
      if (enValue === undefined || arValue === undefined) {continue;}

      const shadowed = !sameNode(flatEn[key], enValue) || !sameNode(flatAr[key], arValue);
      if (!shadowed) {continue;}

      (overlayEn[chunkName] ??= {})[key] = enValue;
      (overlayAr[chunkName] ??= {})[key] = arValue;
    }
  }

  return {
    en: { ...flatEn, [NAMESPACE_KEY]: overlayEn },
    ar: { ...flatAr, [NAMESPACE_KEY]: overlayAr },
  };
}

export const translations: Record<Language, TranslationNode> = buildTables();
