// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/_shared/logger.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
/**
 * Structured logger for Supabase Edge Functions.
 *
 * Writes JSON lines to stdout so Supabase Function logs are machine-parseable
 * and can be queried / alerted on by log-aggregation tools (Datadog, Loki, etc.).
 *
 * Usage:
 *   import { log } from '../_shared/logger.ts';
 *   log.info('trip.create', { tripId, userId });
 *   log.warn('trip.create.validation', { error: 'seats out of range' });
 *   log.error('trip.create.db', { error: err.message });
 */

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogEntry {
  ts: string;
  level: LogLevel;
  event: string;
  [key: string]: unknown;
}

function write(level: LogLevel, event: string, fields?: Record<string, unknown>): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(fields ?? {}),
  };
  // Supabase captures stdout from Deno.serve handlers; console.log produces
  // structured output that Supabase forwards to Function logs.
  console.log(JSON.stringify(entry));
}

export const log = {
  info:  (event: string, fields?: Record<string, unknown>) => write('info',  event, fields),
  warn:  (event: string, fields?: Record<string, unknown>) => write('warn',  event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write('error', event, fields),
  debug: (event: string, fields?: Record<string, unknown>) => write('debug', event, fields),
};
