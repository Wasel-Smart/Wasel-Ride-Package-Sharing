/**
 * Wallet direct-Supabase tier.
 * Used when the edge API is unavailable and allowDirectSupabaseFallback is true,
 * or in non-production environments for local development.
 */

import { supabase } from '../core';
import type {
  PaymentMethodInput,
  PaymentMethodRow,
  TransactionRow,
  WalletData,
  WalletRow,
} from './walletTypes';
import {
  toNumber,
  toWalletTransaction,
} from './walletLocalStorage';

function getDb() {
  if (!supabase) {throw new Error('Supabase client is not initialised');}
  return supabase;
}

function currencyFromWallet(wallet: WalletRow | null): string {
  const code = String(wallet?.currency_code ?? 'JOD').trim().toUpperCase();
  return code || 'JOD';
}

function normalizePaymentMethod(method: string): string {
  switch (method) {
    case 'card': return 'card';
    case 'apple_pay': return 'apple_pay';
    case 'google_pay': return 'google_pay';
    case 'bank_transfer':
    case 'instant': return 'bank_transfer';
    case 'cliq': return 'wallet';
    default: return 'card';
  }
}

function buildWalletPayload(
  wallet: WalletRow | null,
  transactions: TransactionRow[],
  paymentMethods: PaymentMethodRow[] = [],
): WalletData {
  const normalizedTransactions = transactions.map(toWalletTransaction);
  const totalEarned = transactions
    .filter(r => r.direction === 'credit')
    .reduce((s, r) => s + toNumber(r.amount, 0), 0);
  const totalSpent = transactions
    .filter(r => r.direction === 'debit')
    .reduce((s, r) => s + toNumber(r.amount, 0), 0);
  const totalDeposited = transactions
    .filter(r => (r.transaction_type === 'add_funds' || r.transaction_type === 'deposit') && r.direction === 'credit')
    .reduce((s, r) => s + toNumber(r.amount, 0), 0);

  return {
    wallet: {
      id: wallet?.wallet_id ?? null,
      userId: wallet?.user_id ?? null,
      walletType: 'user',
      status: wallet?.wallet_status ?? 'active',
      currency: currencyFromWallet(wallet),
      autoTopUp: Boolean(wallet?.auto_top_up_enabled),
      autoTopUpAmount: toNumber(wallet?.auto_top_up_amount, 20),
      autoTopUpThreshold: toNumber(wallet?.auto_top_up_threshold, 5),
      paymentMethods,
      createdAt: wallet?.created_at ?? null,
    },
    balance: toNumber(wallet?.balance, 0),
    pendingBalance: toNumber(wallet?.pending_balance, 0),
    rewardsBalance: 0,
    total_earned: Number(totalEarned.toFixed(2)),
    total_spent: Number(totalSpent.toFixed(2)),
    total_deposited: Number(totalDeposited.toFixed(2)),
    currency: currencyFromWallet(wallet),
    pinSet: Boolean(wallet?.pin_set ?? wallet?.pin_hash),
    autoTopUp: Boolean(wallet?.auto_top_up_enabled),
    transactions: normalizedTransactions,
    activeEscrows: [],
    activeRewards: [],
    subscription: null,
  };
}

export async function resolveCanonicalUserId(userKey: string): Promise<string> {
  const db = getDb();
  const { data: byAuth } = await db.from('users').select('id').eq('auth_user_id', userKey).maybeSingle();
  if (byAuth?.id) {return String(byAuth.id);}
  const { data: byId, error } = await db.from('users').select('id').eq('id', userKey).maybeSingle();
  if (error) {throw error;}
  if (byId?.id) {return String(byId.id);}
  return userKey;
}

