/**
 * Real-time Security Alerting
 *
 * Alerts are persisted to Supabase (public.security_alerts) so they survive
 * page reloads and are visible to all team members.
 * Fixes gap: alerts were in-memory only and lost on page reload.
 */

import { logger } from './monitoring';
import { getApiHeaders } from './api';
import { supabase } from './supabase/client';
import { sanitizeLogMessage } from './sanitization';

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertChannel = 'sentry' | 'appInsights' | 'console' | 'webhook';

export interface SecurityAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  description: string;
  context: Record<string, unknown>;
  traceId?: string;
  userId?: string;
  timestamp: Date;
  acknowledged: boolean;
  resolvedAt: Date | null;
}

export interface AlertRule {
  id: string;
  name: string;
  condition: (event: SecurityAlertEvent) => boolean;
  severity: AlertSeverity;
  channels: AlertChannel[];
  cooldownMs: number;
  enabled: boolean;
}

export interface SecurityAlertEvent {
  type: string;
  userId?: string;
  ipAddress?: string;
  count?: number;
  threshold?: number;
  context?: Record<string, unknown>;
}

class SecurityAlertManager {
  /** In-memory ring buffer — also persisted to Supabase */
  private alerts: SecurityAlert[] = [];
  private lastFired: Map<string, number> = new Map();
  private webhookUrl: string | null = null;

  private rules: AlertRule[] = [
    {
      id: 'brute-force',
      name: 'Brute Force Login Attempt',
      condition: e => e.type === 'auth_failure' && (e.count ?? 0) >= 5,
      severity: 'critical',
      channels: ['sentry', 'appInsights', 'console'],
      cooldownMs: 5 * 60 * 1000,
      enabled: true,
    },
    {
      id: 'rate-limit-storm',
      name: 'Rate Limit Storm',
      condition: e => e.type === 'rate_limit_exceeded' && (e.count ?? 0) >= 20,
      severity: 'warning',
      channels: ['appInsights', 'console'],
      cooldownMs: 10 * 60 * 1000,
      enabled: true,
    },
    {
      id: 'privilege-escalation',
      name: 'Privilege Escalation Attempt',
      condition: e => e.type === 'authz_failure' && e.context?.targetRole === 'admin',
      severity: 'critical',
      channels: ['sentry', 'appInsights', 'console'],
      cooldownMs: 60 * 1000,
      enabled: true,
    },
    {
      id: 'mass-data-export',
      name: 'Mass Data Export',
      condition: e => e.type === 'data_export' && (e.count ?? 0) >= 3,
      severity: 'warning',
      channels: ['appInsights', 'console'],
      cooldownMs: 30 * 60 * 1000,
      enabled: true,
    },
    {
      id: 'credential-exposure',
      name: 'Potential Credential Exposure',
      condition: e => e.type === 'credential_exposure',
      severity: 'critical',
      channels: ['sentry', 'appInsights', 'console', 'webhook'],
      cooldownMs: 0,
      enabled: true,
    },
    {
      id: 'mfa-bypass',
      name: 'MFA Bypass Attempt',
      condition: e => e.type === 'mfa_bypass_attempt',
      severity: 'critical',
      channels: ['sentry', 'appInsights', 'console'],
      cooldownMs: 60 * 1000,
      enabled: true,
    },
    {
      id: 'session-hijack',
      name: 'Possible Session Hijack',
      condition: e => e.type === 'session_ip_change' && e.context?.suspicious === true,
      severity: 'critical',
      channels: ['sentry', 'appInsights', 'console'],
      cooldownMs: 5 * 60 * 1000,
      enabled: true,
    },
  ];

  configure(webhookUrl: string): void {
    this.webhookUrl = webhookUrl;
  }

  evaluate(event: SecurityAlertEvent): void {
    for (const rule of this.rules) {
            if (!rule.enabled) { continue; }
      const now = Date.now();
      const lastFiredAt = this.lastFired.get(rule.id) ?? 0;
            if (rule.cooldownMs > 0 && now - lastFiredAt < rule.cooldownMs) { continue; }
            if (!rule.condition(event)) { continue; }
      this.lastFired.set(rule.id, now);
      const alert = this.createAlert(rule, event);
      this.alerts.push(alert);
      this.dispatch(alert, rule.channels);
    }
  }

  private createAlert(rule: AlertRule, event: SecurityAlertEvent): SecurityAlert {
    return {
      id: crypto.randomUUID(),
      severity: rule.severity,
      title: rule.name,
      description: `Rule "${rule.name}" triggered by event type "${event.type}"`,
      context: {
        ruleId: rule.id,
        eventType: event.type,
        count: event.count,
        threshold: event.threshold,
        ipAddress: event.ipAddress,
        ...(event.context ?? {}),
      },
      userId: event.userId,
      timestamp: new Date(),
      acknowledged: false,
      resolvedAt: null,
    };
  }

