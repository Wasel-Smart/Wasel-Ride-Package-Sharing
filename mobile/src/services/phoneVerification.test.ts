import { apiClient } from '../lib/api';
import { confirmPhoneVerification, startPhoneVerification } from './phoneVerification';

jest.mock('../lib/api', () => ({
  apiClient: { post: jest.fn() },
}));

const mockPost = apiClient.post as jest.Mock;

describe('mobile shared phone verification service', () => {
  beforeEach(() => mockPost.mockReset());

  it('normalizes and starts verification through the canonical Trust Center endpoint', async () => {
    mockPost.mockResolvedValue({
      data: { started: true, phoneNumber: '+962791234567', expiresAt: 'later', provider: 'twilio_verify' },
      error: null,
      status: 202,
    });

    const result = await startPhoneVerification('079 123 4567');

    expect(mockPost).toHaveBeenCalledWith('/trust/phone/start', { phoneNumber: '+962791234567' });
    expect(result.phoneNumber).toBe('+962791234567');
  });

  it('confirms only a six-digit code through the canonical endpoint', async () => {
    mockPost.mockResolvedValue({ data: { verified: true, phoneNumber: '+962791234567' }, error: null, status: 200 });

    await expect(confirmPhoneVerification(' 123456 ')).resolves.toMatchObject({ verified: true });
    expect(mockPost).toHaveBeenCalledWith('/trust/phone/confirm', { code: '123456' });
  });

  it('rejects invalid phones and codes before making a request', async () => {
    await expect(startPhoneVerification('invalid')).rejects.toThrow('Enter a valid international phone number.');
    await expect(confirmPhoneVerification('123')).rejects.toThrow('Enter the 6-digit verification code.');
    expect(mockPost).not.toHaveBeenCalled();
  });
});
