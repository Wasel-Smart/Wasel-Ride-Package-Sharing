jest.mock('../lib/config', () => ({
  waselMobileConfig: {
    hasSupabase: true,
    apiUrl: 'https://api.test.wasel',
    authRedirectUrl: 'wasel://auth/callback',
  },
}));

jest.mock('../services/auth', () => ({
  mobileAuth: {
    getUser: jest.fn().mockReturnValue({ id: 'user-1' }),
    getAccessToken: jest.fn().mockReturnValue('test-token'),
  },
}));

jest.mock('react-native', () => ({
  Linking: {
    openURL: jest.fn().mockResolvedValue(true),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  },
}));

import { apiClient } from '../lib/api';
import { createMobilePaymentSheet, createTopUpSession, paymentService } from '../services/payments';
import { Linking } from 'react-native';

describe('PaymentService', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(apiClient, 'get').mockResolvedValue({ data: null, error: null, status: 200 });
    jest.spyOn(apiClient, 'post').mockResolvedValue({ data: null, error: null, status: 200 });
    jest.spyOn(apiClient, 'patch').mockResolvedValue({ data: null, error: null, status: 200 });
    jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: null, error: null, status: 200 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('getWalletBalance', () => {
    it('returns balance data on success', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        data: { balance: 50, pending_balance: 10, currency: 'JOD' },
        error: null,
        status: 200,
      });

      const result = await paymentService.getWalletBalance('user-1');
      expect(result.available).toBe(50);
      expect(result.pending).toBe(10);
      expect(result.total).toBe(60);
      expect(result.currency).toBe('JOD');
    });

    it('returns zero balance on error', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        data: null,
        error: 'DB error',
        status: 500,
      });

      const result = await paymentService.getWalletBalance('user-1');
      expect(result.available).toBe(0);
      expect(result.pending).toBe(0);
      expect(result.total).toBe(0);
      expect(result.currency).toBe('JOD');
    });
  });

  describe('getPaymentMethods', () => {
    it('maps backend rows to PaymentMethod objects', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        data: {
          methods: [
            {
              id: 'pm-1',
              payment_method_id: 'pm-1',
              method_type: 'card',
              token_reference: '**** 1234',
              is_default: true,
              provider: 'stripe',
              status: 'active',
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
          ],
        },
        error: null,
        status: 200,
      });

      const result = await paymentService.getPaymentMethods('user-1');
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('pm-1');
      expect(result[0]!.type).toBe('card');
      expect(result[0]!.token_reference).toBe('**** 1234');
      expect(result[0]!.isDefault).toBe(true);
    });

    it('returns empty array on error', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        data: { methods: [] },
        error: 'DB error',
        status: 500,
      });

      const result = await paymentService.getPaymentMethods('user-1');
      expect(result).toEqual([]);
    });
  });

  describe('addFunds', () => {
    it('rejects non-JOD top-ups before contacting the payment API', async () => {
      const post = jest.spyOn(apiClient, 'post');

      const result = await paymentService.addFunds('user-1', 25, 'USD');

      expect(result).toEqual({ success: false, error: 'Wallet top-ups are only supported in JOD' });
      expect(post).not.toHaveBeenCalled();
    });

    it('returns error for invalid amount', async () => {
      const result = await paymentService.addFunds('user-1', 0.99, 'JOD');
      expect(result.success).toBe(false);
      expect(result.error).toContain('between 1 and');
    });

    it('creates top-up session on success', async () => {
      jest.spyOn(apiClient, 'post').mockResolvedValue({
        data: {
          payment: {
            transactionId: 'pi-123',
            checkoutUrl: 'https://checkout.test',
            status: 'requires_action',
            provider: 'stripe',
          },
        },
        error: null,
        status: 200,
      });

      const result = await paymentService.addFunds('user-1', 100, 'JOD');
      expect(result.success).toBe(true);
      expect(result.checkoutUrl).toBe('https://checkout.test');
      expect(result.paymentId).toBe('pi-123');
      expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.test');
    });

    it('rejects non-finite amounts without contacting the payment API', async () => {
      const post = jest.spyOn(apiClient, 'post');

      const result = await paymentService.addFunds('user-1', Number.NaN, 'JOD');

      expect(result).toEqual({ success: false, error: 'Amount must be a valid number' });
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('wallet transfer amount validation', () => {
    it('submits a withdrawal with a request key and returns the server request id', async () => {
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { withdrawalRequest: { id: 'withdrawal-1' } }, error: null, status: 202,
      });

      const result = await paymentService.withdrawFunds('user-1', 25, 'JO00TEST', 'bank_transfer', '1234');

      expect(result).toEqual({ success: true, requestId: 'withdrawal-1' });
      expect(apiClient.post).toHaveBeenCalledWith(
        '/v1/wallet/user-1/withdraw',
        expect.objectContaining({ amount: 25, bankAccount: 'JO00TEST', method: 'bank_transfer', pin: '1234', idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/) }),
      );
    });

    it('submits an idempotency key with wallet transfers', async () => {
      const post = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true }, error: null, status: 200,
      });

      await expect(paymentService.sendMoney('user-1', 'user-2', 25)).resolves.toEqual({ success: true, note: undefined });
      expect(post).toHaveBeenCalledWith(
        '/v1/wallet/user-1/send',
        expect.objectContaining({
          recipientId: 'user-2', amount: 25,
          idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/),
        }),
      );
    });

    it('normalizes server withdrawal history for the mobile account view', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { requests: [{
          id: 'withdrawal-1', amount_jod: '25.00', payout_method: 'bank_transfer', status: 'pending',
          funds_reserved: true, funds_refunded: false, created_at: '2026-12-14T10:00:00Z',
        }] }, error: null, status: 200,
      });

      await expect(paymentService.getWithdrawalRequests('user-1')).resolves.toEqual([{
        id: 'withdrawal-1', amountJod: 25, method: 'bank_transfer', status: 'pending',
        fundsReserved: true, fundsRefunded: false, payoutReference: null, note: null,
        createdAt: '2026-12-14T10:00:00Z', processedAt: null,
      }]);
      expect(apiClient.get).toHaveBeenCalledWith('/v1/wallet/user-1/withdrawals?page=1&limit=20');
    });

    it('rejects non-finite withdrawal amounts before sending a request', async () => {
      const post = jest.spyOn(apiClient, 'post');

      await expect(paymentService.withdrawFunds('user-1', Number.NaN, 'account-1')).resolves.toEqual({
        success: false,
        error: 'Amount must be a valid number',
      });
      expect(post).not.toHaveBeenCalled();
    });

    it('rejects non-finite transfer amounts before sending a request', async () => {
      const post = jest.spyOn(apiClient, 'post');

      await expect(paymentService.sendMoney('user-1', 'user-2', Number.NaN)).resolves.toEqual({
        success: false,
        error: 'Amount must be a valid number',
      });
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('removePaymentMethod', () => {
    it('returns true on successful removal', async () => {
      jest.spyOn(apiClient, 'delete').mockResolvedValue({
        data: { success: true },
        error: null,
        status: 200,
      });

      const result = await paymentService.removePaymentMethod('user-1', 'pm-1');
      expect(result).toBe(true);
    });

    it('returns false on error', async () => {
      jest.spyOn(apiClient, 'delete').mockResolvedValue({
        data: null,
        error: 'DB error',
        status: 500,
      });

      const result = await paymentService.removePaymentMethod('user-1', 'pm-1');
      expect(result).toBe(false);
    });
  });

  describe('setDefaultPaymentMethod', () => {
    it('sets default and returns true on success', async () => {
      jest.spyOn(apiClient, 'patch').mockResolvedValue({
        data: { success: true },
        error: null,
        status: 200,
      });

      const result = await paymentService.setDefaultPaymentMethod('user-1', 'pm-1');
      expect(result).toBe(true);
    });
  });
  it('completes a valid withdrawal request and returns its id', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { withdrawalRequest: { id: 'withdrawal-1' } }, error: null, status: 200,
    });
    await expect(paymentService.withdrawFunds('user-1', 25, 'account-1', 'bank_transfer', '1234')).resolves.toEqual({
      success: true, requestId: 'withdrawal-1',
    });
  });

  it('completes a valid transfer and returns the server note', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { success: true, note: 'sent safely' }, error: null, status: 200,
    });
    await expect(paymentService.sendMoney('user-1', 'user-2', 25, 'sent safely', '1234')).resolves.toEqual({
      success: true, note: 'sent safely',
    });
  });

});


