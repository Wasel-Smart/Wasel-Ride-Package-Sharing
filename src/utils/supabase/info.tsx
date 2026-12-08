/**
 * Public Supabase credentials.
 *
 * Environment variables stay the primary source of truth.
 * Static builds must receive these values from environment injection. Keeping
 * project-specific defaults in source makes deployments easy to misroute.
 */

const ALLOW_CHECKED_IN_PUBLIC_FALLBACK = false;

const CHECKED_IN_PUBLIC_SUPABASE_URL = '';
const CHECKED_IN_PUBLIC_SUPABASE_PUBLISHABLE_KEY = '';
const CHECKED_IN_PUBLIC_SUPABASE_ANON_KEY = '';

const PLACEHOLDER_MARKERS = [
  'your-project.supabase.co',
  'your-anon-key',
  'your-anon-key-here',
  'your-publishable-key-or-anon-key',
  'replace_with',
  'example.com',
  // Matches the unfilled template values shipped in .env / .env.example,
  // e.g. "PASTE_YOUR_SB_PUBLISHABLE_KEY_HERE". Without this, an unfilled
  // template value passes the placeholder check, gets sent to Supabase as
  // a real key, and produces an opaque "Invalid API key" failure at sign-in
  // instead of a clear "not configured" state.
  'paste_your',
  '_here',
  'your_sb_',
  'your_supabase_',
  // Unfilled .env / .env.production template values.
  'set_local_dev_value',
  'set_in_secret_manager',
];

const BLOCKED_PUBLIC_SUPABASE_KEYS = new Set([
  'your-anon-key',
  'your-publishable-key-or-anon-key',
  'replace_with',
]);

type EnvCandidate = {
  value: string | undefined;
  explicit: boolean;
};

function getProcessEnvValue(key: string): EnvCandidate | null {
  const processEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env;

  if (!processEnv || !Object.prototype.hasOwnProperty.call(processEnv, key)) {
    return null;
  }

  return { value: processEnv[key], explicit: true };
}

function getEnvCandidate(key: string): EnvCandidate {
  return (
    getProcessEnvValue(key) ?? {
      value: (import.meta.env as Record<string, string | undefined>)[key],
      explicit: false,
    }
  );
}

function isConfiguredValue(value: string | undefined): value is string {
  if (!value) {return false;}

  const normalized = value.trim();
  if (!normalized) {return false;}
  if (BLOCKED_PUBLIC_SUPABASE_KEYS.has(normalized)) {return false;}
  // Real keys (sb_publishable_..., legacy JWTs) never contain whitespace or
  // slashes. Rejects pasted dashboard URLs / prose so they can't win key selection.
  if (/\s/.test(normalized) || normalized.includes('/')) {
    // Absolute URLs are validated separately by isValidPublicSupabaseUrl.
    if (!/^https?:\/\/[^\s]+$/i.test(normalized)) {return false;}
  }

  const lower = normalized.toLowerCase();
  return !PLACEHOLDER_MARKERS.some(marker => lower.includes(marker));
}

function isValidPublicSupabaseUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    const isHostedProject =
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.hostname.endsWith('.supabase.co');
    // Local Supabase CLI stack (`supabase start`) — dev builds only.
    const isLocalStack =
      Boolean(import.meta.env?.DEV) &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    return isHostedProject || isLocalStack;
  } catch {
    return false;
  }
}

function decodeBase64Url(value: string): string | null {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    return atob(`${normalized}${padding}`);
  } catch {
    return null;
  }
}

function getProjectRefFromJwt(value: string | undefined): string | null {
  if (!isConfiguredValue(value)) {return null;}

  const parts = value.split('.');
  if (parts.length < 2) {return null;}

  const decoded = decodeBase64Url(parts[1] ?? '');
  if (!decoded) {return null;}

  try {
    const payload = JSON.parse(decoded) as { ref?: string };
    return typeof payload.ref === 'string' && payload.ref.length > 0 ? payload.ref : null;
  } catch {
    return null;
  }
}

function getProjectRefFromUrl(value: string): string {
  return value
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '')
    .replace(/\.supabase\.co$/, '');
}

/**
 * True when the resolved public key is a legacy `anon`-role JWT rather than a
 * `sb_publishable_...` key.
 *
 * Supabase permanently disabled legacy anon/service_role JWT keys in September
 * 2026. A build still carrying one produces a 401 "Legacy API keys are
 * disabled" on every auth call, which is indistinguishable from a wrong
 * password at the sign-in form. Detecting it lets the app report a
 * configuration fault instead of an opaque failure.
 */
