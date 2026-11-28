/**
 * Privacy-aware mobile event instrumentation.
 *
 * Sentry is the mobile observability provider already used by Wasel. Product
 * events are captured as named Sentry messages; non-critical events remain
 * breadcrumbs. No Firebase native SDK is required, so native builds do not
 * depend on an unconfigured Google Services file.
 */
import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';
import { performance as mobilePerformance } from './performance';

interface AnalyticsEvent {
  name: string;
  params?: Record<string, string | number | boolean | null>;
}

interface CrashContext {
  screen?: string;
  action?: string;
  userId?: string;
}

const CAPTURED_EVENTS = new Set([
  'ride_requested',
  'ride_completed',
  'payment_success',
  'payment_failed',
  'login_success',
  'login_failed',
]);

const SENSITIVE_KEY = /(id|origin|destination|phone|email|address|token|secret|password|code|location)/i;

function safeEventParams(params?: AnalyticsEvent['params']): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params ?? {})) {
    if (SENSITIVE_KEY.test(key) || value === null) continue;
    if (typeof value === 'number' || typeof value === 'boolean') {
      safe[key] = value;
    } else if (typeof value === 'string' && value.length <= 64 && /^[a-zA-Z0-9 _.-]+$/.test(value)) {
      safe[key] = value;
    }
  }
  return safe;
}

class AnalyticsService {
  private enabled = true;

  initialize(): void {
    if (!this.enabled) return;
    mobilePerformance.addBreadcrumb('Mobile event instrumentation initialized', 'app.lifecycle');
  }

  setUserId(userId: string): void {
    if (!this.enabled || !userId) return;
    Sentry.setUser({ id: userId });
  }

  setCurrentScreen(screenName: string): void {
    if (!this.enabled) return;
    mobilePerformance.recordNavigation('unknown', screenName);
  }

  logEvent(name: string, params?: AnalyticsEvent['params']): void {
    if (!this.enabled) return;
    const event = { ...safeEventParams(params), platform: Platform.OS };

    if (!CAPTURED_EVENTS.has(name)) {
      mobilePerformance.addBreadcrumb(name, 'product', 'info', event);
      return;
    }

    const level = name.endsWith('_failed') ? 'warning' : 'info';
    Sentry.withScope((scope) => {
      scope.setTag('wasel.event', name);
      scope.setContext('wasel_event', event);
      Sentry.captureMessage('wasel.product_event', level);
    });
  }

  logRideRequested(origin: string, destination: string): void {
    this.logEvent('ride_requested', {
      hasOrigin: Boolean(origin),
      hasDestination: Boolean(destination),
    });
  }

  logDriverMatched(_driverId: string, eta: string): void {
    this.logEvent('driver_matched', { eta });
  }

  logRideStarted(_rideId: string): void {
    this.logEvent('ride_started');
  }

  logRideCompleted(_rideId: string, fare: number): void {
    this.logEvent('ride_completed', { fare });
  }

  logPaymentSuccess(_paymentId: string, amount: number): void {
    this.logEvent('payment_success', { amount });
  }

  logPaymentFailed(_error: string, retryable: boolean): void {
    this.logEvent('payment_failed', { retryable });
  }

  logLoginSuccess(method: string): void {
    this.logEvent('login_success', { method });
  }

  logLoginFailed(_error: string): void {
    this.logEvent('login_failed');
  }

  logNotificationReceived(type: string): void {
    this.logEvent('notification_received', { type });
  }

  setAttribute(key: string, value: string): void {
    if (!this.enabled || SENSITIVE_KEY.test(key)) return;
    Sentry.setTag(key.slice(0, 64), value.slice(0, 128));
  }

  recordCrash(error: Error, context?: CrashContext): void {
    mobilePerformance.captureException(error, {
      screen: context?.screen,
      action: context?.action,
    });
  }

  async flushEvents(): Promise<void> {
    await Sentry.flush(2000);
  }
}

export const analyticsService = new AnalyticsService();
analyticsService.initialize();
