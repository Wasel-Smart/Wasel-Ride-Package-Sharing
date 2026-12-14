// GENERATED FILE — DO NOT EDIT.
// Vendored from supabase/functions/make-server-0b1f4071/_shared/request-security.ts
// by scripts/prepare-edge-bundles.mjs so that this function is a closed,
// self-contained module graph. Edit the source of truth instead.
const DEFAULT_LOCAL_ORIGINS = [
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  // Vite moves to 5174/5175 when 5173 is already taken by another dev server.
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

/**
 * Preview-origin wildcarding is opt-in via an explicit environment flag.
 *
 * It used to be implied by `APP_ENV`/`NODE_ENV === 'development'`, which meant
 * a function deployed with either variable set to 'development' would accept
 * CORS requests from *any* `*.vercel.app` host — a cross-origin allowance wide
 * enough for a third party to host attacker code and call the API with a
 * victim's cookies. The env flag alone was also the wrong control: a
 * misconfigured production function would have silently opened the same hole.
 */
function previewOriginsEnabled(): boolean {
  return Deno.env.get('ALLOW_PREVIEW_ORIGINS') === 'true';
}

// Only deployments of THIS project qualify as previews. The previous version OR-ed in
// `hostname.endsWith('.vercel.app')`, which made the project-prefix check meaningless:
// any attacker-owned *.vercel.app host passed.
export function isVercelPreviewUrl ( hostname: string ): boolean {
  return /^(?:wasel|wasel14|wasel-14)-[a-z0-9-]+\.vercel\.app$/.test( hostname );
}

function normalizeOrigin(origin: string | null | undefined): string | null {
  if (!origin) {return null;}

  try {
    const parsed = new URL(origin);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

function splitConfiguredOrigins(origins: string | null | undefined): string[] {
  return String(origins ?? '')
    .split(/[,\r\n\s]+/)
    .map(value => value.trim())
    .filter(Boolean);
}

/**
 * www / bare-domain pair for the app base URL, keeping the base's scheme.
 *
 * The previous derivation stripped the first host label with a regex, so
 * `https://wasel14.online` produced the nonexistent origin `https://online`
 * and `https://app.example.com` silently allowed `https://example.com`.
 * Hosts without a registrable domain (localhost, IPv4) get no variants.
 */
function deriveWwwVariants(normalizedBase: string): string[] {
  try {
    const parsed = new URL(normalizedBase);
    const bareHost = parsed.host.startsWith('www.') ? parsed.host.slice(4) : parsed.host;
    if (!bareHost.includes('.') || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(bareHost)) {
      return [];
    }
    return [`${parsed.protocol}//${bareHost}`, `${parsed.protocol}//www.${bareHost}`];
  } catch {
    return [];
  }
}

export function buildAllowedOrigins(
  appBaseUrl: string,
  configuredOrigins?: string | null,
  allowLocalOrigins = false,
): string[] {
  const normalizedBase = normalizeOrigin(appBaseUrl);
  // Preserve the original scheme when deriving the non-www variant. The
  // previous implementation replaced the matched prefix with a hardcoded
  // 'http://', which silently downgraded an https base URL (e.g.
  // https://www.wasel14.online) to an insecure http origin
  // (http://wasel14.online) that should never appear in an allow-list.
  const baseVariants = normalizedBase ? deriveWwwVariants(normalizedBase) : [];

  // Exact Wasel production origins are always allowed. Keep this list explicit:
  // do not replace it with a broad *.vercel.app or arbitrary subdomain wildcard.
  const WASelProductionOrigins = [
    'https://wasel14.online',
    'https://www.wasel14.online',
    'https://wasel.wasel14.online',
    'https://waseljo.wasel14.online',
  ];

  const candidates = [
    normalizedBase,
    ...baseVariants,
    ...WASelProductionOrigins,
    ...(allowLocalOrigins ? DEFAULT_LOCAL_ORIGINS : []),
    ...splitConfiguredOrigins(configuredOrigins).map(value => normalizeOrigin(value)),
  ];

  // Auto-detect Vercel deployment URLs and preview URLs from env.
  // On Supabase Edge Functions, VERCEL_URL isn't available, but the
  // ALLOWED_ORIGINS env var (mapped from Vercel's env) can carry
  // the production deployment domain. We also accept any *.vercel.app
  // hostname in non-production or when explicitly listed, so preview
  // deployments from CI branches work without manual allow-list updates.
  const vercelUrl = Deno.env.get('VERCEL_URL');
  if (vercelUrl) {
    try {
      const parsed = new URL(`https://${vercelUrl}`);
      if (isVercelPreviewUrl(parsed.hostname)) {
        candidates.push(`https://${vercelUrl}`);
      }
    } catch {
      // ignore invalid VERCEL_URL
    }
  }

  // Preview deployments are matched in resolveAllowedOrigin() against
  // isVercelPreviewUrl(); no wildcard pseudo-origin is ever added to this list.

  const unique = Array.from(new Set(candidates.filter((value): value is string => Boolean(value))));

  return unique;
}

export function resolveAllowedOrigin(
  requestOrigin: string | null | undefined,
  appBaseUrl: string,
  configuredOrigins?: string | null,
  allowLocalOrigins = false,
): string | null {
  const normalizedOrigin = normalizeOrigin(requestOrigin);
  if (!normalizedOrigin) {
    return null;
  }

  const allowed = buildAllowedOrigins(appBaseUrl, configuredOrigins, allowLocalOrigins);

  if (allowed.includes(normalizedOrigin)) {
    return normalizedOrigin;
  }

  // Preview deployments: only this project's own Vercel hosts, only over https,
  // and only when explicitly enabled. The previous wildcard match accepted ANY
  // *.vercel.app host once ALLOW_PREVIEW_ORIGINS was on, which made the
  // project-prefix check in isVercelPreviewUrl() irrelevant.
  if (previewOriginsEnabled()) {
    try {
      const parsed = new URL(normalizedOrigin);
      if (parsed.protocol === 'https:' && isVercelPreviewUrl(parsed.hostname)) {
        return normalizedOrigin;
      }
    } catch {
      // unparsable origin: fall through to rejection
    }
  }

  if (typeof console !== 'undefined' && console.warn) {
    if (previewOriginsEnabled() || allowLocalOrigins) {
      console.warn('[security] Origin not allowed:', normalizedOrigin, 'allowed:', allowed);
    }
  }

  return null;
}

export function isRuntimeAdminEnabled(flag: string | null | undefined): boolean {
  return String(flag ?? '').trim().toLowerCase() === 'true';
}

export interface PublicHealthPayload {
  ok: boolean;
  service: string;
  checkedAt: string;
  status: {
    api: 'operational' | 'degraded' | 'down';
    identity: 'operational' | 'degraded' | 'down';
    rides: 'operational' | 'degraded' | 'down';
    payments: 'operational' | 'degraded' | 'down';
  };
  broker: {
    outboxPending: number | null;
    deadLetterCount: number | null;
  };
}

export function buildPublicHealthPayload(
  service: string,
  overrides?: Partial<PublicHealthPayload>,
): PublicHealthPayload {
  return {
    ok: true,
    service,
    checkedAt: new Date().toISOString(),
    status: {
      api: 'operational',
      identity: 'operational',
      rides: 'operational',
      payments: 'operational',
    },
    broker: {
      outboxPending: null,
      deadLetterCount: null,
    },
    ...overrides,
  };
}