export function isLegacyJwtPublicKey(value: string): boolean {
  if (!value.startsWith('eyJ')) {return false;}

  const parts = value.split('.');
  if (parts.length < 2) {return false;}

  const decoded = decodeBase64Url(parts[1] ?? '');
  if (!decoded) {return false;}

  try {
    const payload = JSON.parse(decoded) as { role?: string };
    return payload.role === 'anon' || payload.role === 'service_role';
  } catch {
    return false;
  }
}

function pickConfiguredUrl(
  envCandidates: EnvCandidate[],
  fallbackCandidates: Array<string | undefined>,
): string {
  const explicitCandidates = envCandidates.filter(candidate => candidate.explicit);
  const candidates = explicitCandidates.length > 0 ? explicitCandidates : envCandidates;
  const configuredUrl = candidates.find(
    candidate => isConfiguredValue(candidate.value) && isValidPublicSupabaseUrl(candidate.value),
  )?.value;

  if (configuredUrl) {return configuredUrl;}
  if (candidates.some(candidate => isConfiguredValue(candidate.value))) {return '';}
  if (explicitCandidates.length > 0) {return '';}

  return (
    fallbackCandidates.find(
      candidate => isConfiguredValue(candidate) && isValidPublicSupabaseUrl(candidate),
    ) ?? ''
  );
}

function pickConfiguredKey(
  url: string,
  envCandidates: EnvCandidate[],
  fallbackCandidates: Array<string | undefined>,
): string {
  const explicitCandidates = envCandidates.filter(candidate => candidate.explicit);
  const candidates = explicitCandidates.length > 0 ? explicitCandidates : envCandidates;
  const configured = candidates
    .map(candidate => candidate.value)
    .filter((candidate): candidate is string => isConfiguredValue(candidate));

  const configuredFallbacks =
    explicitCandidates.length > 0
      ? []
      : fallbackCandidates.filter((candidate): candidate is string => isConfiguredValue(candidate));

  if (configured.length === 0) {return configuredFallbacks[0] ?? '';}

  const urlProjectRef = url ? getProjectRefFromUrl(url) : '';
  if (!urlProjectRef) {return configured[0] ?? '';}

  const matchingJwtCandidate = configured.find(
    candidate => getProjectRefFromJwt(candidate) === urlProjectRef,
  );
  if (matchingJwtCandidate) {return matchingJwtCandidate;}

  const opaqueCandidate = configured.find(candidate => !getProjectRefFromJwt(candidate));
  if (opaqueCandidate) {return opaqueCandidate;}

  return configured[0] ?? configuredFallbacks[0] ?? '';
}

export const publicSupabaseUrl = pickConfiguredUrl(
  [
    getEnvCandidate('VITE_SUPABASE_URL'),
    getEnvCandidate('VITE_SUPABASE_PROJECT_URL'),
    getEnvCandidate('VITE_PUBLIC_SUPABASE_URL'),
  ],
  ALLOW_CHECKED_IN_PUBLIC_FALLBACK ? [CHECKED_IN_PUBLIC_SUPABASE_URL] : [],
);

export const publicAnonKey = pickConfiguredKey(
  publicSupabaseUrl,
  [
    // Prefer the modern publishable key. A stale legacy anon key must never
    // shadow a valid sb_publishable_ key during a rolling environment update.
    getEnvCandidate('VITE_SUPABASE_PUBLISHABLE_KEY'),
    getEnvCandidate('VITE_SUPABASE_ANON_KEY'),
    getEnvCandidate('VITE_PUBLIC_SUPABASE_ANON_KEY'),
  ],
  ALLOW_CHECKED_IN_PUBLIC_FALLBACK
    ? [CHECKED_IN_PUBLIC_SUPABASE_ANON_KEY, CHECKED_IN_PUBLIC_SUPABASE_PUBLISHABLE_KEY]
    : [],
);

export const projectId: string = publicSupabaseUrl ? getProjectRefFromUrl(publicSupabaseUrl) : '';

export const hasSupabasePublicConfig = Boolean(publicSupabaseUrl && publicAnonKey);

export function getSupabaseUrl(): string {
  return publicSupabaseUrl;
}
