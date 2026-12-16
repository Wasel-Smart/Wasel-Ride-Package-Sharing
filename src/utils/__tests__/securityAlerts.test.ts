/**
 * Tests for SecurityAlertManager pure logic.
 * Uses the singleton exported from securityAlerts.ts.
 * We reset its internal state between tests via the public API only.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock Supabase and fetch so persistAlert never actually fires
vi.mock('../supabase/client', () => ({ supabase: null }));
vi.mock('../api', () => ({ getApiHeaders: vi.fn(() => ({})) }));
vi.mock('../monitoring', () => ({
  logger: { warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../sanitization', () => ({ sanitizeLogMessage: (s: string) => s }));
global.fetch = vi.fn().mockResolvedValue({ ok: true });

// Import AFTER mocks so the module-level side-effect (configure) runs clean
import securityAlertManager from '../securityAlerts';
import type { SecurityAlertEvent } from '../securityAlerts';

function flushAlerts() {
  // Drain the active alerts list by resolving all of them
  securityAlertManager.getActiveAlerts().forEach(a => securityAlertManager.resolve(a.id));
}

let testClock = Date.now();

beforeEach(() => {
  // Advance beyond the longest rule cooldown so singleton state cannot leak
  // between otherwise independent tests.
  testClock += 31 * 60 * 1000;
  vi.spyOn(Date, 'now').mockReturnValue(testClock);
  flushAlerts();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('evaluate — rule matching', () => {
  it('fires the brute-force rule at 5+ auth failures', () => {
    const event: SecurityAlertEvent = { type: 'auth_failure', count: 5 };
    securityAlertManager.evaluate(event);
    const alerts = securityAlertManager.getActiveAlerts();
    expect(alerts.some(a => a.title === 'Brute Force Login Attempt')).toBe(true);
  });

  it('does not fire the brute-force rule at 4 failures', () => {
    const event: SecurityAlertEvent = { type: 'auth_failure', count: 4 };
    securityAlertManager.evaluate(event);
    expect(securityAlertManager.getActiveAlerts()).toHaveLength(0);
  });

  it('fires the privilege-escalation rule for admin target', () => {
    const event: SecurityAlertEvent = {
      type: 'authz_failure',
      context: { targetRole: 'admin' },
    };
    securityAlertManager.evaluate(event);
    expect(
      securityAlertManager.getActiveAlerts().some(a => a.title === 'Privilege Escalation Attempt'),
    ).toBe(true);
  });

  it('fires the credential-exposure rule immediately (no cooldown)', () => {
    securityAlertManager.evaluate({ type: 'credential_exposure' });
    securityAlertManager.resolve(securityAlertManager.getActiveAlerts()[0]!.id);
    securityAlertManager.evaluate({ type: 'credential_exposure' });
    expect(securityAlertManager.getActiveAlerts()).toHaveLength(1);
  });

  it('fires the mass-data-export rule at 3+ exports', () => {
    securityAlertManager.evaluate({ type: 'data_export', count: 3 });
    expect(
      securityAlertManager.getActiveAlerts().some(a => a.title === 'Mass Data Export'),
    ).toBe(true);
  });

  it('fires the session-hijack rule when suspicious is true', () => {
    securityAlertManager.evaluate({
      type: 'session_ip_change',
      context: { suspicious: true },
    });
    expect(
      securityAlertManager.getActiveAlerts().some(a => a.title === 'Possible Session Hijack'),
    ).toBe(true);
  });

  it('does not fire the session-hijack rule when suspicious is false', () => {
    securityAlertManager.evaluate({
      type: 'session_ip_change',
      context: { suspicious: false },
    });
    expect(
      securityAlertManager.getActiveAlerts().filter(a => a.title === 'Possible Session Hijack'),
    ).toHaveLength(0);
  });
});

describe('acknowledge and resolve', () => {
  it('marks an alert as acknowledged', () => {
    securityAlertManager.evaluate({ type: 'auth_failure', count: 5 });
    const alert = securityAlertManager.getActiveAlerts()[0]!;
    expect(alert.acknowledged).toBe(false);
    securityAlertManager.acknowledge(alert.id);
    expect(securityAlertManager.getActiveAlerts()[0]!.acknowledged).toBe(true);
  });

  it('resolve removes the alert from active list', () => {
    securityAlertManager.evaluate({ type: 'auth_failure', count: 5 });
    const alert = securityAlertManager.getActiveAlerts()[0]!;
    securityAlertManager.resolve(alert.id);
    expect(securityAlertManager.getActiveAlerts()).toHaveLength(0);
  });
});

describe('getAlertCount', () => {
  it('returns correct totals', () => {
    securityAlertManager.evaluate({ type: 'auth_failure', count: 5 }); // brute-force = critical
    securityAlertManager.evaluate({ type: 'data_export', count: 3 });   // mass-export = warning
    const count = securityAlertManager.getAlertCount();
    expect(count.total).toBe(2);
    expect(count.critical).toBe(1);
    expect(count.warning).toBe(1);
    expect(count.unacknowledged).toBe(2);
  });

  it('excludes resolved alerts from totals', () => {
    securityAlertManager.evaluate({ type: 'auth_failure', count: 5 });
    const alert = securityAlertManager.getActiveAlerts()[0]!;
    securityAlertManager.resolve(alert.id);
    expect(securityAlertManager.getAlertCount().total).toBe(0);
  });
});

describe('getCriticalAlerts', () => {
  it('returns only critical severity alerts', () => {
    securityAlertManager.evaluate({ type: 'auth_failure', count: 5 });  // critical
    securityAlertManager.evaluate({ type: 'data_export', count: 3 });   // warning
    const critical = securityAlertManager.getCriticalAlerts();
    expect(critical.length).toBeGreaterThanOrEqual(1);
    expect(critical.every(a => a.severity === 'critical')).toBe(true);
  });
});