  private dispatch(alert: SecurityAlert, channels: AlertChannel[]): void {
    // Persist to Supabase for cross-session durability
    void this.persistAlert(alert);

    for (const channel of channels) {
      try {
        switch (channel) {
          case 'console': this.dispatchConsole(alert); break;
          case 'sentry': this.dispatchSentry(alert); break;
          case 'appInsights': this.dispatchAppInsights(alert); break;
          case 'webhook': void this.dispatchWebhook(alert); break;
        }
      } catch (err) {
        logger.warning('Alert dispatch failed', { channel, error: sanitizeLogMessage(String(err)) });
      }
    }
  }

  private async persistAlert(alert: SecurityAlert): Promise<void> {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const fnName = import.meta.env.VITE_EDGE_FUNCTION_NAME as string | undefined;
        if (!url || !fnName || !supabase) { return; }
    try {
      const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) { return; }
      await fetch(`${url}/functions/v1/${fnName}/v1/internal/security-alert`, {
        method: 'POST',
        headers: getApiHeaders(session.access_token, undefined, 'POST'),
        body: JSON.stringify({
          id: alert.id,
          severity: alert.severity,
          title: alert.title,
          description: alert.description,
          context: alert.context,
          trace_id: alert.traceId ?? null,
          user_id: alert.userId ?? null,
          acknowledged: alert.acknowledged,
          resolved_at: alert.resolvedAt?.toISOString() ?? null,
          created_at: alert.timestamp.toISOString(),
        }),
      });
    } catch (err) {
      logger.warning('SecurityAlertManager: persist failed', {
        error: sanitizeLogMessage(String(err)),
      });
    }
  }

  private dispatchConsole(alert: SecurityAlert): void {
    const msg = `[SECURITY ALERT][${alert.severity.toUpperCase()}] ${alert.title}`;
    if (alert.severity === 'critical') {
      logger.error(msg, undefined, { alertId: alert.id, context: alert.context });
    } else {
      logger.warning(msg, { alertId: alert.id, context: alert.context });
    }
  }

  private dispatchSentry(alert: SecurityAlert): void {
    try {
      const Sentry = (window as unknown as { Sentry?: { captureMessage: (msg: string, opts: unknown) => void } }).Sentry;
            if (!Sentry) { return; }
      Sentry.captureMessage(`[Security] ${alert.title}`, {
        level: alert.severity === 'critical' ? 'error' : 'warning',
        tags: { security_alert: 'true', rule: alert.context.ruleId as string },
        extra: alert.context,
        user: alert.userId ? { id: alert.userId } : undefined,
      });
    } catch { /* Sentry not available */ }
  }

  private dispatchAppInsights(alert: SecurityAlert): void {
    try {
      const ai = (window as unknown as { appInsights?: { trackEvent: (opts: unknown) => void } }).appInsights;
            if (!ai) { return; }
      ai.trackEvent({
        name: 'SecurityAlert',
        properties: {
          alertId: alert.id,
          severity: alert.severity,
          title: alert.title,
          userId: alert.userId ?? 'anonymous',
          ruleId: alert.context.ruleId,
        },
      });
    } catch { /* App Insights not available */ }
  }

  private async dispatchWebhook(alert: SecurityAlert): Promise<void> {
        if (!this.webhookUrl) { return; }
    try {
      await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alertId: alert.id,
          severity: alert.severity,
          title: alert.title,
          description: alert.description,
          timestamp: alert.timestamp.toISOString(),
          context: alert.context,
        }),
      });
    } catch (err) {
      logger.warning('Webhook dispatch failed', { error: sanitizeLogMessage(String(err)) });
    }
  }

  acknowledge(alertId: string): void {
    const alert = this.alerts.find(a => a.id === alertId);
        if (alert) { alert.acknowledged = true; }
  }

  resolve(alertId: string): void {
    const alert = this.alerts.find(a => a.id === alertId);
        if (alert) { alert.resolvedAt = new Date(); }
  }

  getActiveAlerts(): SecurityAlert[] {
    return this.alerts.filter(a => !a.resolvedAt);
  }

  /** Reset all state -- for use in tests only. */
  reset(): void {
    this.alerts = [];
    this.lastFired.clear();
  }

  getCriticalAlerts(): SecurityAlert[] {
    return this.getActiveAlerts().filter(a => a.severity === 'critical');
  }

  getAlertCount(): { total: number; critical: number; warning: number; unacknowledged: number } {
    const active = this.getActiveAlerts();
    return {
      total: active.length,
      critical: active.filter(a => a.severity === 'critical').length,
      warning: active.filter(a => a.severity === 'warning').length,
      unacknowledged: active.filter(a => !a.acknowledged).length,
    };
  }
}

export const securityAlertManager = new SecurityAlertManager();

const webhookUrl = typeof import.meta !== 'undefined'
  ? (import.meta.env?.VITE_SECURITY_WEBHOOK_URL as string | undefined)
  : undefined;
if (webhookUrl) { securityAlertManager.configure(webhookUrl); }

export default securityAlertManager;
