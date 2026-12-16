/**
 * Tests for VendorRiskManager pure in-memory methods.
 * We call init() without Supabase (env vars unset) so it seeds from INITIAL_VENDORS.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../monitoring', () => ({
  logger: { warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock('../sanitization', () => ({ sanitizeLogMessage: (s: string) => s }));

// @supabase/supabase-js is not available in the test environment because
// VITE_SUPABASE_URL is not set, so createClient returns null and the manager
// falls back to seed data. We just need the import to not throw.
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => null),
}));

import { VendorRiskManager } from '../vendorRisk';

let mgr: VendorRiskManager;

beforeEach(async () => {
  mgr = new VendorRiskManager();
  await mgr.init(); // seeds from INITIAL_VENDORS (no Supabase)
});

describe('getVendors', () => {
  it('returns all 6 initial vendors', () => {
    expect(mgr.getVendors()).toHaveLength(6);
  });

  it('includes Stripe as a critical vendor', () => {
    const stripe = mgr.getVendors().find(v => v.id === 'stripe');
    expect(stripe).toBeDefined();
    expect(stripe?.riskLevel).toBe('critical');
  });
});

describe('getVendorsByRisk', () => {
  it('returns only critical vendors', () => {
    const critical = mgr.getVendorsByRisk('critical');
    expect(critical.length).toBeGreaterThanOrEqual(1);
    expect(critical.every(v => v.riskLevel === 'critical')).toBe(true);
  });

  it('returns only high risk vendors', () => {
    const high = mgr.getVendorsByRisk('high');
    expect(high.length).toBeGreaterThanOrEqual(1);
    expect(high.every(v => v.riskLevel === 'high')).toBe(true);
  });
});

describe('getVendorsMissingDPA', () => {
  it('returns empty list when all initial vendors have DPA signed', () => {
    // All INITIAL_VENDORS have dpaSignedAt set
    expect(mgr.getVendorsMissingDPA()).toHaveLength(0);
  });
});

describe('getVendorsDueForReview', () => {
  it('returns empty list when all reviews are in the future', () => {
    // All INITIAL_VENDORS have nextReviewDue in the future
    expect(mgr.getVendorsDueForReview()).toHaveLength(0);
  });
});

describe('getRiskSummary', () => {
  it('totals match vendor count', () => {
    const summary = mgr.getRiskSummary();
    const { critical, high, medium, low } = summary.byRisk;
    expect(critical + high + medium + low).toBe(summary.total);
    expect(summary.total).toBe(6);
  });

  it('reports zero missing DPAs on fresh init', () => {
    expect(mgr.getRiskSummary().missingDPA).toBe(0);
  });

  it('reports zero active incidents on fresh init', () => {
    expect(mgr.getRiskSummary().activeIncidents).toBe(0);
  });
});

describe('reportIncident', () => {
  it('adds an incident to the vendor and sets status to under-review for critical severity', async () => {
    await mgr.reportIncident('stripe', {
      reportedAt: new Date(),
      description: 'Test breach',
      severity: 'critical',
      resolved: false,
      resolvedAt: null,
    });
    const stripe = mgr.getVendors().find(v => v.id === 'stripe')!;
    expect(stripe.incidents).toHaveLength(1);
    expect(stripe.status).toBe('under-review');
    expect(mgr.getRiskSummary().activeIncidents).toBe(1);
  });

  it('does not change status for a non-critical incident', async () => {
    await mgr.reportIncident('twilio', {
      reportedAt: new Date(),
      description: 'Minor delay',
      severity: 'low',
      resolved: false,
      resolvedAt: null,
    });
    const twilio = mgr.getVendors().find(v => v.id === 'twilio')!;
    expect(twilio.status).toBe('active'); // unchanged
  });
});

describe('recordReview', () => {
  it('updates lastReviewedAt and advances nextReviewDue', async () => {
    const now = new Date();
    await mgr.recordReview('sentry', {
      assessedAt: now,
      assessedBy: 'test-user',
      score: 90,
      findings: [],
      recommendations: [],
      approved: true,
    });
    const sentry = mgr.getVendors().find(v => v.id === 'sentry')!;
    expect(sentry.lastReviewedAt?.toISOString()).toBe(now.toISOString());
    // nextReviewDue should be ~180 days from now (sentry's reviewPeriodDays = 180)
    const diff = sentry.nextReviewDue.getTime() - now.getTime();
    expect(diff).toBeCloseTo(180 * 24 * 60 * 60 * 1000, -6);
  });

  it('sets status to under-review when assessment is not approved', async () => {
    await mgr.recordReview('stripe', {
      assessedAt: new Date(),
      assessedBy: 'test-user',
      score: 40,
      findings: ['Encryption gap'],
      recommendations: ['Upgrade TLS'],
      approved: false,
    });
    const stripe = mgr.getVendors().find(v => v.id === 'stripe')!;
    expect(stripe.status).toBe('under-review');
  });
});
