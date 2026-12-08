/**
 * Retry policy for React Query reads.
 *
 * A 4xx response (expired session, forbidden, not found, validation error) can never succeed on
 * retry, so retrying only delays the error the user needs to see. 408 and 429 are transient and
 * stay retryable, as do network failures and 5xx.
 */

/** Best-effort HTTP status from the error shapes used across the app (fetch wrappers, axios-like, Supabase). */
export function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') { return undefined; }
  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
  };
  for (const value of [candidate.status, candidate.statusCode, candidate.response?.status]) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) { return value; }
  }
  return undefined;
}

export function isRetryableStatus(status: number | undefined): boolean {
  if (status === undefined) { return true; }
  if (status >= 400 && status < 500) { return status === 408 || status === 429; }
  return true;
}

export function shouldRetryQuery(failureCount: number, error: unknown, maxRetries = 2): boolean {
  return failureCount < maxRetries && isRetryableStatus(getHttpStatus(error));
}
