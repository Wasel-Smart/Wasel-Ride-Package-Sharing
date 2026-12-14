jest.mock('../services/auth', () => ({
  mobileAuth: { getAccessToken: jest.fn(() => 'test-access-token') },
}));

jest.mock('./config', () => ({
  waselMobileConfig: { hasSupabase: true, apiUrl: 'https://wasel14.online', authRedirectUrl: 'wasel://auth/callback' },
}));

import { apiClient, classifyHttpStatus } from './api';

const reply = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

describe('ApiClient error handling', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());

  it('classifies HTTP statuses', () => {
    expect(classifyHttpStatus(200)).toBeUndefined();
    expect(classifyHttpStatus(401)).toBe('unauthorized');
    expect(classifyHttpStatus(403)).toBe('forbidden');
    expect(classifyHttpStatus(404)).toBe('not_found');
    expect(classifyHttpStatus(429)).toBe('rate_limited');
    expect(classifyHttpStatus(422)).toBe('client_error');
    expect(classifyHttpStatus(503)).toBe('server_error');
  });

  it('retries a GET that gets a 503 and returns the later success', async () => {
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200, { ok: true }));
    const result = await apiClient.get('/v1/retry-ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 200, error: null, data: { ok: true } });
  });

  it('returns the real 5xx response with a code once retries are exhausted', async () => {
    fetchMock.mockResolvedValue(reply(503, { error: 'maintenance' }));
    const result = await apiClient.get('/v1/retry-fail', { retries: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 503, error: 'maintenance', code: 'server_error' });
  });

  it('never retries a mutation without an idempotency key, even on 5xx', async () => {
    fetchMock.mockResolvedValue(reply(502));
    const result = await apiClient.post('/v1/pay-once', { amount: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 502, code: 'server_error' });
  });

  it('retries an idempotent wallet mutation when its body key is valid', async () => {
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200, { success: true }));
    const result = await apiClient.post('/v1/wallet/user-1/send', {
      recipientId: 'user-2', amount: 10, idempotencyKey: '0123456789abcdef',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 200, error: null, data: { success: true } });
  });

  it('does not retry a mutation with a malformed body idempotency key', async () => {
    fetchMock.mockResolvedValue(reply(502));
    const result = await apiClient.post('/v1/wallet/user-1/send', {
      recipientId: 'user-2', amount: 10, idempotencyKey: 'short',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 502, code: 'server_error' });
  });

  it('does not retry 4xx and tags the code', async () => {
    fetchMock.mockResolvedValue(reply(401, { error: 'expired' }));
    const result = await apiClient.get('/v1/needs-auth');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 401, error: 'expired', code: 'unauthorized' });
  });

  it('4xx responses do not trip the circuit breaker', async () => {
    fetchMock.mockResolvedValue(reply(404));
    for (let i = 0; i < 8; i++) await apiClient.get('/v1/missing-thing');
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('one failing endpoint opens only its own breaker', async () => {
    fetchMock.mockRejectedValue(new Error('Network request failed'));
    for (let i = 0; i < 5; i++) await apiClient.get('/v1/flaky', { retries: 0 });
    const blocked = await apiClient.get('/v1/flaky', { retries: 0 });
    expect(blocked).toMatchObject({ status: 0, code: 'circuit_open' });
    expect(fetchMock).toHaveBeenCalledTimes(5);

    fetchMock.mockReset().mockResolvedValue(reply(200, { fine: true }));
    const other = await apiClient.get('/v1/healthy', { retries: 0 });
    expect(other).toMatchObject({ status: 200, data: { fine: true } });
  });

  it('labels network failures and sends falsy bodies', async () => {
    fetchMock.mockRejectedValueOnce(new Error('Network request failed'));
    const net = await apiClient.get('/v1/net', { retries: 0 });
    expect(net).toMatchObject({ status: 0, code: 'network', error: 'Network request failed' });

    fetchMock.mockResolvedValueOnce(reply(200));
    await apiClient.post('/v1/falsy', 0);
    expect((fetchMock.mock.calls[1]![1] as RequestInit).body).toBe('0');
  });
});
