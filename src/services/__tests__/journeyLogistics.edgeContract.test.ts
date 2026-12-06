import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchWithRetryMock, createEdgeHeadersMock } = vi.hoisted(() => ({
  fetchWithRetryMock: vi.fn(),
  createEdgeHeadersMock: vi.fn(() => new Headers({ apikey: 'test-key' })),
}));

vi.mock('../core', () => ({
  API_URL: 'https://edge.example.test/functions/v1',
  createEdgeHeaders: createEdgeHeadersMock,
  fetchWithRetry: fetchWithRetryMock,
  getAuthDetails: vi.fn(async () => ({ token: 'test-token', userId: 'test-user' })),
}));

import { createConnectedPackage } from '../journeyLogistics';

const input = { from: 'Amman', to: 'Aqaba', weight: '<1 kg', note: '' };

describe('createConnectedPackage edge contract', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchWithRetryMock.mockReset();
    createEdgeHeadersMock.mockClear();
  });

  it('keeps the single-use codes the edge returns under *_verification_code', async () => {
    fetchWithRetryMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        package: { id: 'pkg-1', tracking_number: 'WSL-PKG-AAAA1111', status: 'posted' },
        pickup_verification_code: '123456',
        delivery_verification_code: '654321',
      }),
    });

    const created = await createConnectedPackage(input);

    expect(created.pickupCode).toBe('123456');
    expect(created.deliveryCode).toBe('654321');
  });

  it('builds request headers through createEdgeHeaders (apikey + bearer + CSRF)', async () => {
    fetchWithRetryMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ package: { id: 'pkg-2', tracking_number: 'WSL-PKG-BBBB2222' } }),
    });

    await createConnectedPackage(input);

    expect(createEdgeHeadersMock).toHaveBeenCalledWith(
      { 'Content-Type': 'application/json' },
      'test-token',
      true,
    );
  });

  it('reports a rate limit distinctly from a network failure', async () => {
    fetchWithRetryMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: 'Too many requests. Please try again later.' }),
    });

    await expect(createConnectedPackage(input)).rejects.toThrow('Too many package requests');
  });

  it('reports an expired session distinctly and keeps the original cause', async () => {
    const cause = new Error('Session expired. Please sign in again.');
    fetchWithRetryMock.mockRejectedValue(cause);

    let error: Error | undefined;
    try {
      await createConnectedPackage(input);
    } catch (e) {
      error = e as Error;
    }

    expect(error?.message).toContain('sign in again');
    expect(error?.cause).toBe(cause);
  });

  it('only says "check your connection" for genuine network failures', async () => {
    fetchWithRetryMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(createConnectedPackage(input)).rejects.toThrow('check your connection');
  });
});
