/**
 * Vendor Risk Management
 *
 * Persists vendor registry to Supabase (public.vendor_risk).
 * Fixes gap: state was in localStorage — not persistent or shared across team.
 */

import { createClient } from '@supabase/supabase-js';
import { logger } from './monitoring';
import { sanitizeLogMessage } from './sanitization';

export type VendorRiskLevel = 'critical' | 'high' | 'medium' | 'low';
export type VendorStatus = 'active' | 'under-review' | 'suspended' | 'terminated';
export type DataCategory = 'pii' | 'payment' | 'location' | 'communications' | 'analytics' | 'logs';

export interface Vendor {
  id: string;
  name: string;
  purpose: string;
  dataCategories: DataCategory[];
  riskLevel: VendorRiskLevel;
  status: VendorStatus;
  dpaSignedAt: Date | null;
  lastReviewedAt: Date | null;
  nextReviewDue: Date;
  reviewPeriodDays: number;
  certifications: string[];
  contacts: { role: string; email: string }[];
  incidents: VendorIncident[];
}

export interface VendorIncident {
  id: string;
  vendorId: string;
  reportedAt: Date;
  description: string;
  severity: VendorRiskLevel;
  resolved: boolean;
  resolvedAt: Date | null;
}

export interface VendorAssessment {
  vendorId: string;
  assessedAt: Date;
  assessedBy: string;
  score: number;
  findings: string[];
  recommendations: string[];
  approved: boolean;
}

const INITIAL_VENDORS: Omit<Vendor, 'incidents'>[] = [
  {
    id: 'stripe',
    name: 'Stripe',
    purpose: 'Payment processing',
    dataCategories: ['pii', 'payment'],
    riskLevel: 'critical',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 90,
    certifications: ['PCI DSS Level 1', 'SOC 2 Type II', 'ISO 27001'],
    contacts: [{ role: 'security', email: 'security@stripe.com' }],
  },
  {
    id: 'twilio',
    name: 'Twilio',
    purpose: 'SMS/WhatsApp communications',
    dataCategories: ['pii', 'communications'],
    riskLevel: 'high',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 90,
    certifications: ['SOC 2 Type II', 'ISO 27001'],
    contacts: [{ role: 'security', email: 'security@twilio.com' }],
  },
  {
    id: 'sendgrid',
    name: 'SendGrid / Resend',
    purpose: 'Email delivery',
    dataCategories: ['pii', 'communications'],
    riskLevel: 'high',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 90,
    certifications: ['SOC 2 Type II'],
    contacts: [{ role: 'security', email: 'security@sendgrid.com' }],
  },
  {
    id: 'sentry',
    name: 'Sentry',
    purpose: 'Error tracking',
    dataCategories: ['logs', 'analytics'],
    riskLevel: 'medium',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 180,
    certifications: ['SOC 2 Type II'],
    contacts: [{ role: 'security', email: 'security@sentry.io' }],
  },
  {
    id: 'vercel',
    name: 'Vercel',
    purpose: 'CDN / Hosting',
    dataCategories: ['logs', 'analytics'],
    riskLevel: 'high',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 90,
    certifications: ['SOC 2 Type II'],
    contacts: [{ role: 'security', email: 'security@vercel.com' }],
  },
  {
    id: 'supabase',
    name: 'Supabase',
    purpose: 'Database / Auth / Realtime',
    dataCategories: ['pii', 'payment', 'location', 'communications'],
    riskLevel: 'critical',
    status: 'active',
    dpaSignedAt: new Date('2026-01-01'),
    lastReviewedAt: null,
    nextReviewDue: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    reviewPeriodDays: 90,
    certifications: ['SOC 2 Type II'],
    contacts: [{ role: 'security', email: 'security@supabase.io' }],
  },
];

function getSupabase() {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
    if (!url || !key) { return null; }
  return createClient(url, key);
}

function rowToVendor(row: Record<string, unknown>): Vendor {
  return {
    id: String(row.id),
    name: String(row.name),
    purpose: String(row.purpose),
    dataCategories: (row.data_categories as DataCategory[]) ?? [],
    riskLevel: row.risk_level as VendorRiskLevel,
    status: row.status as VendorStatus,
    dpaSignedAt: row.dpa_signed_at ? new Date(row.dpa_signed_at as string) : null,
    lastReviewedAt: row.last_reviewed_at ? new Date(row.last_reviewed_at as string) : null,
    nextReviewDue: new Date(row.next_review_due as string),
    reviewPeriodDays: Number(row.review_period_days),
    certifications: (row.certifications as string[]) ?? [],
    contacts: (row.contacts as { role: string; email: string }[]) ?? [],
    incidents: ((row.incidents as VendorIncident[]) ?? []).map(i => ({
      ...i,
      reportedAt: new Date(i.reportedAt),
      resolvedAt: i.resolvedAt ? new Date(i.resolvedAt) : null,
    })),
  };
}

export class VendorRiskManager {
  private cache: Map<string, Vendor> = new Map();

