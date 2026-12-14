/**
 * API Client - Centralized networking layer
 * Handles authentication, retries, caching, and error handling
 */
import { mobileAuth } from '../services/auth';
import { waselMobileConfig } from './config';
import { CircuitBreaker } from '../utils/circuitBreaker';
import { CSRF_HEADER, getCsrfToken } from '../utils/csrf';

/**
 * One breaker per top-level endpoint ("wallet", "bookings", ...). A single shared breaker let
 * five failures on one slow endpoint fail every call in the app for the whole cooldown.
 */
const MAX_BREAKERS = 50;
const breakers = new Map<string, CircuitBreaker>();
const fallbackBreaker = new CircuitBreaker('mobile-api', 5, 1, 5_000);

function breakerFor(path: string): CircuitBreaker {
  const segments = path.split('?')[0]!.split('/').filter(Boolean);
  if (segments[0] === 'v1') segments.shift();
  const key = segments[0] ?? '';
  if (!key) return fallbackBreaker;
  let breaker = breakers.get(key);
  if (!breaker) {
    if (breakers.size >= MAX_BREAKERS) return fallbackBreaker;
    breaker = new CircuitBreaker(`mobile-api:${key}`, 5, 1, 5_000);
    breakers.set(key, breaker);
  }
  return breaker;
}

const STATIC_ALLOWED_API_HOSTS = new Set(['wasel14.online', 'www.wasel14.online', 'localhost']);

function configuredApiHosts(): Set<string> {
  const hosts = new Set(STATIC_ALLOWED_API_HOSTS);
  for (const value of [
    waselMobileConfig.apiUrl,
    waselMobileConfig.supabaseFunctionUrl,
    waselMobileConfig.supabaseUrl,
  ]) {
    if (!value) continue;
    try {
      hosts.add(new URL(value).hostname);
    } catch {
      // Invalid configuration is rejected by isValidApiUrl below.
    }
  }
  return hosts;
}

