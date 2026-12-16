import { describe, it, expect } from 'vitest';
import {
  profileValidationSchemas,
  validateProfileField,
  normalizePhoneNumber,
} from '../profileValidation';

describe('profileValidationSchemas.name', () => {
  it('accepts a valid Arabic name', () => {
    const result = profileValidationSchemas.name.safeParse('محمد علي');
    expect(result.success).toBe(true);
  });

  it('accepts a valid English name', () => {
    const result = profileValidationSchemas.name.safeParse('Sarah Johnson');
    expect(result.success).toBe(true);
  });

  it('trims whitespace', () => {
    const result = profileValidationSchemas.name.safeParse('  Ali  ');
    expect(result.success && result.data).toBe('Ali');
  });

  it('rejects a name that is too short', () => {
    const result = profileValidationSchemas.name.safeParse('A');
    expect(result.success).toBe(false);
  });

  it('rejects a name exceeding 60 characters', () => {
    const result = profileValidationSchemas.name.safeParse('A'.repeat(61));
    expect(result.success).toBe(false);
  });

  it('rejects a name with numbers', () => {
    const result = profileValidationSchemas.name.safeParse('User123');
    expect(result.success).toBe(false);
  });
});

describe('profileValidationSchemas.phone', () => {
  it('accepts a valid Jordan mobile number', () => {
    const result = profileValidationSchemas.phone.safeParse('+962791234567');
    expect(result.success).toBe(true);
  });

  it('accepts an international number', () => {
    const result = profileValidationSchemas.phone.safeParse('+12025550123');
    expect(result.success).toBe(true);
  });

  it('rejects a number without country code', () => {
    const result = profileValidationSchemas.phone.safeParse('0791234567');
    expect(result.success).toBe(false);
  });

  it('rejects an empty string', () => {
    const result = profileValidationSchemas.phone.safeParse('');
    expect(result.success).toBe(false);
  });
});

describe('profileValidationSchemas.email', () => {
  it('accepts a valid email and lowercases it', () => {
    const result = profileValidationSchemas.email.safeParse('User@Example.COM');
    expect(result.success && result.data).toBe('user@example.com');
  });

  it('rejects a missing @ symbol', () => {
    const result = profileValidationSchemas.email.safeParse('notanemail');
    expect(result.success).toBe(false);
  });

  it('rejects an email over 255 characters', () => {
    const longLocal = 'a'.repeat(250);
    const result = profileValidationSchemas.email.safeParse(`${longLocal}@b.com`);
    expect(result.success).toBe(false);
  });
});

describe('validateProfileField', () => {
  it('returns success with parsed data on valid input', () => {
    const result = validateProfileField(profileValidationSchemas.name, 'Ahmed');
    expect(result.success).toBe(true);
    if (result.success) { expect(result.data).toBe('Ahmed'); }
  });

  it('returns failure with an error message on invalid input', () => {
    const result = validateProfileField(profileValidationSchemas.name, 'X');
    expect(result.success).toBe(false);
<<<<<<< HEAD
    if (!result.success) { expect(result.error).toBeTruthy(); }
=======
    if (!result.success) expect(result.error).toBeTruthy();
>>>>>>> master/master
  });
});

describe('normalizePhoneNumber', () => {
  it('adds +962 prefix to a local Jordan number', () => {
    // regex: ^07[789][0-9]{7}$ → prepends +962 keeping the leading 0
    expect(normalizePhoneNumber('0791234567')).toBe('+9620791234567');
  });

  it('leaves an already-prefixed number unchanged', () => {
    expect(normalizePhoneNumber('+962791234567')).toBe('+962791234567');
  });

  it('strips spaces and dashes before normalising', () => {
    expect(normalizePhoneNumber('+962 79 123-4567')).toBe('+962791234567');
  });

  it('returns null for a clearly invalid string', () => {
    expect(normalizePhoneNumber('abc')).toBeNull();
  });
});
