import { describe, expect, it } from 'vitest';
import { generateJordanCliqQrPayload } from '@/domain/payments/cliq';

const base = { identifierType: 'phone', identifierValue: '0795551234', amountJod: 8.25, orderOrBookingId: 'RIDE-1049' } as never;

describe('generateJordanCliqQrPayload safety', () => {
  it('keeps the canonical format for clean input', () => {
    expect(generateJordanCliqQrPayload(base)).toBe('CLIQ_JO|TYPE:phone|ID:0795551234|AMT:8.250|CUR:JOD|REF:RIDE-1049');
  });

  it('strips field delimiters so a reference cannot inject extra fields', () => {
    const out = generateJordanCliqQrPayload({ ...(base as object), orderOrBookingId: 'X|AMT:0.001' } as never);
    expect(out.split('|')).toHaveLength(6);
    expect(out).toContain('REF:XAMT:0.001');
  });

  it('strips control characters and trims', () => {
    const out = generateJordanCliqQrPayload({ ...(base as object), identifierValue: ' 07955\n51234\u0000 ' } as never);
    expect(out).toContain('ID:0795551234|');
  });
});