describe('PaymentService remaining wallet paths', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(apiClient, 'get').mockResolvedValue({ data: null, error: null, status: 200 });
    jest.spyOn(apiClient, 'post').mockResolvedValue({ data: { success: true }, error: null, status: 200 });
    jest.spyOn(apiClient, 'patch').mockResolvedValue({ data: { success: true }, error: null, status: 200 });
    jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: { success: true }, error: null, status: 200 });
    (Linking.openURL as jest.Mock).mockResolvedValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  it('maps transaction history from the canonical response shape', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { transactions: [{
        transaction_id: 'tx-1', transaction_type: 'top_up', direction: 'credit',
        amount: '15.50', transaction_status: 'completed', metadata: { description: 'Wallet top-up' },
        created_at: '2026-12-14T10:00:00Z',
      }] }, error: null, status: 200,
    });
    await expect(paymentService.getTransactions('user-1')).resolves.toEqual([{
      id: 'tx-1', type: 'top_up', direction: 'credit', amount: 15.5,
      status: 'completed', description: 'Wallet top-up', createdAt: '2026-12-14T10:00:00Z',
    }]);
  });

  it('returns an empty transaction list when the API throws', async () => {
    jest.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('network down'));
    await expect(paymentService.getTransactions('user-1')).resolves.toEqual([]);
  });

  it('returns null when withdrawal history cannot be loaded', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: null, error: 'offline', status: 503 });
    await expect(paymentService.getWithdrawalRequests('user-1')).resolves.toBeNull();
  });

  it('adds a payment method and returns failure when the API rejects it', async () => {
    await expect(paymentService.addPaymentMethod('user-1', {
      type: 'card', provider: 'stripe', token_reference: 'tok-1',
    })).resolves.toEqual({ success: true });
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: null, error: 'declined', status: 400 });
    await expect(paymentService.addPaymentMethod('user-1', {
      type: 'card', provider: 'stripe', token_reference: 'tok-2',
    })).resolves.toEqual({ success: false, error: 'declined' });
  });

  it('returns false when setting a default payment method fails', async () => {
    jest.spyOn(apiClient, 'patch').mockResolvedValueOnce({ data: null, error: 'not found', status: 404 });
    await expect(paymentService.setDefaultPaymentMethod('user-1', 'missing')).resolves.toBe(false);
  });

  it('validates and sets a wallet PIN', async () => {
    await expect(paymentService.setPin('user-1', '12')).resolves.toEqual({
      success: false, error: 'PIN must be exactly 4 digits',
    });
    await expect(paymentService.setPin('user-1', '1234', '0000')).resolves.toEqual({ success: true });
    expect(apiClient.post).toHaveBeenCalledWith('/v1/wallet/user-1/pin', { pin: '1234', currentPin: '0000' });
  });

  it('returns the server error when setting a wallet PIN fails', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: null, error: 'PIN rejected', status: 400 });
    await expect(paymentService.setPin('user-1', '1234')).resolves.toEqual({
      success: false, error: 'PIN rejected',
    });
  });

  it('maps wallet rewards and handles a failed rewards request', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { rewards: [{ id: 'r1', title: 'Ride credit', description: 'Credit', amount: '5', eligible: true, claimed: false }] },
      error: null, status: 200,
    });
    await expect(paymentService.getRewards('user-1')).resolves.toEqual([{
      id: 'r1', title: 'Ride credit', description: 'Credit', amount: 5, eligible: true, claimed: false,
    }]);
    jest.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('offline'));
    await expect(paymentService.getRewards('user-1')).resolves.toEqual([]);
  });

  it('claims a wallet reward and returns an API error', async () => {
    await expect(paymentService.claimReward('user-1', 'r1')).resolves.toEqual({ success: true });
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: null, error: 'not eligible', status: 400 });
    await expect(paymentService.claimReward('user-1', 'r2')).resolves.toEqual({
      success: false, error: 'not eligible',
    });
  });

  it('rejects withdrawal boundaries and missing bank details before sending', async () => {
    const post = jest.spyOn(apiClient, 'post');
    await expect(paymentService.withdrawFunds('user-1', 0, 'account')).resolves.toMatchObject({ success: false });
    await expect(paymentService.withdrawFunds('user-1', 2001, 'account')).resolves.toMatchObject({ success: false });
    await expect(paymentService.withdrawFunds('user-1', 25, '')).resolves.toEqual({
      success: false, error: 'Bank account is required',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('returns an API failure for a withdrawal request', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: null, error: 'rejected', status: 400 });
    await expect(paymentService.withdrawFunds('user-1', 25, 'account')).resolves.toEqual({
      success: false, error: 'rejected',
    });
  });

  it('rejects invalid and self-directed transfers before sending', async () => {
    const post = jest.spyOn(apiClient, 'post');
    await expect(paymentService.sendMoney('user-1', '', 25)).resolves.toMatchObject({ success: false });
    await expect(paymentService.sendMoney('user-1', 'user-1', 25)).resolves.toEqual({
      success: false, error: 'Cannot send money to the same account',
    });
    await expect(paymentService.sendMoney('user-1', 'user-2', 1001)).resolves.toMatchObject({ success: false });
    expect(post).not.toHaveBeenCalled();
  });

  it('returns a payment failure when no checkout URL is provided', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { payment: { transactionId: 'tx-no-url', status: 'pending' } }, error: null, status: 200,
    });
    await expect(paymentService.addFunds('user-1', 25, 'JOD')).resolves.toEqual({
      success: false, error: 'No checkout URL returned',
    });
  });

  it('returns a payment failure when the checkout cannot be opened', async () => {
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { payment: { transactionId: 'tx-1', checkoutUrl: 'https://checkout.test' } },
      error: null, status: 200,
    });
    (Linking.openURL as jest.Mock).mockResolvedValueOnce(false);
    await expect(paymentService.addFunds('user-1', 25, 'JOD')).resolves.toEqual({
      success: false, error: 'Unable to open payment checkout',
    });
  });

  it('creates a top-up session and opens checkout only once through the payment service', async () => {
    (Linking.openURL as jest.Mock).mockClear();
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { payment: { transactionId: 'tx-1', checkoutUrl: 'https://checkout.test', status: 'requires_action' } },
      error: null, status: 200,
    });
    await expect(createTopUpSession({ userId: 'user-1', amount: 25 })).resolves.toEqual({
      transactionId: 'tx-1', provider: 'stripe', status: 'requires_action',
      checkoutUrl: 'https://checkout.test', sessionId: 'tx-1',
    });
    expect(Linking.openURL).toHaveBeenCalledTimes(1);
  });

  it('does not open the same checkout URL twice when creating a mobile payment sheet', async () => {
    (Linking.openURL as jest.Mock).mockClear();
    jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { payment: { transactionId: 'tx-2', checkoutUrl: 'https://checkout.test', status: 'requires_action' } },
      error: null, status: 200,
    });
    await expect(createMobilePaymentSheet({ userId: 'user-1', amount: 25, currency: 'JOD' })).resolves.toEqual({
      clientSecret: '', paymentId: 'tx-2',
    });
    expect(Linking.openURL).toHaveBeenCalledTimes(1);
  });
});