  async init(): Promise<void> {
    const sb = getSupabase();
    if (!sb) { this.seedFallback(); return; }
    try {
      const { data, error } = await sb.from('vendor_risk').select('*');
            if (error) { throw error; }
      if (!data || data.length === 0) {
        await this.seedToSupabase(sb);
      } else {
        (data as Record<string, unknown>[]).forEach(row => {
          this.cache.set(String(row.id), rowToVendor(row));
        });
      }
    } catch (err) {
      logger.warning('VendorRiskManager: Supabase unavailable, using seed data', {
        error: sanitizeLogMessage(String(err)),
      });
      this.seedFallback();
    }
  }

  private seedFallback(): void {
    INITIAL_VENDORS.forEach(v => {
            if (!this.cache.has(v.id)) { this.cache.set(v.id, { ...v, incidents: [] }); }
    });
  }

  private async seedToSupabase(sb: ReturnType<typeof getSupabase>): Promise<void> {
        if (!sb) { return; }
    const rows = INITIAL_VENDORS.map(v => ({
      id: v.id,
      name: v.name,
      purpose: v.purpose,
      data_categories: v.dataCategories,
      risk_level: v.riskLevel,
      status: v.status,
      dpa_signed_at: v.dpaSignedAt?.toISOString() ?? null,
      last_reviewed_at: v.lastReviewedAt?.toISOString() ?? null,
      next_review_due: v.nextReviewDue.toISOString(),
      review_period_days: v.reviewPeriodDays,
      certifications: v.certifications,
      contacts: v.contacts,
      incidents: [],
    }));
    const { error } = await sb.from('vendor_risk').upsert(rows, { onConflict: 'id' });
        if (error) { logger.warning('VendorRiskManager: seed failed', { error: sanitizeLogMessage(error.message) }); }
    this.seedFallback();
  }

  getVendors(): Vendor[] { return Array.from(this.cache.values()); }

  getVendorsDueForReview(): Vendor[] {
    const now = new Date();
    return this.getVendors().filter(v => v.status === 'active' && v.nextReviewDue <= now);
  }

  getVendorsMissingDPA(): Vendor[] {
    return this.getVendors().filter(v => v.status === 'active' && !v.dpaSignedAt);
  }

  getVendorsByRisk(level: VendorRiskLevel): Vendor[] {
    return this.getVendors().filter(v => v.riskLevel === level);
  }

  async recordReview(vendorId: string, assessment: Omit<VendorAssessment, 'vendorId'>): Promise<void> {
    const vendor = this.cache.get(vendorId);
        if (!vendor) { return; }
    vendor.lastReviewedAt = assessment.assessedAt;
    vendor.nextReviewDue = new Date(
      assessment.assessedAt.getTime() + vendor.reviewPeriodDays * 24 * 60 * 60 * 1000,
    );
        if (!assessment.approved) { vendor.status = 'under-review'; }
    this.cache.set(vendorId, vendor);

    const sb = getSupabase();
        if (!sb) { return; }
    const { error } = await sb.from('vendor_risk').update({
      last_reviewed_at: vendor.lastReviewedAt.toISOString(),
      next_review_due: vendor.nextReviewDue.toISOString(),
      status: vendor.status,
      updated_at: new Date().toISOString(),
    }).eq('id', vendorId);
        if (error) { logger.warning('VendorRiskManager: review update failed', { error: sanitizeLogMessage(error.message) }); }
  }

  async reportIncident(vendorId: string, incident: Omit<VendorIncident, 'id' | 'vendorId'>): Promise<void> {
    const vendor = this.cache.get(vendorId);
        if (!vendor) { return; }
    const full: VendorIncident = { id: crypto.randomUUID(), vendorId, ...incident };
    vendor.incidents.push(full);
        if (incident.severity === 'critical') { vendor.status = 'under-review'; }
    this.cache.set(vendorId, vendor);

    const sb = getSupabase();
        if (!sb) { return; }
    const { error } = await sb.from('vendor_risk').update({
      incidents: vendor.incidents,
      status: vendor.status,
      updated_at: new Date().toISOString(),
    }).eq('id', vendorId);
        if (error) { logger.warning('VendorRiskManager: incident update failed', { error: sanitizeLogMessage(error.message) }); }
  }

  getRiskSummary() {
    const vendors = this.getVendors();
    return {
      total: vendors.length,
      byRisk: {
        critical: vendors.filter(v => v.riskLevel === 'critical').length,
        high: vendors.filter(v => v.riskLevel === 'high').length,
        medium: vendors.filter(v => v.riskLevel === 'medium').length,
        low: vendors.filter(v => v.riskLevel === 'low').length,
      },
      missingDPA: this.getVendorsMissingDPA().length,
      dueForReview: this.getVendorsDueForReview().length,
      underReview: vendors.filter(v => v.status === 'under-review').length,
      activeIncidents: vendors.flatMap(v => v.incidents).filter(i => !i.resolved).length,
    };
  }
}

export async function createVendorRiskManager(): Promise<VendorRiskManager> {
  const mgr = new VendorRiskManager();
  await mgr.init();
  return mgr;
}

export default { VendorRiskManager, createVendorRiskManager };