export function isValidApiUrl(url: string): boolean {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    // Cleartext is only appropriate for a local development server.
    if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost') return false;
    if (parsed.hostname === 'localhost') return true;
    const privateRanges = [/^127\./, /^10\./, /^172\.(1[6-9]|2[0-9]|3[01])\./, /^192\.168\./, /^169\.254\./];
    if (privateRanges.some(p => p.test(parsed.hostname))) return false;
    return configuredApiHosts().has(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Stable machine-readable failure reason. Screens should branch on `code` (and localize it)
 * instead of showing the raw `error` string.
 */
export type ApiErrorCode =
  | 'invalid_url'
  | 'timeout'
  | 'network'
  | 'circuit_open'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'client_error'
  | 'server_error';

export interface ApiResponse<T = unknown> {
  data: T | null;
  error: string | null;
  status: number;
  code?: ApiErrorCode;
}

export interface ApiRequestConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
  retries?: number;
}

export function classifyHttpStatus(status: number): ApiErrorCode | undefined {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  if (status >= 400) return 'client_error';
  return undefined;
}

/** Transient statuses worth retrying; other 4xx can never succeed on a retry. */
function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

class ApiRequestError extends Error {
  constructor(message: string, readonly code: ApiErrorCode) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** Carries the real HTTP response through the retry loop and circuit breaker. */
class RetryableHttpError extends Error {
  constructor(readonly response: ApiResponse<unknown>) {
    super(response.error ?? `HTTP ${response.status}`);
    this.name = 'RetryableHttpError';
  }
}

function isCircuitOpenError(error: unknown): boolean {
  return error instanceof Error && /Circuit breaker .* is OPEN$/.test(error.message);
}

class ApiClient {
  private baseUrl: string;
  private defaultTimeout = 15000;

  constructor() {
    this.baseUrl = waselMobileConfig.apiUrl || '';
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    const token = mobileAuth.getAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      [CSRF_HEADER]: getCsrfToken(),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async withRetry<T>(
    requestFn: () => Promise<T>,
    retries: number,
    delayMs: number,
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await requestFn();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        // Retrying while the breaker is open only burns the backoff time.
        if (isCircuitOpenError(error)) break;
        if (attempt < retries) {
          const backoff = delayMs * Math.pow(2, attempt);
          await this.sleep(backoff);
        }
      }
    }

    throw lastError;
  }

  async request<T>(path: string, config: ApiRequestConfig = {}): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
    const timeout = config.timeout ?? this.defaultTimeout;
    const method = config.method ?? 'GET';
    // Retrying a mutation without a durable idempotency key can duplicate a
    // booking or payment after a network timeout. Money-out wallet endpoints
    // carry their key in the JSON body; other callers can use the header.
    const bodyIdempotencyKey =
      typeof config.body === 'object' && config.body !== null && 'idempotencyKey' in config.body
        ? (config.body as { idempotencyKey?: unknown }).idempotencyKey
        : undefined;
    const hasIdempotencyKey = Boolean(
      config.headers?.['X-Idempotency-Key'] ?? config.headers?.['x-idempotency-key'] ??
      (typeof bodyIdempotencyKey === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(bodyIdempotencyKey)
        ? bodyIdempotencyKey
        : undefined),
    );
    const retries = config.retries ?? (method === 'GET' || hasIdempotencyKey ? 2 : 0);

    if (!isValidApiUrl(url)) {
      return { data: null, error: 'Invalid or unauthorized URL', status: 0, code: 'invalid_url' };
    }

    const executeRequest = async (): Promise<ApiResponse<T>> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      try {
        const headers = {
          ...(await this.getAuthHeaders()),
          ...config.headers,
        };

        const fetchOptions: RequestInit = {
          method,
          headers,
          signal: controller.signal,
        };
        if (config.body !== undefined && config.body !== null) {
          fetchOptions.body = JSON.stringify(config.body);
        }
        const response = await fetch(url, fetchOptions);

        const data = response.status === 204 ? null : await response.json().catch(() => null);
        const bodyError = typeof data?.error === 'string' ? data.error : null;

        const result: ApiResponse<T> = {
          data: data as T,
          error: bodyError ?? (response.ok ? null : `HTTP ${response.status}`),
          status: response.status,
        };
        const code = classifyHttpStatus(response.status);
        if (code) result.code = code;

        // Surface transient HTTP failures to the retry loop and the circuit breaker; before,
        // only thrown network errors were retried, so a 503 was never retried.
        if (isRetryableStatus(response.status)) {
          throw new RetryableHttpError(result);
        }
        return result;
      } catch (error) {
        if (error instanceof RetryableHttpError) throw error;
        if (error instanceof Error && error.name === 'AbortError') {
          throw new ApiRequestError('Request timeout', 'timeout');
        }
        throw new ApiRequestError(
          error instanceof Error ? error.message : 'Network error',
          'network',
        );
      } finally {
        clearTimeout(timeoutId);
      }
    };

    try {
      return await this.withRetry(() => breakerFor(path).execute(executeRequest), retries, 1000);
    } catch (error) {
      // Retries exhausted on an HTTP error: return the server's real response.
      if (error instanceof RetryableHttpError) {
        return error.response as ApiResponse<T>;
      }
      if (isCircuitOpenError(error)) {
        return { data: null, error: (error as Error).message, status: 0, code: 'circuit_open' };
      }
      if (error instanceof ApiRequestError) {
        return { data: null, error: error.message, status: 0, code: error.code };
      }
      return {
        data: null,
        error: error instanceof Error ? error.message : 'Network error',
        status: 0,
        code: 'network',
      };
    }
  }

  async get<T>(path: string, config?: Omit<ApiRequestConfig, 'method'>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { ...config, method: 'GET' });
  }

  async post<T>(path: string, body?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'body'>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { ...config, method: 'POST', body });
  }

  async put<T>(path: string, body?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'body'>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { ...config, method: 'PUT', body });
  }

  async patch<T>(path: string, body?: unknown, config?: Omit<ApiRequestConfig, 'method' | 'body'>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { ...config, method: 'PATCH', body });
  }

  async delete<T>(path: string, config?: Omit<ApiRequestConfig, 'method'>): Promise<ApiResponse<T>> {
    return this.request<T>(path, { ...config, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
