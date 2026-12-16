/**
 * Structured (JSON-line) logging for edge functions.
 *
 * Every edge runtime log entry is emitted as a single JSON object so Supabase
 * log drains / external shippers can parse fields without regex scraping:
 *
 *   { "ts": "...", "level": "info", "service": "...", "event": "...", ... }
 *
 * Usage:
 *   import { logEvent } from '../_shared/observability.ts';
 *   logEvent('info', 'booking_confirmed', { bookingId, tripId, traceId });
 *
 * PII policy: never pass raw tokens, phone numbers or emails in `fields`.
 * Identifiers (UUIDs) are fine.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

const REDACTED_KEYS = new Set([
  'authorization', 'token', 'apikey', 'password', 'secret',
  'email', 'phone', 'phone_number', 'sms_body',
]);

function redact(fields: LogFields): LogFields {
  const safe: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    safe[key] = REDACTED_KEYS.has(key.toLowerCase()) ? '[redacted]' : value;
  }
  return safe;
}

const emit: Record<LogLevel, (line: string) => void> = {
  debug: (l) => console.log(l),
  info: (l) => console.log(l),
  warn: (l) => console.warn(l),
  error: (l) => console.error(l),
};

/** Emit one structured log line. Safe against undefined/throwing field values. */
export function logEvent(service: string, level: LogLevel, event: string, fields: LogFields = {}): void {
  let payload: unknown;
  try {
    payload = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service,
      event,
      ...redact(fields),
    });
  } catch {
    // A field value that cannot be serialized must never break the request.
    payload = JSON.stringify({ ts: new Date().toISOString(), level, service, event, note: 'unserializable_fields' });
  }
  emit[level](String(payload));
}

/** One access-log line per HTTP request: method, route, status, duration. */
export function logHttpRequest(
  service: string,
  request: Request,
  responseStatus: number,
  durationMs: number,
  fields: LogFields = {},
): void {
  let path = 'unknown';
  try {
    path = new URL(request.url).pathname;
  } catch { /* malformed url already rejected upstream */ }
  logEvent(service, responseStatus >= 500 ? 'error' : responseStatus >= 400 ? 'warn' : 'info', 'http_request', {
    method: request.method,
    path,
    status: responseStatus,
    duration_ms: Math.round(durationMs),
    ...fields,
  });
}
