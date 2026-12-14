import {
  json,
  authenticateRequest,
  enforcePermission,
  consumeRateLimit,
  getAdminClient,
  hasWorkerAccess,
  constantTimeEqual,
  type AdminClient,
} from './shared.ts';
import {
  decideVerification,
  scoreRisk,
  signalsFromChecks,
  MANDATORY_CHECKS,
  type VerificationCheck,
  type VerificationCheckStatus,
  type VerificationCheckType,
  type VerificationDecision,
  type RiskSignal,
} from '../_shared/verification-engine.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const MAX_RUNS_PER_CYCLE = 20;
const PROVIDER_TIMEOUT_MS = 12_000;
const MAX_PROVIDER_ATTEMPTS = 5;
const DOCUMENT_RETENTION_DAYS = 365;

const MANDATORY: VerificationCheckType[] = [...MANDATORY_CHECKS];

const CHECK_DOCUMENT_TYPE: Record<VerificationCheckType, string | null> = {
  identity_authenticity: 'identity',
  liveness: 'selfie',
  facial_match: 'selfie',
  driving_licence: 'driving_licence',
  vehicle_registration: 'vehicle_registration',
  insurance: 'insurance',
  inspection: 'inspection',
  watchlist: null,
};

// ─────────────────────────────────────────────────────────────────────────────
// Provider configuration (env-driven; never hardcoded)
// ─────────────────────────────────────────────────────────────────────────────

interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
}

function providerConfig(prefix: string): ProviderConfig {
  const baseUrl = (Deno.env.get(`${prefix}_BASE_URL`) ?? '').replace(/\/$/, '');
  const apiKey = Deno.env.get(`${prefix}_API_KEY`) ?? '';
  return { baseUrl, apiKey };
}

const PROVIDERS = {
  ocr: () => providerConfig('OCR_PROVIDER'),
  identity: () => providerConfig('IDENTITY_PROVIDER'),
  government: () => providerConfig('GOVERNMENT_PROVIDER'),
  watchlist: () => providerConfig('WATCHLIST_PROVIDER'),
};

interface ProviderResult {
  status: 'passed' | 'failed' | 'escalated' | 'unavailable';
  provider: string;
  reference: string | null;
  confidence: number | null;
  details: Record<string, unknown>;
  failureReason: string | null;
}

/**
 * Calls an external verification provider. Returns `unavailable` (never a pass)
 * when the provider is not configured, unreachable, slow, or returns a non-2xx.
 * This is the core fail-closed guarantee: no provider → escalate, never approve.
 */
