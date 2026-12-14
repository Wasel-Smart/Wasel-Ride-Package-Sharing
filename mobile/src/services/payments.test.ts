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
import { paymentService } from '../services/payments';
import { Linking } from 'react-native';

describe('PaymentService', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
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
});
