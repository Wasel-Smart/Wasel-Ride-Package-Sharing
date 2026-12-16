import { describe, it, expect } from 'vitest';
import {
  WaselError,
  ErrorCategory,
  ErrorSeverity,
  createAuthError,
  createWalletError,
  createPaymentError,
  createRideError,
} from '../errors';

describe('WaselError', () => {
  it('is an instance of Error', () => {
    const err = new WaselError({
      code: 'AUTH_001',
      message: 'Invalid credentials',
      category: ErrorCategory.AUTH,
      severity: ErrorSeverity.HIGH,
    });
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('WaselError');
  });

  it('stores code, category and severity', () => {
    const err = new WaselError({
      code: 'WALLET_001',
      message: 'Insufficient balance',
      category: ErrorCategory.WALLET,
      severity: ErrorSeverity.MEDIUM,
    });
    expect(err.code).toBe('WALLET_001');
    expect(err.category).toBe(ErrorCategory.WALLET);
    expect(err.severity).toBe(ErrorSeverity.MEDIUM);
  });

  it('defaults retryable to false', () => {
    const err = new WaselError({
      code: 'SYSTEM_001',
      message: 'Internal error',
      category: ErrorCategory.SYSTEM,
      severity: ErrorSeverity.CRITICAL,
    });
    expect(err.retryable).toBe(false);
  });

  it('respects explicit retryable flag', () => {
    const err = new WaselError({
      code: 'NETWORK_001',
      message: 'Network error',
      category: ErrorCategory.NETWORK,
      severity: ErrorSeverity.LOW,
      retryable: true,
    });
    expect(err.retryable).toBe(true);
  });

  it('uses the custom userMessage when provided', () => {
    const err = new WaselError({
      code: 'AUTH_002',
      message: 'Session expired',
      category: ErrorCategory.AUTH,
      severity: ErrorSeverity.MEDIUM,
      userMessage: 'Your session has expired. Please sign in again.',
    });
    expect(err.userMessage).toBe('Your session has expired. Please sign in again.');
  });

  it('generates a default userMessage when none is provided', () => {
    const err = new WaselError({
      code: 'RIDE_001',
      message: 'No drivers',
      category: ErrorCategory.RIDE,
      severity: ErrorSeverity.LOW,
    });
    expect(typeof err.userMessage).toBe('string');
    expect(err.userMessage.length).toBeGreaterThan(0);
  });

  it('toJSON omits the stack trace', () => {
    const err = new WaselError({
      code: 'AUTH_001',
      message: 'Invalid credentials',
      category: ErrorCategory.AUTH,
      severity: ErrorSeverity.HIGH,
    });
    const json = err.toJSON();
    expect(json).not.toHaveProperty('stack');
    expect(json.code).toBe('AUTH_001');
    expect(json.category).toBe(ErrorCategory.AUTH);
  });

  it('stores context fields', () => {
    const err = new WaselError({
      code: 'AUTH_001',
      message: 'Invalid credentials',
      category: ErrorCategory.AUTH,
      severity: ErrorSeverity.HIGH,
      context: { userId: 'u1', endpoint: '/auth/login' },
    });
    expect(err.context.userId).toBe('u1');
    expect(err.context.endpoint).toBe('/auth/login');
  });
});

describe('factory helpers', () => {
  it('createAuthError produces an AUTH category error', () => {
    const err = createAuthError('AUTH_001', 'Bad creds');
    expect(err.category).toBe(ErrorCategory.AUTH);
    expect(err.code).toBe('AUTH_001');
  });

  it('createWalletError produces a WALLET category error', () => {
    const err = createWalletError('WALLET_001', 'Low balance');
    expect(err.category).toBe(ErrorCategory.WALLET);
  });

  it('createPaymentError produces a PAYMENT category error', () => {
    const err = createPaymentError('PAYMENT_001', 'Declined');
    expect(err.category).toBe(ErrorCategory.PAYMENT);
  });

  it('createRideError produces a RIDE category error', () => {
    const err = createRideError('RIDE_001', 'No drivers');
    expect(err.category).toBe(ErrorCategory.RIDE);
  });
});
