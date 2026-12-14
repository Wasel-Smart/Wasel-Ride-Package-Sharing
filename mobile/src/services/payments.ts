/**
 * Mobile Payment Service - Unified with backend wallet wallet APIs
 * Uses the canonical backend wallet endpoints (/v1/wallet/{userId}/...)
 */
import { Linking } from 'react-native';
import { apiClient } from '../lib/api';
import { mobileAuth } from './auth';

function createIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `wd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export interface WalletBalance {
  available: number;
  pending: number;
  total: number;
  currency: string;
}

export interface PaymentMethod {
  id: string;
  payment_method_id: string;
  type: string | null;
  provider: string | null;
  token_reference: string | null;
  brand?: string;
  last4?: string;
  isDefault: boolean;
  status: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PaymentResult {
  success: boolean;
  paymentId?: string;
  clientSecret?: string;
  checkoutUrl?: string;
  status?: string;
  error?: string;
}

export interface TopUpSession {
  transactionId: string;
  provider: string;
  status: string;
  checkoutUrl: string | null;
  sessionId: string | null;
}

export interface SendMoneyResult {
  success: boolean;
  note?: string;
  error?: string;
}

export interface WithdrawResult {
  success: boolean;
  requestId?: string;
  error?: string;
}

export interface WalletWithdrawalRequest {
  id: string;
  amountJod: number;
  method: string;
  status: 'pending' | 'approved' | 'rejected' | 'completed' | 'failed';
  fundsReserved: boolean;
  fundsRefunded: boolean;
  payoutReference?: string | null;
  note?: string | null;
  createdAt: string;
  processedAt?: string | null;
}

const MIN_TOPUP_AMOUNT = 1;
const MAX_TOPUP_AMOUNT = 2000;
const MIN_WITHDRAW_AMOUNT = 1;
const MAX_WITHDRAW_AMOUNT = 2000;
const MIN_TRANSFER_AMOUNT = 1;
const MAX_TRANSFER_AMOUNT = 1000;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

function getWalletPath(userId: string, suffix = ''): string {
  return `/v1/wallet/${encodeURIComponent(userId)}${suffix}`;
}

class PaymentService {
  async getWalletBalance(userId: string): Promise<WalletBalance> {
    try {
      const response = await apiClient.get<Record<string, unknown>>(getWalletPath(userId));
      if (response.error || !response.data) {
        return { available: 0, pending: 0, total: 0, currency: 'JOD' };
      }
      const data = response.data;
      const available = Number(data.balance ?? 0);
      const pending = Number(data.pending_balance ?? data.pendingBalance ?? 0);
      return {
        available,
        pending,
        total: available + pending,
        currency: String(data.currency ?? 'JOD'),
      };
    } catch (error) {
      console.error('[PaymentService] Get balance error:', error);
      return { available: 0, pending: 0, total: 0, currency: 'JOD' };
    }
  }

  async getPaymentMethods(userId: string): Promise<PaymentMethod[]> {
    try {
      const response = await apiClient.get<{ methods: unknown[] }>(getWalletPath(userId, '/payment-methods'));
      if (response.error || !response.data) return [];

      return (response.data.methods ?? []).map((row): PaymentMethod => {
        const method = row as Record<string, unknown>;
        const tokenRef = String(method.token_reference ?? '');
        return {
          id: String(method.id ?? method.payment_method_id ?? ''),
          payment_method_id: String(method.payment_method_id ?? method.id ?? ''),
          type: (method.method_type ?? method.type) as string | null,
          provider: String(method.provider ?? null),
          token_reference: tokenRef || null,
          brand: (method.brand as string) ?? (method.provider as string) ?? undefined,
          last4: (method.last4 as string) ?? (tokenRef.replace(/\D/g, '') || undefined),
          isDefault: Boolean(method.is_default ?? method.isDefault),
          status: String(method.status ?? 'active'),
          createdAt: String(method.created_at ?? method.createdAt ?? null),
          updatedAt: String(method.updated_at ?? method.updatedAt ?? null),
        };
      });
    } catch (error) {
      console.error('[PaymentService] Get payment methods error:', error);
      return [];
    }
  }

  async addFunds(userId: string, amount: number, currency: string, paymentMethod: 'stripe' | 'cliq' = 'stripe'): Promise<PaymentResult> {
    try {
      if (currency.trim().toUpperCase() !== 'JOD') {
        return { success: false, error: 'Wallet top-ups are only supported in JOD' };
      }
      if (!Number.isFinite(amount)) {
        return { success: false, error: 'Amount must be a valid number' };
      }
      if (amount < MIN_TOPUP_AMOUNT || amount > MAX_TOPUP_AMOUNT) {
        return { success: false, error: `Amount must be between ${MIN_TOPUP_AMOUNT} and ${MAX_TOPUP_AMOUNT} JOD` };
      }

      const normalizedMethod = paymentMethod === 'cliq' ? 'cliq' : 'stripe';
      const response = await apiClient.post<{ payment?: TopUpSession } & Record<string, unknown>>(
        getWalletPath(userId, '/top-up'),
        { amount, paymentMethod: normalizedMethod },
      );

      if (response.error || !response.data) {
        return { success: false, error: response.error ?? 'Payment failed' };
      }

      const payment = response.data.payment;
      if (!payment?.checkoutUrl) {
        return { success: false, error: 'No checkout URL returned' };
      }

      try {
        // Linking.openURL resolves void on success and rejects on failure.
        // Treating its resolved value as a boolean incorrectly rejected valid
        // checkout launches on real iOS/Android devices.
        await Linking.openURL(payment.checkoutUrl);
      } catch {
        return { success: false, error: 'Unable to open payment checkout' };
      }

      return {
        success: true,
        paymentId: payment.transactionId,
        status: payment.status,
        checkoutUrl: payment.checkoutUrl,
      };
    } catch (error) {
      console.error('[PaymentService] Add funds error:', error);
      return { success: false, error: getErrorMessage(error) };
    }
  }

  async withdrawFunds(userId: string, amount: number, bankAccount: string, method = 'bank_transfer', pin?: string): Promise<WithdrawResult> {
    try {
      if (!Number.isFinite(amount)) {
        return { success: false, error: 'Amount must be a valid number' };
      }
      if (amount <= 0) {
        return { success: false, error: 'Amount must be greater than zero' };
      }
      if (amount > MAX_WITHDRAW_AMOUNT) {
        return { success: false, error: `Withdrawals are limited to JOD ${MAX_WITHDRAW_AMOUNT} per request` };
      }
      if (!bankAccount) {
        return { success: false, error: 'Bank account is required' };
      }

      const idempotencyKey = createIdempotencyKey();
      const response = await apiClient.post<{ withdrawalRequest?: { id?: string } }>(
        getWalletPath(userId, '/withdraw'),
        { amount, bankAccount, method, idempotencyKey, ...(pin ? { pin } : {}) },
      );

      if (response.error) {
        return { success: false, error: response.error };
      }
      return { success: true, requestId: response.data?.withdrawalRequest?.id };
    } catch (error) {
      console.error('[PaymentService] Withdraw error:', error);
      return { success: false, error: getErrorMessage(error) };
    }
  }

  async sendMoney(userId: string, recipientId: string, amount: number, note?: string, pin?: string): Promise<SendMoneyResult> {
    try {
      if (!Number.isFinite(amount)) {
        return { success: false, error: 'Amount must be a valid number' };
      }
      if (!recipientId) {
        return { success: false, error: 'Recipient ID is required' };
      }
      if (amount <= 0) {
        return { success: false, error: 'Amount must be greater than zero' };
      }
      if (amount > MAX_TRANSFER_AMOUNT) {
        return { success: false, error: `Transfers are limited to JOD ${MAX_TRANSFER_AMOUNT} per request` };
      }
      if (recipientId === userId) {
        return { success: false, error: 'Cannot send money to the same account' };
      }

      const response = await apiClient.post<{ success?: boolean; note?: string } & Record<string, unknown>>(
        getWalletPath(userId, '/send'),
        { recipientId, amount, note, idempotencyKey: createIdempotencyKey(), ...(pin ? { pin } : {}) },
      );

      if (response.error) {
        return { success: false, error: response.error };
      }
      return { success: true, note: response.data?.note };
    } catch (error) {
      console.error('[PaymentService] Send money error:', error);
      return { success: false, error: getErrorMessage(error) };
    }
  }

  async addPaymentMethod(userId: string, method: { type: string; provider: string; token_reference: string; is_default?: boolean }): Promise<PaymentResult> {
    try {
      const response = await apiClient.post(
        getWalletPath(userId, '/payment-methods'),
        {
          type: method.type,
          provider: method.provider,
          token_reference: method.token_reference,
          is_default: Boolean(method.is_default),
        },
      );

      if (response.error || !response.data) {
        return { success: false, error: response.error ?? 'Failed to add payment method' };
      }
      return { success: true };
    } catch (error) {
      console.error('[PaymentService] Add payment method error:', error);
      return { success: false, error: getErrorMessage(error) };
    }
  }

  async removePaymentMethod(userId: string, paymentMethodId: string): Promise<boolean> {
    try {
      const response = await apiClient.delete<{ success?: boolean }>(
        getWalletPath(userId, `/payment-methods/${encodeURIComponent(paymentMethodId)}`),
      );

      if (response.error) {
        console.error('[PaymentService] Remove payment method error:', response.error);
        return false;
      }
      return true;
    } catch (error) {
      console.error('[PaymentService] Remove payment method error:', error);
      return false;
    }
  }

  async setDefaultPaymentMethod(userId: string, paymentMethodId: string): Promise<boolean> {
    try {
      const response = await apiClient.patch<{ success?: boolean }>(
        getWalletPath(userId, `/payment-methods/${encodeURIComponent(paymentMethodId)}`),
        {},
      );

      if (response.error) {
        console.error('[PaymentService] Set default payment method error:', response.error);
        return false;
      }
      return true;
    } catch (error) {
      console.error('[PaymentService] Set default payment method error:', error);
      return false;
    }
  }

  async getTransactions(userId: string, page = 1, limit = 20): Promise<Array<{
    id: string;
    type: string;
    direction: string;
    amount: number;
    status: string;
    description: string;
    createdAt: string;
  }>> {
    try {
      const res = await apiClient.get<{ transactions?: Array<Record<string, unknown>> }>(
        getWalletPath(userId, `/transactions?page=${page}&limit=${limit}`),
      );
      const list = Array.isArray(res.data?.transactions) ? res.data.transactions : [];
      return list.map(tx => ({
        id: String(tx.transaction_id ?? tx.id ?? ''),
        type: String(tx.transaction_type ?? tx.type ?? 'payment'),
        direction: String(tx.direction ?? 'debit'),
        amount: Number(tx.amount ?? 0),
        status: String(tx.transaction_status ?? tx.status ?? 'completed'),
        description: String((tx.metadata as Record<string, unknown> | undefined)?.description ?? tx.transaction_type ?? 'Wallet transaction'),
        createdAt: String(tx.created_at ?? tx.createdAt ?? new Date().toISOString()),
      }));
    } catch {
      return [];
    }
  }

  async getWithdrawalRequests(userId: string, page = 1, limit = 20): Promise<WalletWithdrawalRequest[] | null> {
    try {
      const response = await apiClient.get<{ requests?: Array<Record<string, unknown>> }>(
        getWalletPath(userId, `/withdrawals?page=${page}&limit=${limit}`),
      );
      if (response.error || !response.data) return null;
      return (Array.isArray(response.data.requests) ? response.data.requests : []).map(row => ({
        id: String(row.id ?? ''),
        amountJod: Number(row.amount_jod ?? 0),
        method: String(row.payout_method ?? 'bank_transfer'),
        status: String(row.status ?? 'pending') as WalletWithdrawalRequest['status'],
        fundsReserved: Boolean(row.funds_reserved),
        fundsRefunded: Boolean(row.funds_refunded),
        payoutReference: (row.payout_reference === null || row.payout_reference === undefined) ? null : String(row.payout_reference),
        note: (row.operator_note === null || row.operator_note === undefined) ? null : String(row.operator_note),
        createdAt: String(row.created_at ?? new Date().toISOString()),
        processedAt: (row.processed_at === null || row.processed_at === undefined) ? null : String(row.processed_at),
      }));
    } catch {
      return null;
    }
  }

  async setPin(userId: string, pin: string, currentPin?: string): Promise<{ success: boolean; error?: string }> {
    if (!/^\d{4}$/.test(pin)) {
      return { success: false, error: 'PIN must be exactly 4 digits' };
    }
    const res = await apiClient.post<{ success?: boolean; error?: string }>(
      getWalletPath(userId, '/pin'),
      currentPin ? { pin, currentPin } : { pin },
    );
    if (res.error) return { success: false, error: res.error };
    return { success: true };
  }

  async getRewards(userId: string): Promise<Array<{ id: string; title: string; description: string; amount: number; eligible: boolean; claimed: boolean }>> {
    try {
      const res = await apiClient.get<{ rewards?: Array<Record<string, unknown>> }>(
        getWalletPath(userId, '/rewards'),
      );
      const list = Array.isArray(res.data?.rewards) ? res.data.rewards : [];
      return list.map(r => ({
        id: String(r.id ?? ''),
        title: String(r.title ?? ''),
        description: String(r.description ?? ''),
        amount: Number(r.amount ?? 0),
        eligible: Boolean(r.eligible),
        claimed: Boolean(r.claimed),
      }));
    } catch {
      return [];
    }
  }

  async claimReward(userId: string, rewardId: string): Promise<{ success: boolean; error?: string }> {
    const res = await apiClient.post<{ claimed?: boolean; error?: string }>(
      getWalletPath(userId, '/rewards/claim'),
      { rewardId },
    );
    if (res.error) return { success: false, error: res.error };
    return { success: true };
  }
}

export const paymentService = new PaymentService();

export async function createTopUpSession({
  userId,
  amount,
  paymentMethod = 'stripe',
}: {
  userId: string;
  amount: number;
  paymentMethod?: 'stripe' | 'cliq';
}): Promise<TopUpSession> {
  const result = await paymentService.addFunds(userId, amount, 'jod', paymentMethod);
  if (!result.success || !result.checkoutUrl) {
    throw new Error(result.error ?? 'Failed to create top-up session');
  }
  return {
    transactionId: result.paymentId ?? '',
    provider: paymentMethod,
    status: result.status ?? 'requires_action',
    checkoutUrl: result.checkoutUrl,
    sessionId: result.paymentId ?? null,
  };
}

export async function createMobilePaymentSheet(params: {
  userId: string;
  amount: number;
  currency: string;
  metadata?: Record<string, unknown>;
}): Promise<{ clientSecret: string; paymentId?: string }> {
  const session = await createTopUpSession({ userId: params.userId, amount: params.amount });
  if (!session.checkoutUrl) {
    throw new Error('No checkout URL returned');
  }
  // createTopUpSession delegates to addFunds, which already opens the checkout URL.
  // Opening it again here would launch duplicate browser tabs on mobile.
  return { clientSecret: '', paymentId: session.transactionId };
}
