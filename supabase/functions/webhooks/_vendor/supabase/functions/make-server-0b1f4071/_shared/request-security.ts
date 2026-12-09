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
  const baseWithoutWww = normalizedBase?.replace(/^(https?:\/\/)www\./, '$1');
  const baseWithWww = normalizedBase?.startsWith('http://') || normalizedBase?.startsWith('https://')
    ? normalizedBase.replace(/^https?:\/\//, 'https://www.')
    : null;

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
    baseWithoutWww,
    baseWithWww,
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

  // Accept any Vercel preview URL only when explicitly enabled.
  if (previewOriginsEnabled()) {
    candidates.push('https://*.vercel.app');
  }

  const unique = Array.from(new Set(candidates.filter((value): value is string => Boolean(value))));

  // Always ensure both www and non-www variants of the app base are present.
  if (normalizedBase) {
    const wwwVariant = normalizedBase.replace(/^(https?:\/\/)([^.]+)\./, '$1');
    const nonWwwVariant = normalizedBase.startsWith('https://www.')
      ? `https://${normalizedBase.slice(12)}`
      : `https://www.${normalizedBase.slice(8)}`;
    const variants = [wwwVariant, nonWwwVariant];
    for (const variant of variants) {
      if (variant && !unique.includes(variant)) {
        unique.push(variant);
      }
    }
  }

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

  // Support wildcard origins (e.g. 'https://*.vercel.app') for preview deployments
  if (allowLocalOrigins || previewOriginsEnabled()) {
    for (const entry of allowed) {
      if (entry.endsWith('*.vercel.app')) {
        const prefix = entry.slice(0, -'*.vercel.app'.length);
        if (normalizedOrigin.startsWith(prefix) && normalizedOrigin.endsWith('.vercel.app')) {
          return normalizedOrigin;
        }
      }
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

export function buildPublicHealthPayload(service: string) {
  return {
    ok: true,
    service,
  };
}
