import { describe, it, expect } from 'vitest';
import { deriveAccountTrustScore, deriveAccountTrustScoreFactors, TRUST_SCORE_MAX } from '@/domain/trust/score';

describe('Trust Score', () => {
  it('base score is 45 for unverified user with no trips', () => {
    expect(deriveAccountTrustScore({})).toBe(45);
  });

  it('adding email verification adds 10 points', () => {
    expect(deriveAccountTrustScore({ emailVerified: true })).toBe(55);
  });

  it('adding phone verification adds 10 points', () => {
    expect(deriveAccountTrustScore({ phoneVerified: true })).toBe(55);
  });

  it('both email and phone verified adds 10+10+15 bonus = 35 extra points', () => {
    expect(deriveAccountTrustScore({ emailVerified: true, phoneVerified: true })).toBe(80);
  });

  it('trips contribute up to 20 points (caps at 50 trips)', () => {
    // 50 trips * 0.4 = 20
    expect(deriveAccountTrustScore({ trips: 50 })).toBe(65);
    // 100 trips still caps at 20
    expect(deriveAccountTrustScore({ trips: 100 })).toBe(65);
  });

  it('rating contributes up to 10 points (5 stars = 10)', () => {
    expect(deriveAccountTrustScore({ rating: 5 })).toBe(55);
    expect(deriveAccountTrustScore({ rating: 2.5 })).toBe(50);
  });

  it('score never exceeds TRUST_SCORE_MAX (100)', () => {
    const maxScore = deriveAccountTrustScore({
      emailVerified: true,
      phoneVerified: true,
      trips: 100,
      rating: 5,
    });
    expect(maxScore).toBe(TRUST_SCORE_MAX);
  });

  it('score never goes below 0', () => {
    expect(deriveAccountTrustScore({ rating: -5 })).toBeGreaterThanOrEqual(0);
  });

  it('deriveAccountTrustScoreFactors returns all 6 factors', () => {
    const factors = deriveAccountTrustScoreFactors({});
    expect(factors).toHaveLength(6);
  });

  it('factors include base, email, phone, both, trips, rating keys', () => {
    const factors = deriveAccountTrustScoreFactors({});
    const keys = factors.map(f => f.key);
    expect(keys).toContain('base');
    expect(keys).toContain('email');
    expect(keys).toContain('phone');
    expect(keys).toContain('both');
    expect(keys).toContain('trips');
    expect(keys).toContain('rating');
  });

  it('factor value for email is 0 when not verified', () => {
    const factors = deriveAccountTrustScoreFactors({ emailVerified: false });
    expect(factors.find(f => f.key === 'email')?.value).toBe(0);
  });

  it('factor value for email is 10 when verified', () => {
    const factors = deriveAccountTrustScoreFactors({ emailVerified: true });
    expect(factors.find(f => f.key === 'email')?.value).toBe(10);
  });

  it('handles undefined inputs gracefully', () => {
    expect(() => deriveAccountTrustScore({ trips: undefined, rating: undefined })).not.toThrow();
  });
});
