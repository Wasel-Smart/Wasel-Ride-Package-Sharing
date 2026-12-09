import { API_URL, createEdgeHeaders, fetchWithRetry, getAuthDetails, publicAnonKey, refreshAuthDetails } from './core';
import { getConfig } from '../utils/env';
import { validateApiUrl } from '../utils/sanitization';
import {
  isFallbackAllowed,
  logFallbackUsage,
  getFallbackDeniedError,
} from '../utils/fallbackStrategy';
import { isCircuitBreakerOpenError } from '../utils/circuitBreaker';

export type BackendAuthMode = 'none' | 'public' | 'required';
export type FallbackPolicy = 'always' | 'writes-if-enabled' | 'authenticated-rpc' | 'never';

export interface BackendWorkflowContext {
  token?: string;
  userId?: string;
}

export class BackendRequestError extends Error {
  status?: number;
  payload?: unknown;
  recoverable: boolean;

  constructor(
    message: string,
    options?: { status?: number; payload?: unknown; recoverable?: boolean },
  ) {
    super(message);
    this.name = 'BackendRequestError';
    this.status = options?.status;
    this.payload = options?.payload;
    this.recoverable = options?.recoverable ?? false;
  }
}

type EdgeJsonOptions = {
  path: string;
  operation: string;
  authMode?: BackendAuthMode;
  context?: BackendWorkflowContext;
  method?: string;
  body?: unknown;
  headers?: HeadersInit;
  timeout?: number;
  retries?: number;
};

type BackendWorkflowOptions<T> = {
  operation: string;
  authMode?: BackendAuthMode;
  fallbackPolicy?: FallbackPolicy;
  edgeAvailable?: boolean;
  /**
   * Whether this call mutates data. Defaults to 'write' for the
   * 'writes-if-enabled' policy and 'read' for everything else. Set it
   * explicitly for mutating calls that use another policy, otherwise they
   * are gated as reads.
   */
  operationType?: 'read' | 'write';
  edge: (context: BackendWorkflowContext) => Promise<T>;
  fallback?: (context: BackendWorkflowContext) => Promise<T>;
};

export function getSecureBackendFallbackError(operation: string): Error {
  return new Error(
    `${operation} is temporarily unavailable while the secure backend is degraded. Please try again shortly.`,
  );
}

export function hasConfiguredEdgeTransport(authMode: BackendAuthMode = 'none'): boolean {
  if (!API_URL) {
    return false;
  }

  if (authMode === 'public') {
    return Boolean(publicAnonKey);
  }

  return true;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function isRecoverableError(error: unknown): boolean {
  if (error instanceof BackendRequestError) {
    // Treat auth errors (401) as recoverable so the direct-Supabase fallback
    // can still run when the edge function rejects the token.
    if (error.status === 401) {return true;}
    return error.recoverable;
  }

  // When the API circuit breaker is OPEN (edge transport repeatedly failing),
  // treat it as recoverable so the direct-Supabase fallback can take over
  // instead of surfacing the raw "Circuit breaker api-calls is OPEN" error.
  if (isCircuitBreakerOpenError(error)) {
    return true;
  }

  return error instanceof TypeError || isAbortError(error);
}

function resolveFallbackPolicy(
  policy: FallbackPolicy | undefined,
  operationType: 'read' | 'write',
): boolean {
  switch (policy ?? 'always') {
    case 'authenticated-rpc':
      // This policy is only for narrowly scoped RPCs that enforce caller
      // identity and authorization in the database; it never enables table writes.
      return operationType === 'write';
    case 'always':
      // 'always' with an explicit write operationType is still gated by the
      // env write-fallback flag so production deployments can lock down direct
      // DB writes. 'always' without an explicit operationType (inferred 'read')
      // always falls back — that is the legacy behaviour tests rely on.
      if (operationType === 'write') {
        return isFallbackAllowed('write');
      }
      return true;
    case 'writes-if-enabled':
      return operationType === 'write' && isFallbackAllowed('write');
    case 'never':
    default:
      return false;
  }
}

function getPayloadMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const data = payload as Record<string, unknown>;
  const candidates = [data.error, data.message, data.details];
  const message = candidates.find(value => typeof value === 'string' && value.trim().length > 0);
  return typeof message === 'string' ? message : null;
}

function isInvalidAccessTokenMessage(message: string | null): boolean {
  return Boolean(message && /invalid auth token|invalid jwt|jwt expired|token expired|expired jwt/i.test(message));
}

function getTrustedApiDomains(): string[] {
  const configuredDomain = getConfig().allowedApiDomain || 'wasel14.online';
  const domains = ['supabase.co', 'supabase.net', configuredDomain].filter(Boolean);

  try {
    const hostname = new URL(API_URL).hostname;
    if (hostname) {
      domains.push(hostname);
    }
  } catch {
    // Ignore invalid API_URL here; requestEdgeJson will reject it below.
  }

  return Array.from(new Set(domains));
}