async function callProvider(
  cfg: ProviderConfig,
  path: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  if (!cfg.baseUrl || !cfg.apiKey) {
    return { ok: false, status: 0, data: { reason: 'not_configured' } };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const response = await fetch(`${cfg.baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    console.error('[verification] provider request failed', {
      path,
      timedOut,
      reason: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, status: timedOut ? 408 : 0, data: { reason: 'unreachable' } };
  } finally {
    clearTimeout(timeoutId);
  }
}

const unavailable = (provider: string, reason: string): ProviderResult => ({
  status: 'unavailable',
  provider,
  reference: null,
  confidence: null,
  details: { reason },
  failureReason: null,
});

function asBool(value: unknown): boolean | null {
  if (value === true || value === 'true' || value === 1 || value === '1') {return true;}
  if (value === false || value === 'false' || value === 0 || value === '0') {return false;}
  return null;
}

function asConfidence(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) {return null;}
  if (n > 1) {return Math.max(0, Math.min(1, n / 100));}
  return Math.max(0, Math.min(1, n));
}

function referenceOf(data: Record<string, unknown>): string | null {
  const ref = data.reference ?? data.reference_id ?? data.id ?? data.request_id;
  return ref ? String(ref) : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-check resolution
// ─────────────────────────────────────────────────────────────────────────────

interface CheckContext {
  runId: string;
  userId: string;
  driverFullName: string;
  documents: Array<{ document_type: string; storage_path: string; checksum: string | null; ocr_data: Record<string, unknown> }>;
  licence: Record<string, unknown>;
  vehicle: Record<string, unknown>;
}

function docFor(ctx: CheckContext, type: string) {
  return ctx.documents.find(d => d.document_type === type) ?? null;
}

async function resolveIdentityAuthenticity(ctx: CheckContext): Promise<ProviderResult> {
  const doc = docFor(ctx, 'identity');
  const cfg = PROVIDERS.ocr();
  if (!doc) {return { ...unavailable('ocr', 'identity_document_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/identity/authenticate', {
    storage_path: doc.storage_path,
    checksum: doc.checksum,
  });
  if (!res.ok) {return unavailable('ocr', 'identity_provider_unavailable');}
  const authentic = asBool(res.data.authentic);
  if (authentic === null) {return { ...unavailable('ocr', 'identity_response_invalid'), status: 'escalated' };}
  return {
    status: authentic ? 'passed' : 'failed',
    provider: 'ocr',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: authentic ? null : 'Identity document failed authenticity checks.',
  };
}

async function resolveLiveness(ctx: CheckContext): Promise<ProviderResult> {
  const doc = docFor(ctx, 'selfie');
  const cfg = PROVIDERS.identity();
  if (!doc) {return { ...unavailable('identity', 'selfie_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/liveness', { storage_path: doc.storage_path });
  if (!res.ok) {return unavailable('identity', 'liveness_provider_unavailable');}
  const live = asBool(res.data.live);
  if (live === null) {return { ...unavailable('identity', 'liveness_response_invalid'), status: 'escalated' };}
  return {
    status: live ? 'passed' : 'failed',
    provider: 'identity',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: live ? null : 'Liveness detection failed.',
  };
}

async function resolveFacialMatch(ctx: CheckContext): Promise<ProviderResult> {
  const selfie = docFor(ctx, 'selfie');
  const identity = docFor(ctx, 'identity');
  const cfg = PROVIDERS.identity();
  if (!selfie || !identity) {return { ...unavailable('identity', 'face_match_inputs_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/face/match', {
    selfie_path: selfie.storage_path,
    identity_path: identity.storage_path,
  });
  if (!res.ok) {return unavailable('identity', 'face_match_provider_unavailable');}
  const match = asBool(res.data.match);
  if (match === null) {return { ...unavailable('identity', 'face_match_response_invalid'), status: 'escalated' };}
  return {
    status: match ? 'passed' : 'failed',
    provider: 'identity',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence ?? res.data.score),
    details: res.data,
    failureReason: match ? null : 'Selfie did not match the identity document.',
  };
}

async function resolveDrivingLicence(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/licence/verify', {
    licence_number: ctx.licence.number,
    document_checksum: docFor(ctx, 'driving_licence')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'licence_provider_unavailable');}
  const expiry = res.data.expiry ?? null;
  const categories = Array.isArray(res.data.categories) ? (res.data.categories as string[]) : [];
  const required = Array.isArray(ctx.licence.requiredCategories) ? (ctx.licence.requiredCategories as string[]) : [];
  const reasons: string[] = [];
  if (asBool(res.data.valid) === false) {reasons.push('Licence number is not valid.');}
  if (required.some(c => !categories.map(x => String(x).toUpperCase()).includes(String(c).toUpperCase()))) {
    reasons.push('Licence is missing a required category.');
  }
  if (expiry && new Date(String(expiry)).getTime() <= Date.now()) {reasons.push('Licence has expired.');}
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry, categories },
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveVehicleRegistration(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/vehicle/verify', {
    plate_number: ctx.vehicle.plateNumber,
    document_checksum: docFor(ctx, 'vehicle_registration')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'vehicle_provider_unavailable');}
  const ownerName = String(res.data.owner_name ?? '').trim().toLowerCase();
  const driverName = ctx.driverFullName.trim().toLowerCase();
  const authorized = asBool(res.data.authorized) === true;
  const reasons: string[] = [];
  if (asBool(res.data.found) === false) {reasons.push('Vehicle registration was not found.');}
  if (ownerName && driverName && ownerName !== driverName && !authorized) {
    reasons.push('Driver is neither the owner nor authorized for this vehicle.');
  }
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveInsurance(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/insurance/verify', {
    policy_number: ctx.vehicle.insurancePolicyNumber,
    document_checksum: docFor(ctx, 'insurance')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'insurance_provider_unavailable');}
  const reasons: string[] = [];
  if (asBool(res.data.valid) === false) {reasons.push('Insurance policy is not valid.');}
  const expiry = res.data.expiry ?? null;
  if (expiry && new Date(String(expiry)).getTime() <= Date.now()) {reasons.push('Insurance has expired.');}
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry },
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveInspection(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/inspection/verify', {
    plate_number: ctx.vehicle.plateNumber,
    document_checksum: docFor(ctx, 'inspection')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'inspection_provider_unavailable');}
  const status = String(res.data.status ?? '').toLowerCase();
  const expiry = res.data.expiry ?? null;
  const expired = (status === 'expired') || (expiry && new Date(String(expiry)).getTime() <= Date.now());
  const resultStatus: VerificationCheckStatus = expired
    ? 'failed'
    : ['approved', 'passed', 'valid'].includes(status)
      ? 'passed'
      : 'failed';
  return {
    status: resultStatus,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry },
    failureReason: resultStatus === 'passed' ? null : `Vehicle inspection is ${resultStatus}.`,
  };
}

async function resolveWatchlist(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.watchlist();
  const res = await callProvider(cfg, '/v1/watchlist/screen', {
    full_name: ctx.driverFullName,
    licence_number: ctx.licence.number,
  });
  if (!res.ok) {return unavailable('watchlist', 'watchlist_provider_unavailable');}
  const clear = asBool(res.data.clear);
  if (clear === null) {return { ...unavailable('watchlist', 'watchlist_response_invalid'), status: 'escalated' };}
  const matches = Array.isArray(res.data.matches) ? (res.data.matches as unknown[]) : [];
  return {
    status: clear ? 'passed' : 'escalated',
    provider: 'watchlist',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, matches },
    failureReason: clear ? null : `${matches.length} potential watchlist match(es) require review.`,
  };
}

const RESOLVERS: Record<VerificationCheckType, (ctx: CheckContext) => Promise<ProviderResult>> = {
  identity_authenticity: resolveIdentityAuthenticity,
  liveness: resolveLiveness,
  facial_match: resolveFacialMatch,
  driving_licence: resolveDrivingLicence,
  vehicle_registration: resolveVehicleRegistration,
  insurance: resolveInsurance,
  inspection: resolveInspection,
  watchlist: resolveWatchlist,
};

// ─────────────────────────────────────────────────────────────────────────────
// Persistence helpers
// ─────────────────────────────────────────────────────────────────────────────

async function audit(
  admin: AdminClient,
  runId: string | null,
  actorType: 'system' | 'admin' | 'driver' | 'provider',
  actorId: string | null,
  action: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await admin.from('verification_audit_log').insert({
    run_id: runId,
    actor_type: actorType,
    actor_id: actorId,
    action,
    metadata,
  });
}

function toCheck(row: Record<string, unknown>): VerificationCheck {
  return {
    type: row.check_type as VerificationCheckType,
    status: row.status as VerificationCheckStatus,
    mandatory: Boolean(row.mandatory),
    provider: (row.provider as string) ?? null,
    providerReference: (row.provider_reference as string) ?? null,
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    details: (row.details as Record<string, unknown>) ?? {},
    failureReason: (row.failure_reason as string) ?? null,
    documentType: (row.document_type as string) ?? null,
    updatedAt: (row.updated_at as string) ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Processes a single run: resolves every check through its provider (with an
 * idempotency + retry ledger), scores risk, applies the rules engine, and
 * activates / rejects / escalates the driver accordingly.
 */
export async function processRun(admin: AdminClient, runId: string): Promise<void> {
  const { data: run, error: runError } = await admin
    .from('verification_runs')
    .select('run_id, user_id, status, decision')
    .eq('run_id', runId)
    .maybeSingle();
  if (runError || !run) {return;}
  if (run.status !== 'pending' && run.status !== 'processing') {return;}

  const userId = String(run.user_id);
  const [{ data: docRows }, { data: checkRows }, { data: userRow }] = await Promise.all([
    admin.from('verification_documents').select('document_type, storage_path, checksum, ocr_data').eq('run_id', runId),
    admin.from('verification_checks').select('*').eq('run_id', runId),
    admin.from('users').select('full_name').eq('id', userId).maybeSingle(),
  ]);

  const documents = (docRows ?? []).map(d => ({
    document_type: String(d.document_type),
    storage_path: String(d.storage_path),
    checksum: (d.checksum as string) ?? null,
    ocr_data: (d.ocr_data as Record<string, unknown>) ?? {},
  }));

  const runRecord = run as Record<string, unknown>;
  const ctx: CheckContext = {
    runId,
    userId,
    driverFullName: String(userRow?.full_name ?? ''),
    documents,
    licence: {
      number: (runRecord.licence_number as string) ?? '',
      requiredCategories: (runRecord.required_categories as string[]) ?? [],
    },
    vehicle: {
      plateNumber: (runRecord.plate_number as string) ?? '',
      insurancePolicyNumber: (runRecord.insurance_policy_number as string) ?? '',
    },
  };

  const { data: claimedRun, error: claimError } = await admin.from('verification_runs')
    .update({ status: 'processing' })
    .eq('run_id', runId)
    .in('status', ['pending', 'processing'])
    .select('run_id')
    .maybeSingle();
  if (claimError) {throw new Error('Unable to claim verification run.');}
  if (!claimedRun) {return;}

  const checks = (checkRows ?? []).map(toCheck);
  for (const check of checks) {
    if (check.status === 'passed' || check.status === 'failed' || check.status === 'expired') {continue;}

    const idemKey = `${runId}:${check.type}`;
    const { data: ledger } = await admin
      .from('verification_provider_requests')
      .select('request_id, status, attempts, max_attempts, response')
      .eq('idempotency_key', idemKey)
      .maybeSingle();

    if (ledger && ledger.status === 'succeeded' && ledger.response && Object.keys(ledger.response as object).length > 0) {
      // Reuse a prior successful provider result (idempotent replay).
      const cached = ledger.response as ProviderResult;
      await applyCheckResult(admin, runId, check, cached);
      continue;
    }

    const attempts = Number(ledger?.attempts ?? 0);
    const maxAttempts = Number(ledger?.max_attempts ?? MAX_PROVIDER_ATTEMPTS);
    if (attempts >= maxAttempts) {
      await applyCheckResult(admin, runId, check, unavailable(check.provider ?? 'provider', 'max_attempts_exhausted'));
      continue;
    }

    const result = await RESOLVERS[check.type](ctx);
    await recordProviderAttempt(admin, idemKey, runId, check.type, result, attempts + 1, maxAttempts);
    await applyCheckResult(admin, runId, check, result);
  }

  // Re-read checks with the freshly written results.
  const { data: refreshed } = await admin.from('verification_checks').select('*').eq('run_id', runId);
  const finalChecks = (refreshed ?? []).map(toCheck);
  const signals: RiskSignal[] = signalsFromChecks(finalChecks);
  const risk = scoreRisk(signals);
  const decision = decideVerification(finalChecks, risk);

  const failureReasons = decision.reasons;
  await persistDecision(admin, {
    runId,
    decision: decision.decision,
    riskScore: risk.score,
    riskBand: risk.band,
    reasons: failureReasons,
    riskSignals: risk.signals,
  });
}

async function recordProviderAttempt(
  admin: AdminClient,
  idemKey: string,
  runId: string,
  checkType: VerificationCheckType,
  result: ProviderResult,
  attempts: number,
  maxAttempts: number,
): Promise<void> {
  const terminal = result.status === 'passed' || result.status === 'failed' || result.status === 'escalated';
  const status = terminal ? 'succeeded' : result.status === 'unavailable' ? 'unavailable' : 'failed';
  const nextAttempt = new Date(Date.now() + Math.min(60_000 * attempts, 300_000)).toISOString();
  const payload = {
    run_id: runId,
    check_type: checkType,
    provider: result.provider,
    idempotency_key: idemKey,
    status,
    attempts,
    max_attempts: maxAttempts,
    next_attempt_at: nextAttempt,
    response: result,
    last_error: result.failureReason,
    updated_at: new Date().toISOString(),
  } as Record<string, unknown>;

  const { data: existing } = await admin
    .from('verification_provider_requests')
    .select('request_id')
    .eq('idempotency_key', idemKey)
    .maybeSingle();
  if (existing?.request_id) {
    await admin.from('verification_provider_requests').update(payload).eq('request_id', existing.request_id);
  } else {
    await admin.from('verification_provider_requests').insert(payload);
  }
}

async function applyCheckResult(
  admin: AdminClient,
  runId: string,
  check: VerificationCheck,
  result: ProviderResult,
): Promise<void> {
  await admin.from('verification_checks').update({
    status: result.status,
    provider: result.provider,
    provider_reference: result.reference,
    confidence: result.confidence,
    details: result.details,
    failure_reason: result.failureReason,
    updated_at: new Date().toISOString(),
  }).eq('run_id', runId).eq('check_type', check.type);
}

async function persistDecision(
  admin: AdminClient,
  input: {
    runId: string;
    decision: VerificationDecision;
    riskScore: number;
    riskBand: string;
    reasons: string[];
    riskSignals: RiskSignal[];
  },
): Promise<void> {
  const { error } = await admin.rpc('app_apply_driver_verification_decision', {
    p_run_id: input.runId,
    p_expected_status: 'processing',
    p_decision: input.decision,
    p_actor_type: 'system',
    p_actor_id: null,
    p_note: null,
    p_risk_score: input.riskScore,
    p_risk_band: input.riskBand,
    p_failure_reasons: input.reasons,
    p_risk_signals: input.riskSignals,
  });
  if (error) {throw new Error(`Unable to persist verification decision (${error.code ?? 'database error'}).`);}
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP handlers
// ─────────────────────────────────────────────────────────────────────────────

function requireDriverRole(role: string): Response | null {
  if (role !== 'driver' && role !== 'both') {
    return json({ error: 'Enable Driver mode before starting verification.' }, 400);
  }
  return null;
}

export async function handleSubmitVerification(request: Request) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}

  const role = String(auth.canonicalUser.role ?? 'passenger').toLowerCase();
  const roleError = requireDriverRole(role);
  if (roleError) {return roleError;}

  const limited = await consumeRateLimit(auth.admin, `verification-submit:${auth.canonicalUser.id}`, 10, {
    windowSeconds: 3600,
    failClosed: true,
  });
  if (limited) {return limited;}

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const documents = Array.isArray(body.documents) ? (body.documents as Array<Record<string, unknown>>) : [];
  const licence = (body.licence ?? {}) as Record<string, unknown>;
  const vehicle = (body.vehicle ?? {}) as Record<string, unknown>;

  const licenceNumber = String(licence.number ?? '').trim();
  if (licenceNumber.length < 4) {
    return json({ error: 'A valid driving licence number is required.' }, 400);
  }
  const requiredTypes = new Set(['identity', 'selfie', 'driving_licence', 'vehicle_registration', 'insurance', 'inspection']);
  const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const allowedDocumentTypes = new Set([...allowedImageTypes, 'application/pdf']);
  const maxDocumentBytes = 10 * 1024 * 1024;
  const seen = new Set<string>();
  const authUserId = String(auth.authUser.id);
  for (const doc of documents) {
    const type = String(doc.type ?? '').trim();
    const storagePath = String(doc.storagePath ?? doc.storage_path ?? '').trim();
    if (!requiredTypes.has(type) || !storagePath || seen.has(type)) {
      return json({ error: 'Each required document must be supplied exactly once.' }, 400);
    }

    // A caller may submit only an object uploaded into their own auth-UID
    // folder. Never let a caller point a verification run at another user's
    // private document, even if they learn or guess its storage path.
    const pathParts = storagePath.split('/');
    const filename = pathParts[1] ?? '';
    const filenamePattern = new RegExp(
      `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-${type}\\.(?:jpg|jpeg|png|webp|pdf)import {
  json,
  authenticateRequest,
  enforcePermission,
  consumeRateLimit,
  getAdminClient,
  hasWorkerAccess,
  constantTimeEqual,
  type AdminClient,
} from './shared.ts';
import {
  decideVerification,
  scoreRisk,
  signalsFromChecks,
  MANDATORY_CHECKS,
  type VerificationCheck,
  type VerificationCheckStatus,
  type VerificationCheckType,
  type VerificationDecision,
  type RiskSignal,
} from '../_shared/verification-engine.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const MAX_RUNS_PER_CYCLE = 20;
const PROVIDER_TIMEOUT_MS = 12_000;
const MAX_PROVIDER_ATTEMPTS = 5;
const DOCUMENT_RETENTION_DAYS = 365;

const MANDATORY: VerificationCheckType[] = [...MANDATORY_CHECKS];

const CHECK_DOCUMENT_TYPE: Record<VerificationCheckType, string | null> = {
  identity_authenticity: 'identity',
  liveness: 'selfie',
  facial_match: 'selfie',
  driving_licence: 'driving_licence',
  vehicle_registration: 'vehicle_registration',
  insurance: 'insurance',
  inspection: 'inspection',
  watchlist: null,
};

// ─────────────────────────────────────────────────────────────────────────────
// Provider configuration (env-driven; never hardcoded)
// ─────────────────────────────────────────────────────────────────────────────

interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
}

function providerConfig(prefix: string): ProviderConfig {
  const baseUrl = (Deno.env.get(`${prefix}_BASE_URL`) ?? '').replace(/\/$/, '');
  const apiKey = Deno.env.get(`${prefix}_API_KEY`) ?? '';
  return { baseUrl, apiKey };
}

const PROVIDERS = {
  ocr: () => providerConfig('OCR_PROVIDER'),
  identity: () => providerConfig('IDENTITY_PROVIDER'),
  government: () => providerConfig('GOVERNMENT_PROVIDER'),
  watchlist: () => providerConfig('WATCHLIST_PROVIDER'),
};

interface ProviderResult {
  status: 'passed' | 'failed' | 'escalated' | 'unavailable';
  provider: string;
  reference: string | null;
  confidence: number | null;
  details: Record<string, unknown>;
  failureReason: string | null;
}

/**
 * Calls an external verification provider. Returns `unavailable` (never a pass)
 * when the provider is not configured, unreachable, slow, or returns a non-2xx.
 * This is the core fail-closed guarantee: no provider → escalate, never approve.
 */
async function callProvider(
  cfg: ProviderConfig,
  path: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  if (!cfg.baseUrl || !cfg.apiKey) {
    return { ok: false, status: 0, data: { reason: 'not_configured' } };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const response = await fetch(`${cfg.baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    console.error('[verification] provider request failed', {
      path,
      timedOut,
      reason: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, status: timedOut ? 408 : 0, data: { reason: 'unreachable' } };
  } finally {
    clearTimeout(timeoutId);
  }
}

const unavailable = (provider: string, reason: string): ProviderResult => ({
  status: 'unavailable',
  provider,
  reference: null,
  confidence: null,
  details: { reason },
  failureReason: null,
});

function asBool(value: unknown): boolean | null {
  if (value === true || value === 'true' || value === 1 || value === '1') {return true;}
  if (value === false || value === 'false' || value === 0 || value === '0') {return false;}
  return null;
}

function asConfidence(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) {return null;}
  if (n > 1) {return Math.max(0, Math.min(1, n / 100));}
  return Math.max(0, Math.min(1, n));
}

function referenceOf(data: Record<string, unknown>): string | null {
  const ref = data.reference ?? data.reference_id ?? data.id ?? data.request_id;
  return ref ? String(ref) : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-check resolution
// ─────────────────────────────────────────────────────────────────────────────

interface CheckContext {
  runId: string;
  userId: string;
  driverFullName: string;
  documents: Array<{ document_type: string; storage_path: string; checksum: string | null; ocr_data: Record<string, unknown> }>;
  licence: Record<string, unknown>;
  vehicle: Record<string, unknown>;
}

function docFor(ctx: CheckContext, type: string) {
  return ctx.documents.find(d => d.document_type === type) ?? null;
}

async function resolveIdentityAuthenticity(ctx: CheckContext): Promise<ProviderResult> {
  const doc = docFor(ctx, 'identity');
  const cfg = PROVIDERS.ocr();
  if (!doc) {return { ...unavailable('ocr', 'identity_document_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/identity/authenticate', {
    storage_path: doc.storage_path,
    checksum: doc.checksum,
  });
  if (!res.ok) {return unavailable('ocr', 'identity_provider_unavailable');}
  const authentic = asBool(res.data.authentic);
  if (authentic === null) {return { ...unavailable('ocr', 'identity_response_invalid'), status: 'escalated' };}
  return {
    status: authentic ? 'passed' : 'failed',
    provider: 'ocr',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: authentic ? null : 'Identity document failed authenticity checks.',
  };
}

async function resolveLiveness(ctx: CheckContext): Promise<ProviderResult> {
  const doc = docFor(ctx, 'selfie');
  const cfg = PROVIDERS.identity();
  if (!doc) {return { ...unavailable('identity', 'selfie_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/liveness', { storage_path: doc.storage_path });
  if (!res.ok) {return unavailable('identity', 'liveness_provider_unavailable');}
  const live = asBool(res.data.live);
  if (live === null) {return { ...unavailable('identity', 'liveness_response_invalid'), status: 'escalated' };}
  return {
    status: live ? 'passed' : 'failed',
    provider: 'identity',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: live ? null : 'Liveness detection failed.',
  };
}

async function resolveFacialMatch(ctx: CheckContext): Promise<ProviderResult> {
  const selfie = docFor(ctx, 'selfie');
  const identity = docFor(ctx, 'identity');
  const cfg = PROVIDERS.identity();
  if (!selfie || !identity) {return { ...unavailable('identity', 'face_match_inputs_missing'), status: 'escalated' };}
  const res = await callProvider(cfg, '/v1/face/match', {
    selfie_path: selfie.storage_path,
    identity_path: identity.storage_path,
  });
  if (!res.ok) {return unavailable('identity', 'face_match_provider_unavailable');}
  const match = asBool(res.data.match);
  if (match === null) {return { ...unavailable('identity', 'face_match_response_invalid'), status: 'escalated' };}
  return {
    status: match ? 'passed' : 'failed',
    provider: 'identity',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence ?? res.data.score),
    details: res.data,
    failureReason: match ? null : 'Selfie did not match the identity document.',
  };
}

async function resolveDrivingLicence(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/licence/verify', {
    licence_number: ctx.licence.number,
    document_checksum: docFor(ctx, 'driving_licence')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'licence_provider_unavailable');}
  const expiry = res.data.expiry ?? null;
  const categories = Array.isArray(res.data.categories) ? (res.data.categories as string[]) : [];
  const required = Array.isArray(ctx.licence.requiredCategories) ? (ctx.licence.requiredCategories as string[]) : [];
  const reasons: string[] = [];
  if (asBool(res.data.valid) === false) {reasons.push('Licence number is not valid.');}
  if (required.some(c => !categories.map(x => String(x).toUpperCase()).includes(String(c).toUpperCase()))) {
    reasons.push('Licence is missing a required category.');
  }
  if (expiry && new Date(String(expiry)).getTime() <= Date.now()) {reasons.push('Licence has expired.');}
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry, categories },
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveVehicleRegistration(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/vehicle/verify', {
    plate_number: ctx.vehicle.plateNumber,
    document_checksum: docFor(ctx, 'vehicle_registration')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'vehicle_provider_unavailable');}
  const ownerName = String(res.data.owner_name ?? '').trim().toLowerCase();
  const driverName = ctx.driverFullName.trim().toLowerCase();
  const authorized = asBool(res.data.authorized) === true;
  const reasons: string[] = [];
  if (asBool(res.data.found) === false) {reasons.push('Vehicle registration was not found.');}
  if (ownerName && driverName && ownerName !== driverName && !authorized) {
    reasons.push('Driver is neither the owner nor authorized for this vehicle.');
  }
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: res.data,
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveInsurance(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/insurance/verify', {
    policy_number: ctx.vehicle.insurancePolicyNumber,
    document_checksum: docFor(ctx, 'insurance')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'insurance_provider_unavailable');}
  const reasons: string[] = [];
  if (asBool(res.data.valid) === false) {reasons.push('Insurance policy is not valid.');}
  const expiry = res.data.expiry ?? null;
  if (expiry && new Date(String(expiry)).getTime() <= Date.now()) {reasons.push('Insurance has expired.');}
  const status: VerificationCheckStatus = reasons.length === 0 ? 'passed' : 'failed';
  return {
    status,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry },
    failureReason: reasons.length > 0 ? reasons.join(' ') : null,
  };
}

async function resolveInspection(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.government();
  const res = await callProvider(cfg, '/v1/inspection/verify', {
    plate_number: ctx.vehicle.plateNumber,
    document_checksum: docFor(ctx, 'inspection')?.checksum ?? null,
  });
  if (!res.ok) {return unavailable('government', 'inspection_provider_unavailable');}
  const status = String(res.data.status ?? '').toLowerCase();
  const expiry = res.data.expiry ?? null;
  const expired = (status === 'expired') || (expiry && new Date(String(expiry)).getTime() <= Date.now());
  const resultStatus: VerificationCheckStatus = expired
    ? 'failed'
    : ['approved', 'passed', 'valid'].includes(status)
      ? 'passed'
      : 'failed';
  return {
    status: resultStatus,
    provider: 'government',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, expiry },
    failureReason: resultStatus === 'passed' ? null : `Vehicle inspection is ${resultStatus}.`,
  };
}

async function resolveWatchlist(ctx: CheckContext): Promise<ProviderResult> {
  const cfg = PROVIDERS.watchlist();
  const res = await callProvider(cfg, '/v1/watchlist/screen', {
    full_name: ctx.driverFullName,
    licence_number: ctx.licence.number,
  });
  if (!res.ok) {return unavailable('watchlist', 'watchlist_provider_unavailable');}
  const clear = asBool(res.data.clear);
  if (clear === null) {return { ...unavailable('watchlist', 'watchlist_response_invalid'), status: 'escalated' };}
  const matches = Array.isArray(res.data.matches) ? (res.data.matches as unknown[]) : [];
  return {
    status: clear ? 'passed' : 'escalated',
    provider: 'watchlist',
    reference: referenceOf(res.data),
    confidence: asConfidence(res.data.confidence),
    details: { ...res.data, matches },
    failureReason: clear ? null : `${matches.length} potential watchlist match(es) require review.`,
  };
}

const RESOLVERS: Record<VerificationCheckType, (ctx: CheckContext) => Promise<ProviderResult>> = {
  identity_authenticity: resolveIdentityAuthenticity,
  liveness: resolveLiveness,
  facial_match: resolveFacialMatch,
  driving_licence: resolveDrivingLicence,
  vehicle_registration: resolveVehicleRegistration,
  insurance: resolveInsurance,
  inspection: resolveInspection,
  watchlist: resolveWatchlist,
};

// ─────────────────────────────────────────────────────────────────────────────
// Persistence helpers
// ─────────────────────────────────────────────────────────────────────────────

async function audit(
  admin: AdminClient,
  runId: string | null,
  actorType: 'system' | 'admin' | 'driver' | 'provider',
  actorId: string | null,
  action: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await admin.from('verification_audit_log').insert({
    run_id: runId,
    actor_type: actorType,
    actor_id: actorId,
    action,
    metadata,
  });
}

function toCheck(row: Record<string, unknown>): VerificationCheck {
  return {
    type: row.check_type as VerificationCheckType,
    status: row.status as VerificationCheckStatus,
    mandatory: Boolean(row.mandatory),
    provider: (row.provider as string) ?? null,
    providerReference: (row.provider_reference as string) ?? null,
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    details: (row.details as Record<string, unknown>) ?? {},
    failureReason: (row.failure_reason as string) ?? null,
    documentType: (row.document_type as string) ?? null,
    updatedAt: (row.updated_at as string) ?? null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Processes a single run: resolves every check through its provider (with an
 * idempotency + retry ledger), scores risk, applies the rules engine, and
 * activates / rejects / escalates the driver accordingly.
 */
export async function processRun(admin: AdminClient, runId: string): Promise<void> {
  const { data: run, error: runError } = await admin
    .from('verification_runs')
    .select('run_id, user_id, status, decision')
    .eq('run_id', runId)
    .maybeSingle();
  if (runError || !run) {return;}
  if (run.status !== 'pending' && run.status !== 'processing') {return;}

  const userId = String(run.user_id);
  const [{ data: docRows }, { data: checkRows }, { data: userRow }] = await Promise.all([
    admin.from('verification_documents').select('document_type, storage_path, checksum, ocr_data').eq('run_id', runId),
    admin.from('verification_checks').select('*').eq('run_id', runId),
    admin.from('users').select('full_name').eq('id', userId).maybeSingle(),
  ]);

  const documents = (docRows ?? []).map(d => ({
    document_type: String(d.document_type),
    storage_path: String(d.storage_path),
    checksum: (d.checksum as string) ?? null,
    ocr_data: (d.ocr_data as Record<string, unknown>) ?? {},
  }));

  const runRecord = run as Record<string, unknown>;
  const ctx: CheckContext = {
    runId,
    userId,
    driverFullName: String(userRow?.full_name ?? ''),
    documents,
    licence: {
      number: (runRecord.licence_number as string) ?? '',
      requiredCategories: (runRecord.required_categories as string[]) ?? [],
    },
    vehicle: {
      plateNumber: (runRecord.plate_number as string) ?? '',
      insurancePolicyNumber: (runRecord.insurance_policy_number as string) ?? '',
    },
  };

  const { data: claimedRun, error: claimError } = await admin.from('verification_runs')
    .update({ status: 'processing' })
    .eq('run_id', runId)
    .in('status', ['pending', 'processing'])
    .select('run_id')
    .maybeSingle();
  if (claimError) {throw new Error('Unable to claim verification run.');}
  if (!claimedRun) {return;}

  const checks = (checkRows ?? []).map(toCheck);
  for (const check of checks) {
    if (check.status === 'passed' || check.status === 'failed' || check.status === 'expired') {continue;}

    const idemKey = `${runId}:${check.type}`;
    const { data: ledger } = await admin
      .from('verification_provider_requests')
      .select('request_id, status, attempts, max_attempts, response')
      .eq('idempotency_key', idemKey)
      .maybeSingle();

    if (ledger && ledger.status === 'succeeded' && ledger.response && Object.keys(ledger.response as object).length > 0) {
      // Reuse a prior successful provider result (idempotent replay).
      const cached = ledger.response as ProviderResult;
      await applyCheckResult(admin, runId, check, cached);
      continue;
    }

    const attempts = Number(ledger?.attempts ?? 0);
    const maxAttempts = Number(ledger?.max_attempts ?? MAX_PROVIDER_ATTEMPTS);
    if (attempts >= maxAttempts) {
      await applyCheckResult(admin, runId, check, unavailable(check.provider ?? 'provider', 'max_attempts_exhausted'));
      continue;
    }

    const result = await RESOLVERS[check.type](ctx);
    await recordProviderAttempt(admin, idemKey, runId, check.type, result, attempts + 1, maxAttempts);
    await applyCheckResult(admin, runId, check, result);
  }

  // Re-read checks with the freshly written results.
  const { data: refreshed } = await admin.from('verification_checks').select('*').eq('run_id', runId);
  const finalChecks = (refreshed ?? []).map(toCheck);
  const signals: RiskSignal[] = signalsFromChecks(finalChecks);
  const risk = scoreRisk(signals);
  const decision = decideVerification(finalChecks, risk);

  const failureReasons = decision.reasons;
  await persistDecision(admin, {
    runId,
    decision: decision.decision,
    riskScore: risk.score,
    riskBand: risk.band,
    reasons: failureReasons,
    riskSignals: risk.signals,
  });
}

async function recordProviderAttempt(
  admin: AdminClient,
  idemKey: string,
  runId: string,
  checkType: VerificationCheckType,
  result: ProviderResult,
  attempts: number,
  maxAttempts: number,
): Promise<void> {
  const terminal = result.status === 'passed' || result.status === 'failed' || result.status === 'escalated';
  const status = terminal ? 'succeeded' : result.status === 'unavailable' ? 'unavailable' : 'failed';
  const nextAttempt = new Date(Date.now() + Math.min(60_000 * attempts, 300_000)).toISOString();
  const payload = {
    run_id: runId,
    check_type: checkType,
    provider: result.provider,
    idempotency_key: idemKey,
    status,
    attempts,
    max_attempts: maxAttempts,
    next_attempt_at: nextAttempt,
    response: result,
    last_error: result.failureReason,
    updated_at: new Date().toISOString(),
  } as Record<string, unknown>;

  const { data: existing } = await admin
    .from('verification_provider_requests')
    .select('request_id')
    .eq('idempotency_key', idemKey)
    .maybeSingle();
  if (existing?.request_id) {
    await admin.from('verification_provider_requests').update(payload).eq('request_id', existing.request_id);
  } else {
    await admin.from('verification_provider_requests').insert(payload);
  }
}

async function applyCheckResult(
  admin: AdminClient,
  runId: string,
  check: VerificationCheck,
  result: ProviderResult,
): Promise<void> {
  await admin.from('verification_checks').update({
    status: result.status,
    provider: result.provider,
    provider_reference: result.reference,
    confidence: result.confidence,
    details: result.details,
    failure_reason: result.failureReason,
    updated_at: new Date().toISOString(),
  }).eq('run_id', runId).eq('check_type', check.type);
}

async function persistDecision(
  admin: AdminClient,
  input: {
    runId: string;
    decision: VerificationDecision;
    riskScore: number;
    riskBand: string;
    reasons: string[];
    riskSignals: RiskSignal[];
  },
): Promise<void> {
  const { error } = await admin.rpc('app_apply_driver_verification_decision', {
    p_run_id: input.runId,
    p_expected_status: 'processing',
    p_decision: input.decision,
    p_actor_type: 'system',
    p_actor_id: null,
    p_note: null,
    p_risk_score: input.riskScore,
    p_risk_band: input.riskBand,
    p_failure_reasons: input.reasons,
    p_risk_signals: input.riskSignals,
  });
  if (error) {throw new Error(`Unable to persist verification decision (${error.code ?? 'database error'}).`);}
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP handlers
// ─────────────────────────────────────────────────────────────────────────────

function requireDriverRole(role: string): Response | null {
  if (role !== 'driver' && role !== 'both') {
    return json({ error: 'Enable Driver mode before starting verification.' }, 400);
  }
  return null;
}

export async function handleSubmitVerification(request: Request) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}

  const role = String(auth.canonicalUser.role ?? 'passenger').toLowerCase();
  const roleError = requireDriverRole(role);
  if (roleError) {return roleError;}

  const limited = await consumeRateLimit(auth.admin, `verification-submit:${auth.canonicalUser.id}`, 10, {
    windowSeconds: 3600,
    failClosed: true,
  });
  if (limited) {return limited;}

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const documents = Array.isArray(body.documents) ? (body.documents as Array<Record<string, unknown>>) : [];
  const licence = (body.licence ?? {}) as Record<string, unknown>;
  const vehicle = (body.vehicle ?? {}) as Record<string, unknown>;

  const licenceNumber = String(licence.number ?? '').trim();
  if (licenceNumber.length < 4) {
    return json({ error: 'A valid driving licence number is required.' }, 400);
  }
,
      'i',
    );
    if (pathParts.length !== 2 || pathParts[0] !== authUserId || !filenamePattern.test(filename)) {
      return json({ error: 'Document storage path is invalid or does not belong to the signed-in user.' }, 403);
    }

    const { data: storedObjects, error: storageError } = await auth.admin.storage
      .from('verification-documents')
      .list(authUserId, { limit: 100, search: filename });
    if (storageError) {
      return json({ error: 'Unable to verify uploaded document storage.' }, 503);
    }
    const storedObject = storedObjects?.find(object => object.name === filename && object.id);
    const metadata = (storedObject?.metadata ?? {}) as Record<string, unknown>;
    const size = Number(metadata.size);
    const mimeType = String(metadata.mimetype ?? '').toLowerCase();
    const allowedTypes = type === 'selfie' ? allowedImageTypes : allowedDocumentTypes;
    if (!storedObject || !Number.isFinite(size) || size <= 0 || size > maxDocumentBytes || !allowedTypes.has(mimeType)) {
      return json({ error: 'Uploaded document is missing, too large, or has an unsupported file type.' }, 400);
    }

    seen.add(type);
  }
  const missing = [...requiredTypes].filter(t => !seen.has(t));
  if (missing.length > 0 || documents.length !== requiredTypes.size) {
    return json({ error: `Missing or duplicate required documents: ${missing.join(', ')}.` }, 400);
  }

  // Idempotency: reuse an in-flight run rather than creating a duplicate.
  const { data: activeRun } = await auth.admin
    .from('verification_runs')
    .select('run_id, status')
    .eq('user_id', auth.canonicalUser.id)
    .in('status', ['pending', 'processing', 'needs_review'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (activeRun?.run_id) {
    return json({ submitted: true, runId: activeRun.run_id, status: activeRun.status, reused: true }, 202);
  }

  const { data: driver, error: driverLookupError } = await auth.admin
    .from('drivers')
    .select('driver_id')
    .eq('user_id', auth.canonicalUser.id)
    .maybeSingle();
  if (driverLookupError) {
    return json({ error: 'Unable to load the driver profile for verification.' }, 500);
  }
  if (!driver?.driver_id) {
    return json({ error: 'Complete Driver mode setup before submitting verification documents.' }, 409);
  }

  const retention = new Date(Date.now() + DOCUMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();

  const { data: run, error: runError } = await auth.admin
    .from('verification_runs')
    .insert({
      user_id: auth.canonicalUser.id,
      driver_id: driver.driver_id,
      status: 'pending',
      submitted_at: now,
      licence_number: licenceNumber,
      required_categories: Array.isArray(licence.categories) ? (licence.categories as string[]) : [],
      plate_number: String(vehicle.plateNumber ?? vehicle.plate_number ?? '').trim(),
      insurance_policy_number: String(vehicle.insurancePolicyNumber ?? vehicle.insurance_policy_number ?? '').trim(),
    })
    .select('run_id')
    .single();
  if (runError || !run) {
    return json({ error: runError?.message ?? 'Unable to create verification run.' }, 500);
  }
  const runId = String(run.run_id);

  const { error: documentsError } = await auth.admin.from('verification_documents').insert(
    documents.map(doc => ({
      run_id: runId,
      user_id: auth.canonicalUser.id,
      document_type: String(doc.type),
      storage_path: String(doc.storagePath ?? doc.storage_path),
      mime_type: doc.mimeType ? String(doc.mimeType) : null,
      checksum: doc.checksum ? String(doc.checksum) : null,
      retention_expires_at: retention,
    })),
  );
  if (documentsError) {
    await auth.admin.from('verification_runs').delete().eq('run_id', runId);
    return json({ error: 'Unable to register uploaded verification documents.' }, 500);
  }

  const { error: checksError } = await auth.admin.from('verification_checks').insert(
    MANDATORY.map(type => ({
      run_id: runId,
      check_type: type,
      status: 'pending',
      mandatory: true,
      document_type: CHECK_DOCUMENT_TYPE[type],
    })),
  );
  if (checksError) {
    await auth.admin.from('verification_runs').delete().eq('run_id', runId);
    return json({ error: 'Unable to initialise required verification checks.' }, 500);
  }

  // Move the account to "under review" only after evidence and checks exist.
  const { data: driverUpdateResult, error: driverUpdateError } = await auth.admin.from('drivers').update({
    driver_status: 'pending_approval',
    background_check_status: 'pending',
    verification_level: 'level_2',
    license_number: licenceNumber,
    updated_at: now,
  }).eq('driver_id', driver.driver_id).select('driver_id').maybeSingle();
  if (driverUpdateError || !driverUpdateResult?.driver_id) {
    await auth.admin.from('verification_runs').delete().eq('run_id', runId);
    return json({ error: 'Unable to place the driver profile under verification review.' }, 500);
  }

  const { error: userUpdateError } = await auth.admin.from('users')
    .update({ verification_level: 'level_2', updated_at: now })
    .eq('id', auth.canonicalUser.id);
  if (userUpdateError) {
    // Keep the driver locked in pending_approval; do not allow a partial update
    // to restore publishing privileges.
    return json({ error: 'Unable to update the account verification level.' }, 500);
  }

  const { error: recordError } = await auth.admin.from('verification_records').insert({
    user_id: auth.canonicalUser.id,
    document_status: 'pending',
    verification_level: 'level_2',
    provider_reference: 'driver_verification',
  });
  if (recordError) {
    return json({ error: 'Unable to create the verification record.' }, 500);
  }

  await audit(auth.admin, runId, 'driver', auth.canonicalUser.id, 'verification_submitted', { documents: seen.size });

  // Process inline (best-effort). Failures leave the run pending for the worker.
  try {
    await processRun(auth.admin, runId);
  } catch (error) {
    console.error('[verification] inline processing failed', error instanceof Error ? error.message : String(error));
  }

  const { data: finalRun } = await auth.admin
    .from('verification_runs')
    .select('run_id, status, decision')
    .eq('run_id', runId)
    .maybeSingle();

  return json({ submitted: true, runId, status: finalRun?.status ?? 'pending', decision: finalRun?.decision ?? null }, 202);
}

export async function handleGetVerificationProgress(request: Request) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}

  const { data: run } = await auth.admin
    .from('verification_runs')
    .select('run_id, status, decision, risk_score, risk_band, failure_reasons, submitted_at, decided_at')
    .eq('user_id', auth.canonicalUser.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!run) {
    return json({ run: null });
  }

  const { data: checkRows } = await auth.admin
    .from('verification_checks')
    .select('*')
    .eq('run_id', run.run_id);
  const checks = (checkRows ?? []).map(toCheck);

  return json({
    run: {
      runId: run.run_id,
      status: run.status,
      decision: run.decision,
      riskScore: run.risk_score ?? 0,
      riskBand: run.risk_band ?? 'low',
      checks,
      failureReasons: (run.failure_reasons as string[]) ?? [],
      submittedAt: run.submitted_at,
      decidedAt: run.decided_at,
    },
  });
}

export async function handleRunVerification(request: Request) {
  if (!hasWorkerAccess(request)) {
    return json({ error: 'Missing worker secret' }, 401);
  }
  const admin = getAdminClient();

  const { data: pending } = await admin
    .from('verification_runs')
    .select('run_id')
    .in('status', ['pending', 'processing'])
    .order('created_at', { ascending: true })
    .limit(MAX_RUNS_PER_CYCLE);
  const runIds = (pending ?? []).map(r => String(r.run_id));

  let processed = 0;
  for (const runId of runIds) {
    try {
      await processRun(admin, runId);
      processed += 1;
    } catch (error) {
      console.error('[verification] run failed', { runId, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return json({ processed, total: runIds.length });
}

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function handleVerificationWebhook(request: Request, provider: string) {
  const secret = Deno.env.get(`${provider.toUpperCase()}_WEBHOOK_SECRET`) ?? '';
  const rawBody = await request.text();
  const signature = request.headers.get('x-webhook-signature') ?? '';

  if (!secret || !signature) {
    return json({ error: 'Webhook signature missing or not configured.' }, 401);
  }
  const expected = await hmacHex(secret, rawBody);
  if (!constantTimeEqual(signature, expected) && !constantTimeEqual(signature, `sha256=${expected}`)) {
    return json({ error: 'Invalid webhook signature.' }, 401);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON payload.' }, 400);
  }

  const eventId = String(payload.event_id ?? payload.id ?? '');
  if (!eventId) {
    return json({ error: 'event_id is required.' }, 400);
  }

  const admin = getAdminClient();
  // Idempotency: a replayed event is acknowledged and never reprocessed.
  const { data: existing } = await admin
    .from('verification_webhook_events')
    .select('event_row_id, processed_at')
    .eq('provider', provider)
    .eq('event_id', eventId)
    .maybeSingle();
  if (existing) {
    return json({ received: true, duplicate: true });
  }
  await admin.from('verification_webhook_events').insert({ provider, event_id: eventId, payload });

  const runId = String(payload.run_id ?? '');
  if (runId) {
    try {
      await processRun(admin, runId);
    } catch (error) {
      console.error('[verification] webhook processing failed', error instanceof Error ? error.message : String(error));
    }
  }
  return json({ received: true });
}

export async function handleAdminVerificationQueue(request: Request) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}
  const denied = enforcePermission(auth, 'identity:review');
  if (denied) {return denied;}

  const { data, error } = await auth.admin
    .from('verification_runs')
    .select('run_id, user_id, status, decision, risk_score, risk_band, failure_reasons, created_at, updated_at')
    .eq('status', 'needs_review')
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) {return json({ error: 'Internal server error' }, 500);}
  return json({ data: data ?? [] });
}

export async function handleAdminVerificationRun(request: Request, runId: string) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}
  const denied = enforcePermission(auth, 'identity:review');
  if (denied) {return denied;}
  if (!runId) {return json({ error: 'runId is required.' }, 400);}

  const { data: run } = await auth.admin
    .from('verification_runs')
    .select('*')
    .eq('run_id', runId)
    .maybeSingle();
  if (!run) {return json({ error: 'Verification run not found.' }, 404);}

  const [{ data: checks }, { data: documents }, { data: signals }] = await Promise.all([
    auth.admin.from('verification_checks').select('*').eq('run_id', runId),
    auth.admin.from('verification_documents').select('document_id, document_type, status, mime_type, created_at').eq('run_id', runId),
    auth.admin.from('verification_fraud_signals').select('code, label, category, weight').eq('run_id', runId),
  ]);
  return json({ run, checks: checks ?? [], documents: documents ?? [], signals: signals ?? [] });
}

export async function handleAdminVerificationReview(request: Request, runId: string) {
  const auth = await authenticateRequest(request);
  if ('error' in auth) {return auth.error;}
  const denied = enforcePermission(auth, 'identity:review');
  if (denied) {return denied;}
  if (!runId) {return json({ error: 'runId is required.' }, 400);}

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const decision = String(body.decision ?? '').trim().toLowerCase();
  const note = String(body.note ?? '').trim().slice(0, 2000);
  if (decision !== 'approved' && decision !== 'rejected') {
    return json({ error: 'decision must be "approved" or "rejected".' }, 400);
  }

  const reasons = decision === 'rejected' ? [note || 'Rejected by reviewer.'] : [];
  const { error } = await auth.admin.rpc('app_apply_driver_verification_decision', {
    p_run_id: runId,
    p_expected_status: 'needs_review',
    p_decision: decision,
    p_actor_type: 'admin',
    p_actor_id: auth.canonicalUser.id,
    p_note: note || null,
    p_risk_score: null,
    p_risk_band: null,
    p_failure_reasons: reasons,
    p_risk_signals: [],
  });
  if (error) {
    if (error.code === 'P0002') {return json({ error: 'Verification run not found.' }, 404);}
    if (error.code === 'P0001') {return json({ error: 'This run has already moved out of the review queue.' }, 409);}
    if (error.code === 'P0003') {return json({ error: 'The driver profile is incomplete and cannot be reviewed.' }, 409);}
    if (error.code === 'P0004') {return json({ error: 'All required documents must be present and no mandatory check may be failed or expired.' }, 409);}
    if (error.code === 'P0005') {return json({ error: 'Add a review note of at least 10 characters before manually resolving outstanding verification items.' }, 409);}
    if (error.code === '22023') {return json({ error: 'The requested review decision is invalid for this run.' }, 400);}
    console.error('[verification] atomic admin review failed', { code: error.code ?? 'unknown' });
    return json({ error: 'Unable to apply the verification decision.' }, 500);
  }
  return json({ runId, status: decision });
}
