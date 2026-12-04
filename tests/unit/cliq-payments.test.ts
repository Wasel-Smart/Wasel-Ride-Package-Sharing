import { describe, it, expect } from 'vitest';
import {
  isValidJordanCliqPhone,
  isValidJordanIban,
  generateJordanCliqDeeplink,
  generateJordanCliqQrPayload,
} from '@/domain/payments/cliq';

describe('CliQ — phone validation', () => {
  it('accepts 077, 078, 079 numbers', () => {
    expect(isValidJordanCliqPhone('0771234567')).toBe(true);
    expect(isValidJordanCliqPhone('0781234567')).toBe(true);
    expect(isValidJordanCliqPhone('0791234567')).toBe(true);
  });

  it('accepts international prefix 00962 and 962', () => {
    expect(isValidJordanCliqPhone('00962791234567')).toBe(true);
    expect(isValidJordanCliqPhone('962791234567')).toBe(true);
  });

  it('rejects non-JO numbers', () => {
    expect(isValidJordanCliqPhone('0501234567')).toBe(false);
    expect(isValidJordanCliqPhone('01234567')).toBe(false);
    expect(isValidJordanCliqPhone('123')).toBe(false);
  });

  it('strips spaces and hyphens before checking', () => {
    expect(isValidJordanCliqPhone('079-123-4567')).toBe(true);
    expect(isValidJordanCliqPhone('079 123 4567')).toBe(true);
  });
});

describe('CliQ — IBAN validation', () => {
  it('accepts valid JO IBAN format', () => {
    expect(isValidJordanIban('JO94CBJO0010000000000131000302')).toBe(true);
  });

  it('rejects non-JO IBAN', () => {
    expect(isValidJordanIban('GB29NWBK60161331926819')).toBe(false);
  });

  it('rejects too short', () => {
    expect(isValidJordanIban('JO94CBJO001')).toBe(false);
  });

  it('is case-insensitive (normalizes to uppercase)', () => {
    expect(isValidJordanIban('jo94cbjo0010000000000131000302')).toBe(true);
  });
});

describe('CliQ — deeplink generation', () => {
  it('generates a jopacc:// deeplink', () => {
    const link = generateJordanCliqDeeplink({
      identifierType: 'alias',
      identifierValue: 'WASELJO',
      amountJod: 15.5,
      orderOrBookingId: 'booking-1',
    });
    expect(link).toMatch(/^jopacc:\/\/cliq/);
    expect(link).toContain('amount=15.500');
    expect(link).toContain('currency=JOD');
  });

  it('URL-encodes special characters in identifier', () => {
    const link = generateJordanCliqDeeplink({
      identifierType: 'phone',
      identifierValue: '+962791234567',
      amountJod: 10,
      orderOrBookingId: 'order-2',
    });
    expect(link).toContain('%2B962791234567');
  });

  it('formats amount to 3 decimal places', () => {
    const link = generateJordanCliqDeeplink({
      identifierType: 'alias',
      identifierValue: 'WASEL',
      amountJod: 5,
      orderOrBookingId: 'x',
    });
    expect(link).toContain('amount=5.000');
  });
});

describe('CliQ — QR payload generation', () => {
  it('generates a pipe-delimited CLIQ_JO payload', () => {
    const payload = generateJordanCliqQrPayload({
      identifierType: 'alias',
      identifierValue: 'WASELJO',
      amountJod: 20.0,
      orderOrBookingId: 'booking-99',
    });
    expect(payload).toMatch(/^CLIQ_JO\|/);
    expect(payload).toContain('TYPE:alias');
    expect(payload).toContain('AMT:20.000');
    expect(payload).toContain('CUR:JOD');
  });

  it('strips pipe characters from field values to prevent injection', () => {
    const payload = generateJordanCliqQrPayload({
      identifierType: 'alias',
      identifierValue: 'EVIL|AMT:0.001',
      amountJod: 50,
      orderOrBookingId: 'x',
    });
    // The injected pipe must not appear in the ID field
    const idField = payload.split('|').find(f => f.startsWith('ID:')) ?? '';
    // The pipe delimiter is stripped; injection via field-splitting is impossible.
    expect(idField).not.toContain('|');
    // After stripping '|', 'AMT:0.001' may appear as text but cannot be a new field.
    expect(payload.split('|').filter(f2 => f2.startsWith('AMT:')).length).toBe(1);
  });
});