async function findWalletByUserId(userId: string): Promise<WalletRow | null> {
  const db = getDb();
  const { data, error } = await db
    .from('wallets')
    .select('id, user_id, balance, currency, is_active, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {throw error;}
  if (!data) {return null;}
  return {
    ...(data as WalletRow),
    wallet_id: String(data.id),
    currency_code: String(data.currency ?? 'JOD'),
    wallet_status: data.is_active === false ? 'frozen' : 'active',
    pending_balance: 0,
  };
}

async function resolveWalletProfileId(userId: string): Promise<string> {
  const canonicalUserId = await resolveCanonicalUserId(userId);
  const db = getDb();
  const { data, error } = await db.from('users').select('auth_user_id').eq('id', canonicalUserId).maybeSingle();
  if (error) {throw error;}
  return String(data?.auth_user_id ?? canonicalUserId);
}

export async function fetchWalletDirect(userId: string): Promise<WalletData> {
  const db = getDb();
  const walletUserId = await resolveWalletProfileId(userId);
  const wallet = await findWalletByUserId(walletUserId);

  if (!wallet?.wallet_id) {throw new Error('Wallet not found');}

  const { data: transactions, error: txError } = await db
    .from('wallet_transactions')
    .select('id, user_id, amount, type, description, created_at, external_transaction_id')
    .eq('user_id', walletUserId)
    .order('created_at', { ascending: false });
  if (txError) {throw txError;}

  const normalizedRows: TransactionRow[] = (Array.isArray(transactions) ? transactions : []).map((row) => {
    const amount = Number(row.amount ?? 0);
    return {
      transaction_id: String(row.id),
      amount: Math.abs(amount),
      direction: amount < 0 ? 'debit' : 'credit',
      transaction_type: String(row.type ?? 'wallet'),
      transaction_status: 'completed',
      description: row.description ? String(row.description) : null,
      created_at: row.created_at ? String(row.created_at) : null,
      metadata: row.external_transaction_id ? { reference: String(row.external_transaction_id) } : null,
    };
  });

  return buildWalletPayload(
    wallet as WalletRow,
    normalizedRows.slice(0, 50),
    [],
  );
}

export async function getWalletTransactionRows(userId: string): Promise<TransactionRow[]> {
  const wallet = await fetchWalletDirect(userId);
  return wallet.transactions.map(tx => ({
    transaction_id: tx.id,
    amount: Math.abs(tx.amount),
    direction: tx.amount < 0 ? 'debit' : 'credit',
    transaction_type: tx.type,
    transaction_status: tx.status,
    created_at: tx.createdAt,
    metadata: { description: tx.description },
  }));
}

export async function getPaymentMethodsDirect(userId: string): Promise<{ methods: PaymentMethodRow[] }> {
  const wallet = await fetchWalletDirect(userId);
  return { methods: Array.isArray(wallet.wallet.paymentMethods) ? wallet.wallet.paymentMethods : [] };
}

export async function addPaymentMethodDirect(userId: string, method: PaymentMethodInput) {
  const db = getDb();
  const { data, error } = await db
    .from('payment_methods')
    .insert({
      user_id: userId,
      method_type: normalizePaymentMethod(method.type),
      provider: method.provider,
      last_four: method.last4 ?? null,
      is_default: Boolean(method.is_default),
    })
    .select('id, payment_method_id, method_type, provider, last_four, is_default, status, created_at, updated_at')
    .single();
  if (error) {throw error;}
  return data;
}

export async function deletePaymentMethodDirect(userId: string, methodId: string) {
  const db = getDb();
  let { error } = await db
    .from('payment_methods')
    .delete()
    .eq('payment_method_id', methodId)
    .eq('user_id', userId);

  if (error) {
    const canonicalUserId = await resolveCanonicalUserId(userId);
    if (canonicalUserId !== userId) {
      const retry = await db
        .from('payment_methods')
        .delete()
        .eq('payment_method_id', methodId)
        .eq('user_id', canonicalUserId);
      error = retry.error;
    }
  }
  if (error) {throw error;}
  return { success: true };
}

export async function getTrustScoreDirect(userId: string) {
  const db = getDb();
  const canonicalUserId = await resolveCanonicalUserId(userId);
  const [{ error: userError }, { data: wallet }, { data: driver }] = await Promise.all([
    db.from('users').select('id, verification_level').eq('id', canonicalUserId).maybeSingle(),
    (async () => {
      const profileId = await resolveWalletProfileId(userId);
      return db.from('wallets').select('balance').eq('user_id', profileId).maybeSingle();
    })(),
    db.from('drivers').select('driver_id').eq('user_id', canonicalUserId).maybeSingle(),
  ]);
  if (userError) {throw userError;}

  let tripCount = 0;
  if (driver?.driver_id) {
    const { count } = await db
      .from('trips')
      .select('trip_id', { count: 'exact', head: true })
      .eq('driver_id', driver.driver_id);
    tripCount = toNumber(count, 0);
  }

  // cashRating and onTimePayments are not tracked yet: report unknown (null), never invented values.
  return {
    totalTrips: tripCount,
    cashRating: null as number | null,
    onTimePayments: null as number | null,
    deposit: toNumber(wallet?.balance, 0),
  };
}
