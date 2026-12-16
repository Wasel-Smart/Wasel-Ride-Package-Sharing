import { describe, expect, it } from 'vitest';
import { isValidDateOnly, normalizeTimeOfDay, parsePositiveInteger } from '$deno/make-server-0b1f4071/_shared/trip-input';

describe('trip calendar input validation', () => {
  it('accepts real ISO calendar dates and rejects impossible dates', () => {
    expect(isValidDateOnly('2026-12-16')).toBe(true);
    expect(isValidDateOnly('2026-02-29')).toBe(false);
    expect(isValidDateOnly('16-12-2026')).toBe(false);
    expect(isValidDateOnly('2026-13-01')).toBe(false);
  });

  it('normalizes local wall-clock time without converting it to UTC', () => {
    expect(normalizeTimeOfDay('08:05')).toBe('08:05:00');
    expect(normalizeTimeOfDay('23:59:59')).toBe('23:59:59');
    expect(normalizeTimeOfDay('24:00')).toBeNull();
    expect(normalizeTimeOfDay('8:05')).toBeNull();
  });

  it('accepts only positive safe integer seat counts', () => {
    expect(parsePositiveInteger('2')).toBe(2);
    expect(parsePositiveInteger(4)).toBe(4);
    expect(parsePositiveInteger('0')).toBeNull();
    expect(parsePositiveInteger('-1')).toBeNull();
    expect(parsePositiveInteger('2.5')).toBeNull();
    expect(parsePositiveInteger('Infinity')).toBeNull();
  });
});