async function resolveContext(authMode: BackendAuthMode): Promise<BackendWorkflowContext> {
  if (authMode !== 'required') {
    return {};
  }

  const { token, userId } = await getAuthDetails();
  return { token, userId };
}

export async function requestEdgeJson<T>({
  path,
  operation,
  authMode = 'none',
  context,
  method = 'GET',
  body,
  headers,
  timeout,
  retries,
}: EdgeJsonOptions): Promise<T> {
  if (!hasConfiguredEdgeTransport(authMode)) {
    throw new BackendRequestError(
      `${operation} is unavailable because the backend transport is not configured.`,
      {
        recoverable: true,
      },
    );
  }

  // Validate API_URL to prevent SSRF
  const allowedDomains = getTrustedApiDomains();

  if (!validateApiUrl(API_URL, allowedDomains)) {
    throw new BackendRequestError(`${operation} failed: Invalid or untrusted API URL`, {
      recoverable: false,
    });
  }

  const resolvedContext =
    authMode === 'required' ? (context ?? (await resolveContext(authMode))) : (context ?? {});

  if (authMode === 'required' && !resolvedContext.token?.trim()) {
    throw new BackendRequestError(
      `${operation} requires a signed-in session. Please sign in again before continuing.`,
      { recoverable: false },
    );
  }

  // Determine if CSRF should be included (for state-changing operations)
  const includeCSRF = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());

  const finalHeaders = createEdgeHeaders(
    headers,
    authMode === 'required' ? resolvedContext.token : undefined,
    includeCSRF,
  );

  if (authMode === 'none' && !publicAnonKey) {
    finalHeaders.delete('apikey');
  }

  if (body !== undefined && !finalHeaders.has('Content-Type')) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  const requestUrl = `${API_URL}${path}`;
  const requestOptions = {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    timeout,
  };
  let response = await fetchWithRetry(
    requestUrl,
    requestOptions,
    retries,
  );

  // An expired/revoked cached access token should not strand an otherwise
  // refreshable Supabase session. Authentication runs before phone handlers,
  // so retrying once after refresh cannot duplicate an OTP send or write.
  if (authMode === 'required' && response.status === 401) {
    const rejectedPayload = await response.clone().json().catch(() => null);
    if (isInvalidAccessTokenMessage(getPayloadMessage(rejectedPayload))) {
      let refreshedToken: string;
      try {
        const refreshed = await refreshAuthDetails();
        refreshedToken = refreshed.token;
      } catch {
        throw new BackendRequestError(
          `${operation} requires a valid session. Please sign in again and retry.`,
          { status: 401, payload: rejectedPayload, recoverable: false },
        );
      }
      const refreshedHeaders = new Headers(finalHeaders);
      refreshedHeaders.set('Authorization', `Bearer ${refreshedToken}`);
      response = await fetchWithRetry(
        requestUrl,
        { ...requestOptions, headers: refreshedHeaders },
        retries,
      );
    }
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new BackendRequestError(
      getPayloadMessage(payload) || `${operation} failed (${response.status})`,
      {
        status: response.status,
        payload,
        recoverable: response.status >= 500,
      },
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export async function runBackendWorkflow<T>({
  operation,
  authMode = 'none',
  fallbackPolicy = 'always',
  edgeAvailable = hasConfiguredEdgeTransport(authMode),
  operationType: explicitOperationType,
  edge,
  fallback,
}: BackendWorkflowOptions<T>): Promise<T> {
  const context = await resolveContext(authMode);
  const operationType: 'read' | 'write' =
    explicitOperationType ??
    (fallbackPolicy === 'writes-if-enabled' || fallbackPolicy === 'authenticated-rpc'
      ? 'write'
      : 'read');
  const fallbackAllowed = Boolean(fallback) && resolveFallbackPolicy(fallbackPolicy, operationType);

  if (!edgeAvailable) {
    if (fallbackAllowed && fallback) {
      logFallbackUsage(operation, 'Edge function unavailable, using direct fallback');
      return fallback(context);
    }

    if (fallback && !fallbackAllowed) {
      throw getFallbackDeniedError(operation);
    }

    throw new BackendRequestError(
      `${operation} is unavailable because the backend transport is not configured.`,
    );
  }

  try {
    return await edge(context);
  } catch (error) {
    if (fallbackAllowed && fallback && isRecoverableError(error)) {
      logFallbackUsage(
        operation,
        `Edge function error: ${error instanceof Error ? error.message : 'Unknown'}`,
      );
      return fallback(context);
    }

    // The API circuit breaker is OPEN and no permitted fallback could take over. Never surface
    // the raw breaker message, and never force-reset the breaker to retry: that defeats its
    // purpose (it protects a failing backend). It recovers on its own via HALF_OPEN.
    if (isCircuitBreakerOpenError(error)) {
      throw getSecureBackendFallbackError(operation);
    }

    throw error;
  }
}
