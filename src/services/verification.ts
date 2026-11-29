import { requestEdgeJson } from './backendWorkflow';
import type {
  VerificationCheck,
  VerificationDecision,
  VerificationRunView,
} from '../domain/verification';

export interface VerificationDocumentInput {
  type: 'identity' | 'selfie' | 'driving_licence' | 'vehicle_registration' | 'insurance' | 'inspection';
  storagePath: string;
  mimeType?: string;
  checksum?: string;
}

export interface SubmitVerificationPayload {
  documents: VerificationDocumentInput[];
  licence: {
    number: string;
    categories?: string[];
  };
  vehicle: {
    plateNumber: string;
    insurancePolicyNumber?: string;
  };
}

export interface SubmitVerificationResult {
  submitted: boolean;
  runId: string;
  status: string;
  decision: VerificationDecision | null;
  reused?: boolean;
}

interface RawRun {
  runId: string;
  status: VerificationRunView['status'];
  decision: VerificationDecision | null;
  riskScore: number;
  riskBand: VerificationRunView['riskBand'];
  checks: VerificationCheck[];
  failureReasons: string[];
  submittedAt: string | null;
  decidedAt: string | null;
}

export async function submitVerification(
  payload: SubmitVerificationPayload,
): Promise<SubmitVerificationResult> {
  return requestEdgeJson<SubmitVerificationResult>({
    path: '/v1/verification/submit',
    method: 'POST',
    body: payload,
    authMode: 'required',
    operation: 'Driver verification submission',
  });
}

export async function getVerificationProgress(): Promise<RawRun | null> {
  const response = await requestEdgeJson<{ run: RawRun | null }>({
    path: '/v1/verification/progress',
    authMode: 'required',
    operation: 'Driver verification progress',
  });
  return response.run ?? null;
}

export interface AdminVerificationQueueItem {
  run_id: string;
  user_id: string;
  status: string;
  decision: VerificationDecision | null;
  risk_score: number;
  risk_band: string;
  failure_reasons: string[];
  created_at: string;
  updated_at: string;
}

export async function adminListVerificationQueue(): Promise<AdminVerificationQueueItem[]> {
  const response = await requestEdgeJson<{ data: AdminVerificationQueueItem[] }>({
    path: '/v1/verification/admin/queue',
    authMode: 'required',
    operation: 'Verification review queue',
  });
  return response.data ?? [];
}

export interface AdminVerificationRunDetail {
  run: Record<string, unknown>;
  checks: VerificationCheck[];
  documents: Array<Record<string, unknown>>;
  signals: Array<{ code: string; label: string; category: string; weight: number }>;
}

export async function adminGetVerificationRun(runId: string): Promise<AdminVerificationRunDetail> {
  return requestEdgeJson<AdminVerificationRunDetail>({
    path: `/v1/verification/admin/runs/${encodeURIComponent(runId)}`,
    authMode: 'required',
    operation: 'Verification run detail',
  });
}

export async function adminReviewVerificationRun(
  runId: string,
  decision: 'approved' | 'rejected',
  note?: string,
): Promise<{ runId: string; status: string }> {
  return requestEdgeJson<{ runId: string; status: string }>({
    path: `/v1/verification/admin/runs/${encodeURIComponent(runId)}/review`,
    method: 'POST',
    body: { decision, note: note ?? '' },
    authMode: 'required',
    operation: 'Verification manual review',
  });
}