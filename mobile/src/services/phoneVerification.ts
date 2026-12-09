import { apiClient } from '../lib/api';
import { isValidE164Phone, normalizePhone } from '../../src/shared/validation/phone';

export interface PhoneVerificationStart {
  started: boolean;
  phoneNumber: string;
  expiresAt: string;
  provider: 'twilio_verify' | 'twilio_sms' | 'dev_otp';
  devCode?: string;
}

export interface PhoneVerificationConfirmation {
  verified: boolean;
  phoneNumber: string;
}

function normalizeAndValidatePhone(value: string): string {
  let normalized: string;
  try {
    normalized = normalizePhone(value);
  } catch {
    throw new Error('Enter a valid international phone number.');
  }
  if (!isValidE164Phone(normalized)) throw new Error('Enter a valid international phone number.');
  return normalized;
}

export async function startPhoneVerification(phone: string): Promise<PhoneVerificationStart> {
  const phoneNumber = normalizeAndValidatePhone(phone);
  const response = await apiClient.post<PhoneVerificationStart>('/trust/phone/start', { phoneNumber });
  if (response.error || !response.data?.started) {
    throw new Error(response.error ?? 'Could not start phone verification.');
  }
  return response.data;
}

export async function confirmPhoneVerification(code: string): Promise<PhoneVerificationConfirmation> {
  const normalizedCode = code.trim();
  if (!/^\d{6}$/.test(normalizedCode)) throw new Error('Enter the 6-digit verification code.');
  const response = await apiClient.post<PhoneVerificationConfirmation>('/trust/phone/confirm', {
    code: normalizedCode,
  });
  if (response.error || !response.data?.verified) {
    throw new Error(response.error ?? 'Phone verification could not be confirmed.');
  }
  return response.data;
}
